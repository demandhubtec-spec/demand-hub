/**
 * Canal "Você e a Ana": a conversa interna entre a Ana e o Kelvin.
 *  - A Ana pede orientação quando não sabe como seguir com um lead (ferramenta pedir_orientacao).
 *  - O Kelvin orienta pelo portal ou respondendo no WhatsApp: a Ana aplica na conversa com o lead,
 *    conta o que mandou e guarda a orientação para as próximas conversas.
 */
import { humanizar } from "./estilo.ts";
import { callLLM, parseArgs, type ChatMessage, type Tool } from "./llm.ts";
import { addMessage, db, getLead, history, logEvent, updateLead, type Lead } from "./db.ts";
import { carregarPlaybook, manuaisAtuais, playbookAtual } from "./playbook.ts";
import { env } from "./env.ts";
import { destination, sendBubbles, sendText } from "./evolution.ts";
import { corrigirSaudacao } from "./travas.ts";
import { prospeccaoDoTelefone } from "./prospeccao.ts";
import { nomeDaSdr, sdrValida, type Sdr } from "./sdrs.ts";

export interface MsgCanal {
  lead_id?: string | null;
  autor: "kelvin" | "ana";
  tipo?: "texto" | "audio" | "imagem";
  conteudo: string;
  origem?: "portal" | "whatsapp" | "sistema";
  status?: "pendente" | "respondido" | "aguardando_ok" | "enviado" | "descartado" | null;
  rascunho?: string | null;
}

export async function registrar(m: MsgCanal) {
  const { data, error } = await db().from("ana_canal").insert(m).select("id").single();
  if (error) throw new Error(`ana_canal: ${error.message}`);
  return data as { id: string };
}

/**
 * Avisa o Kelvin no WhatsApp pessoal dele pelo número da SDR do assunto (16/11: a Marina fala com ele
 * pelo número dela, como a Gabi). Se o número da Marina falhar, o aviso sai pelo da Gabi.
 */
export async function avisarKelvin(texto: string, sdr: unknown = "gabi") {
  if (!env.alertPhone) return;
  const quem = sdrValida(sdr);
  try {
    await sendText(env.alertPhone, texto, quem);
  } catch (e) {
    if (quem === "gabi") return;
    console.error(`aviso pelo número da ${nomeDaSdr(quem)} falhou; vai pelo da Gabi`, e);
    await sendText(env.alertPhone, `(${nomeDaSdr(quem)}) ${texto}`, "gabi").catch(() => null);
  }
}

/** De qual SDR é o lead (para o aviso sair pelo número dela). */
async function sdrDoLead(leadId: string | null | undefined): Promise<Sdr> {
  if (!leadId) return "gabi";
  return sdrValida((await getLead(leadId).catch(() => null))?.agente);
}

const nomeDoLead = (l: Pick<Lead, "nome" | "empresa" | "phone">, empresa?: string | null) => empresa ?? l.empresa ?? l.nome ?? `+${l.phone}`;

/**
 * O áudio do Kelvin às vezes transcreve o nome da empresa errado (em 06/11 saiu "A Temendy trabalha..."
 * para a IOGM). Antes de propor ou mandar, o nome volta a ser DemandIA.
 */
export function corrigirMarca(texto: string): string {
  return texto.replace(/\b(temendy|temendi|temend[iy]a|demendy|demandy|dimandia|demand[- ]?i\.?a|demandia)(?![\p{L}])/giu, "DemandIA");
}

const NICHO_CLINICA = /cl[ií]nic|odont|dent|est[ée]tic|m[ée]dic|sa[uú]de|fisio|psic|nutri|veterin|derma|oftalm|ortop|pediat|ginec|labor/i;

/**
 * Texto ditado como modelo ("a clínica") não pode ir para quem não é clínica (em 05/11 foi para um
 * escritório de advocacia). Retorna o aviso para a Ana corrigir, ou null se está tudo certo.
 */
export function conferirSegmento(texto: string, prosp: { empresa?: string | null; nicho?: string | null } | null): string | null {
  if (!prosp?.nicho || NICHO_CLINICA.test(prosp.nicho)) return null;
  if (!/\bcl[ií]nicas?\b/i.test(texto)) return null;
  return `Não mandei: ${prosp.empresa ?? "esse contato"} é do segmento "${prosp.nicho}", não é clínica. Reescreva o texto com o segmento e o nome certos (ex.: "o escritório", "a ${prosp.empresa ?? "empresa"}") e chame a ferramenta de novo.`;
}

/** Orientações que a Ana deve seguir: as gerais e as deste lead (as mais novas primeiro). */
export async function orientacoesPara(leadId: string | null): Promise<string[]> {
  await carregarPlaybook(); // deixa o playbook pronto para o prompt (todos os fluxos passam por aqui)
  let q = db().from("ana_orientacoes").select("texto,lead_id").eq("ativa", true).order("created_at", { ascending: false }).limit(25);
  q = leadId ? q.or(`lead_id.is.null,lead_id.eq.${leadId}`) : q.is("lead_id", null);
  const { data } = await q;
  return ((data ?? []) as { texto: string; lead_id: string | null }[]).map((o) => (o.lead_id ? `(sobre este contato) ${o.texto}` : o.texto));
}

/** Ferramenta da Ana: pede orientação ao Kelvin sobre este lead. */
export async function pedirOrientacao(leadId: string, pergunta: string, opcoes: string[] = []): Promise<string> {
  const lead = await getLead(leadId);
  const p = await prospeccaoDoTelefone(lead.phone).catch(() => null);
  const nome = nomeDoLead(lead, p?.empresa);
  const texto = [pergunta.trim(), opcoes.length ? `\nOpções que pensei:\n${opcoes.map((o, i) => `${i + 1}. ${o}`).join("\n")}` : ""].join("");
  await registrar({ lead_id: leadId, autor: "ana", conteudo: texto, origem: "sistema", status: "pendente" });
  await logEvent(leadId, "pediu_orientacao", { pergunta });
  await avisarKelvin(`🙋 ${nomeDaSdr(lead.agente)}: preciso de você sobre *${nome}*\n\n${texto}\n\nResponda aqui mesmo (texto ou áudio) ou no portal, em Time Comercial IA > Você e a ${nomeDaSdr(lead.agente)}.`, lead.agente);
  return "Pedido de orientação enviado. Responda ao lead com UMA mensagem curta e natural, sem dizer que vai consultar alguém (ex.: \"Boa pergunta, deixa eu confirmar direitinho e já te retorno 😊\"). Não invente a resposta.";
}

/** Retomada de conversa parada: vira proposta no canal e só sai com o ok do Kelvin. */
export async function proporRetomada(leadId: string, texto: string, motivo: string): Promise<void> {
  const nome = await nomeDe(leadId);
  // A mensagem pode ter sido escrita horas antes do ok: a saudação vai pela hora do envio (16/11)
  const msg = corrigirSaudacao(corrigirMarca(humanizar(texto)), new Date());
  await db().from("ana_canal").update({ status: "descartado" }).eq("lead_id", leadId).eq("status", "aguardando_ok");
  await registrar({ lead_id: leadId, autor: "ana", conteudo: `Retomada para ${nome} (${motivo}):\n«${msg}»\n\nPosso mandar?`, origem: "sistema", status: "aguardando_ok", rascunho: msg });
  await logEvent(leadId, "retomada_proposta", { motivo });
  const sdr = nomeDaSdr((await getLead(leadId).catch(() => null))?.agente);
  await avisarKelvin(`📝 ${sdr}: retomada para *${nome}* (${motivo}):\n\n${msg}\n\nResponda *ok* para eu mandar, ou me diga o que mudar. Também dá para aprovar no portal, em Time Comercial IA > Você e a ${sdr}.`, await sdrDoLead(leadId));
}

/**
 * 19/11 (Kelvin): o lead passou o contato do responsável (Moleka Fest → Cláudia; Cerrado Burger → responsável).
 * Fica registrado no canal e o Kelvin recebe o contato com uma 1ª mensagem pronta para aprovar.
 */
export async function avisarIndicacao(leadId: string, empresa: string, indicado: { nome: string | null; telefone: string }): Promise<void> {
  const nome = await nomeDe(leadId);
  const sdr = await sdrDoLead(leadId);
  const quem = indicado.nome ? indicado.nome.split(/\s+/)[0] : null;
  const sugestao = `Oi${quem ? `, ${quem}` : ""}! Tudo bem? Aqui é a ${nomeDaSdr(sdr)}, da DemandIA 😊 Peguei seu contato com a equipe ${empresa ? `da ${empresa}` : "de vocês"}: preparei um diagnóstico gratuito de como vocês aparecem no Google e queria te mostrar. Posso te mandar por aqui?`;
  const texto = `${nome} passou o contato de ${indicado.nome ?? "quem cuida da parte comercial"}: +${indicado.telefone}.`;
  await registrar({ lead_id: leadId, autor: "ana", conteudo: `${texto}\nSugestão de 1ª mensagem:\n«${sugestao}»`, origem: "sistema", status: "pendente" });
  await avisarKelvin(`📇 ${texto}\n\nSugestão de 1ª mensagem para ela:\n${sugestao}\n\nQuer que eu chame esse contato? (por enquanto ninguém foi chamado)`, sdr);
}

/** A Ana não conseguiu responder um lead (ex.: WhatsApp fora do ar): avisa o Kelvin para ninguém ficar sem resposta. */
export async function avisarFalha(leadId: string, erro: string): Promise<void> {
  const nome = await nomeDe(leadId);
  const texto = `Não consegui responder ${nome}: o envio pelo WhatsApp falhou. Me diga o que mandar e eu reenvio.`;
  await registrar({ lead_id: leadId, autor: "ana", conteudo: texto, origem: "sistema", status: "pendente" });
  await avisarKelvin(`⚠️ ${texto}\n\nErro: ${erro.slice(0, 120)}`, await sdrDoLead(leadId));
}

/** O Kelvin aprovou (ou descartou) um rascunho pelo botão do portal. */
export async function decidirRascunho(canalId: string, acao: "aprovar" | "descartar"): Promise<string> {
  const { data } = await db().from("ana_canal").select("id,lead_id,rascunho,status").eq("id", canalId).maybeSingle();
  const r = data as { id: string; lead_id: string | null; rascunho: string | null; status: string } | null;
  if (!r || r.status !== "aguardando_ok" || !r.lead_id || !r.rascunho) return "Esse rascunho não está mais esperando ok.";
  if (acao === "descartar") {
    await db().from("ana_canal").update({ status: "descartado" }).eq("id", r.id);
    return "Rascunho descartado.";
  }
  const enviado = await enviarAoLead(r.lead_id, r.rascunho);
  await registrar({ lead_id: r.lead_id, autor: "ana", conteudo: `Enviado para ${await nomeDe(r.lead_id)}: «${enviado}»`, origem: "sistema" });
  return "Enviado.";
}

/** Último pedido de orientação ainda sem resposta (até 2 dias). */
async function pedidoPendente(sdr?: Sdr): Promise<{ id: string; lead_id: string } | null> {
  const desde = new Date(Date.now() - 2 * 864e5).toISOString();
  const { data } = await db()
    .from("ana_canal")
    .select("id,lead_id")
    .eq("autor", "ana")
    .eq("status", "pendente")
    .not("lead_id", "is", null)
    .gte("created_at", desde)
    .order("created_at", { ascending: false })
    .limit(10);
  const lista = (data ?? []) as { id: string; lead_id: string }[];
  if (!sdr) return lista[0] ?? null;
  // Kelvin respondendo no número da Marina: o pedido em aberto é o de um lead dela
  for (const p of lista) if ((await sdrDoLead(p.lead_id)) === sdr) return p;
  return null;
}

const fim8 = (t: string | null | undefined) => (t ?? "").replace(/\D/g, "").slice(-8);
const hora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Nome do contato para o Kelvin: a empresa da prospecção, se houver. */
async function nomeDe(leadId: string): Promise<string> {
  const lead = await getLead(leadId);
  const p = await prospeccaoDoTelefone(lead.phone).catch(() => null);
  return nomeDoLead(lead, p?.empresa);
}

async function buscarContatos(termo: string) {
  const t = termo.trim();
  const digitos = t.replace(/\D/g, "");
  const filtros = [`nome.ilike.%${t}%`, `empresa.ilike.%${t}%`];
  if (digitos.length >= 4) filtros.push(`phone.ilike.%${digitos}`);
  const { data: diretos } = await db().from("sdr_leads").select("id,phone,nome,empresa,status,ai_paused,last_inbound_at").or(filtros.join(",")).limit(8);
  // Também procura pelo nome da empresa ou do decisor na prospecção
  const { data: prosp } = await db().from("outreach_leads").select("whatsapp,empresa,decisor").or(`empresa.ilike.%${t}%,decisor.ilike.%${t}%`).limit(8);
  const extras: unknown[] = [];
  for (const p of (prosp ?? []) as { whatsapp: string | null; empresa: string; decisor: string | null }[]) {
    if (!p.whatsapp) continue;
    const { data: l } = await db().from("sdr_leads").select("id,phone,nome,empresa,status,ai_paused,last_inbound_at").ilike("phone", `%${fim8(p.whatsapp)}`).limit(1);
    if (l?.[0]) extras.push({ ...l[0], empresa_prospeccao: p.empresa, decisor: p.decisor });
  }
  const todos = [...(diretos ?? []), ...extras] as { id: string }[];
  return [...new Map(todos.map((x) => [x.id, x])).values()];
}

async function conversasRecentes(horas: number) {
  const desde = new Date(Date.now() - horas * 3600e3).toISOString();
  const { data } = await db()
    .from("sdr_leads")
    .select("id,phone,nome,empresa,status,ai_paused,last_inbound_at,last_outbound_at")
    .gte("last_inbound_at", desde)
    .order("last_inbound_at", { ascending: false })
    .limit(30);
  const out = [];
  for (const l of (data ?? []) as (Lead & { last_inbound_at: string; last_outbound_at: string | null })[]) {
    const msgs = await history(l.id, 4);
    out.push({
      lead_id: l.id,
      nome: await nomeDe(l.id),
      status: l.status,
      ia_pausada: l.ai_paused,
      sem_resposta: !l.last_outbound_at || l.last_outbound_at < l.last_inbound_at,
      ultimas: msgs.map((m) => `${m.direction === "in" ? "Lead" : "Gabi"} (${hora(m.created_at)}): ${m.content.slice(0, 220)}`),
    });
  }
  return out;
}

/** Envia de verdade para o lead (só com o ok do Kelvin). */
export async function enviarAoLead(leadId: string, texto: string) {
  const lead = await getLead(leadId);
  // A mensagem pode ter sido escrita horas antes do ok: a saudação vai pela hora do envio (16/11)
  const msg = corrigirSaudacao(corrigirMarca(humanizar(texto)), new Date());
  await sendBubbles(destination(lead), msg, async (content, id) => {
    await addMessage({ lead_id: leadId, direction: "out", author: "ia", content, evolution_message_id: id });
  });
  await updateLead(leadId, { last_outbound_at: new Date().toISOString() });
  // Retorno combinado cumprido: sai da coluna "Retorno combinado"
  const p = await prospeccaoDoTelefone(lead.phone).catch(() => null);
  if (p?.place_id && p.retorno_em && new Date(p.retorno_em).getTime() <= Date.now() + 12 * 3600e3)
    await db().from("outreach_leads").update({ retorno_em: null }).eq("place_id", p.place_id);
  await logEvent(leadId, "orientacao_aplicada", { chars: msg.length });
  await db().from("ana_canal").update({ status: "enviado" }).eq("lead_id", leadId).eq("status", "aguardando_ok");
  await db().from("ana_canal").update({ status: "respondido" }).eq("lead_id", leadId).eq("status", "pendente");
  return msg;
}

async function encerrarConversa(leadId: string) {
  const lead = await getLead(leadId);
  await updateLead(leadId, { status: "desqualificado", next_followup_at: null });
  const p = await prospeccaoDoTelefone(lead.phone).catch(() => null);
  if (p?.place_id) await db().from("outreach_leads").update({ cadencia: "parada", proximo_toque_em: null, proximo_canal: null }).eq("place_id", p.place_id);
  await db().from("ana_canal").update({ status: "descartado" }).eq("lead_id", leadId).in("status", ["aguardando_ok", "pendente"]);
  await logEvent(leadId, "encerrado_pelo_kelvin");
}

const FERRAMENTAS_CANAL: Tool[] = [
  {
    name: "buscar_contatos",
    description: "Procura leads pelo nome da pessoa, da empresa ou pelo final do telefone (ex.: 'Evandro', 'Joyce', '8266').",
    input_schema: { type: "object", properties: { termo: { type: "string" } }, required: ["termo"] },
  },
  {
    name: "conversas_recentes",
    description: "Lista quem escreveu nas últimas horas, com as últimas mensagens e se ficou sem resposta. Use para resumos e para achar quem não foi respondido.",
    input_schema: { type: "object", properties: { horas: { type: "number", description: "Padrão 24" } } },
  },
  {
    name: "ver_conversa",
    description: "Mostra as últimas mensagens da conversa com um lead.",
    input_schema: { type: "object", properties: { lead_id: { type: "string" } }, required: ["lead_id"] },
  },
  {
    name: "propor_mensagem",
    description: "Mostra ao Kelvin a mensagem que você quer mandar para o lead e espera o ok dele. Este é o padrão sempre que for falar com um lead.",
    input_schema: { type: "object", properties: { lead_id: { type: "string" }, texto: { type: "string", description: "Texto exato, no estilo WhatsApp; balões separados por linha em branco." } }, required: ["lead_id", "texto"] },
  },
  {
    name: "aprovar_e_enviar",
    description: "O Kelvin aprovou (ex.: 'ok', 'pode mandar', 'manda'): envia agora o rascunho que está esperando ok. Sem lead_id, envia o último rascunho pendente.",
    input_schema: { type: "object", properties: { lead_id: { type: "string" } } },
  },
  {
    name: "enviar_direto",
    description: "Envia ao lead SEM pedir ok. Só use se o Kelvin disse claramente para mandar direto, ou se ele ditou o texto exato.",
    input_schema: { type: "object", properties: { lead_id: { type: "string" }, texto: { type: "string" } }, required: ["lead_id", "texto"] },
  },
  {
    name: "encerrar_conversa",
    description: "Encerra a conversa com o lead: para follow-ups e cadência. Use quando o Kelvin pedir para encerrar (ex.: robô, sem interesse). Se ele quiser uma despedida, proponha a mensagem antes.",
    input_schema: { type: "object", properties: { lead_id: { type: "string" } }, required: ["lead_id"] },
  },
  {
    name: "salvar_regra",
    description: "Guarda uma orientação que vale para todas as conversas daqui para frente.",
    input_schema: { type: "object", properties: { regra: { type: "string" } }, required: ["regra"] },
  },
];

async function rodarFerramenta(nome: string, a: Record<string, unknown>, avisos: string[], sdr?: Sdr): Promise<string> {
  const leadId = typeof a.lead_id === "string" ? a.lead_id : "";
  switch (nome) {
    case "buscar_contatos":
      return JSON.stringify(await buscarContatos(String(a.termo ?? "")));
    case "conversas_recentes":
      return JSON.stringify(await conversasRecentes(Number(a.horas) > 0 ? Number(a.horas) : 24));
    case "ver_conversa": {
      const msgs = await history(leadId, 15);
      const lv = await getLead(leadId);
      const pv = await prospeccaoDoTelefone(lv.phone).catch(() => null);
      return JSON.stringify({ nome: await nomeDe(leadId), segmento: pv?.nicho ?? lv.segmento ?? null, cidade: pv?.cidade ?? null, mensagens: msgs.map((m) => `${m.direction === "in" ? "Lead" : m.author === "humano" ? "Kelvin (manual)" : "Gabi"} (${hora(m.created_at)}): ${m.content}`) });
    }
    case "propor_mensagem": {
      const texto = corrigirMarca(humanizar(String(a.texto ?? "")));
      const lp = await getLead(leadId);
      const erroSeg = conferirSegmento(texto, await prospeccaoDoTelefone(lp.phone).catch(() => null));
      if (erroSeg) return erroSeg;
      const nome = await nomeDe(leadId);
      await db().from("ana_canal").update({ status: "descartado" }).eq("lead_id", leadId).eq("status", "aguardando_ok");
      await registrar({ lead_id: leadId, autor: "ana", conteudo: `Proposta para ${nome}:\n«${texto}»\n\nPosso mandar?`, origem: "sistema", status: "aguardando_ok", rascunho: texto });
      avisos.push(`📝 Proposta para *${nome}*:\n\n${texto}\n\nResponda *ok* para eu mandar, ou me diga o que mudar.`);
      return "Proposta registrada e enviada ao Kelvin. Agora só confirme em uma frase que está esperando o ok dele.";
    }
    case "aprovar_e_enviar": {
      let q = db().from("ana_canal").select("id,lead_id,rascunho").eq("status", "aguardando_ok").order("created_at", { ascending: false }).limit(10);
      if (leadId) q = q.eq("lead_id", leadId);
      const { data } = await q;
      // "ok" no número da Marina aprova o rascunho de um lead dela, nunca o de um lead da Gabi
      let r: { id: string; lead_id: string; rascunho: string | null } | undefined;
      for (const x of (data ?? []) as { id: string; lead_id: string; rascunho: string | null }[]) {
        if (leadId || !sdr || (await sdrDoLead(x.lead_id)) === sdr) { r = x; break; }
      }
      if (!r?.rascunho) return "Não há rascunho esperando ok. Pergunte ao Kelvin qual mensagem mandar.";
      const enviado = await enviarAoLead(r.lead_id, r.rascunho);
      return `Enviado para ${await nomeDe(r.lead_id)}: «${enviado}»`;
    }
    case "enviar_direto": {
      const ld = await getLead(leadId);
      const erroSeg = conferirSegmento(corrigirMarca(String(a.texto ?? "")), await prospeccaoDoTelefone(ld.phone).catch(() => null));
      if (erroSeg) return erroSeg;
      const enviado = await enviarAoLead(leadId, String(a.texto ?? ""));
      return `Enviado para ${await nomeDe(leadId)}: «${enviado}»`;
    }
    case "encerrar_conversa":
      await encerrarConversa(leadId);
      return `Conversa com ${await nomeDe(leadId)} encerrada: sem mais follow-ups nem cadência.`;
    case "salvar_regra":
      await db().from("ana_orientacoes").insert({ texto: String(a.regra ?? "") });
      return "Regra salva.";
    default:
      return "Ferramenta desconhecida.";
  }
}

/**
 * O Kelvin falou com a Ana (portal ou WhatsApp). Ela entende do que se trata (lead citado, pedido pendente,
 * rascunho esperando ok), usa as ferramentas para agir de verdade e responde contando o que fez.
 */
export async function processarOrientacao(o: { leadId: string | null; conteudo: string; origem: "portal" | "whatsapp"; sdr?: Sdr }) {
  // No WhatsApp, quem conversa com o Kelvin é a SDR do número em que ele escreveu (16/11: Marina no número dela)
  const doNumero = o.origem === "whatsapp" ? sdrValida(o.sdr) : undefined;
  const pendente = o.leadId ? null : await pedidoPendente(doNumero);
  const leadFoco = o.leadId ?? pendente?.lead_id ?? null;
  const { data: ultimas } = await db().from("ana_canal").select("autor,conteudo,lead_id,status,created_at").order("created_at", { ascending: false }).limit(14);
  const historico = ((ultimas ?? []) as { autor: string; conteudo: string; created_at: string }[])
    .reverse()
    .map((m) => `${m.autor === "kelvin" ? "Kelvin" : "SDR"} (${hora(m.created_at)}): ${m.conteudo.slice(0, 500)}`)
    .join("\n");
  const { data: rascunhos } = await db().from("ana_canal").select("lead_id,rascunho").eq("status", "aguardando_ok").order("created_at", { ascending: false }).limit(10);
  const rasc = [];
  for (const r of (rascunhos ?? []) as { lead_id: string; rascunho: string }[]) {
    if (rasc.length >= 3) break;
    if (doNumero && (await sdrDoLead(r.lead_id)) !== doNumero) continue;
    rasc.push(`- ${await nomeDe(r.lead_id)} (lead_id ${r.lead_id}): «${r.rascunho}»`);
  }
  const foco = leadFoco ? `${await nomeDe(leadFoco)} (lead_id ${leadFoco})` : "nenhum";
  const regras = await orientacoesPara(leadFoco);

  // Quem responde o Kelvin: no WhatsApp, a SDR do número em que ele escreveu; no portal, a SDR do lead em foco
  const sdrFoco = nomeDaSdr(doNumero ?? (leadFoco ? (await getLead(leadFoco).catch(() => null))?.agente : "gabi"));
  const system = `Você é a ${sdrFoco}, SDR da DemandIA, conversando no canal interno com o Kelvin, seu gestor. Ele te orienta sobre os leads do WhatsApp.${sdrFoco === "Marina" ? " A Gabi é a outra SDR, no outro número; cada uma cuida das próprias conversas." : ""}

Como agir:
- Nunca prometa sem fazer. Se ele pedir algo sobre um lead, USE AS FERRAMENTAS agora: ache o lead (buscar_contatos ou conversas_recentes), leia a conversa (ver_conversa) e aja.
- Mensagem para lead: o padrão é propor_mensagem (o Kelvin valida antes). Só use enviar_direto se ele mandou enviar direto ou ditou o texto exato.
- "ok", "pode mandar", "manda", "aprovado" logo depois de uma proposta: aprovar_e_enviar.
- "Encerra", "não tem interesse", "é robô": encerrar_conversa. Se ele pediu uma despedida, proponha a mensagem também.
- Resumo ou "quem ficou sem resposta": conversas_recentes e responda com os nomes e o ponto de cada um.
- Orientação que vale para todos: salvar_regra.
- Se faltar informação para achar o lead, pergunte qual é, citando os candidatos.
- Seja proativa: se viu alguém sem resposta, já proponha a mensagem.
- Antes de agir, analise o que ele falou e entenda o contexto (o lead, a conversa, os números). Se ele pedir uma ação, faça e conte o que fez.
- Se for uma ideia, dúvida ou problema aberto (não uma ação sobre um lead), responda nesta ordem: "Entendi assim: ...", "O que estou vendo: ...", "Melhor solução: ..." e "Hipóteses para avançar:" com 2 a 4 itens curtos numerados.
- Sua resposta final é para o Kelvin: curta, direta, dizendo o que você FEZ (e o texto proposto ou enviado). Português, sem travessão, sem markdown.
- Mensagens para leads seguem o seu estilo de WhatsApp: curtas, humanas, sem travessão, nunca citando o nome do Kelvin.
- Quando o Kelvin ditar um modelo ("fala que a gente tem um plano pra clínica..."), ADAPTE ao contato: use o segmento e o nome da empresa dele (veja em ver_conversa). Escritório de advocacia é "o escritório", nunca "a clínica".
- O nome da nossa empresa é DemandIA. O áudio pode transcrever errado (Temendy, Demand IA, Dimandia): escreva sempre DemandIA.

Lead em foco agora: ${foco}
Rascunhos esperando o ok do Kelvin:
${rasc.length ? rasc.join("\n") : "nenhum"}
${playbookAtual() ? `\nPlaybook comercial (o Kelvin edita no portal; siga sempre):\n${playbookAtual()}\n` : ""}${manuaisAtuais("ana") ? `\n${manuaisAtuais("ana")}\n` : ""}${regras.length ? `\nRegras que você já segue:\n${regras.map((r) => `- ${r}`).join("\n")}\n` : ""}
Últimas mensagens deste canal:
${historico}`;

  const mensagens: ChatMessage[] = [{ role: "user", content: o.conteudo }];
  const avisos: string[] = [];
  let resposta = "";
  for (let passo = 0; passo < 8; passo++) {
    const r = await callLLM({ system, messages: mensagens, tools: FERRAMENTAS_CANAL, maxTokens: 1500, rotina: "canal_kelvin" });
    const msg = r.message;
    mensagens.push({ role: "assistant", content: msg.content ?? null, tool_calls: msg.tool_calls });
    if (!msg.tool_calls?.length) {
      resposta = humanizar(msg.content ?? "");
      break;
    }
    for (const call of msg.tool_calls) {
      let out: string;
      try {
        out = await rodarFerramenta(call.function.name, parseArgs(call), avisos, doNumero);
      } catch (e) {
        out = `Erro: ${String((e as Error).message ?? e).slice(0, 200)}`;
      }
      mensagens.push({ role: "tool", tool_call_id: call.id, content: out });
    }
  }
  if (!resposta) resposta = "Feito.";
  // A proposta já aparece no canal como mensagem própria; aqui fica só a resposta
  await registrar({ lead_id: leadFoco, autor: "ana", conteudo: resposta, origem: "sistema" });
  // No WhatsApp: primeiro a proposta (se houver), depois a resposta. No portal, tudo já aparece no canal.
  if (o.origem === "whatsapp") {
    for (const a of avisos) await avisarKelvin(a, doNumero);
    await avisarKelvin(resposta, doNumero);
  }
  return { lead: leadFoco, resposta };
}

/** Pedidos sem resposta há mais de 30 minutos: lembra o Kelvin uma vez. */
export async function lembrarPedidos(now = new Date()) {
  const limite = new Date(now.getTime() - 30 * 60e3).toISOString();
  const { data } = await db()
    .from("ana_canal")
    .select("id,lead_id,conteudo")
    .eq("status", "pendente")
    .is("lembrado_em", null)
    .lte("created_at", limite)
    .limit(5);
  for (const p of (data ?? []) as { id: string; lead_id: string | null; conteudo: string }[]) {
    const lead = p.lead_id ? await getLead(p.lead_id).catch(() => null) : null;
    await avisarKelvin(`⏰ Ainda estou esperando sua orientação${lead ? ` sobre *${nomeDoLead(lead)}*` : ""}:\n\n${p.conteudo.slice(0, 400)}`, lead?.agente);
    await db().from("ana_canal").update({ lembrado_em: now.toISOString() }).eq("id", p.id);
  }
  return (data ?? []).length;
}
