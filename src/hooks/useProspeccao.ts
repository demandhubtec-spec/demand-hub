import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { FichaGabi } from "@/pages/comercial/prospeccao/agenda";

// Atualização "quase em tempo real": polling a cada 12s (seção 6 do handoff).
const REFRESH = 12_000;

export type WaStatus = "pendente" | "enviado" | "erro" | "respondeu" | "optout" | "sem_whatsapp" | "ignorado";
export type EmailStatus = "pendente" | "enviado" | "erro" | "respondeu" | "optout" | "sem_email" | "ignorado";
export type StatusComercial =
  | "novo" | "contatado" | "respondeu" | "qualificacao" | "reuniao" | "reuniao_realizada" | "proposta" | "ganho" | "perdido" | "descartado";

export interface OutreachLead {
  place_id: string;
  empresa: string;
  cidade: string | null;
  nicho: string | null;
  decisor: string | null;
  cargo_decisor: string | null;
  prioridade: string | null;
  whatsapp: string | null;
  telefone: string | null;
  email: string | null;
  endereco: string | null;
  site: string | null;
  instagram: string | null;
  linkedin_empresa: string | null;
  linkedin_decisor: string | null;
  cnpj: string | null;
  porte: string | null;
  // Léo (LDR): ficha completa antes da abordagem
  razao_social?: string | null;
  socios?: { nome: string; qualificacao: string | null }[] | null;
  cnpj_email?: string | null;
  cnpj_telefone?: string | null;
  cnpj_situacao?: string | null;
  cnae?: string | null;
  dono_instagram?: string | null;
  site_fonte?: string | null;
  wa_recado?: string | null;
  enriquecimento?: { etapa: string; fontes?: Record<string, string> } | null;
  enriquecido_em?: string | null;
  leo_status?: "pendente" | "aprovado" | "descartado" | null;
  leo_decidido_em?: string | null;
  // Rita (diagnósticos) e Duda (relatório e site)
  diagnosticos?: DiagnosticosLead | null;
  /** logo do cliente; pdf: relatório em PDF gerado pelo robô no GitHub (vai anexado na 1ª mensagem). */
  marca?: {
    logo?: string | null;
    pdf?: string | null;
    pdf_chave?: string | null;
    logo_fonte?: string | null;
    logo_checado?: boolean | null;
    logo_manual?: boolean | null;
    logo_fundo?: "claro" | "escuro" | null;
    cores?: { primaria?: string | null; secundaria?: string | null } | null;
    logo_pedido_em?: string | null;
  } | null;
  relatorio_token?: string | null;
  rita_status?: "pendente" | "aprovado" | "ajuste" | null;
  rita_nota?: string | null;
  duda_status?: "pendente" | "aprovado" | "ajuste" | null;
  duda_nota?: string | null;
  avaliacoes: number | null;
  observacoes: string | null;
  /** Score de qualidade (28/11): 0 a 100, faixa A/B/C, dor mais visível e o que pesou. */
  score?: number | null;
  score_faixa?: "A" | "B" | "C" | null;
  score_dor?: string | null;
  score_detalhe?: { blocos?: Record<string, number>; motivos?: string[] } | null;
  /** Sinais de intenção (28/11): avaliação reclamando de atendimento etc. */
  sinais?: { reclama_atendimento?: { trecho?: string; nota?: number | null } | null } | null;
  cnpj_abertura?: string | null;
  origem: string | null;
  coletado_em: string | null;
  wa_status: WaStatus;
  email_status: EmailStatus;
  status_comercial: StatusComercial;
  wa_message: string | null;
  wa_sent_at: string | null;
  reply_text: string | null;
  email_subject: string | null;
  email_sent_at: string | null;
  created_at: string;
  updated_at: string | null;
  // Diagnóstico do perfil no Google + mensagem personalizada (aba Aprovação)
  nota: number | null;
  fotos: number | null;
  termo_busca: string | null;
  posicao_busca: number | null;
  total_busca: number | null;
  diagnostico: Diagnostico | null;
  msg_rascunho: string | null;
  msg_status: "sem" | "gerando" | "rascunho" | "aprovada" | "rejeitada";
  msg_gerada_em: string | null;
  msg_aprovada_em: string | null;
  // Cadência de follow-up
  sequencia: Toque[] | null;
  cadencia: "nao_iniciada" | "ativa" | "pausada" | "respondeu" | "concluida" | "parada";
  toque_atual: number;
  cadencia_inicio: string | null;
  proximo_toque_em: string | null;
  proximo_canal: "whatsapp" | "email" | null;
  ultimo_toque_em: string | null;
  respondeu_no_toque: number | null;
  retomar_em: string | null;
  tentativa: number;
  /** Direct do Instagram pronto para copiar e colar (envio manual). */
  dm_instagram: string | null;
  dm_instagram_enviado_em: string | null;
  /** Prévia de site grátis (isca para quem não tem site próprio). */
  site_preview: SitePreview | null;
  site_preview_em: string | null;
  /** Funil das conversas: retorno combinado, marcadores do objetivo e retomadas propostas pela Ana. */
  retorno_em?: string | null;
  retorno_nota?: string | null;
  diag_enviado_em?: string | null;
  responsavel_contato?: string | null;
  retomadas?: number | null;
  retomada_em?: string | null;
  /** SDR que fez (ou vai fazer) o 1º contato: Gabi ou Marina (16/11) */
  agente?: "gabi" | "marina" | null;
}

export interface SitePreview {
  token: string;
  titulo: string;
  subtitulo: string;
  paleta: string;
  gerado_em: string;
}

/** Um toque da cadência escrito pela Ana. */
export interface Toque {
  n: number;
  dia: number;
  periodo: "manha" | "tarde";
  canal: "whatsapp" | "email";
  objetivo?: string;
  assunto?: string;
  texto: string;
}

export interface Diagnostico {
  posicao:
    | { tipo: "busca"; posicao: number; total: number | null; termo: string }
    | { tipo: "avaliacoes"; posicao: number; total: number; nicho: string; cidade: string; lider: { empresa: string; avaliacoes: number } | null }
    | null;
  pontos_fortes: string[];
  oportunidades: string[];
  dados: { avaliacoes: number | null; nota: number | null; site: boolean; instagram: boolean; fotos: number | null };
}

export interface OutreachConfig {
  id: number;
  wa_enabled: boolean;
  dry_run: boolean;
  test_number: string | null;
  wa_daily_cap: number;
  wa_min_interval_sec: number;
  wa_max_interval_sec: number;
  send_days: number[];
  send_start_hour: number;
  send_end_hour: number;
  email_enabled: boolean;
  email_daily_cap: number;
  email_min_interval_sec: number;
  email_max_interval_sec: number;
  next_wa_at: string | null;
  next_email_at: string | null;
  optout_words: string[];
  exigir_aprovacao: boolean;
  followup_daily_cap: number;
  retomar_dias: number;
  /** Marina, segunda SDR com número próprio (16/11): ligada, teto de primeiros contatos por dia */
  marina_enabled?: boolean;
  marina_daily_cap?: number;
  apify_teto_usd?: number;
  leo_teto_usd?: number;
  // Prospecção automática
  auto_ativo?: boolean | null;
  auto_uf?: string | null;
  auto_cidades?: string[] | null;
  auto_publico?: string | null;
  auto_filtros?: { so_com_site?: boolean; so_com_instagram?: boolean; nota_min?: number; avaliacoes_min?: number; avaliacoes_max?: number } | null;
  auto_nichos?: { nicho: string; termos: string[] }[] | null;
  auto_meta_dia?: number | null;
  auto_lugares_por_busca?: number | null;
  auto_cursor?: number | null;
  auto_run_id?: string | null;
  auto_ultima_coleta?: string | null;
  auto_datasets_pendentes?: string[] | null;
}

export interface OutreachTemplate {
  id: number | string;
  channel: "whatsapp" | "email";
  name: string | null;
  subject: string | null;
  body: string;
  active: boolean;
}

export interface OutreachLogItem {
  id: number | string;
  place_id: string | null;
  channel: string | null;
  event: string;
  /** jsonb: { msg } quando vem do portal; { to, text }, { status, body } etc. quando vem do motor */
  detail: Record<string, unknown> | string | null;
  created_at: string;
}

/** Texto curto para mostrar um evento do log. */
export function detalheTexto(d: OutreachLogItem["detail"]): string {
  if (!d) return "";
  if (typeof d === "string") return d;
  const o = d as Record<string, unknown>;
  if (typeof o.msg === "string") return o.msg;
  if (typeof o.text === "string") return (o.to ? `para ${o.to}: ` : "") + o.text;
  if (o.status || o.body) return `${o.status ?? ""} ${String(o.body ?? "")}`.trim();
  if (o.num) return `número ${o.num}`;
  if (o.to) return `para ${o.to}`;
  return JSON.stringify(o).slice(0, 200);
}

export interface OutreachResumo {
  total_leads: number;
  wa_na_fila: number;
  wa_enviados: number;
  wa_hoje: number;
  responderam: number;
  optout: number;
  wa_erros: number;
  emails_enviados: number;
}

export interface OutreachColeta {
  id: number;
  executada_em: string;
  cidades: string[] | null;
  nichos: string[] | null;
  lugares_coletados: number | null;
  novos_adicionados: number | null;
  custo_usd: number | null;
  acumulado_mes_usd: number | null;
  observacoes: string | null;
}

async function q<T>(p: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data as T;
}

export function useOutreachResumo() {
  return useQuery({
    queryKey: ["outreach", "resumo"],
    refetchInterval: REFRESH,
    queryFn: () => q<OutreachResumo>(supabase.from("outreach_resumo").select("*").single()),
  });
}

export function useOutreachConfig() {
  return useQuery({
    queryKey: ["outreach", "config"],
    refetchInterval: REFRESH,
    queryFn: () => q<OutreachConfig>(supabase.from("outreach_config").select("*").eq("id", 1).single()),
  });
}

export function useOutreachLeads() {
  return useQuery({
    queryKey: ["outreach", "leads"],
    refetchInterval: REFRESH,
    queryFn: () =>
      q<OutreachLead[]>(supabase.from("outreach_leads").select("*").order("created_at", { ascending: false }).limit(2000)),
  });
}

/** Fichas da Gabi com follow-up agendado (para a aba Envios prever os follow-ups da abordagem v2). */
export function useFollowupsGabi() {
  return useQuery({
    queryKey: ["outreach", "followups-gabi"],
    refetchInterval: REFRESH,
    queryFn: () =>
      q<FichaGabi[]>(
        supabase
          .from("sdr_leads")
          .select("phone,status,ai_paused,followup_attempts,next_followup_at")
          .order("updated_at", { ascending: false })
          .limit(3000),
      ),
  });
}

export function useOutreachTemplates() {
  return useQuery({
    queryKey: ["outreach", "templates"],
    queryFn: () => q<OutreachTemplate[]>(supabase.from("outreach_templates").select("*").order("id")),
  });
}

export function useOutreachLog(placeId?: string) {
  return useQuery({
    queryKey: ["outreach", "log", placeId ?? "all"],
    refetchInterval: REFRESH,
    queryFn: () => {
      let query = supabase.from("outreach_log").select("*").order("created_at", { ascending: false }).limit(placeId ? 100 : 50);
      if (placeId) query = query.eq("place_id", placeId);
      return q<OutreachLogItem[]>(query);
    },
  });
}

/** Quanto já saiu hoje (para a Agenda descontar dos tetos do dia). */
export function useEnviosHoje() {
  return useQuery({
    queryKey: ["outreach", "envios-hoje"],
    refetchInterval: REFRESH,
    queryFn: async () => {
      const ymd = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
      const desde = new Date(`${ymd}T00:00:00-03:00`).toISOString();
      const conta = async (canal: string, eventos: string[]) => {
        const { count, error } = await supabase
          .from("outreach_log")
          .select("id", { count: "exact", head: true })
          .eq("channel", canal)
          .in("event", eventos)
          .gte("created_at", desde);
        if (error) throw new Error(error.message);
        return count ?? 0;
      };
      const { count: novos, error } = await supabase.from("outreach_leads").select("place_id", { count: "exact", head: true }).gte("wa_sent_at", desde);
      if (error) throw new Error(error.message);
      return { waNovos: novos ?? 0, waFollow: await conta("whatsapp", ["followup"]), email: await conta("email", ["sent", "sent_test"]) };
    },
  });
}

export function useOutreachColetas() {
  return useQuery({
    queryKey: ["outreach", "coletas"],
    refetchInterval: 60_000,
    queryFn: () =>
      q<OutreachColeta[]>(supabase.from("outreach_coletas").select("*").order("executada_em", { ascending: false }).limit(100)),
  });
}

export function useOutreachOrcamento() {
  return useQuery({
    queryKey: ["outreach", "orcamento"],
    refetchInterval: 60_000,
    queryFn: () => q<{ mes: string; gasto_usd: number; teto_usd: number }>(supabase.rpc("outreach_orcamento")),
  });
}

/** Status da instância do WhatsApp e envio de teste (proxy server-side na Edge Function outreach-admin). */
export function useInstanceStatus() {
  return useQuery({
    queryKey: ["outreach", "instance"],
    refetchInterval: 30_000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("outreach-admin", { body: { action: "status" } });
      if (error) throw error;
      return data as { connected: boolean; detail?: string };
    },
  });
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["outreach"] });
}

async function log(event: string, msg: string, placeId?: string) {
  await supabase.from("outreach_log").insert({ channel: "portal", event, detail: { msg }, place_id: placeId ?? null });
}

export function useUpdateConfig() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ patch, descricao }: { patch: Partial<OutreachConfig>; descricao: string }) => {
      await q(supabase.from("outreach_config").update(patch).eq("id", 1));
      await log("config", descricao);
    },
    onSuccess: invalidate,
  });
}

export function useUpdateLead() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ placeId, patch, descricao }: { placeId: string; patch: Partial<OutreachLead>; descricao?: string }) => {
      await q(supabase.from("outreach_leads").update(patch).eq("place_id", placeId));
      if (descricao) await log("config", descricao, placeId);
    },
    onSuccess: invalidate,
  });
}

export function useSaveTemplate() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (t: Partial<OutreachTemplate> & { channel: "whatsapp" | "email"; body: string }) => {
      if (t.id !== undefined) {
        const { id, ...rest } = t;
        await q(supabase.from("outreach_templates").update(rest).eq("id", id));
      } else {
        await q(supabase.from("outreach_templates").insert({ active: true, ...t }));
      }
    },
    onSuccess: invalidate,
  });
}

export function useDeleteTemplate() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (id: number | string) => {
      await q(supabase.from("outreach_templates").delete().eq("id", id));
    },
    onSuccess: invalidate,
  });
}

export function useImportLeads() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (leads: Record<string, unknown>[]) =>
      q<{ recebidos: number; novos: number; duplicados: number }>(
        supabase.rpc("outreach_import_leads", { p: { leads } }),
      ),
    onSuccess: invalidate,
  });
}

export function useSendTest() {
  return useMutation({
    mutationFn: async (input: { number: string; text: string }) => {
      const { data, error } = await supabase.functions.invoke("outreach-admin", { body: { action: "send_test", ...input } });
      if (error) throw error;
      return data as { ok: boolean; error?: string };
    },
  });
}

/** Endereço da IA SDR (gera as mensagens com IA). */
const SDR_URL = (import.meta.env.VITE_SDR_URL as string | undefined) ?? "https://demandia-sdr.vercel.app";

/** Gera (ou refaz) a mensagem personalizada dos leads. Sem ids: pega os próximos sem mensagem. */
export function useGerarMensagens() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (alvo?: string[] | { modo: "followups"; desde: string }) => {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error("faça login de novo no portal");
      const r = await fetch(`${SDR_URL}/api/prospeccao/gerar`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(Array.isArray(alvo) ? (alvo.length ? { place_ids: alvo } : {}) : alvo ?? {}),
      });
      const j = (await r.json().catch(() => ({}))) as { gerados?: number; restantes?: number; erros?: string[]; error?: string };
      if (!r.ok) throw new Error(j.error ?? `erro ${r.status}`);
      return { gerados: j.gerados ?? 0, restantes: j.restantes ?? 0, erros: j.erros ?? [] };
    },
    onSuccess: invalidate,
  });
}

export async function chamarSdr<T>(rota: string, body: unknown): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("faça login de novo no portal");
  const r = await fetch(`${SDR_URL}${rota}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(j.error ?? `erro ${r.status}`);
  return j;
}

/** Se o Gmail que envia os e-mails da prospecção está conectado. */
export function useGmailStatus() {
  return useQuery({
    queryKey: ["outreach", "gmail"],
    refetchInterval: 30_000,
    queryFn: () => chamarSdr<{ conectado: boolean; email: string | null }>("/api/prospeccao/gmail", { acao: "status" }),
  });
}

/** Abre a tela do Google para conectar o Gmail (sem precisar de senha de administrador). */
export async function conectarGmail() {
  // Abre a aba já no clique (senão o navegador bloqueia como pop-up) e depois manda para o Google
  const aba = window.open("about:blank", "_blank");
  try {
    const { url } = await chamarSdr<{ url: string }>("/api/prospeccao/gmail", { acao: "conectar" });
    if (aba) aba.location.href = url;
    else window.location.href = url;
  } catch (e) {
    aba?.close();
    throw e;
  }
}

/** Manda um e-mail da sequência para a própria caixa do Gmail conectado, para ver como chega. */
/** Pede à IA o Direct do Instagram ou a prévia de site de um lead. */
export function useGerarExtra() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ placeId, tipo }: { placeId: string; tipo: "direct" | "site" }) =>
      chamarSdr<{ ok: boolean; dm_instagram?: string; link?: string }>("/api/prospeccao/extras", { place_id: placeId, tipo }),
    onSuccess: invalidate,
  });
}

/** Marca o Direct do Instagram como enviado (ou desfaz) e registra na atividade. */
export function useMarcarDirect() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ lead, enviado }: { lead: OutreachLead; enviado: boolean }) => {
      await q(supabase.from("outreach_leads").update({ dm_instagram_enviado_em: enviado ? new Date().toISOString() : null }).eq("place_id", lead.place_id));
      if (enviado) await log("instagram_dm", `Direct do Instagram enviado: ${lead.empresa}`, lead.place_id);
    },
    onSuccess: invalidate,
  });
}

/** Mensagem avulsa para um lead (e-mail ou WhatsApp da Ana), depois de revisada no portal. */
export function useEnviarAvulso() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (b: { placeId: string; canal: "email" | "whatsapp"; para?: string[]; assunto?: string; texto: string; pdf?: File | null }) => {
      // PDF anexo (só WhatsApp): sobe para o bucket público "materiais" e a Ana manda pelo link
      let documento: { url: string; nome: string } | undefined;
      if (b.pdf && b.canal === "whatsapp") {
        const nome = b.pdf.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w.-]+/g, "-");
        const caminho = `prospeccao/${b.placeId}/${Date.now()}-${nome}`;
        const up = await supabase.storage.from("materiais").upload(caminho, b.pdf, { contentType: "application/pdf", upsert: false });
        if (up.error) throw new Error(`não consegui subir o PDF: ${up.error.message}`);
        documento = { url: supabase.storage.from("materiais").getPublicUrl(caminho).data.publicUrl, nome: b.pdf.name };
      }
      return chamarSdr<{ ok: boolean; enviados: number }>("/api/prospeccao/avulso", {
        place_id: b.placeId,
        canal: b.canal,
        para: b.para,
        assunto: b.assunto,
        texto: b.texto,
        ...(documento ? { documento } : {}),
      });
    },
    onSuccess: invalidate,
  });
}

/** Procura e-mail e Instagram no site das empresas que ainda não têm. */
export function useEnriquecerSites() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: () => chamarSdr<{ ok: boolean; verificados: number; emails: number; instagrams: number }>("/api/prospeccao/enriquecer", {}),
    onSuccess: invalidate,
  });
}

/** Prospecção automática: roda agora (coleta se faltar estoque, escreve as sequências). */
export function useRodarAuto() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: () => chamarSdr<Record<string, unknown>>("/api/prospeccao/auto", { forcar: true }),
    onSuccess: invalidate,
  });
}

/** Aprova de uma vez as sequências da lista (só as que estão em "Para revisar"). */
export function useAprovarEmBloco() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (placeIds: string[]) => {
      if (!placeIds.length) return;
      await q(
        supabase
          .from("outreach_leads")
          .update({ msg_status: "aprovada", msg_aprovada_em: new Date().toISOString() })
          .in("place_id", placeIds)
          .eq("msg_status", "rascunho"),
      );
      await log("config", `${placeIds.length} sequências aprovadas em bloco`);
    },
    onSuccess: invalidate,
  });
}

export interface AreaDiagnosticoLead {
  nota: number;
  aprovado: boolean;
  resumo: string;
  positivos: string[];
  criticos: string[];
  ganho: string;
}
export interface DiagnosticosLead {
  google: AreaDiagnosticoLead | null;
  site: (AreaDiagnosticoLead & { tem_site: boolean }) | null;
  instagram: AreaDiagnosticoLead | null;
  cliente_oculto: AreaDiagnosticoLead | null;
  geral: { nota: number; frase: string; solucao: string };
  gerado_em: string;
}

/** Link público do relatório do diagnóstico (Rita e Duda). */
export const linkRelatorio = (token: string) => `${SDR_URL}/relatorio/${token}`;

/** Link público da prévia de site. */
export const linkPrevia = (token: string) => `${SDR_URL}/previa/${token}`;

export async function enviarEmailTeste(placeId: string, n: number, editado?: { assunto?: string; texto: string }) {
  return chamarSdr<{ ok: boolean; para: string }>("/api/prospeccao/email-teste", { place_id: placeId, n, ...(editado ?? {}) });
}
