/**
 * Prospecção ativa · extras de cada lead:
 * - Direct do Instagram: texto pronto para o Kelvin copiar e colar (envio manual).
 * - Prévia de site grátis: uma página curta (3 seções) de como ficaria o site da empresa,
 *   usada como isca para quem não tem site próprio.
 */
import { randomBytes } from "node:crypto";
import { SDR_CONFIG } from "../config/sdr.ts";
import { callLLM } from "./llm.ts";
import { manuaisAtuais } from "./playbook.ts";

import { REGRAS_DE_ESTILO, humanizar } from "./estilo.ts";
import { type Diagnostico, type LeadPerfil, nomeCurto } from "./diagnostico-perfil.ts";
import { type CoresMarca, identidadeDoCliente } from "./site-marca.ts";

const comManual = (t: string, quem: string) => (manuaisAtuais(quem) ? `${t}\n\n${manuaisAtuais(quem)}` : t);

/** Sites que não são da empresa (diretórios, redes, link na bio): contam como "sem site próprio". */
const NAO_E_SITE = /(mechameaqui|guiamais|apontador|telelistas|solutudo|facebook\.com|instagram\.com|linktr\.ee|wa\.me|whatsapp\.com|negocio\.site|business\.site|google\.com|goo\.gl|ifood|doctoralia|booksy|kiwify|canva\.com|wixsite\.com\/?$)/i;

export function semSiteProprio(site: string | null | undefined): boolean {
  const s = (site ?? "").trim();
  return !s || NAO_E_SITE.test(s);
}

/** @handle a partir da URL ou do texto do Instagram. */
export function handleInstagram(ig: string | null | undefined): string | null {
  const s = (ig ?? "").trim();
  if (!s) return null;
  const m = s.match(/instagram\.com\/([A-Za-z0-9._]+)/i) ?? s.match(/^@?([A-Za-z0-9._]+)$/);
  return m ? m[1] : null;
}

// ---------------------------------------------------------------- Direct do Instagram

export function promptDirect(lead: LeadPerfil, d: Diagnostico): string {
  const C = SDR_CONFIG;
  const nome = (lead.decisor || "").trim().split(/\s+/)[0] || "";
  const empresa = nomeCurto(lead.empresa);
  return `Você é ${C.nomeAssistente}, da ${C.empresa.nome}. Escreva UMA mensagem de Direct do Instagram para a ${empresa} (${lead.nicho ?? "empresa local"}, ${lead.cidade ?? ""}). Quem vai enviar é a nossa equipe, copiando e colando, pelo Instagram da ${C.empresa.nome}.

Fatos verificados do perfil no Google (use só estes): ${JSON.stringify(d)}
${nome ? `Nome do decisor: ${nome} (só use se soar natural; no Instagram quem lê pode ser outra pessoa).` : ""}
${semSiteProprio(lead.site) ? "A empresa não tem site próprio: ofereça também uma prévia gratuita de como ficaria o site deles." : ""}

Como escrever:
- Direct é mais informal que e-mail: 2 parágrafos curtos, no máximo 380 caracteres no total.
- Abra com "Oi, tudo bem?" e "aqui é a Gabi, da DemandIA". Mostre que olhou o perfil: um fato concreto do diagnóstico.
- Reciprocidade: ofereça o diagnóstico gratuito do perfil no Google, feito pelo nosso especialista em presença digital.
- Termine com uma pergunta fácil de responder ("Posso te mandar por aqui?").
- Nunca cite o nome de ninguém da equipe. Sem links, sem preço, sem hashtag.

${REGRAS_DE_ESTILO}

Responda só com o texto da mensagem.`;
}

export async function gerarDirect(lead: LeadPerfil, d: Diagnostico): Promise<string> {
  const r = await callLLM({ system: comManual(promptDirect(lead, d), "bia"), messages: [{ role: "user", content: "Escreva o Direct." }], maxTokens: 1500, rotina: "direct_instagram" });
  return humanizar(r.message.content ?? "").replace(/\n{3,}/g, "\n\n").trim();
}

// ---------------------------------------------------------------- Prévia de site

export const PALETAS = {
  azul: { cor: "#1F5EFF", escura: "#0B1B4D", clara: "#EAF0FF" },
  verde: { cor: "#14946B", escura: "#0A3A2B", clara: "#E6F6EF" },
  roxo: { cor: "#6B3CE6", escura: "#22104F", clara: "#F0EAFF" },
  terracota: { cor: "#C8553D", escura: "#3D1A12", clara: "#FBEDE8" },
  grafite: { cor: "#B8892E", escura: "#16181D", clara: "#F5F1E8" },
  rosa: { cor: "#D6457A", escura: "#3F1024", clara: "#FCEAF1" },
} as const;
export type Paleta = keyof typeof PALETAS;

export interface SitePreview {
  token: string;
  empresa: string;
  nicho: string | null;
  cidade: string | null;
  endereco: string | null;
  nota: number | null;
  avaliacoes: number | null;
  titulo: string;
  subtitulo: string;
  cta: string;
  sobre: string;
  servicos: { titulo: string; texto: string }[];
  diferenciais: string[];
  paleta: Paleta;
  gerado_em: string;
  /** Versão 2 (12/11/2026): identidade do cliente e seções a mais. Tudo opcional para as prévias antigas. */
  versao?: number;
  /** "novo": a empresa não tem site; "melhoria": versão melhorada do site que ela já tem. */
  tipo?: "novo" | "melhoria";
  site_atual?: string | null;
  logo?: string | null;
  /** "escuro": logo branca, vai num selo com fundo escuro. */
  logo_fundo?: "claro" | "escuro";
  cores?: CoresMarca | null;
  fotos?: string[];
  whatsapp?: string | null;
  instagram?: string | null;
  etapas?: { titulo: string; texto: string }[];
  faq?: { pergunta: string; resposta: string }[];
  chamada_final?: string;
}

/** Dados extras que a Duda passa para o site: logo, fotos (posts do Instagram) e contatos. */
export interface ExtrasSite {
  /** Endereço do site atual: a prévia vira uma versão melhorada dele. */
  site_atual?: string | null;
  logo?: string | null;
  cores?: { primaria?: string | null; secundaria?: string | null; fundo?: "claro" | "escuro" | null } | null;
  fotos?: string[];
  whatsapp?: string | null;
  instagram?: string | null;
}

export function promptSite(lead: LeadPerfil & { endereco?: string | null }): string {
  const empresa = nomeCurto(lead.empresa);
  return `Você é redator de sites para pequenas empresas no Brasil. Escreva o conteúdo de uma PRÉVIA de site (página única) para a ${empresa}, ${lead.nicho ?? "empresa local"}${lead.cidade ? ` em ${lead.cidade}` : ""}.
O dono vai abrir e precisa sentir que o site é DELE: fale do jeito do segmento dele, com o nome da empresa, nada de texto que serviria para qualquer empresa.
Dados reais que podem aparecer: nome "${empresa}"${lead.cidade ? `, cidade ${lead.cidade}` : ""}${lead.nota ? `, nota ${String(lead.nota).replace(".", ",")} no Google` : ""}${lead.avaliacoes ? ` com ${lead.avaliacoes} avaliações` : ""}.

Regras:
- Não invente fatos sobre a empresa: nada de anos de experiência, número de clientes, prêmios, nomes de pessoas, depoimentos ou preços.
- Fale do que esse tipo de negócio costuma oferecer e do que o cliente da região quer (resultado, confiança, praticidade), com palavras simples e específicas do segmento.
- Título forte com no máximo 8 palavras (sem ser só o nome da empresa). Subtítulo com no máximo 22 palavras. Botão (cta) com 2 a 4 palavras.
- "sobre": 2 frases sobre como a empresa atende, sem inventar dados.
- 4 serviços típicos do segmento, cada um com título curto e 1 frase.
- 3 diferenciais curtos (até 6 palavras cada), sem números inventados.
- "etapas": 3 passos de como é ser atendido (ex.: chamar no WhatsApp, avaliação, tratamento), título curto e 1 frase.
- "faq": 3 perguntas que o cliente desse segmento sempre faz, com respostas curtas e honestas (sem preço e sem promessa).
- "chamada_final": 1 frase curta convidando para falar no WhatsApp.
- Escolha a paleta que combina com o segmento (só é usada se a empresa não tiver logo): azul, verde, roxo, terracota, grafite ou rosa.
- Sem travessão, sem emoji, sem palavras de marketing genérico (soluções, potencializar, jornada, excelência).

Responda SOMENTE com JSON:
{"titulo": "...", "subtitulo": "...", "cta": "...", "sobre": "...", "servicos": [{"titulo": "...", "texto": "..."}], "diferenciais": ["..."], "etapas": [{"titulo": "...", "texto": "..."}], "faq": [{"pergunta": "...", "resposta": "..."}], "chamada_final": "...", "paleta": "azul"}`;
}

export function montarSite(lead: LeadPerfil & { endereco?: string | null }, raw: string, token = novoToken()): SitePreview {
  let j: Record<string, unknown> = {};
  try {
    j = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
  } catch {
    throw new Error("a IA não devolveu o conteúdo do site em JSON");
  }
  const txt = (x: unknown, max = 240) => humanizar(String(x ?? "")).slice(0, max);
  const servicos = (Array.isArray(j.servicos) ? j.servicos : [])
    .slice(0, 4)
    .map((s: { titulo?: unknown; texto?: unknown }) => ({ titulo: txt(s?.titulo, 60), texto: txt(s?.texto, 200) }))
    .filter((s) => s.titulo);
  if (!txt(j.titulo) || servicos.length < 2) throw new Error("conteúdo do site incompleto");
  const paleta = (Object.keys(PALETAS) as Paleta[]).includes(j.paleta as Paleta) ? (j.paleta as Paleta) : "azul";
  return {
    token,
    empresa: nomeCurto(lead.empresa),
    nicho: lead.nicho,
    cidade: lead.cidade,
    endereco: lead.endereco ?? null,
    nota: lead.nota,
    avaliacoes: lead.avaliacoes,
    titulo: txt(j.titulo, 90),
    subtitulo: txt(j.subtitulo, 200),
    cta: txt(j.cta, 30) || "Fale com a gente",
    sobre: txt(j.sobre, 360),
    servicos,
    diferenciais: (Array.isArray(j.diferenciais) ? j.diferenciais : []).slice(0, 3).map((x) => txt(x, 60)).filter(Boolean),
    paleta,
    gerado_em: new Date().toISOString(),
    versao: 2,
    etapas: (Array.isArray(j.etapas) ? j.etapas : [])
      .slice(0, 3)
      .map((e: { titulo?: unknown; texto?: unknown }) => ({ titulo: txt(e?.titulo, 50), texto: txt(e?.texto, 180) }))
      .filter((e) => e.titulo),
    faq: (Array.isArray(j.faq) ? j.faq : [])
      .slice(0, 4)
      .map((f: { pergunta?: unknown; resposta?: unknown }) => ({ pergunta: txt(f?.pergunta, 120), resposta: txt(f?.resposta, 300) }))
      .filter((f) => f.pergunta && f.resposta),
    chamada_final: txt(j.chamada_final, 140),
  };
}

export function novoToken() {
  return randomBytes(6).toString("base64url");
}

export async function gerarSite(
  lead: LeadPerfil & { endereco?: string | null },
  tokenAtual?: string | null,
  ajuste?: string | null,
  extras: ExtrasSite = {},
): Promise<SitePreview> {
  const melhoria = !!extras.site_atual && !semSiteProprio(extras.site_atual);
  const contexto = melhoria
    ? `\n\nA empresa JÁ TEM site (${extras.site_atual}). Esta prévia é a versão melhorada dele: mais clara, mais moderna, com o WhatsApp em destaque e textos que convertem. Não copie o site atual; escreva melhor.`
    : "";
  const r = await callLLM({ system: comManual(promptSite(lead), "duda") + contexto + (ajuste ? `\n\nO Kelvin pediu este ajuste na versão anterior: ${ajuste}` : ""), messages: [{ role: "user", content: "Escreva o conteúdo." }], maxTokens: 4000, json: true, rotina: "previa_site" });
  const site = montarSite(lead, r.message.content ?? "", tokenAtual || novoToken());
  // Identidade do cliente: logo (guardada e conferida pela IA), cores tiradas dela e fotos do Instagram
  const id = await identidadeDoCliente(site.token, site.empresa, extras.logo, extras.fotos ?? [], extras.cores ?? null).catch(() => ({ logo: null, logo_fundo: "claro" as const, cores: null, fotos: [] as string[] }));
  return {
    ...site,
    tipo: melhoria ? "melhoria" : "novo",
    site_atual: melhoria ? extras.site_atual ?? null : null,
    logo: id.logo,
    logo_fundo: id.logo_fundo,
    cores: id.cores,
    fotos: id.fotos,
    whatsapp: (extras.whatsapp ?? "").replace(/\D/g, "") || null,
    instagram: handleInstagram(extras.instagram),
  };
}

/** Link público da prévia (fica no app da IA SDR). */
export function linkPrevia(token: string, base = process.env.APP_URL || "https://demandia-sdr.vercel.app") {
  return `${base.replace(/\/$/, "")}/previa/${token}`;
}
