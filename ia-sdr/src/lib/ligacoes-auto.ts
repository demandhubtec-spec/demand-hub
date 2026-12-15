/**
 * Ligações automáticas da Gabi no Callface (14/12/2026, pedido do Kelvin).
 *
 * Sem computador ligado: o relógio (/api/cron/tick, a cada 10 min) faz tudo.
 *  1. Nos dias e no horário de ligacoes_auto_config, uma vez por dia, monta a fila com os mornos e quentes
 *     (sem reunião marcada, sem recusa, sem ligação automática nos últimos 3 dias), até max_dia.
 *  2. Manda cada contato da fila para o webhook de entrada do Callface. O agente de prospecção (Gabi 2)
 *     liga na hora em que o contato chega. O resultado volta por /api/webhooks/ligacoes, como sempre.
 * O token fica em ligacoes_auto_config.token (o Kelvin cola no portal; ninguém mais vê).
 */
import { db, logEvent } from "./db.ts";
import { isBlocked } from "./bloqueio.ts";
import { toLocal } from "./time.ts";

const ENDPOINT = "https://api.callface.io/webhooks/events/create-contact";

interface Config {
  ligado: boolean;
  hora: string;
  dias: number[];
  max_dia: number;
  token: string | null;
  ultimo_dia: string | null;
}

/** Já passou do horário de hoje e hoje é dia de ligar? (dow: 0 = domingo) */
export function horaDeMontar(cfg: Pick<Config, "hora" | "dias" | "ultimo_dia">, now: Date): { ok: boolean; hoje: string } {
  const l = toLocal(now);
  const hoje = `${l.y}-${String(l.m).padStart(2, "0")}-${String(l.d).padStart(2, "0")}`;
  const [hh, mm] = (cfg.hora || "08:30").split(":").map((x) => Number(x) || 0);
  const passou = l.h * 60 + l.min >= hh * 60 + mm;
  const fim = l.h < 18; // não começa a montar depois das 18h
  return { ok: passou && fim && cfg.dias.includes(l.dow) && cfg.ultimo_dia !== hoje, hoje };
}

/** Telefone no formato que o Callface pede (DDD + número, sem 55). */
export function telefoneCallface(phone: string): string {
  const d = phone.replace(/\D/g, "");
  return d.startsWith("55") && d.length >= 12 ? d.slice(2) : d;
}

async function montarFilaDoDia(cfg: Config, now: Date) {
  const { data: leads } = await db()
    .from("sdr_leads")
    .select("id, phone, nome, empresa, temperatura, temperatura_motivo, status, funil_etapa, lixeira_em")
    .in("temperatura", ["quente", "morno"])
    .is("lixeira_em", null)
    .not("phone", "is", null)
    .limit(300);
  const candidatos = ((leads ?? []) as { id: string; phone: string; nome: string | null; empresa: string | null; temperatura: string; temperatura_motivo: string | null; status: string | null; funil_etapa: string | null }[])
    .filter(
      (l) =>
        !["desqualificado", "opt_out", "cliente", "agendado"].includes(l.status ?? "") &&
        // em proposta, reunião feita, ganho ou perdido: quem cuida é o Kelvin, a Gabi não liga
        !["reuniao", "reuniao_realizada", "proposta", "ganho", "perdido"].includes(l.funil_etapa ?? "") &&
        !isBlocked(l.phone),
    );
  if (!candidatos.length) return 0;
  const ids = candidatos.map((l) => l.id);
  const desde = new Date(now.getTime() - 3 * 864e5).toISOString();
  const [{ data: jaFoi }, { data: reunioes }] = await Promise.all([
    db().from("ligacoes_auto_fila").select("lead_id").in("lead_id", ids).gte("created_at", desde),
    db().from("sdr_meetings").select("lead_id").in("lead_id", ids).eq("status", "agendada").gte("starts_at", now.toISOString()),
  ]);
  const fora = new Set([...(jaFoi ?? []), ...(reunioes ?? [])].map((x) => (x as { lead_id: string }).lead_id));
  const ordem = (t: string) => (t === "quente" ? 0 : 1);
  const lista = candidatos.filter((l) => !fora.has(l.id)).sort((a, b) => ordem(a.temperatura) - ordem(b.temperatura)).slice(0, Math.max(0, cfg.max_dia));
  if (!lista.length) return 0;
  await db().from("ligacoes_auto_fila").insert(
    lista.map((l, i) => ({
      lead_id: l.id,
      phone: l.phone,
      nome: l.nome || l.empresa || "Responsável",
      // 2 min entre um e outro, para o agente não ligar para todos ao mesmo tempo
      ligar_em: new Date(now.getTime() + i * 2 * 60e3).toISOString(),
      metadata: { empresa: l.empresa ?? "", contexto: (l.temperatura_motivo ?? "").slice(0, 600), temperatura: l.temperatura },
    })),
  );
  return lista.length;
}

export async function runLigacoesAuto(now = new Date()) {
  const { data } = await db().from("ligacoes_auto_config").select("*").eq("id", 1).maybeSingle();
  const cfg = data as Config | null;
  if (!cfg?.ligado) return { skipped: "desligado" };
  if (!cfg.token) return { skipped: "sem token do Callface" };
  let montados = 0;
  const { ok, hoje } = horaDeMontar(cfg, now);
  if (ok) {
    // marca o dia antes, para duas rodadas não montarem duas vezes
    await db().from("ligacoes_auto_config").update({ ultimo_dia: hoje }).eq("id", 1);
    montados = await montarFilaDoDia(cfg, now);
    await logEvent(null, "ligacoes_auto_fila", { dia: hoje, contatos: montados });
  }
  const l = toLocal(now);
  if (l.h < 8 || l.h >= 19 || l.dow === 0) return { montados, enviados: 0, skipped: "fora do horário de ligação" };
  const { data: fila } = await db().from("ligacoes_auto_fila").select("*").eq("status", "agendado").lte("ligar_em", now.toISOString()).order("ligar_em").limit(2);
  let enviados = 0;
  for (const f of (fila ?? []) as { id: string; lead_id: string | null; phone: string; nome: string | null; metadata: Record<string, unknown> }[]) {
    const { data: pego } = await db().from("ligacoes_auto_fila").update({ status: "enviando" }).eq("id", f.id).eq("status", "agendado").select("id");
    if (!pego?.length) continue;
    try {
      const r = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-callface-webhook-token": cfg.token },
        body: JSON.stringify({ name: f.nome || "Responsável", phone: telefoneCallface(f.phone), metadata: f.metadata ?? {} }),
        signal: AbortSignal.timeout(20_000),
      });
      const corpo = (await r.text()).slice(0, 300);
      if (!r.ok) throw new Error(`Callface ${r.status}: ${corpo}`);
      await db().from("ligacoes_auto_fila").update({ status: "enviado", enviado_em: new Date().toISOString() }).eq("id", f.id);
      if (f.lead_id) await logEvent(f.lead_id, "ligacao_auto_enviada", { resposta: corpo.slice(0, 120) });
      enviados++;
    } catch (e) {
      await db().from("ligacoes_auto_fila").update({ status: "erro", erro: String((e as Error)?.message ?? e).slice(0, 300) }).eq("id", f.id);
    }
  }
  return { montados, enviados };
}
