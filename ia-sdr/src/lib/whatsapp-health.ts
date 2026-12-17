/**
 * Vigia a conexão do WhatsApp da IA no Evolution GO.
 *
 * Roda junto com o agendador (/api/cron/tick, a cada 10 min). Se a VPS reiniciar ou a
 * instância cair, reconecta sozinha usando a sessão salva (POST /instance/reconnect),
 * como era feito à mão.
 *
 * Para não gerar alarme falso:
 * - Lentidão ou timeout do servidor NÃO conta como queda (só fica no log).
 * - Só reconecta depois de confirmar duas vezes, com 10s de intervalo, que está desconectado.
 * - Só avisa o Kelvin quando houve reconexão de verdade, no máximo 1 aviso a cada 24h.
 * Se a sessão foi deslogada (precisa ler o QR de novo), não há como reconectar sozinho:
 * isso fica registrado em sdr_events.
 */
import { db, logEvent } from "./db.ts";
import { env } from "./env.ts";
import { sendText } from "./evolution.ts";
import { instanciaDaSdr, tokenDaSdr } from "./instancias.ts";
import { nomeDaSdr, type Sdr } from "./sdrs.ts";

export interface WaStatus {
  connected: boolean;
  loggedIn: boolean;
  /** Evolution fora do ar (VPS desligada, erro de rede, etc.) */
  unreachable?: boolean;
  error?: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const STATE_KEY = "whatsapp_health";
const AVISO_INTERVALO_MS = 24 * 60 * 60 * 1000;

async function evoDe(path: string, method: "GET" | "POST", timeoutMs = 25_000, token = env.evolutionInstanceToken): Promise<Response> {
  return fetch(`${env.evolutionUrl}${path}`, {
    method,
    headers: { apikey: token, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
}

export function parseStatus(json: unknown): WaStatus {
  const d = (json as { data?: Record<string, unknown> })?.data ?? {};
  return { connected: d.Connected === true, loggedIn: d.LoggedIn === true };
}

export async function getStatusDe(token = env.evolutionInstanceToken): Promise<WaStatus> {
  try {
    const res = await evoDe("/instance/status", "GET", 25_000, token);
    // Erro do servidor (5xx) é instabilidade do Evolution, não desconexão do WhatsApp.
    if (res.status >= 500) return { connected: false, loggedIn: false, unreachable: true, error: `status ${res.status}` };
    if (!res.ok) return { connected: false, loggedIn: false, error: `status ${res.status}: ${(await res.text()).slice(0, 200)}` };
    return parseStatus(await res.json());
  } catch (e) {
    return { connected: false, loggedIn: false, unreachable: true, error: String(e) };
  }
}

export const isHealthy = (s: WaStatus) => s.connected && s.loggedIn;

/** Só é "desconectado" quando o servidor respondeu e disse que não está conectado. */
export const isConfirmedDown = (s: WaStatus) => !s.unreachable && !isHealthy(s);

interface HealthState {
  down_since: string | null;
  last_reconnect_at: string | null;
  last_alert_at: string | null;
  last_status: WaStatus | null;
  /** 14/12: último aviso ao Kelvin de que precisa ler o QR Code */
  last_qr_alert_at?: string | null;
  /** 15/12: quando o número voltou de uma queda (aquecimento de 48h com ritmo menor) */
  voltou_em?: string | null;
  /** 16/12: número parado de propósito (ex.: Gabi bloqueada): sem aviso de QR Code até religar */
  silenciado?: boolean;
}

async function carregarEstado(key = STATE_KEY): Promise<HealthState> {
  const { data } = await db().from("sdr_integrations").select("value").eq("key", key).maybeSingle();
  const saved = (data?.value ?? {}) as Partial<HealthState>;
  return {
    down_since: saved.down_since ?? null,
    last_reconnect_at: saved.last_reconnect_at ?? null,
    last_alert_at: saved.last_alert_at ?? null,
    last_status: saved.last_status ?? null,
    last_qr_alert_at: saved.last_qr_alert_at ?? null,
    voltou_em: saved.voltou_em ?? null,
    silenciado: saved.silenciado ?? false,
  };
}

async function salvarEstado(s: HealthState, key = STATE_KEY) {
  await db().from("sdr_integrations").upsert({ key, value: s, updated_at: new Date().toISOString() });
}

/** Decide se manda aviso: só depois de reconexão real e no máximo 1 vez a cada 24h. */
/** 14/12: aviso de QR Code na hora da queda e depois a cada 6h (16/12) enquanto continuar deslogado. */
export function shouldAlertQr(lastQrAlertAt: string | null | undefined, now: Date): boolean {
  return !lastQrAlertAt || now.getTime() - new Date(lastQrAlertAt).getTime() >= 6 * 60 * 60 * 1000;
}

/** Avisa o Kelvin pelo número da OUTRA SDR (o da que caiu não manda nada). */
async function avisarQr(sdr: Sdr): Promise<boolean> {
  if (!env.ownerPhone) return false;
  const outra: Sdr = sdr === "gabi" ? "marina" : "gabi";
  const msg = `⚠️ O WhatsApp da ${nomeDaSdr(sdr)} desconectou (sessão deslogada) e não volta sozinho. Os envios dela ficam segurados até reconectar.\n\nPara voltar: portal › Time Comercial IA › Ajustes › WhatsApp das SDRs › Ler QR Code (no card da ${nomeDaSdr(sdr)}) e ler com o celular desse número.`;
  return sendText(env.ownerPhone, msg, outra).then(() => true, () => false);
}

export function shouldAlert(reconnected: boolean, lastAlertAt: string | null, now: Date): boolean {
  if (!reconnected) return false;
  return !lastAlertAt || now.getTime() - new Date(lastAlertAt).getTime() >= AVISO_INTERVALO_MS;
}

/** Vigia os números das duas SDRs (a Marina só depois de criada pelo portal). */
export async function ensureWhatsAppsConnected(now = new Date()) {
  const gabi = await ensureWhatsAppConnected(now, "gabi");
  const marina = (await instanciaDaSdr("marina").catch(() => null)) ? await ensureWhatsAppConnected(now, "marina").catch((e) => ({ ok: false, action: String(e) })) : null;
  return marina ? { ...gabi, marina } : gabi;
}

export async function ensureWhatsAppConnected(now = new Date(), sdr: Sdr = "gabi") {
  const token = sdr === "gabi" ? env.evolutionInstanceToken : await tokenDaSdr(sdr);
  const key = sdr === "gabi" ? STATE_KEY : `${STATE_KEY}_${sdr}`;
  const getStatus = () => getStatusDe(token);
  const loadState = () => carregarEstado(key);
  const saveState = (s: HealthState) => salvarEstado(s, key);
  const evo = (path: string, method: "GET" | "POST", timeoutMs = 25_000) => evoDe(path, method, timeoutMs, token);
  const state = await loadState();
  let status = await getStatus();

  // Servidor lento ou fora: não mexe em nada, só registra (sem aviso).
  if (status.unreachable) {
    await logEvent(null, "whatsapp_lento", { sdr, error: status.error });
    await saveState({ ...state, last_status: status });
    return { ok: false, action: "nenhuma (servidor lento)", status };
  }

  // Confirma a desconexão antes de agir: uma leitura isolada pode ser momentânea.
  if (isConfirmedDown(status)) {
    await sleep(10_000);
    status = await getStatus();
  }

  if (isHealthy(status) || !isConfirmedDown(status)) {
    if (state.down_since) await logEvent(null, "whatsapp_up", { sdr, down_since: state.down_since, reconnected: false });
    // voltou de uma queda de mais de 1h: aquece por 48h (ritmo menor de follow-up)
    const voltou = state.down_since && now.getTime() - new Date(state.down_since).getTime() > 3600e3 ? now.toISOString() : state.voltou_em ?? null;
    await saveState({ ...state, down_since: null, last_status: status, voltou_em: voltou });
    return { ok: isHealthy(status), action: "nenhuma", status };
  }

  // Desconectado de verdade (ex.: VPS reiniciou): reconecta com a sessão salva.
  if (status.connected && !status.loggedIn) {
    if (!state.down_since) await logEvent(null, "whatsapp_down", { sdr, status, motivo: "Sessão deslogada: precisa ler o QR Code de novo" });
    let last_qr_alert_at = state.last_qr_alert_at ?? null;
    if (!state.silenciado && shouldAlertQr(last_qr_alert_at, now) && (await avisarQr(sdr))) last_qr_alert_at = now.toISOString();
    await saveState({ ...state, down_since: state.down_since ?? now.toISOString(), last_status: status, last_qr_alert_at });
    return { ok: false, action: "precisa de QR Code", status };
  }

  try {
    const r = await evo("/instance/reconnect", "POST", 30_000);
    await logEvent(null, "whatsapp_reconnect", { before: status, http: r.status, body: (await r.text()).slice(0, 300) });
  } catch (e) {
    await logEvent(null, "whatsapp_reconnect", { before: status, error: String(e) });
  }
  for (let i = 0; i < 4 && !isHealthy(status); i++) {
    await sleep(5_000);
    status = await getStatus();
  }
  const reconnected = isHealthy(status);
  const next: HealthState = { ...state, last_reconnect_at: now.toISOString(), last_status: status };

  if (reconnected) {
    await logEvent(null, "whatsapp_up", { sdr, down_since: state.down_since ?? now.toISOString(), reconnected: true });
    next.down_since = null;
    if (env.ownerPhone && shouldAlert(true, state.last_alert_at, now)) {
      const ok = await sendText(
        env.ownerPhone,
        `✅ O WhatsApp da ${nomeDaSdr(sdr)} tinha desconectado e foi reconectado sozinho. Ela segue atendendo normalmente. (Este aviso aparece no máximo 1 vez por dia.)`,
      ).then(() => true, () => false);
      if (ok) next.last_alert_at = now.toISOString();
    }
  } else {
    if (!state.down_since) await logEvent(null, "whatsapp_down", { sdr, status, motivo: "Não reconectou; tenta de novo a cada 10 min" });
    next.down_since = state.down_since ?? now.toISOString();
  }
  await saveState(next);
  return { ok: reconnected, action: "reconectou", status };
}

/** Status do número da Gabi (compatível com quem já chamava assim). */
export const getStatus = () => getStatusDe(env.evolutionInstanceToken);

/** 14/12: a SDR está fora do ar (o vigia marcou a queda)? Usado para segurar envios em vez de "enviar" no vazio. */
export async function sdrForaDoAr(sdr: Sdr): Promise<boolean> {
  const st = await carregarEstado(sdr === "gabi" ? STATE_KEY : `${STATE_KEY}_${sdr}`).catch(() => null);
  return !!st?.down_since;
}

/** 15/12: número em aquecimento (voltou de queda nas últimas 48h)? */
export async function sdrAquecendo(sdr: Sdr, now = new Date()): Promise<boolean> {
  const st = await carregarEstado(sdr === "gabi" ? STATE_KEY : `${STATE_KEY}_${sdr}`).catch(() => null);
  return !!st?.voltou_em && now.getTime() - new Date(st.voltou_em).getTime() < 48 * 3600e3;
}

/**
 * 16/12: teto geral por número. Contando TUDO que saiu na última hora (conversa, follow-up, programados, bolhas),
 * acima de TETO_POR_HORA os envios por iniciativa nossa (follow-up, programados) esperam. Respostas a quem
 * escreveu continuam saindo. A Marina passou de 50 por hora em 16/12 e a Gabi foi bloqueada em 15/12 com 70 em 50 min.
 */
export const TETO_POR_HORA = 30;
export async function numeroNoTeto(sdr: Sdr, now = new Date()): Promise<boolean> {
  const desde = new Date(now.getTime() - 3600e3).toISOString();
  const { data } = await db().from("sdr_messages").select("lead_id").eq("direction", "out").gte("created_at", desde).limit(1000);
  const ids = [...new Set(((data ?? []) as { lead_id: string }[]).map((x) => x.lead_id))];
  if (!ids.length) return false;
  const doSdr = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data: ls } = await db().from("sdr_leads").select("id, agente").in("id", ids.slice(i, i + 200));
    for (const l of (ls ?? []) as { id: string; agente: string | null }[]) if ((l.agente === "marina" ? "marina" : "gabi") === sdr) doSdr.add(l.id);
  }
  const total = ((data ?? []) as { lead_id: string }[]).filter((x) => doSdr.has(x.lead_id)).length;
  return total >= TETO_POR_HORA;
}

/** 16/12: por qual número mandar avisos ao Kelvin (a Gabi caída/silenciada não entrega: vai pela Marina). */
export async function sdrParaAvisos(): Promise<Sdr> {
  const g = await carregarEstado(STATE_KEY).catch(() => null);
  return g?.down_since || g?.silenciado ? "marina" : "gabi";
}
