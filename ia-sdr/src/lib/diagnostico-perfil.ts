/**
 * Mini-diagnóstico do perfil no Google de um lead da prospecção.
 * Tudo aqui é calculado a partir de dados reais (coleta do Google Maps). Nada é inventado:
 * se um sinal não veio na coleta, ele simplesmente não entra no diagnóstico.
 */
import { SDR_CONFIG } from "../config/sdr.ts";
import { REGRAS_DE_ESTILO, humanizar, problemasDeEstilo } from "./estilo.ts";
import { ANGULOS, GUIA_COPY, promptRevisao } from "./copy.ts";

export interface LeadPerfil {
  place_id: string;
  empresa: string;
  nicho: string | null;
  cidade: string | null;
  decisor: string | null;
  avaliacoes: number | null;
  nota: number | null;
  site: string | null;
  instagram: string | null;
  fotos: number | null;
  tem_descricao: boolean | null;
  tem_horario: boolean | null;
  responde_avaliacoes: number | null;
  termo_busca: string | null;
  posicao_busca: number | null;
  total_busca: number | null;
}

export interface Concorrente {
  place_id: string;
  empresa: string;
  avaliacoes: number | null;
  nota: number | null;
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

const NICHO_PLURAL: Record<string, string> = {
  "Clínica médica": "clínicas médicas",
  "Advocacia": "escritórios de advocacia",
  "Odontologia": "clínicas odontológicas",
  "Imobiliária": "imobiliárias",
  "Pet shop / Veterinária": "pet shops e clínicas veterinárias",
  "Endocrinologia": "consultórios de endocrinologia",
  "Estética": "clínicas de estética",
  "Odontologia estética": "clínicas odontológicas",
  "Climatização": "empresas de ar-condicionado",
  "Buffet e eventos": "buffets e espaços de festa",
  "Salão de beleza": "salões e barbearias",
  "Hotel para pets": "hotéis e creches para pets",
  "Escola e cursos": "escolas e cursos",
  "Academia": "academias",
  "Casa de verão": "empresas de serviços para casa",
  "Eventos": "empresas de eventos",
  "Pousadas e viagem": "pousadas e hotéis",
};

export function nichoPlural(nicho: string | null): string {
  return (nicho && NICHO_PLURAL[nicho]) || "empresas do segmento";
}

/** Nome da ficha recheado de palavras-chave (ex.: "Clínica X | Dentista | Implante | Bairro - SP"). */
export function nomeComPalavrasChave(nome: string): boolean {
  const separadores = (nome.match(/\s[|•–-]\s|\s\|\s?|\|/g) || []).length;
  return separadores >= 2;
}

function mediana(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const fmt = (n: number) => n.toLocaleString("pt-BR");

export function diagnosticar(lead: LeadPerfil, concorrentes: Concorrente[]): Diagnostico {
  const fortes: string[] = [];
  const oport: string[] = [];

  // Posição frente aos concorrentes: a posição real na busca do Google vale mais;
  // sem ela, usamos a posição em avaliações entre os concorrentes que mapeamos.
  let posicao: Diagnostico["posicao"] = null;
  if (lead.posicao_busca && lead.termo_busca) {
    posicao = { tipo: "busca", posicao: lead.posicao_busca, total: lead.total_busca, termo: lead.termo_busca };
    if (lead.posicao_busca <= 3) fortes.push(`aparece em ${lead.posicao_busca}º no Google Maps para "${lead.termo_busca}"`);
    else oport.push(`está em ${lead.posicao_busca}º no Google Maps para "${lead.termo_busca}", fora do top 3 (onde fica a maior parte dos cliques)`);
  } else {
    const grupo = [...concorrentes.filter((c) => c.place_id !== lead.place_id), { place_id: lead.place_id, empresa: lead.empresa, avaliacoes: lead.avaliacoes, nota: lead.nota }]
      .filter((c) => c.avaliacoes !== null)
      .sort((a, b) => (b.avaliacoes ?? 0) - (a.avaliacoes ?? 0));
    const idx = grupo.findIndex((c) => c.place_id === lead.place_id);
    if (idx >= 0 && grupo.length >= 3 && lead.nicho && lead.cidade) {
      const lider = idx === 0 ? null : { empresa: grupo[0].empresa, avaliacoes: grupo[0].avaliacoes ?? 0 };
      posicao = { tipo: "avaliacoes", posicao: idx + 1, total: grupo.length, nicho: lead.nicho, cidade: lead.cidade, lider };
      if (idx === 0) fortes.push(`é a que mais tem avaliações entre as ${grupo.length} ${nichoPlural(lead.nicho)} que mapeamos em ${lead.cidade}`);
      else if (idx <= 2) fortes.push(`está em ${idx + 1}º em avaliações entre as ${grupo.length} ${nichoPlural(lead.nicho)} que mapeamos em ${lead.cidade}`);
      else oport.push(`está em ${idx + 1}º em avaliações entre as ${grupo.length} ${nichoPlural(lead.nicho)} que mapeamos em ${lead.cidade}`);
    }
  }

  // Avaliações e nota
  const meds = mediana(concorrentes.map((c) => c.avaliacoes ?? 0).filter((n) => n > 0));
  if (lead.avaliacoes !== null) {
    if (lead.avaliacoes >= 500) fortes.push(`tem ${fmt(lead.avaliacoes)} avaliações no Google`);
    else if (meds && lead.avaliacoes < meds * 0.6) oport.push(`tem ${fmt(lead.avaliacoes)} avaliações, bem abaixo da média dos concorrentes (${fmt(Math.round(meds))})`);
  }
  if (lead.nota !== null) {
    if (lead.nota >= 4.8) fortes.push(`nota ${String(lead.nota).replace(".", ",")} no Google`);
    else if (lead.nota < 4.5) oport.push(`nota ${String(lead.nota).replace(".", ",")}, que pesa na escolha de quem compara no Google`);
  }

  // Estrutura da ficha
  if (!lead.site) oport.push("o perfil não tem site ligado, o que costuma tirar posição e deixar o cliente sem para onde ir");
  if (lead.fotos !== null && lead.fotos < 20) oport.push(`só ${lead.fotos} fotos na ficha, quando os primeiros colocados costumam ter dezenas`);
  if (lead.tem_descricao === false) oport.push("a ficha está sem descrição");
  if (lead.tem_horario === false) oport.push("a ficha está sem horário de funcionamento");
  if (lead.responde_avaliacoes !== null && lead.responde_avaliacoes < 50) oport.push(`responde só ${Math.round(lead.responde_avaliacoes)}% das avaliações, e o Google valoriza quem responde`);
  if (nomeComPalavrasChave(lead.empresa)) oport.push("o nome da ficha está com várias palavras-chave, prática que o Google pode punir ou suspender");
  if (!lead.instagram) oport.push("não encontramos Instagram ligado ao perfil");

  return {
    posicao,
    pontos_fortes: fortes,
    oportunidades: oport,
    dados: { avaliacoes: lead.avaliacoes, nota: lead.nota, site: !!lead.site, instagram: !!lead.instagram, fotos: lead.fotos },
  };
}

/** Os 6 toques da cadência (D0 = dia da primeira mensagem no WhatsApp). */
export interface PassoCadencia {
  dia: number;
  periodo: "manha" | "tarde";
  canal: "whatsapp" | "email";
  objetivo: string;
}

export const CADENCIA: PassoCadencia[] = [
  {
    dia: 0, periodo: "manha", canal: "whatsapp",
    objetivo:
      "Primeira abordagem no WhatsApp, como uma pessoa simpática e carismática escreveria. A saudação (\"Oi, {nome}, boa tarde! 🙂\") já vai sozinha antes e a Gabi espera uns segundos, então NÃO repita \"oi\" nem \"boa tarde\". Exatamente 3 balões separados por uma linha em branco. Balão 1 (curto, uma ou duas frases): \"Tudo bem? Aqui é a Gabi, da DemandIA 😊\" e o motivo do contato de forma bem enxuta (ex.: \"A gente ajuda empresas de {cidade} a atrair mais clientes pelo Google, e fiz uma análise rápida da presença digital de vocês.\"). Balão 2 (uma ou duas frases, objetivo): o que a pré-análise mostrou, com números do Google Meu Negócio (posição frente aos concorrentes, avaliações) e, se couber, site ou Instagram: 1 ponto forte e 1 oportunidade. Balão 3: SÓ a pergunta, curta e fácil de responder. Quem lê costuma ser a recepção, então dê os dois caminhos numa pergunta só (ex.: \"Consegue me passar pra quem cuida do marketing aí, ou prefere que eu mande a análise por aqui mesmo?\"). Sem quebras de linha dentro de um balão. Máximo de 480 caracteres no total.",
  },
  {
    dia: 0, periodo: "tarde", canal: "email",
    objetivo:
      "Primeiro e-mail, no mesmo dia do WhatsApp. Bem enxuto e direto ao ponto: 1 frase de apresentação (\"Sou a Gabi, da DemandIA. Te chamei no WhatsApp hoje cedo.\"), depois o achado mais forte do diagnóstico com o número exato e o que ele causa na prática (clientes escolhendo o concorrente no Google), depois a oferta: diagnóstico gratuito de 30 minutos com um dos nossos especialistas, sem compromisso. Termine com UMA chamada para ação clara e fácil, por exemplo: \"Quer que eu reserve um horário? É só responder este e-mail com um sim ou me chamar no WhatsApp {whatsapp}.\" Entre 50 e 100 palavras, parágrafos de no máximo 2 linhas. ASSUNTO: chama atenção pela curiosidade e pela especificidade, com 3 a 7 palavras, com o nome curto da empresa ou um número real do diagnóstico (ex.: \"{empresa} x concorrentes no Google\", \"O que separa a {empresa} do 1º lugar\"). Sem cara de propaganda, sem ponto de exclamação, sem as palavras grátis, promoção ou oferta no assunto. Não assine: a assinatura entra sozinha.",
  },
  {
    dia: 2, periodo: "manha", canal: "whatsapp",
    objetivo:
      "Follow-up no WhatsApp, com jogo de cintura. A saudação (\"Oi, boa tarde! 🙂\") já vai sozinha antes, então NÃO repita oi nem bom dia. Exatamente 3 balões. Balão 1: \"Tudo bem? Aqui é a Gabi de novo, da DemandIA 😊\" e uma frase leve que retoma o contato, sem cobrar (ex.: \"Te chamei esses dias sobre o perfil de vocês no Google e fiquei pensando numa coisa.\"). Balão 2: um fato do diagnóstico diferente do toque 1, ou o efeito prático dele para quem procura {nicho_plural} em {cidade}, em uma ou duas frases. Balão 3: SÓ uma pergunta simples. Até 340 caracteres no total. Não diga \"só para lembrar\" nem \"não tive retorno\".",
  },
  {
    dia: 4, periodo: "manha", canal: "email",
    objetivo:
      "Segundo e-mail, com outro ângulo. Traga UM ponto concreto do diagnóstico diferente do primeiro e-mail, dito com todas as letras, e explique em 2 frases o custo de deixar como está para quem procura {nicho_plural} em {cidade} no Google. Depois uma mini prévia do que o diagnóstico mostra (o que olhamos e o que a empresa leva de presente: um plano simples do que ajustar primeiro). Se citar o WhatsApp, diga \"te chamei no WhatsApp esses dias\" (nunca \"hoje cedo\": já se passaram 4 dias). Feche com UMA chamada para ação clara: responder este e-mail ou chamar no WhatsApp {whatsapp}. ASSUNTO diferente do primeiro, 3 a 7 palavras, curioso e específico. Entre 60 e 110 palavras. Não assine.",
  },
  {
    dia: 7, periodo: "manha", canal: "whatsapp",
    objetivo:
      "Follow-up no WhatsApp com UMA dica de presente. A saudação já vai sozinha antes, então NÃO repita oi nem bom dia. Exatamente 3 balões. Balão 1: \"Tudo bem? Aqui é a Gabi, da DemandIA\" e que está passando para deixar uma dica rápida para o perfil de vocês no Google, de presente (ex.: \"Tudo bem? Aqui é a Gabi, da DemandIA. Olhando o perfil de vocês de novo, separei uma dica rápida que dá pra aplicar hoje 😊\"). Balão 2: a dica prática, específica e gratuita, ligada a uma oportunidade do diagnóstico (ex.: pedir avaliação ao fim do atendimento com o link direto, responder as avaliações recentes, subir fotos novas, completar a descrição). Nada genérico como \"mantenha o perfil atualizado\". Balão 3: SÓ a pergunta oferecendo o diagnóstico completo. Até 440 caracteres.",
  },
  {
    dia: 10, periodo: "manha", canal: "whatsapp",
    objetivo:
      "Despedida educada no WhatsApp. A saudação já vai sozinha antes, então NÃO repita oi nem bom dia. Exatamente 3 balões curtos. Balão 1: \"Tudo bem? É a Gabi, da DemandIA, de novo\" e uma frase gentil que entende a correria (ex.: \"Imagino que a rotina aí esteja corrida.\"). Balão 2: diga que não vai mais insistir e deixe a porta aberta para o diagnóstico quando fizer sentido. Balão 3: SÓ a pergunta se pode procurar mais para frente. Até 300 caracteres. Sem drama e sem culpa.",
  },
];

export interface Toque extends PassoCadencia {
  n: number;
  assunto?: string;
  texto: string;
}

/** Nome da ficha sem as palavras-chave ("Clínica X | Dentista | Implante" → "Clínica X"). */
export function nomeCurto(nome: string): string {
  return (nome || "").split(/\s+[|\-–•]\s+|\s*\|\s*/)[0].trim() || nome;
}

/** Instruções para a IA escrever a sequência inteira (os 6 toques) de um lead. */
export function promptSequencia(lead: LeadPerfil & { tentativa?: number | null; publico?: string | null }, d: Diagnostico): string {
  const C = SDR_CONFIG;
  const nome = (lead.decisor || "").trim().split(/\s+/)[0] || "";
  const empresa = nomeCurto(lead.empresa);
  const troca = (t: string) =>
    t.replace(/\{nome\}/g, nome || "").replace(/\{empresa\}/g, empresa).replace(/\{nicho_plural\}/g, nichoPlural(lead.nicho)).replace(/\{cidade\}/g, lead.cidade ?? "sua cidade").replace(/\{whatsapp\}/g, C.whatsapp.exibicao);
  const semSite = !lead.site || /(mechameaqui|guiamais|apontador|telelistas|solutudo|facebook\.com|instagram\.com|linktr\.ee|wa\.me|negocio\.site|business\.site)/i.test(lead.site);
  const passos = CADENCIA.map(
    (p, i) => `${i + 1}. Dia ${p.dia}, ${p.periodo === "manha" ? "manhã" : "tarde"}, ${p.canal === "email" ? "E-MAIL" : "WHATSAPP"}. Ângulo: ${ANGULOS[i]} Forma: ${troca(p.objetivo)}`,
  ).join("\n");
  return `Você é ${C.nomeAssistente}, da ${C.empresa.nome}, e vai escrever a sequência de prospecção ativa para uma empresa que encontramos no Google Maps. São ${CADENCIA.length} toques; cada toque só sai se a pessoa ainda não respondeu, então cada um precisa fazer sentido sozinho e não repetir o anterior.

## Quem somos
${C.empresa.nome}: ajudamos empresas da região de Campinas e Indaiatuba com marketing, vendas, automação e IA. Quem faz os diagnósticos é ${C.empresa.especialista}. Nunca cite o nome de ninguém da equipe. Um dos nossos focos é fazer empresas locais aparecerem melhor no Google e transformarem isso em clientes.

## Empresa
Nome: ${empresa}${empresa !== lead.empresa ? ` (nome completo da ficha: ${lead.empresa})` : ""}
Segmento: ${lead.nicho ?? "não informado"} | Cidade: ${lead.cidade ?? "não informada"}
Decisor: ${nome || "não sabemos o nome"}${lead.publico ? `\nPúblico-alvo desta campanha (use para escolher exemplos e dores; não cite o termo): ${lead.publico}` : ""}
${(lead.tentativa ?? 1) > 1 ? `\nATENÇÃO: já falamos com essa empresa há uns meses e ela não respondeu. Esta é uma nova tentativa: não finja que é o primeiro contato, mencione de leve que falamos antes.\n` : ""}
## Diagnóstico do perfil no Google (fatos verificados; use SÓ estes)
${JSON.stringify(d, null, 2)}
Sobre a posição: se "tipo" for "avaliacoes", é a posição em número de avaliações entre as empresas do segmento que mapeamos na cidade. Diga isso com clareza (ex.: "10º em avaliações entre 13 escritórios de Campinas"). Nunca diga que é a posição na busca do Google. Se "tipo" for "busca", aí sim é a posição real no Google Maps para o termo.

## Sequência
${passos}

${GUIA_COPY}

${REGRAS_DE_ESTILO}
- Chame a empresa de "${empresa}" na primeira menção de cada mensagem; depois use "vocês". Não cite o nome de concorrentes. Sem links e sem preço.
- Nunca seja vago ou misterioso ("tem um ponto que...", "um detalhe que muita gente esquece"): diga o fato.
- Não trate como ponto forte algo que está em "oportunidades" (ex.: se o número de avaliações está abaixo da média, não diga "já tem X avaliações" como elogio).
- Os toques precisam ser diferentes entre si: não repita a mesma frase, o mesmo fato com as mesmas palavras ou a mesma abertura.
- No WhatsApp, quando quiser mais de um balão, separe por uma linha em branco.
- Em TODO toque de WhatsApp a saudação ("Oi, boa tarde! 🙂") vai sozinha antes, então nenhum deles começa com oi, olá, bom dia ou boa tarde: o balão 1 começa com "Tudo bem?" e a Gabi se apresenta ("Aqui é a Gabi, da DemandIA", ou "a Gabi de novo" nos seguintes), com o motivo do contato. Nunca vá direto ao assunto sem esse contexto.
- Não use o nome de pessoa nos textos de WhatsApp: a saudação já cuida disso, e muitas vezes quem lê é a recepção.
- No WhatsApp, a pergunta (chamada para ação) vai SEMPRE sozinha no último balão, curta.
- E-mails: assunto que dá vontade de abrir (curioso e específico, nunca genérico como "Perfil da empresa no Google"), corpo enxuto e SEMPRE uma chamada para ação clara no fim (responder o e-mail ou chamar no WhatsApp ${C.whatsapp.exibicao}).${semSite ? `
- A empresa NÃO tem site próprio. No toque 5, depois da dica, ofereça montar de graça uma prévia de como ficaria o site de vocês, sem compromisso (é a isca de reciprocidade). Não prometa prazo nem mande link.` : ""}

## Formato da resposta
Responda SOMENTE com um JSON assim, com os ${CADENCIA.length} toques na ordem:
{"toques": [{"texto": "..."}, {"assunto": "...", "texto": "..."}, {"texto": "..."}, {"assunto": "...", "texto": "..."}, {"texto": "..."}, {"texto": "..."}]}`;
}

/** Prompt da segunda etapa (revisor de copy), com o contexto do lead. */
export function promptRevisaoSequencia(lead: LeadPerfil & { tentativa?: number | null }, d: Diagnostico, seq: Toque[]): string {
  const nome = (lead.decisor || "").trim().split(/\s+/)[0] || "";
  const contexto = `Empresa: ${nomeCurto(lead.empresa)} | Segmento: ${lead.nicho ?? "não informado"} | Cidade: ${lead.cidade ?? "não informada"} | Decisor: ${nome || "não sabemos o nome"}${(lead.tentativa ?? 1) > 1 ? " | Segunda tentativa: já falamos antes e não houve resposta" : ""}
Diagnóstico: ${JSON.stringify(d)}`;
  const json = JSON.stringify({ toques: seq.map((t) => (t.canal === "email" ? { assunto: t.assunto, texto: t.texto } : { texto: t.texto })) }, null, 2);
  return promptRevisao(contexto, json);
}

/** Junta a resposta da IA com a cadência, já limpando o texto. */
/**
 * 12/12: a saudação ("Oi, boa tarde! 🙂") já vai sozinha antes de cada WhatsApp. Se a IA escrever outra,
 * tira ("Oi, tudo bem? Tudo bem?" vira "Tudo bem?").
 */
export function semSaudacao(texto: string): string {
  let t = texto.replace(/^\s*(oi|olá|ola|bom dia|boa tarde|boa noite)\b[^\n?!.]*[?!.]?\s*(🙂|😊|👋)?\s*/i, "");
  t = t.replace(/^(tudo bem\?\s*){2,}/i, "Tudo bem? ");
  return t.trim();
}

export function montarSequencia(resposta: string): Toque[] {
  const m = resposta.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("a IA não devolveu a sequência");
  const json = JSON.parse(m[0]) as { toques?: { assunto?: string; texto?: string }[] };
  const toques = json.toques ?? [];
  if (toques.length < CADENCIA.length) throw new Error(`a IA devolveu ${toques.length} toques`);
  return CADENCIA.map((p, n) => {
    const t = toques[n] ?? {};
    const texto = p.canal === "whatsapp" ? separarEmBaloes(limparMensagem(semSaudacao(t.texto ?? ""), 3)) : humanizar(t.texto ?? "");
    if (!texto) throw new Error(`toque ${n + 1} veio vazio`);
    const toque: Toque = { n, ...p, texto };
    if (p.canal === "email") toque.assunto = humanizar(t.assunto ?? "").replace(/\n/g, " ") || "Perfil no Google";
    return toque;
  });
}

/** Problemas de estilo na sequência inteira (para pedir uma nova versão). */
export function problemasDaSequencia(seq: Toque[]): string[] {
  const out = seq.flatMap((t) => problemasDeEstilo(`${t.assunto ?? ""}\n${t.texto}`).map((p) => `toque ${t.n + 1}: ${p}`));
  for (const t of seq) {
    if (t.canal !== "whatsapp") continue;
    const b = tirarPdf(t.texto).texto.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
    const ultimo = b[b.length - 1] ?? "";
    if (b.length < 2 || !ultimo.includes("?") || ultimo.length > 140) out.push(`toque ${t.n + 1}: a pergunta tem que ir sozinha no último balão, curta`);
    if (b.length !== 3) out.push(`toque ${t.n + 1}: precisa de exatamente 3 balões (apresentação e contexto, conteúdo, pergunta)`);
    if (/^\s*(oi|olá|ola|bom dia|boa tarde|boa noite)\b/i.test(t.texto)) out.push(`toque ${t.n + 1}: não repita oi/bom dia, a saudação já vai sozinha antes; comece com "Tudo bem?"`);
    if (!/\bGabi\b/.test(b[0] ?? "")) out.push(`toque ${t.n + 1}: o primeiro balão precisa ter a Gabi se apresentando ("Aqui é a Gabi, da DemandIA")`);
  }
  for (const t of seq) if (t.canal === "email" && /\p{Extended_Pictographic}/u.test(`${t.assunto ?? ""} ${t.texto}`)) out.push(`toque ${t.n + 1}: e-mail sem emoji`);
  return out;
}

const CONTEXTO = /(te chamei|separei|imagino|fiz uma an[aá]lise|fiquei pensando|a gente ajuda|passando|olhando o perfil|vi o perfil)/i;

/**
 * Quando a IA escreve o WhatsApp num bloco só, separa em 3 balões: a Gabi se apresentando (com o contexto),
 * o conteúdo e a pergunta final sozinha.
 */
export function separarEmBaloes(texto: string): string {
  const { texto: sem, tinha } = tirarPdf(texto);
  return tinha ? porPdf(separarEmBaloesSemPdf(sem)) : separarEmBaloesSemPdf(texto);
}

/**
 * Marcador do relatório em PDF (12/11/2026): a Bia escreve "[PDF]" num balão sozinho e o disparo troca pelo
 * arquivo anexado. O marcador não conta como balão nas regras de 3 balões e fica sempre antes da pergunta.
 */
export const MARCA_PDF = "[PDF]";
export function tirarPdf(texto: string): { texto: string; tinha: boolean } {
  if (!texto.includes(MARCA_PDF)) return { texto, tinha: false };
  return { texto: texto.split(MARCA_PDF).map((x) => x.trim()).filter(Boolean).join("\n\n"), tinha: true };
}
export function porPdf(texto: string): string {
  const b = texto.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  if (!b.length) return MARCA_PDF;
  return [...b.slice(0, -1), MARCA_PDF, b[b.length - 1]].join("\n\n");
}

function separarEmBaloesSemPdf(texto: string): string {
  const frasesDe = (t: string) => t.split(/(?<=[.!?…]|\p{Extended_Pictographic})\s+/u).map((f) => f.trim()).filter(Boolean);
  let b = texto.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  if (b.length >= 3) {
    // A pergunta final vai sempre sozinha no último balão
    const fim = frasesDe(b[b.length - 1]);
    if (fim.length > 1 && fim[fim.length - 1].includes("?")) b = [...b.slice(0, -1), fim.slice(0, -1).join(" "), fim[fim.length - 1]];
    // Mais de 3 balões: junta a apresentação com o motivo (os primeiros)
    while (b.length > 3) b = [`${b[0]} ${b[1]}`, ...b.slice(2)];
    return b.join("\n\n");
  }
  const frases = frasesDe(b.join(" "));
  if (frases.length < 3 || !frases[frases.length - 1].includes("?")) return texto;
  const pergunta = frases.pop() as string;
  let i = frases.findIndex((f) => /\b(Ana|Gabi)\b/.test(f));
  if (i < 0) i = 0;
  while (i + 1 < frases.length - 1 && CONTEXTO.test(frases[i + 1])) i++;
  return [frases.slice(0, i + 1).join(" "), frases.slice(i + 1).join(" "), pergunta].filter(Boolean).join("\n\n");
}

/** Limpa uma mensagem de WhatsApp: tira cara de IA e garante no máximo 3 balões. */
export function limparMensagem(texto: string, maxBaloes = 3): string {
  const { texto: sem, tinha } = tirarPdf(texto);
  if (tinha) return porPdf(limparMensagem(sem, maxBaloes));
  const t = humanizar(texto);
  const baloes = t.split(/\n\s*\n/).map((b) => b.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean);
  return (baloes.length > maxBaloes ? [...baloes.slice(0, maxBaloes - 1), baloes.slice(maxBaloes - 1).join(" ")] : baloes).join("\n\n");
}

/**
 * 12/12 (Kelvin): sequência para empresas SEM dados do Google (lista importada: atacado, tabacaria, academia,
 * educação). Nada de "pré-análise", site ou números: a conversa abre pela situação comum do nicho (hipótese)
 * e convida para a consultoria gratuita. A oferta do nicho vem depois, no bloco blocoOfertaSequencia.
 */
export function promptSequenciaNicho(lead: LeadPerfil & { tentativa?: number | null }): string {
  const empresa = nomeCurto(lead.empresa);
  const plural = nichoPlural(lead.nicho);
  return `Você é ${SDR_CONFIG.nomeAssistente}, da ${SDR_CONFIG.empresa.nome}, e vai escrever a sequência de prospecção ativa para uma empresa que ainda não conhece a gente. São 6 toques; cada um só sai se a pessoa não respondeu, então cada um faz sentido sozinho e não repete o anterior.

## Quem somos
${SDR_CONFIG.empresa.nome}: marketing, vendas, automação e IA para empresas. Nunca cite o nome de ninguém da equipe; fale "nosso especialista".

## Empresa
Nome: ${empresa}${empresa !== lead.empresa ? ` (nome completo: ${lead.empresa})` : ""}
Segmento: ${lead.nicho ?? "não informado"} | Cidade: ${lead.cidade ?? "não informada"}
Não temos nenhum dado do Google, do site ou do Instagram desta empresa: não fale de presença digital, site, Google, avaliações, posição, análise, pré-análise, diagnóstico nem relatório.

## Sequência (a forma de cada toque)
1. Dia 0, manhã, WHATSAPP. 3 balões. Balão 1: "Tudo bem? Aqui é a Gabi, da DemandIA 😊" e o motivo em uma frase (a gente ajuda ${plural} a vender mais com IA). Balão 2: a situação comum do nicho contada como história de outras empresas parecidas (hipótese, nunca afirmação sobre esta). Balão 3: SÓ a pergunta, curta, para a pessoa contar como é com eles. Até 480 caracteres.
2. Dia 0, tarde, E-MAIL. Assunto curioso e específico do nicho. Corpo enxuto: "Sou a Gabi, da DemandIA. Te chamei no WhatsApp hoje cedo.", a situação comum do nicho em 2 frases, o que a gente faz em 1 frase e o convite para a consultoria gratuita de 20 minutos no Google Meet com nosso especialista. Termine pedindo para responder o e-mail ou chamar no WhatsApp ${SDR_CONFIG.whatsapp.exibicao}.
3. Dia 2, manhã, WHATSAPP. 3 balões. Balão 1: "Tudo bem? Aqui é a Gabi de novo, da DemandIA". Balão 2: OUTRO ângulo da mesma dor (ex.: o que isso custa no fim do mês, ou como outra empresa do nicho resolveu). Balão 3: pergunta curta.
4. Dia 4, manhã, E-MAIL. Outro ângulo: o custo de deixar como está, em 2 frases, e o que a consultoria mostra na prática. Convite claro.
5. Dia 7, manhã, WHATSAPP. 3 balões. Balão 1: "Tudo bem? Aqui é a Gabi, da DemandIA" passando com uma dica. Balão 2: UMA dica prática e útil para o nicho, que dá para aplicar amanhã. Balão 3: se quer ver como fica na empresa deles numa conversa de 20 minutinhos.
6. Dia 10, manhã, WHATSAPP. Despedida educada, 3 balões curtos. Balão 1: "Tudo bem? É a Gabi, da DemandIA, de novo" e uma frase gentil sobre a correria. Balão 2: não vai mais insistir e deixa a porta aberta para a consultoria. Balão 3: SÓ a pergunta se pode procurar mais para frente. Até 300 caracteres.

${GUIA_COPY}

${REGRAS_DE_ESTILO}
- Chame a empresa de "${empresa}" na primeira menção de cada mensagem; depois use "vocês". Sem links e sem preço.
- No WhatsApp a saudação ("Oi, boa tarde! 🙂") vai sozinha antes: nenhum toque começa com oi, olá, bom dia ou boa tarde. Balões separados por uma linha em branco, pergunta sempre sozinha no último balão.
- Não use nome de pessoa nos WhatsApps (quem lê muitas vezes é a recepção).

## Formato da resposta
Responda SOMENTE com um JSON assim, com os 6 toques na ordem:
{"toques": [{"texto": "..."}, {"assunto": "...", "texto": "..."}, {"texto": "..."}, {"assunto": "...", "texto": "..."}, {"texto": "..."}, {"texto": "..."}]}`;
}
