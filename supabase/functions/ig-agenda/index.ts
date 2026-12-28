// Agendador de posts do Instagram (@demand_ia) pelo portal.
// Publica pela API oficial da Meta (Instagram Graph API · Content Publishing), com o mesmo
// token de sistema e a mesma conta do robô de Direct (bright-respondig-boter).
//
// Tabela: public.ig_agendamentos (migração 0057). Fluxo de cada post:
//   agendado --(chegou a hora)--> processando (contêiner criado na Meta)
//   processando --(Meta terminou)--> publicado (com link)  |  erro (com o motivo)
// O relógio (pg_cron) chama ?job=tick a cada 5 minutos com o x-cron-secret do robô.
// Portal (gestor logado): ?api=diag (confere permissão) e ?api=agora&id=... (publica já).
import { createClient } from "jsr:@supabase/supabase-js@2";

const env = (k: string, padrao = "") => Deno.env.get(k) || padrao;
const IG_PADRAO = "17841468293151891"; // @demand_ia
const BASE = `https://graph.facebook.com/${env("GRAPH_VERSION", "v25.0")}`;
const LIMITE_PROCESSANDO_MIN = 40;

function chaveServico() {
  const antiga = env("SUPABASE_SERVICE_ROLE_KEY");
  if (antiga) return antiga;
  try {
    const novas = JSON.parse(env("SUPABASE_SECRET_KEYS", "{}"));
    return novas.default ?? Object.values(novas)[0] ?? "";
  } catch {
    return "";
  }
}
const sb = createClient(env("SUPABASE_URL"), chaveServico(), { auth: { persistSession: false } });

async function config(chave: string): Promise<string | null> {
  const { data } = await sb.from("ig_config").select("valor").eq("chave", chave).maybeSingle();
  return (data?.valor as string) ?? null;
}

async function igId() {
  return (await config("ig_account_id")) ?? env("IG_ACCOUNT_ID", IG_PADRAO);
}

class ErroMeta extends Error {
  constructor(public status: number, public corpo: unknown) {
    super(`Meta ${status}: ${JSON.stringify(corpo)}`);
  }
}

async function meta(metodo: "GET" | "POST", caminho: string, params: Record<string, string> = {}, qual: "sistema" | "pagina" = "sistema") {
  const token = qual === "pagina" ? await config("page_token") : env("META_SYSTEM_TOKEN");
  if (!token) throw new Error(qual === "pagina" ? "sem token da Página" : "sem META_SYSTEM_TOKEN");
  const url = new URL(BASE + caminho);
  let body: string | undefined;
  if (metodo === "GET") for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  else body = new URLSearchParams(params).toString();
  const r = await fetch(url, {
    method: metodo,
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
    body,
  });
  const txt = await r.text();
  let json: any;
  try { json = JSON.parse(txt); } catch { json = txt; }
  if (!r.ok) throw new ErroMeta(r.status, json);
  return json;
}

const ehVideo = (u: string) => /\.(mp4|mov)(\?|$)/i.test(u);

interface Agendamento {
  id: string;
  tipo: "IMAGE" | "CAROUSEL" | "REELS";
  midias: string[];
  capa_url: string | null;
  legenda: string;
  publicar_em: string;
  status: string;
  container_id: string | null;
  tentativas: number;
  processando_desde: string | null;
}

async function atualizar(id: string, campos: Record<string, unknown>) {
  const { error } = await sb.from("ig_agendamentos").update(campos).eq("id", id);
  if (error) throw new Error(`ig_agendamentos: ${error.message}`);
}

/** Cria os contêineres na Meta e devolve o id do contêiner principal. */
async function criarContainer(a: Agendamento): Promise<string> {
  const conta = await igId();
  if (!a.midias?.length) throw new Error("post sem mídia");
  if (a.tipo === "REELS") {
    const p: Record<string, string> = { media_type: "REELS", video_url: a.midias[0], caption: a.legenda, share_to_feed: "true" };
    if (a.capa_url) p.cover_url = a.capa_url;
    return (await meta("POST", `/${conta}/media`, p)).id;
  }
  if (a.tipo === "IMAGE" || a.midias.length === 1) {
    return (await meta("POST", `/${conta}/media`, { image_url: a.midias[0], caption: a.legenda })).id;
  }
  if (a.midias.length > 10) throw new Error("carrossel aceita no máximo 10 mídias");
  const filhos: string[] = [];
  for (const u of a.midias) {
    const p: Record<string, string> = ehVideo(u)
      ? { media_type: "VIDEO", video_url: u, is_carousel_item: "true" }
      : { image_url: u, is_carousel_item: "true" };
    filhos.push((await meta("POST", `/${conta}/media`, p)).id);
  }
  // vídeos dentro do carrossel precisam terminar de processar antes do contêiner pai
  for (const f of filhos) {
    for (let i = 0; i < 20; i++) {
      const s = await meta("GET", `/${f}`, { fields: "status_code" });
      if (s.status_code === "FINISHED") break;
      if (s.status_code === "ERROR") throw new Error(`mídia do carrossel recusada pela Meta (${f})`);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  return (await meta("POST", `/${conta}/media`, { media_type: "CAROUSEL", children: filhos.join(","), caption: a.legenda })).id;
}

async function tentarPublicar(a: Agendamento) {
  const conta = await igId();
  const s = await meta("GET", `/${a.container_id}`, { fields: "status_code,status" });
  if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new Error(`a Meta recusou a mídia: ${s.status ?? s.status_code}`);
  if (s.status_code !== "FINISHED") return false; // ainda processando: tenta no próximo tick
  const pub = await meta("POST", `/${conta}/media_publish`, { creation_id: a.container_id! });
  let permalink: string | null = null;
  try { permalink = (await meta("GET", `/${pub.id}`, { fields: "permalink" })).permalink ?? null; } catch { /* sem link, segue */ }
  await atualizar(a.id, { status: "publicado", ig_media_id: pub.id, permalink, publicado_em: new Date().toISOString(), erro: null });
  return true;
}

async function processar(a: Agendamento) {
  try {
    if (a.status === "agendado") {
      // trava a linha: só um tick pega o mesmo post
      const { data } = await sb.from("ig_agendamentos")
        .update({ status: "processando", processando_desde: new Date().toISOString(), tentativas: a.tentativas + 1 })
        .eq("id", a.id).eq("status", "agendado").select("id");
      if (!data?.length) return { id: a.id, r: "outro tick pegou" };
      a.container_id = await criarContainer(a);
      await atualizar(a.id, { container_id: a.container_id });
      await new Promise((r) => setTimeout(r, 4000));
    }
    if (await tentarPublicar(a)) return { id: a.id, r: "publicado" };
    const desde = a.processando_desde ? Date.parse(a.processando_desde) : Date.now();
    if (Date.now() - desde > LIMITE_PROCESSANDO_MIN * 60_000) throw new Error("a Meta não terminou de processar a mídia em 40 min");
    return { id: a.id, r: "processando" };
  } catch (e) {
    const msg = e instanceof ErroMeta ? JSON.stringify((e.corpo as any)?.error?.message ?? e.corpo) : String(e);
    await atualizar(a.id, { status: "erro", erro: msg.slice(0, 900) }).catch(() => {});
    return { id: a.id, r: "erro", msg };
  }
}

async function tick(somenteId?: string) {
  // Modo Muse: quem publica é o agente Muse (lendo ?api=muse); a API da Meta fica parada.
  if (!somenteId && (await config("publicador")) === "muse") return { processados: [], modo: "muse" };
  let q = sb.from("ig_agendamentos").select("*");
  if (somenteId) q = q.eq("id", somenteId).in("status", ["agendado", "processando", "erro"]);
  else q = q.or(`and(status.eq.agendado,publicar_em.lte.${new Date().toISOString()}),status.eq.processando`);
  const { data, error } = await q.order("publicar_em").limit(5);
  if (error) throw new Error(error.message);
  const saida = [];
  for (const a of (data ?? []) as Agendamento[]) {
    if (somenteId && a.status === "erro") { a.status = "agendado"; await atualizar(a.id, { status: "agendado", container_id: null }); }
    saida.push(await processar(a));
  }
  return { processados: saida };
}

async function diag() {
  const conta = await igId();
  const r: Record<string, unknown> = { conta };
  try { r.limite = await meta("GET", `/${conta}/content_publishing_limit`, { fields: "config,quota_usage" }); } catch (e) { r.limite_erro = String(e); }
  try {
    const p = await meta("GET", "/me/permissions");
    r.permissoes = (p.data ?? []).filter((x: any) => x.status === "granted").map((x: any) => x.permission);
  } catch (e) { r.permissoes_erro = String(e); }
  r.pode_publicar = Array.isArray(r.permissoes) ? (r.permissoes as string[]).includes("instagram_content_publish") : null;
  return r;
}

// ===== Muse =====
// Página em texto para o agente Muse (da Meta) ler os posts do dia e publicar pelo Instagram conectado nele.
// Protegida pela chave ig_config.muse_chave na URL. Depois de publicar, o Muse abre o link "marcar publicado".
const brasilia = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const PUBLICA = `${env("SUPABASE_URL")}/functions/v1/ig-agenda`;
async function muse(url: URL, rota: string) {
  const chave = await config("muse_chave");
  const txt = (corpo: string, status = 200) => new Response(corpo, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  if (!chave || url.searchParams.get("k") !== chave) return txt("Link inválido.", 401);
  if (rota === "muse_ok") {
    const id = url.searchParams.get("id") ?? "";
    const link = url.searchParams.get("link");
    const { data, error } = await sb.from("ig_agendamentos").update({ status: "publicado", publicado_em: new Date().toISOString(), permalink: link && /^https:\/\/(www\.)?instagram\.com\//.test(link) ? link : null, erro: null }).eq("id", id).in("status", ["agendado", "erro", "processando"]).select("id");
    return txt(error ? `Erro: ${error.message}` : data?.length ? "OK: post marcado como publicado." : "Nada mudou: esse post já estava marcado ou não existe.");
  }
  const agora = Date.now();
  const ate = new Date(agora + 36 * 3600_000).toISOString();
  const { data } = await sb.from("ig_agendamentos").select("*").in("status", ["agendado", "erro"]).lte("publicar_em", ate).order("publicar_em");
  const itens = (data ?? []) as (Agendamento & { titulo: string })[];
  const base = `${PUBLICA}?k=${encodeURIComponent(chave)}`;
  let t = `AGENDA DO INSTAGRAM @demand_ia\nAgora (Brasília): ${brasilia(new Date(agora).toISOString())}\n\n`
    + `INSTRUÇÕES: publique no Instagram @demand_ia cada post abaixo marcado "PUBLICAR AGORA", com as imagens na ordem e a legenda exatamente como está (carrossel = todas as imagens num único post). Depois de publicar, abra o link "Marcar como publicado" daquele post. Não publique os marcados "ainda não".\n`;
  if (!itens.length) t += "\nNenhum post para publicar nas próximas 36 horas.\n";
  for (const a of itens) {
    const chegou = Date.parse(a.publicar_em) <= agora;
    t += `\n==============================\n${a.titulo || "Post"}\nHorário: ${brasilia(a.publicar_em)} -> ${chegou ? "PUBLICAR AGORA" : "ainda não"}\nTipo: ${a.tipo === "CAROUSEL" ? `carrossel com ${a.midias.length} imagens` : a.tipo === "REELS" ? "Reels (vídeo)" : "imagem"}\n`
      + `Mídias, nesta ordem:\n${a.midias.map((m, i) => `${i + 1}. ${m}`).join("\n")}\n`
      + (a.capa_url ? `Capa do Reels: ${a.capa_url}\n` : "")
      + `\nLEGENDA (copiar inteira):\n---\n${a.legenda}\n---\n`
      + `Marcar como publicado: ${base}&api=muse_ok&id=${a.id}\n`;
  }
  return txt(t);
}

const ORIGENS = ["https://portal.demandhub.com.br"];
function cors(req: Request) {
  const o = req.headers.get("origin") ?? "";
  return {
    "access-control-allow-origin": ORIGENS.includes(o) ? o : ORIGENS[0],
    "access-control-allow-headers": "authorization, content-type",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "vary": "origin",
  };
}

async function gestor(req: Request) {
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const { data, error } = await sb.auth.getUser(jwt);
  if (error || !data.user) return null;
  const { data: perfil } = await sb.from("perfis").select("papel, ativo").eq("id", data.user.id).maybeSingle();
  if (!perfil || perfil.ativo === false || perfil.papel === "colaborador") return null;
  return data.user.id;
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const h = { ...cors(req), "content-type": "application/json; charset=utf-8" };
  const resp = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: h });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  try {
    const job = url.searchParams.get("job");
    if (job) {
      const enviado = req.headers.get("x-cron-secret") ?? "";
      const validos = [env("CRON_SECRET"), (await config("cron_secret")) ?? ""].filter((v) => v.length >= 16);
      if (!enviado || !validos.includes(enviado)) return resp({ erro: "não autorizado" }, 401);
      if (job === "tick") return resp(await tick());
      return resp({ erro: "job desconhecido" }, 400);
    }
    const rota = url.searchParams.get("api");
    if (rota === "muse" || rota === "muse_ok") return await muse(url, rota);
    if (!(await gestor(req))) return resp({ erro: "sem permissão" }, 401);
    if (rota === "diag") return resp(await diag());
    if (rota === "agora") {
      const id = url.searchParams.get("id");
      if (!id) return resp({ erro: "falta id" }, 400);
      return resp(await tick(id));
    }
    return resp({ erro: "rota desconhecida" }, 400);
  } catch (e) {
    return resp({ erro: String(e) }, 500);
  }
});
