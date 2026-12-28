/**
 * Roda a cada 10 minutos (Vercel Cron ou pg_cron do Supabase).
 * Também vigia a conexão do WhatsApp e reconecta sozinho se cair.
 * Autenticação: header "Authorization: Bearer CRON_SECRET".
 */
import { env } from "@/src/lib/env.ts";
import { runFollowUps, runMeetingReminders } from "@/src/lib/jobs.ts";
import { ensureWhatsAppsConnected } from "@/src/lib/whatsapp-health.ts";
import { lembrarPedidos } from "@/src/lib/canal.ts";
import { runRetomadas } from "@/src/lib/retomadas.ts";
import { runDemoAcompanhamento } from "@/src/lib/demo-jobs.ts";
import { rodarLeoComVez } from "@/src/lib/leo.ts";
import { runRitaEDuda } from "@/src/lib/rita.ts";
import { db } from "@/src/lib/db.ts";
import { dispararRoboPdf } from "@/src/lib/robo-pdf.ts";
import { runCutucadas } from "@/src/lib/cutucada.ts";
import { runEnviosAgendados } from "@/src/lib/envios-agendados.ts";
import { runRecadosPendentes } from "@/src/lib/recado-ligacao.ts";
import { conferirAgendaConectada } from "@/src/lib/google.ts";
import { atualizarContextos } from "@/src/lib/contexto-card.ts";
import { runScoreLeads } from "@/src/lib/score-job.ts";
import { iaLigada, respostaDesligada } from "@/src/lib/ia-controle.ts";
import { runLigacoesAuto } from "@/src/lib/ligacoes-auto.ts";
import { devolverSextaDepoisDoAnoNovo } from "@/src/lib/ajustes-ano-novo.ts";
import { runRelatorioDia } from "@/src/lib/relatorio-dia.ts";

export const runtime = "nodejs";
export const maxDuration = 300;

async function handler(req: Request) {
  if (req.headers.get("authorization") !== `Bearer ${env.cronSecret}`) {
    return new Response("unauthorized", { status: 401 });
  }
  // 07/12: chave geral da IA no portal; desligada, o relógio não roda nada
  if (!(await iaLigada())) return respostaDesligada();
  // Cada etapa tem limite de tempo e erro próprio: uma etapa travada ou com erro não derruba as outras
  // (antes, um erro nos lembretes parava o relógio inteiro e o Léo nunca rodava).
  const etapa = <T,>(fn: () => Promise<T>, ms: number) =>
    Promise.race([fn(), new Promise<never>((_, nao) => setTimeout(() => nao(new Error(`passou de ${ms / 1000} s`)), ms))]).catch((e) => ({
      error: String((e as Error)?.message ?? e).slice(0, 200),
    }));
  // Léo (ficha das empresas) e Rita/Duda (diagnósticos) começam já, em paralelo com o resto
  const fichas = Promise.all([etapa(rodarLeoComVez, 200_000), etapa(runRitaEDuda, 200_000)]);
  // Score de qualidade dos leads da fila (28/11): Instagram pelo Apify com teto e cálculo do score, em paralelo
  const scoreLeads = etapa(runScoreLeads, 180_000);
  // Garante que o WhatsApp está conectado; depois manda lembretes e follow-ups.
  const whatsapp = await etapa(ensureWhatsAppsConnected, 70_000);
  // Follow-ups ligados? O Kelvin desliga tudo colocando 0 em "Follow-ups de WhatsApp por dia" (Prospecção > Controles)
  const { data: cfg } = await db().from("outreach_config").select("followup_daily_cap").eq("id", 1).maybeSingle();
  const followupsLigados = ((cfg as { followup_daily_cap?: number } | null)?.followup_daily_cap ?? 40) > 0;
  const desligado = { skipped: "follow-ups desligados pelo Kelvin" };
  const [reminders, followups, pedidos] = await Promise.all([
    etapa(runMeetingReminders, 60_000),
    followupsLigados ? etapa(runFollowUps, 120_000) : desligado,
    etapa(lembrarPedidos, 30_000), // orientação que a Ana pediu e ainda não teve resposta
  ]);
  // Conversas da prospecção que pararam: a Ana propõe a retomada e espera o ok
  const retomadas = followupsLigados ? await etapa(runRetomadas, 60_000) : desligado;
  // Quem pediu a demo da recepcionista e parou: cutucada (15 min) e retomada da Ana (2 h), no mesmo dia
  const demo = followupsLigados ? await etapa(runDemoAcompanhamento, 60_000) : desligado;
  // Prospecção v2: "Fico no aguardo do atendimento" para quem não respondeu ao "Oi, tudo bem?" em 1 hora
  const cutucadas = await etapa(runCutucadas, 60_000);
  // Mensagens que o Kelvin aprovou para sair num horário certo (17/11)
  // Ligações da Gabi que nem conectaram (lista da campanha): recado no WhatsApp entra na fila (24/11)
  const recados = await etapa(runRecadosPendentes, 40_000);
  const programados = await etapa(runEnviosAgendados, 90_000);
  // 14/12: ligações automáticas da Gabi no Callface (mornos/quentes no horário do portal)
  const ligacoes = await etapa(runLigacoesAuto, 150_000);
  // 14/12: relatório no WhatsApp do Kelvin às 12h30 (parcial) e 18h (geral)
  const relatorio = await etapa(runRelatorioDia, 60_000);
  const sexta = await etapa(devolverSextaDepoisDoAnoNovo, 10_000);
  const [leo, rita] = await fichas;
  const score = await scoreLeads;
  // Robô do GitHub (logo e PDF do relatório): o agendamento do GitHub falha, então o relógio chama ele
  const robo_pdf = await etapa(dispararRoboPdf, 30_000);
  // Qual agenda as SDRs estão olhando (e-mail e compromissos dos próximos 7 dias), a cada 6 horas
  const agenda = await etapa(conferirAgendaConectada, 20_000);
  // Contexto do card no funil (21/11): temperatura, resumo e objetivo da ligação, lidos pela IA na conversa
  const contextos = await etapa(atualizarContextos, 60_000);
  // O Estúdio (Time de Marketing IA) tem relógio próprio, a cada minuto: /api/cron/estudio
  return Response.json({ ok: true, score, whatsapp, reminders, followups, pedidos, retomadas, demo, leo, rita, robo_pdf, cutucadas, recados, programados, ligacoes, relatorio, sexta, agenda, contextos });
}

export const GET = handler;
export const POST = handler;
