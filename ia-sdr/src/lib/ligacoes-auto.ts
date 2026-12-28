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
import { ehFeriado, REUNIOES_A_PARTIR_DE } from "./schedule.ts";
import { avisarKelvin } from "./canal.ts";
import { sdrParaAvisos } from "./whatsapp-health.ts";

const ENDPOINT = "https://api.callface.io/webhooks/events/create-contact";

interface Config {
  ligado: boolean;
  hora: string;
  dias: number[];
  max_dia: number;
  token: string | null;
  ultimo_dia: string | null;
  alerta_dia?: string | null;
}

/** Já passou do horário de hoje e hoje é dia de ligar? (dow: 0 = domingo) */
export function horaDeMontar(cfg: Pick<Config, "hora" | "dias" | "ultimo_dia">, now: Date): { ok: boolean; hoje: string } {
  const l = toLocal(now);
  const hoje = `${l.y}-${String(l.m).padStart(2, "0")}-${String(l.d).padStart(2, "0")}`;
  const [hh, mm] = (cfg.hora || "08:30").split(":").map((x) => Number(x) || 0);
  const passou = l.h * 60 + l.min >= hh * 60 + mm;
  const fim = l.h < 18; // não começa a montar depois das 18h
  // 28/12: no Natal a Gabi ligou para 30 leads; feriado não liga
  // 28/12 (Kelvin): recesso, as ligações voltam em 04/01/2027 (29/12 a 03/01 não monta fila)
  const recesso = now.getTime() >= Date.parse("2026-12-29T03:00:00Z") && now.getTime() < REUNIOES_A_PARTIR_DE;
  return { ok: passou && fim && cfg.dias.includes(l.dow) && cfg.ultimo_dia !== hoje && !ehFeriado(now) && !recesso, hoje };
}

/**
 * Telefone no formato que o Callface pede (DDD + número, sem 55).
 * 16/12: celular vindo do WhatsApp sem o 9 (ex.: 1939345557) saía "Não completada"; agora entra o 9.
 */
export function telefoneCallface(phone: string): string {
  let d = phone.replace(/\D/g, "");
  if (d.startsWith("55") && d.length >= 12) d = d.slice(2);
  if (d.length === 10 && /[6-9]/.test(d[2])) d = `${d.slice(0, 2)}9${d.slice(2)}`;
  return d;
}

interface LeadLigacao {
  id: string;
  phone: string;
  nome: string | null;
  empresa: string | null;
  email: string | null;
  segmento: string | null;
  temperatura: string;
  temperatura_motivo: string | null;
  contexto: { resumo?: string; motivo_parou?: string; objetivo_ligacao?: string; ultima_resposta?: string } | null;
  status: string | null;
  funil_etapa: string | null;
}

/**
 * {{historico}} do prompt da Gabi no Callface: o que já aconteceu (WhatsApp e última ligação) e o objetivo
 * desta ligação, para ela continuar de onde parou em vez de começar do zero.
 */
/** Regras do Kelvin: nunca o nome dele (só "nosso especialista") e nunca prometer "diagnóstico". */
export function limparRegras(t: string): string {
  return t
    .replace(/\b(com|pro|para o|para|o|ao)\s+Kelvin\b/gi, (_, p: string) => `${p} nosso especialista`)
    .replace(/\bKelvin\b/gi, "nosso especialista")
    .replace(/\b(o|do|no|ao)\s+(?=(pré-)?diagn[oó]stico)/gi, (_, a: string) => ({ o: "a ", do: "da ", no: "na ", ao: "à " } as Record<string, string>)[a.toLowerCase()] ?? `${a} `)
    .replace(/(pré-)?diagn[oó]stico(s)?( gratuito)?( do [^,.;|]+)?/gi, "consultoria gratuita")
    .replace(/\b(20 a )?30 (minutinhos|minutos|mi)\b/gi, "20 minutos")
    .replace(/\ban[aá]lise\b/gi, "consultoria");
}

export function montarHistorico(l: Pick<LeadLigacao, "temperatura" | "temperatura_motivo" | "contexto">, ultimaLigacao: string | null): string {
  const c = l.contexto ?? {};
  const partes = [
    c.resumo || l.temperatura_motivo ? `O que já aconteceu: ${c.resumo || l.temperatura_motivo}` : null,
    c.motivo_parou ? `Onde a conversa parou: ${c.motivo_parou}` : null,
    c.ultima_resposta ? `Última resposta da pessoa: "${c.ultima_resposta.slice(0, 200)}"` : null,
    ultimaLigacao ? `Última ligação: ${ultimaLigacao.replace(/Gravação: \S+/g, "").replace(/\s+/g, " ").trim().slice(0, 500)}` : null,
    `Lead ${l.temperatura}: já conversou com a gente, então NÃO é primeiro contato. Retome o assunto com naturalidade, lembrando o que ela falou.`,
    `Objetivo desta ligação: ${c.objetivo_ligacao || "marcar a consultoria gratuita de 20 minutos no Meet com nosso especialista, oferecendo dois horários."}`,
  ].filter(Boolean);
  return limparRegras(partes.join(" | ")).slice(0, 2500);
}

/** "bom dia" / "boa tarde" na hora da ligação (para o {{saudacao}} da primeira fala). */
export function saudacaoAgora(now: Date): string {
  const h = toLocal(now).h;
  return h < 12 ? "bom dia" : h < 18 ? "boa tarde" : "boa noite";
}

/** Texto da última ligação no card do funil (gravado pelo webhook de ligações). */
async function ultimaLigacaoDe(phone: string): Promise<string | null> {
  const fim = phone.replace(/\D/g, "").slice(-8);
  if (fim.length < 8) return null;
  const { data: o } = await db().from("outreach_leads").select("place_id").like("whatsapp", `%${fim}`).limit(1).maybeSingle();
  const pid = (o as { place_id?: string } | null)?.place_id;
  if (!pid) return null;
  const { data: n } = await db().from("comercial_card_notas").select("texto").eq("card", `g:${pid}`).like("texto", "📞 Ligação%").order("criado_em", { ascending: false }).limit(1).maybeSingle();
  return (n as { texto?: string } | null)?.texto ?? null;
}

async function montarFilaDoDia(cfg: Config, now: Date) {
  const { data: leads } = await db()
    .from("sdr_leads")
    .select("id, phone, nome, empresa, email, segmento, temperatura, temperatura_motivo, contexto, status, funil_etapa, lixeira_em, ai_paused")
    .in("temperatura", ["quente", "morno"])
    .is("lixeira_em", null)
    .not("phone", "is", null)
    .limit(300);
  const candidatos = ((leads ?? []) as LeadLigacao[])
    .filter(
      (l) =>
        !["desqualificado", "opt_out", "cliente", "agendado", "humano"].includes(l.status ?? "") &&
        // 28/12: a Castropil (o Kelvin conversando direto, reunião marcada por ele) entrou na fila; IA pausada = não liga
        !(l as { ai_paused?: boolean | null }).ai_paused &&
        // em proposta, reunião feita, ganho ou perdido: quem cuida é o Kelvin, a Gabi não liga
        !["reuniao", "reuniao_realizada", "proposta", "ganho", "perdido"].includes(l.funil_etapa ?? "") &&
        !isBlocked(l.phone),
    );
  if (!candidatos.length) return 0;
  const ids = candidatos.map((l) => l.id);
  const desde = new Date(now.getTime() - 3 * 864e5).toISOString();
  const depois = new Date(now.getTime() + 3 * 864e5).toISOString();
  const [{ data: jaFoi }, { data: reunioes }, { data: pediuDepois }] = await Promise.all([
    // 16/12: só sai da fila quem a ligação aconteceu de verdade (resultado ou recado de não atendeu).
    // "Não completada" (linha/operadora) volta no dia seguinte.
    db().from("sdr_events").select("lead_id").in("lead_id", ids).in("type", ["ligacao_callface", "recado_ligacao"]).gte("created_at", desde),
    db().from("sdr_meetings").select("lead_id").in("lead_id", ids).eq("status", "agendada").gte("starts_at", now.toISOString()),
    // quem pediu para falar mais pra frente (retorno marcado daqui a mais de 3 dias) não recebe ligação agora
    db().from("envios_agendados").select("lead_id").in("lead_id", ids).eq("status", "agendado").gte("enviar_em", depois),
  ]);
  const fora = new Set([...(jaFoi ?? []), ...(reunioes ?? []), ...(pediuDepois ?? [])].map((x) => (x as { lead_id: string }).lead_id));
  // 28/12 (Kelvin): quentes primeiro; depois mornos que nunca receberam ligação; depois os mornos já ligados
  const { data: ligados } = await db().from("sdr_events").select("lead_id").in("lead_id", ids).in("type", ["ligacao_callface", "ligacao_auto_enviada", "recado_ligacao"]);
  const jaLigou = new Set(((ligados ?? []) as { lead_id: string }[]).map((x) => x.lead_id));
  const ordem = (l: LeadLigacao) => (l.temperatura === "quente" ? 0 : jaLigou.has(l.id) ? 2 : 1);
  const lista = candidatos.filter((l) => !fora.has(l.id)).sort((a, b) => ordem(a) - ordem(b)).slice(0, Math.max(0, cfg.max_dia));
  if (!lista.length) return 0;
  const linhas = [];
  for (const [i, l] of lista.entries()) {
    const ultima = await ultimaLigacaoDe(l.phone).catch(() => null);
    linhas.push({
      lead_id: l.id,
      phone: l.phone,
      nome: l.nome || "-",
      // 2 min entre um e outro, para o agente não ligar para todos ao mesmo tempo
      ligar_em: new Date(now.getTime() + i * 2 * 60e3).toISOString(),
      // As chaves batem com as variáveis do prompt da Gabi 2: {{empresa}} {{segmento}} {{email}} {{historico}} ({{saudacao}} entra no envio)
      metadata: { empresa: l.empresa ?? "", segmento: l.segmento ?? "", email: l.email ?? "", historico: montarHistorico(l, ultima) },
    });
  }
  await db().from("ligacoes_auto_fila").insert(linhas);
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
    // 14/12: o Kelvin acompanha pelo WhatsApp
    const { data: hojeFila } = await db().from("ligacoes_auto_fila").select("nome, metadata").gte("ligar_em", new Date(now.getTime() - 60e3).toISOString()).eq("status", "agendado").limit(30);
    const nomes = ((hojeFila ?? []) as { nome: string | null; metadata: { empresa?: string } }[]).map((x) => x.metadata?.empresa || x.nome || "?");
    await avisarKelvin(
      montados
        ? `📞 Ligações automáticas começaram: a Gabi vai ligar para ${montados} mornos/quentes hoje (um a cada ~5 min).\n${nomes.slice(0, 20).join(", ")}`
        : "📞 Ligações automáticas: hoje não há mornos/quentes para ligar.",
      await sdrParaAvisos(),
    ).catch(() => null);
  }
  const l = toLocal(now);
  if (l.h < 8 || l.h >= 19 || l.dow === 0 || ehFeriado(now)) return { montados, enviados: 0, skipped: "fora do horário de ligação" };
  const { data: fila } = await db().from("ligacoes_auto_fila").select("*").eq("status", "agendado").lte("ligar_em", now.toISOString()).order("ligar_em").limit(2);
  let enviados = 0;
  for (const f of (fila ?? []) as { id: string; lead_id: string | null; phone: string; nome: string | null; metadata: Record<string, unknown> }[]) {
    const { data: pego } = await db().from("ligacoes_auto_fila").update({ status: "enviando" }).eq("id", f.id).eq("status", "agendado").select("id");
    if (!pego?.length) continue;
    try {
      const r = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-callface-webhook-token": cfg.token },
        body: JSON.stringify({ name: f.nome || "-", phone: telefoneCallface(f.phone), metadata: { ...(f.metadata ?? {}), saudacao: saudacaoAgora(new Date()) } }),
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
  const alerta = await verificarLigacoesDoDia(cfg, now).catch(() => null);
  const recados = await recadosSemRetorno(now).catch(() => null);
  return { montados, enviados, alerta, recados };
}

export const MENSAGEM_SUPORTE_CALLFACE = (enviados: number, desde: string) =>
  `Olá! Na conta Kelvin Pinheiro, as ligações do agente "Gabi - DemandIA (Prospecção) 2" (campanha "Funil Kelvin Pinheiro") de hoje, a partir das ${desde}, não estão completando: ${enviados} contatos enviados pela entrada automática e nenhuma ligação completada (aparecem como "Falhou"/"Não completada" com 0s). Ainda temos minutos no plano. Podem verificar o motivo da falha do agente (motor de voz ou linha de saída) e se os números de saída estão bloqueados?`;

/**
 * 16/12 (pedido do Kelvin): se as ligações do dia não completam, avisa no WhatsApp dele (pelo número que estiver
 * no ar) o que não deu certo e já manda a mensagem pronta para o suporte do Callface. Uma vez por dia.
 * Regra: depois de 1h da primeira ligação enviada, com 6+ contatos enviados e nenhum retorno de ligação do Callface.
 */
export async function verificarLigacoesDoDia(cfg: Config, now: Date) {
  const l = toLocal(now);
  const hoje = `${l.y}-${String(l.m).padStart(2, "0")}-${String(l.d).padStart(2, "0")}`;
  if (cfg.alerta_dia === hoje) return null;
  const inicio = new Date(Date.UTC(l.y, l.m - 1, l.d, 3, 0, 0)).toISOString();
  const { data: env } = await db().from("ligacoes_auto_fila").select("enviado_em").eq("status", "enviado").gte("enviado_em", inicio).order("enviado_em");
  const enviados = (env ?? []) as { enviado_em: string }[];
  if (!deveAlertarLigacoes(enviados.map((x) => x.enviado_em), 0, now)) {
    if (enviados.length < 6) return null;
  }
  const { count } = await db().from("sdr_events").select("id", { count: "exact", head: true }).in("type", ["callface_recebido", "ligacao_callface"]).gte("created_at", inicio);
  if (!deveAlertarLigacoes(enviados.map((x) => x.enviado_em), count ?? 0, now)) return null;
  await db().from("ligacoes_auto_config").update({ alerta_dia: hoje }).eq("id", 1);
  const desde = new Date(enviados[0].enviado_em).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
  await avisarKelvin(
    `⚠️ As ligações automáticas da Gabi não estão completando hoje.\n\nO portal enviou ${enviados.length} contatos (mornos/quentes) para o Callface desde as ${desde} e nenhuma ligação completou (o Callface marca "Falhou"/"Não completada" com 0s). Não é minuto acabando nem o nosso envio: a falha é no agente/linha do Callface. Quem não foi ligado volta para a fila amanhã sozinho.\n\nMensagem para o suporte do Callface:\n\n${MENSAGEM_SUPORTE_CALLFACE(enviados.length, desde)}`,
    await sdrParaAvisos(),
  );
  return { alertou: true };
}

/** Puro (testável): alerta se a 1ª ligação saiu há 1h+, já foram 6+ contatos e nenhum retorno do Callface. */
export function deveAlertarLigacoes(enviadosEm: string[], retornos: number, now: Date): boolean {
  if (enviadosEm.length < 6 || retornos > 0) return false;
  return now.getTime() - new Date(enviadosEm[0]).getTime() >= 60 * 60e3;
}

/**
 * 21/12 (Kelvin): "se a pessoa não atender, também vai mandar mensagem". Ligação que nem conecta ("Não completada")
 * não gera webhook do Callface, então não gerava recado. A partir das 15h (o Callface já fez as 2 novas tentativas,
 * de 2 em 2 h), quem foi enviado hoje e não teve nenhum retorno de ligação entra em recados_ligacao; o relógio
 * (runRecadosPendentes) põe o recado na fila do WhatsApp com as travas de sempre (celular, recusa, conversando,
 * recado nos últimos 3 dias, teto por hora da SDR).
 */
export async function recadosSemRetorno(now: Date) {
  const l = toLocal(now);
  if (l.h < 15 || l.h >= 18 || l.dow === 0 || l.dow === 6 || ehFeriado(now)) return null;
  const inicio = new Date(Date.UTC(l.y, l.m - 1, l.d, 3, 0, 0)).toISOString();
  const { data: env } = await db().from("ligacoes_auto_fila").select("id, lead_id, phone, metadata, enviado_em").eq("status", "enviado").gte("enviado_em", inicio).limit(50);
  const linhas = ((env ?? []) as { id: string; lead_id: string | null; phone: string; metadata: Record<string, unknown> | null; enviado_em: string }[]).filter((x) => x.lead_id && !x.metadata?.recado);
  if (!linhas.length) return { recados: 0 };
  const { data: evs } = await db().from("sdr_events").select("lead_id").in("lead_id", linhas.map((x) => x.lead_id!)).in("type", ["callface_recebido", "ligacao_callface", "recado_ligacao"]).gte("created_at", inicio);
  const comRetorno = new Set(((evs ?? []) as { lead_id: string }[]).map((x) => x.lead_id));
  let n = 0;
  for (const f of linhas) {
    await db().from("ligacoes_auto_fila").update({ metadata: { ...(f.metadata ?? {}), recado: true } }).eq("id", f.id);
    if (comRetorno.has(f.lead_id!)) continue;
    const empresa = typeof f.metadata?.empresa === "string" && f.metadata.empresa ? f.metadata.empresa : null;
    const { error } = await db().from("recados_ligacao").insert({ telefone: f.phone, empresa, motivo: "nao_atendeu", campanha: "ligacoes_auto", status: "pendente" });
    if (!error) n++;
  }
  if (n) await logEvent(null, "ligacoes_auto_recados", { recados: n });
  return { recados: n };
}
