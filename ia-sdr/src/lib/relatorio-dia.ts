/**
 * Relatório do dia no WhatsApp do Kelvin (14/12/2026, pedido dele): às 12h30 e 14h (parciais), às 18h (geral do dia)
 * e às 20h30 (fechamento, com o que já está pronto para o dia seguinte),
 * de segunda a sábado. Ligações da Gabi (Callface) e WhatsApp da Gabi e da Marina (1º contatos, follow-ups,
 * respostas, quem esquentou e reuniões). Vai pelo canal de avisos (avisarKelvin). Roda no relógio de 10 min.
 */
import { db } from "./db.ts";
import { avisarKelvin } from "./canal.ts";
import { sdrParaAvisos } from "./whatsapp-health.ts";
import { toLocal } from "./time.ts";

const KEY = "relatorio_dia";
type Sdr = "gabi" | "marina";

/** Qual relatório toca agora (null = nenhum). */
type Tipo = "meio" | "tarde" | "fim" | "fecho";
type Enviado = { dia?: string; meio?: boolean; tarde?: boolean; fim?: boolean; fecho?: boolean };

export function qualRelatorio(now: Date, enviado: Enviado): { tipo: Tipo | null; dia: string } {
  const l = toLocal(now);
  const dia = `${l.y}-${String(l.m).padStart(2, "0")}-${String(l.d).padStart(2, "0")}`;
  if (l.dow === 0) return { tipo: null, dia };
  const ja: Enviado = enviado.dia === dia ? enviado : {};
  const min = l.h * 60 + l.min;
  // 28/12 (Kelvin): no máximo um relatório por dia, às 18h (os parciais de 12h30/14h e o de 20h30 saíram)
  if (min >= 18 * 60 && min < 20 * 60 + 30 && !ja.fim) return { tipo: "fim", dia };
  return { tipo: null, dia };
}

const ROT: Record<string, string> = {
  reuniao_agendada: "reunião marcada",
  retorno_combinado: "retorno combinado",
  sem_interesse: "sem interesse",
  nao_falou_com_responsavel: "não falou com o responsável",
  falou_sem_decisao: "conversou, sem decisão",
  caixa_postal: "caixa postal / não atendeu",
  numero_errado: "número errado",
  pediu_para_nao_ligar: "pediu para não ligar",
};

export async function montarRelatorio(now: Date, tipo: Tipo): Promise<string> {
  const l = toLocal(now);
  // início do dia em Brasília (UTC-3)
  const inicio = new Date(Date.UTC(l.y, l.m - 1, l.d, 3, 0, 0)).toISOString();
  const nomeLead = new Map<string, string>();
  const agenteLead = new Map<string, Sdr>();
  const carregarLeads = async (ids: string[]) => {
    const faltam = [...new Set(ids)].filter((id) => id && !agenteLead.has(id));
    for (let i = 0; i < faltam.length; i += 200) {
      const { data } = await db().from("sdr_leads").select("id, agente, nome, empresa, phone").in("id", faltam.slice(i, i + 200));
      for (const x of (data ?? []) as { id: string; agente: string | null; nome: string | null; empresa: string | null; phone: string }[]) {
        agenteLead.set(x.id, x.agente === "marina" ? "marina" : "gabi");
        nomeLead.set(x.id, x.empresa || x.nome || x.phone);
      }
    }
  };

  // Ligações
  const [{ data: fila }, { data: evLig }] = await Promise.all([
    db().from("ligacoes_auto_fila").select("status").gte("created_at", inicio),
    db().from("sdr_events").select("lead_id, payload").eq("type", "ligacao_callface").gte("created_at", inicio),
  ]);
  const filaArr = (fila ?? []) as { status: string }[];
  const ligs = (evLig ?? []) as { lead_id: string; payload: { resultado?: string } }[];
  await carregarLeads(ligs.map((x) => x.lead_id));
  const porRes = new Map<string, string[]>();
  for (const x of ligs) {
    const r = x.payload?.resultado ?? "outro";
    porRes.set(r, [...(porRes.get(r) ?? []), nomeLead.get(x.lead_id) ?? "?"]);
  }
  const linhasLig = [...porRes.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([r, nomes]) => `• ${ROT[r] ?? r}: ${nomes.length}${["reuniao_agendada", "retorno_combinado", "falou_sem_decisao"].includes(r) ? ` (${nomes.slice(0, 6).join(", ")})` : ""}`);

  // WhatsApp
  const [{ data: primeiros }, { data: msgs }, { data: quentes }, { data: reunioes }] = await Promise.all([
    db().from("outreach_leads").select("agente").gte("wa_sent_at", inicio),
    db().from("sdr_messages").select("lead_id, direction").gte("created_at", inicio).limit(5000),
    db().from("sdr_leads").select("id, agente, nome, empresa, phone").eq("temperatura", "quente").gte("temperatura_em", inicio),
    db().from("sdr_meetings").select("lead_id, starts_at").gte("created_at", inicio),
  ]);
  const m = (msgs ?? []) as { lead_id: string; direction: string }[];
  await carregarLeads(m.map((x) => x.lead_id));
  const resumo = (sdr: Sdr) => {
    const p = ((primeiros ?? []) as { agente: string | null }[]).filter((x) => (x.agente === "marina" ? "marina" : "gabi") === sdr).length;
    const out = m.filter((x) => x.direction === "out" && agenteLead.get(x.lead_id) === sdr).length;
    const respond = new Set(m.filter((x) => x.direction === "in" && agenteLead.get(x.lead_id) === sdr).map((x) => x.lead_id)).size;
    const q = ((quentes ?? []) as { agente: string | null; nome: string | null; empresa: string | null; phone: string }[]).filter((x) => (x.agente === "marina" ? "marina" : "gabi") === sdr);
    return [
      `*${sdr === "gabi" ? "Gabi" : "Marina"}*`,
      `• 1º contatos (leads novos): ${p}`,
      `• mensagens enviadas (follow-ups e respostas): ${out}`,
      `• pessoas que responderam: ${respond}`,
      `• esquentaram hoje: ${q.length}${q.length ? ` (${q.slice(0, 6).map((x) => x.empresa || x.nome || x.phone).join(", ")})` : ""}`,
    ].join("\n");
  };
  const reun = (reunioes ?? []) as { lead_id: string; starts_at: string }[];
  await carregarLeads(reun.map((x) => x.lead_id));

  const hora = `${String(l.h).padStart(2, "0")}h${String(l.min).padStart(2, "0")}`;
  return [
    tipo === "meio" || tipo === "tarde" ? `📊 *Relatório parcial · ${l.d}/${l.m} até ${hora}*` : tipo === "fim" ? `📊 *Relatório do dia · ${l.d}/${l.m} (18h)*` : `🌙 *Fechamento do dia · ${l.d}/${l.m}*`,
    "",
    "📞 *Ligações da Gabi (Callface)*",
    `• enviadas para ligar: ${filaArr.filter((x) => x.status === "enviado").length}${filaArr.some((x) => x.status === "erro") ? ` · com erro: ${filaArr.filter((x) => x.status === "erro").length}` : ""}${filaArr.some((x) => x.status === "agendado") ? ` · ainda na fila: ${filaArr.filter((x) => x.status === "agendado").length}` : ""}`,
    `• ligações com resultado: ${ligs.length}`,
    ...linhasLig,
    "",
    "💬 *WhatsApp*",
    resumo("gabi"),
    "",
    resumo("marina"),
    "",
    `📅 Reuniões marcadas hoje: ${reun.length}${reun.length ? ` (${reun.map((x) => nomeLead.get(x.lead_id) ?? "?").join(", ")})` : ""}`,
    ...(tipo === "fecho" ? ["", await proximoDia(now)] : []),
  ].join("\n");
}

/** Fechamento: o que já está pronto para o dia seguinte (tudo roda sozinho). */
async function proximoDia(now: Date): Promise<string> {
  const l = toLocal(now);
  const amanhaFim = new Date(Date.UTC(l.y, l.m - 1, l.d + 2, 3, 0, 0)).toISOString();
  const amanhaIni = new Date(Date.UTC(l.y, l.m - 1, l.d + 1, 3, 0, 0)).toISOString();
  const [fu, fila, env, cfg, cfgLig] = await Promise.all([
    db().from("sdr_leads").select("id", { count: "exact", head: true }).lt("next_followup_at", amanhaFim).eq("ai_paused", false).is("lixeira_em", null),
    db().from("outreach_leads").select("place_id", { count: "exact", head: true }).eq("msg_status", "aprovada").eq("wa_status", "pendente"),
    db().from("envios_agendados").select("id", { count: "exact", head: true }).eq("status", "agendado").gte("enviar_em", amanhaIni).lt("enviar_em", amanhaFim),
    db().from("outreach_config").select("wa_daily_cap, marina_daily_cap, followup_daily_cap").eq("id", 1).maybeSingle(),
    db().from("ligacoes_auto_config").select("ligado, hora, max_dia, token").eq("id", 1).maybeSingle(),
  ]);
  const c = (cfg.data ?? {}) as { wa_daily_cap?: number; marina_daily_cap?: number; followup_daily_cap?: number };
  const lg = (cfgLig.data ?? {}) as { ligado?: boolean; hora?: string; max_dia?: number; token?: string | null };
  const amanhaDow = new Date(Date.UTC(l.y, l.m - 1, l.d + 1)).getUTCDay();
  const ligaAmanha = lg.ligado && lg.token && amanhaDow >= 1 && amanhaDow <= 5;
  return [
    "🔜 *Amanhã (roda sozinho)*",
    `• 1º contatos: até ${(c.wa_daily_cap ?? 0) + (c.marina_daily_cap ?? 0)} (Gabi ${c.wa_daily_cap ?? 0} + Marina ${c.marina_daily_cap ?? 0}) · fila de aprovados: ${fila.count ?? 0}`,
    `• follow-ups vencendo: ${fu.count ?? 0} (saem até ${c.followup_daily_cap ?? 40} por dia)`,
    `• mensagens programadas: ${env.count ?? 0}`,
    ligaAmanha ? `• ligações automáticas da Gabi: às ${lg.hora}, até ${lg.max_dia} mornos/quentes` : "• ligações automáticas: não rodam amanhã",
    (fila.count ?? 0) < 60 ? "⚠️ A fila de aprovados está acabando: aprove mais leads em Prospecção › Aprovação." : null,
  ].filter(Boolean).join("\n");
}

export async function runRelatorioDia(now = new Date()) {
  const { data } = await db().from("sdr_integrations").select("value").eq("key", KEY).maybeSingle();
  const enviado = (data?.value ?? {}) as Enviado;
  const { tipo, dia } = qualRelatorio(now, enviado);
  if (!tipo) return { skipped: "fora do horário" };
  const novo = { ...(enviado.dia === dia ? enviado : {}), dia, [tipo]: true };
  // marca antes de mandar: duas rodadas não mandam duas vezes
  await db().from("sdr_integrations").upsert({ key: KEY, value: novo, updated_at: new Date().toISOString() });
  // 28/12 (Kelvin): só quando a ligação automática rodou no dia (recesso, feriado, fim de semana: nada)
  const ini = new Date(Date.UTC(toLocal(now).y, toLocal(now).m - 1, toLocal(now).d, 3, 0, 0)).toISOString();
  const { count } = await db().from("ligacoes_auto_fila").select("id", { count: "exact", head: true }).eq("status", "enviado").gte("enviado_em", ini);
  if (!count) return { skipped: "sem ligação automática hoje" };
  const texto = await montarRelatorio(now, tipo);
  await avisarKelvin(texto, await sdrParaAvisos());
  return { enviado: tipo };
}
