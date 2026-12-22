import { test } from "node:test";
import assert from "node:assert/strict";
import { render, spin, limpaEmpresa } from "../src/lib/outreach-render.ts";
import { ASSINATURA, buildMime, comRodape, dentroDaJanela, spNow } from "../src/lib/outreach-email.ts";

const lead = { empresa: "Clínica Sorriso - Odonto Valinhos", decisor: "ana paula souza", cidade: "Valinhos", nicho: "Odontologia" };
const noon = new Date("2026-10-28T15:00:00Z"); // 12h em SP → "Boa tarde"

test("variáveis do template (igual ao motor)", () => {
  const out = render("{{saudacao}}{{, primeiro_nome}}! Vi a {{empresa}} em {{cidade}}. Ajudo {{nicho_plural}}.", lead, () => 0, noon);
  assert.equal(out, "Boa tarde, Ana! Vi a Clínica Sorriso em Valinhos. Ajudo clínicas odontológicas.");
});

test("sem decisor, a vírgula some; nicho desconhecido vira 'empresas'", () => {
  assert.equal(render("Oi{{, primeiro_nome}}, {{nicho_plural}}", { ...lead, decisor: null, nicho: "Padaria" }), "Oi, empresas");
});

test("spintax sorteia só entre as opções", () => {
  for (let i = 0; i < 30; i++) assert.ok(["oi", "olá"].includes(spin("{oi|olá}")));
  assert.equal(limpaEmpresa("Padaria Pão Bom | Centro"), "Padaria Pão Bom");
});

test("janela de envio em horário de São Paulo", () => {
  const cfg = { send_days: [1, 2, 3, 4, 5], send_start_hour: 9, send_end_hour: 17 };
  assert.equal(dentroDaJanela(cfg, new Date("2026-10-28T12:00:00Z")), true); // qua 09h SP
  assert.equal(dentroDaJanela(cfg, new Date("2026-10-28T11:59:00Z")), false); // qua 08h59 SP
  assert.equal(dentroDaJanela(cfg, new Date("2026-10-28T20:59:00Z")), true); // qua 17h59 SP
  assert.equal(dentroDaJanela(cfg, new Date("2026-10-28T21:00:00Z")), false); // qua 18h SP
  assert.equal(dentroDaJanela(cfg, new Date("2026-11-01T15:00:00Z")), false); // domingo
  assert.equal(spNow(new Date("2026-10-28T02:00:00Z")).dow, 2); // ainda terça em SP
});

test("e-mail: assina como Ana e põe o rodapé de opt-out só se o texto ainda não tiver", () => {
  assert.equal(comRodape("Olá"), `Olá\n\n${ASSINATURA}\n\nSe não quiser mais receber, é só responder 'sair'.`);
  assert.match(ASSINATURA, /Consultora estratégica de negócios · DemandIA\nWhatsApp: \(19\) 98825-9883\ndemandhub\.com\.br/);
  const jaTem = 'Olá\n\nSe não quiser mais receber, é só responder "SAIR".';
  assert.doesNotMatch(comRodape(jaTem), /responder 'sair'/);
  assert.equal(comRodape("Oi\n\nAna\nDemandIA"), "Oi\n\nAna\nDemandIA\n\nSe não quiser mais receber, é só responder 'sair'.");
});

test("MIME com remetente Ana da DemandIA", () => {
  assert.match(buildMime("a@b.com", "Oi", "Corpo", "eu@gmail.com"), /^From: =\?UTF-8\?B\?.+\?= <eu@gmail.com>/);
  assert.doesNotMatch(buildMime("a@b.com", "Oi", "Corpo"), /^From:/m);
});

test("MIME com assunto em UTF-8", () => {
  const mime = buildMime("a@b.com", "Olá, ação", "Corpo");
  assert.match(mime, /Subject: =\?UTF-8\?B\?.+\?=/);
  assert.match(mime, /charset=UTF-8/);
});

import { contextoProspeccao, ehDisparoDaProspeccao } from "../src/lib/prospeccao.ts";

const prosp = {
  empresa: "Clínica Sorriso", nicho: "Odontologia", cidade: "Valinhos", decisor: "Ana", cargo_decisor: null,
  site: null, instagram: null, observacoes: null,
  wa_message: "Boa tarde, Ana! Aqui é o Kelvin...", wa_sent_at: "2026-10-28T15:00:00Z",
};

test("opção C: reconhece o disparo da prospecção (não é o Kelvin respondendo à mão)", () => {
  assert.equal(ehDisparoDaProspeccao(prosp, "Boa tarde, Ana! Aqui é o Kelvin...", new Date("2026-10-30T10:00:00Z")), true);
  assert.equal(ehDisparoDaProspeccao(prosp, "outra coisa", new Date("2026-10-28T15:01:00Z")), true); // até 3 min
  assert.equal(ehDisparoDaProspeccao(prosp, "Oi, aqui é o Kelvin de novo", new Date("2026-10-29T10:00:00Z")), false);
  assert.equal(ehDisparoDaProspeccao(null, "qualquer"), false);
  // cada balão do disparo também é reconhecido
  const emBaloes = { ...prosp, wa_message: "Boa tarde, Ana! Tudo bem?\n\nAqui é o Kelvin, de Indaiatuba." };
  assert.equal(ehDisparoDaProspeccao(emBaloes, "Aqui é o Kelvin, de Indaiatuba.", new Date("2026-10-30T10:00:00Z")), true);
});

test("opção C: a Ana recebe o contexto da abordagem ativa", () => {
  const c = contextoProspeccao(prosp);
  assert.match(c, /PROSPECÇÃO ATIVA/);
  assert.match(c, /Aqui é o Kelvin/);
  assert.match(c, /encaminhar_humano/);
  assert.match(c, /Odontologia/);
  assert.match(c, /encerrar_contato/);
  assert.equal(contextoProspeccao(null), "");
});

import { diagnosticar, limparMensagem, nomeComPalavrasChave } from "../src/lib/diagnostico-perfil.ts";

const base = {
  place_id: "a", empresa: "Mais Odonto Prime | Dentista | Implante Dentário | Indaiatuba - SP", nicho: "Odontologia", cidade: "Indaiatuba",
  decisor: null, avaliacoes: 300, nota: null, site: null, instagram: "x", fotos: null, tem_descricao: null, tem_horario: null,
  responde_avaliacoes: null, termo_busca: null, posicao_busca: null, total_busca: null,
};
const concs = [
  { place_id: "b", empresa: "B", avaliacoes: 900, nota: 4.9 },
  { place_id: "c", empresa: "C", avaliacoes: 500, nota: 4.8 },
  { place_id: "d", empresa: "D", avaliacoes: 100, nota: 4.7 },
];

test("diagnóstico: posição entre os concorrentes mapeados (sem dado da busca)", () => {
  const d = diagnosticar(base, concs);
  assert.deepEqual(d.posicao && { t: d.posicao.tipo, p: d.posicao.posicao, n: d.posicao.total }, { t: "avaliacoes", p: 3, n: 4 });
  assert.ok(d.pontos_fortes.some((x) => x.includes("3º em avaliações entre as 4 clínicas odontológicas")));
  assert.ok(d.oportunidades.some((x) => x.includes("não tem site")));
  assert.ok(d.oportunidades.some((x) => x.includes("palavras-chave")));
});

test("diagnóstico: posição real da busca tem prioridade e nada é inventado", () => {
  const d = diagnosticar({ ...base, site: "s", posicao_busca: 7, total_busca: 20, termo_busca: "dentista Indaiatuba" }, concs);
  assert.equal(d.posicao?.tipo, "busca");
  assert.ok(d.oportunidades[0].includes('7º no Google Maps para "dentista Indaiatuba"'));
  assert.ok(!d.oportunidades.some((x) => x.includes("nota")));
});

test("nome com palavras-chave e limpeza da mensagem", () => {
  assert.equal(nomeComPalavrasChave("BBZ Advocacia"), false);
  assert.equal(nomeComPalavrasChave(base.empresa), true);
  assert.equal(limparMensagem('"Oi, Ana! — tudo bem?\n\nSegundo **balão**"'), "Oi, Ana! tudo bem?\n\nSegundo balão");
  assert.equal(limparMensagem("Oi, Diego.\n\nSegundo\ncom quebra\n\nTerceiro", 2), "Oi, Diego.\n\nSegundo com quebra Terceiro");
});

import { humanizar, problemasDeEstilo } from "../src/lib/estilo.ts";
import { CADENCIA, montarSequencia, nomeCurto, problemasDaSequencia } from "../src/lib/diagnostico-perfil.ts";
import { toquesRecebidos } from "../src/lib/prospeccao.ts";

test("humanizar: tira travessão, markdown e exclamação em excesso", () => {
  assert.equal(humanizar("Oi — tudo bem?"), "Oi, tudo bem?");
  assert.equal(humanizar("Uma dica simples para o perfil — responda as avaliações."), "Uma dica simples para o perfil: responda as avaliações.");
  assert.equal(humanizar("O perfil — que é bom — precisa de fotos."), "O perfil, que é bom, precisa de fotos.");
  assert.equal(humanizar("— Começo\nfim –."), "Começo\nfim.");
  assert.equal(humanizar("**Atenção** aqui!!"), "Atenção aqui!");
  assert.equal(humanizar("- item um\n- item dois"), "item um\nitem dois");
  assert.equal(humanizar("Bem-vindo à Clínica Pró-Vida"), "Bem-vindo à Clínica Pró-Vida");
});

test("problemas de estilo: pega frases prontas, travessão e emoji", () => {
  assert.deepEqual(problemasDeEstilo("Oi, tudo bem? Posso te mandar?"), []);
  const p = problemasDeEstilo("Espero que esteja bem — vamos alavancar! Show! 🚀🚀");
  assert.deepEqual(problemasDeEstilo("Aqui é a Ana, da DemandIA 🙂"), []);
  assert.ok(p.some((x) => x.includes("espero que esteja bem")));
  assert.ok(p.some((x) => x.includes("alavancar")));
  assert.ok(p.includes("tem travessão"));
  assert.ok(p.includes("mais de um emoji"));
  assert.ok(p.includes("mais de um ponto de exclamação"));
});

test("nome curto da ficha", () => {
  assert.equal(nomeCurto("Mais Odonto Prime | Dentista | Implante Dentário | Indaiatuba - SP"), "Mais Odonto Prime");
  assert.equal(nomeCurto("Clínica Consultare - Centro Médico Acessível - Unidade Campinas"), "Clínica Consultare");
  assert.equal(nomeCurto("Oliveira & Carneiro Advogados"), "Oliveira & Carneiro Advogados");
});

test("cadência padrão: 6 toques em 10 dias, alternando WhatsApp e e-mail", () => {
  assert.deepEqual(CADENCIA.map((c) => `${c.dia}${c.periodo[0]}${c.canal[0]}`), ["0mw", "0te", "2mw", "4me", "7mw", "10mw"]);
});

test("montar sequência: junta a resposta da IA com a cadência e limpa o texto", () => {
  const resp = JSON.stringify({
    toques: [
      { texto: "Tudo bem? Aqui é a Gabi, da DemandIA 🙂\n\nVi o perfil — 3º em avaliações.\n\nPosso te mandar?" },
      { assunto: "Perfil da X no Google", texto: "Diego, mandei mensagem no WhatsApp mais cedo." },
      { texto: "Tudo bem? Aqui é a Gabi de novo, da DemandIA.\n\nVi que falta o site no perfil.\n\nConseguiu ver?" },
      { assunto: "Uma coisa no perfil", texto: "Texto do segundo e-mail." },
      { texto: "Tudo bem? Aqui é a Gabi, da DemandIA. Separei uma dica rápida.\n\nResponda as avaliações.\n\nQuer o diagnóstico completo?" },
      { texto: "Tudo bem? É a Gabi, da DemandIA, de novo.\n\nNão vou insistir mais.\n\nPosso te procurar mais para frente?" },
    ],
  });
  const seq = montarSequencia("```json\n" + resp + "\n```");
  assert.equal(seq.length, 6);
  assert.equal(seq[0].texto, "Tudo bem? Aqui é a Gabi, da DemandIA 🙂\n\nVi o perfil, 3º em avaliações.\n\nPosso te mandar?");
  assert.equal(seq[1].canal, "email");
  assert.equal(seq[1].assunto, "Perfil da X no Google");
  assert.equal(seq[5].dia, 10);
  assert.deepEqual(problemasDaSequencia(seq), []);
  const comOi = seq.map((t, i) => (i === 0 ? { ...t, texto: "Oi, Diego, tudo bem? Aqui é a Gabi." } : t));
  assert.ok(problemasDaSequencia(comOi).some((p) => p.includes("não repita oi")));
  const semPergunta = seq.map((t, i) => (i === 2 ? { ...t, texto: "Vi que falta o site no perfil. Conseguiu ver?" } : t));
  assert.ok(problemasDaSequencia(semPergunta).some((p) => p.includes("pergunta tem que ir sozinha")));
  const diretoAoPonto = seq.map((t, i) => (i === 4 ? { ...t, texto: "Uma dica: responda as avaliações.\n\nQuer o diagnóstico completo?" } : t));
  const probs = problemasDaSequencia(diretoAoPonto);
  assert.ok(probs.some((p) => p.includes("toque 5: precisa de exatamente 3 balões")));
  assert.ok(probs.some((p) => p.includes("toque 5: o primeiro balão precisa ter a Gabi")));
  assert.throws(() => montarSequencia('{"toques":[{"texto":"a"}]}'), /1 toques/);
});

test("follow-up da cadência também não pausa a IA e entra no contexto da Ana", () => {
  const p = {
    empresa: "X", nicho: null, cidade: null, decisor: null, cargo_decisor: null, site: null, instagram: null, observacoes: null,
    wa_message: "Oi, tudo bem?", wa_sent_at: "2026-10-28T12:00:00Z", toque_atual: 3, ultimo_toque_em: "2026-10-30T12:30:00Z",
    sequencia: [
      { n: 0, canal: "whatsapp", texto: "Oi, tudo bem?" },
      { n: 1, canal: "email", assunto: "Perfil", texto: "Corpo do e-mail" },
      { n: 2, canal: "whatsapp", texto: "Conseguiu ver a mensagem?" },
      { n: 3, canal: "whatsapp", texto: "Ainda não enviado" },
    ],
  };
  assert.equal(ehDisparoDaProspeccao(p, "Conseguiu ver a mensagem?", new Date("2026-11-05T12:00:00Z")), true);
  assert.equal(ehDisparoDaProspeccao(p, "texto do Kelvin", new Date("2026-10-30T12:31:00Z")), true);
  assert.equal(ehDisparoDaProspeccao(p, "texto do Kelvin", new Date("2026-11-05T12:00:00Z")), false);
  const r = toquesRecebidos(p);
  assert.match(r, /E-mail \(assunto "Perfil"\)/);
  assert.match(r, /Conseguiu ver/);
  assert.doesNotMatch(r, /Ainda não enviado/);
});

import { classificarThread } from "../src/lib/outreach-email.ts";

test("e-mail: reconhece resposta, pedido para sair e e-mail devolvido", () => {
  const nosso = { id: "1", labelIds: ["SENT"], snippet: "Oi Diego" };
  const h = (from: string, subject = "Re: Perfil") => ({ headers: [{ name: "From", value: from }, { name: "Subject", value: subject }] });
  assert.equal(classificarThread([nosso]), null);
  const r = classificarThread([nosso, { id: "2", labelIds: ["INBOX"], snippet: "Pode me ligar amanh&#39;ã", internalDate: "1700000000000", payload: h("Diego <d@x.com>") }]);
  assert.equal(r?.tipo, "resposta");
  assert.equal(r?.texto, "Pode me ligar amanh'ã");
  assert.equal(classificarThread([nosso, { id: "3", snippet: "Por favor, SAIR da lista", payload: h("d@x.com") }])?.tipo, "optout");
  assert.equal(classificarThread([nosso, { id: "4", snippet: "não tenho interesse", payload: h("d@x.com") }], ["não tenho interesse"])?.tipo, "optout");
  assert.equal(classificarThread([nosso, { id: "5", snippet: "Address not found", payload: h("Mail Delivery Subsystem <mailer-daemon@googlemail.com>") }])?.tipo, "bounce");
});

test("MIME com List-Unsubscribe quando tem remetente", () => {
  assert.match(buildMime("a@b.com", "Oi", "Corpo", "eu@gmail.com"), /List-Unsubscribe: <mailto:eu@gmail.com\?subject=sair>/);
});

import { promptRevisaoSequencia, promptSequencia } from "../src/lib/diagnostico-perfil.ts";

test("copy: a Ana escreve com SPIN e um ângulo por toque, e o revisor confere tudo", () => {
  const d = diagnosticar(base, concs);
  const p = promptSequencia(base, d);
  assert.match(p, /SPIN/);
  assert.match(p, /Reciprocidade/);
  assert.match(p, /Ângulo: Despedida/);
  const seq = montarSequencia(JSON.stringify({ toques: [1, 2, 3, 4, 5, 6].map((n) => ({ assunto: `A${n}`, texto: `Texto ${n}` })) }));
  const r = promptRevisaoSequencia(base, d, seq);
  assert.match(r, /Checklist da revisão/);
  assert.match(r, /Mais Odonto Prime/);
  assert.doesNotMatch(r, /Implante Dentário \|/);
});

import { emailHtml } from "../src/lib/outreach-email.ts";

test("e-mail: vai em texto e HTML, com assinatura com foto e sem citar nome da equipe", () => {
  const corpo = comRodape("Oi, tudo bem?\n\nVi o perfil de vocês.");
  const mime = buildMime("a@b.com", "Oi", corpo, "eu@gmail.com");
  assert.match(mime, /multipart\/alternative/);
  assert.match(mime, /text\/plain/);
  assert.match(mime, /text\/html/);
  const html = emailHtml(corpo);
  assert.match(html, /<img src="https:\/\/portal\.demandhub\.com\.br\/brand\/gabi-email\.jpg"/);
  assert.match(html, /Consultora estratégica de negócios/);
  assert.match(html, /wa\.me\/5519988259883/);
  assert.match(html, /font-size:11px[^>]*>Se não quiser mais receber/);
  assert.doesNotMatch(html, /<p[^>]*>Ana<br>DemandIA/);
});

test("estilo: nunca cita o nome do Kelvin para o lead", () => {
  assert.ok(problemasDeEstilo("O Kelvin faz o diagnóstico").some((p) => p.includes("kelvin")));
});

import { handleInstagram, linkPrevia, montarSite, promptDirect, semSiteProprio } from "../src/lib/extras.ts";

test("extras: site de diretório conta como sem site próprio", () => {
  assert.equal(semSiteProprio(null), true);
  assert.equal(semSiteProprio("https://mechameaqui.com.br/shopping-dos-animais"), true);
  assert.equal(semSiteProprio("https://www.instagram.com/x/"), true);
  assert.equal(semSiteProprio("https://bbzadvocacia.com.br/"), false);
  assert.equal(handleInstagram("https://www.instagram.com/bbzadv/"), "bbzadv");
  assert.equal(handleInstagram("@clinica.sorriso"), "clinica.sorriso");
});

test("extras: prévia de site monta com dados reais e sem travessão", () => {
  const raw = JSON.stringify({
    titulo: "Seu sorriso — cuidado de perto",
    subtitulo: "Atendimento próximo em Indaiatuba.",
    cta: "Agendar consulta",
    sobre: "Atendemos com calma.",
    servicos: [{ titulo: "Limpeza", texto: "Rotina." }, { titulo: "Clareamento", texto: "Seguro." }, { titulo: "Implante", texto: "Planejado." }],
    diferenciais: ["Perto do centro"],
    paleta: "verde",
  });
  const s = montarSite(base, raw, "abc12345");
  assert.equal(s.token, "abc12345");
  assert.equal(s.paleta, "verde");
  assert.equal(s.servicos.length, 3);
  assert.doesNotMatch(s.titulo, /[—–]/);
  assert.equal(s.nota, base.nota);
  assert.throws(() => montarSite(base, "{}"));
  assert.match(linkPrevia("abc12345", "https://x.app/"), /^https:\/\/x\.app\/previa\/abc12345$/);
});

test("extras: Direct apresenta a Gabi e não cita o Kelvin", () => {
  const p = promptDirect(base, diagnosticar(base, concs));
  assert.match(p, /aqui é a Gabi, da DemandIA/);
  assert.doesNotMatch(p, /Kelvin/);
});

test("sequência: toque 1 sem apresentação vira problema", () => {
  const seq = montarSequencia(JSON.stringify({ toques: [1, 2, 3, 4, 5, 6].map((n) => ({ assunto: `A${n}`, texto: `Texto ${n}` })) }));
  assert.ok(problemasDaSequencia(seq).some((p) => p.includes("toque 1: o primeiro balão precisa ter a Gabi")));
});

import { pareceRespostaAutomatica } from "../src/lib/prospeccao.ts";

test("resposta automática da empresa não conta como resposta", () => {
  assert.equal(pareceRespostaAutomatica("Olá! Seja muito bem-vindo (a) à *AS Odontologia* 😷\nSorrir é o primeiro passo\n*Em que Posso te ajudar?*", 5), true);
  assert.equal(pareceRespostaAutomatica("Bom dia, sou a assistente virtual da *Líbano Imóveis*.\n\nSeu protocolo de atendimento é: *261029461637*.", 9999), true);
  assert.equal(pareceRespostaAutomatica("Escolha uma opção:\n1 - Financeiro\n2 - Agendamento", null), true);
  assert.equal(pareceRespostaAutomatica("Nosso horário de atendimento é de segunda a sexta, das 8h às 18h.", 3600), true);
  assert.equal(pareceRespostaAutomatica("Sou a Jenyffer, da equipe da Cangiani Advocacia. Estou acompanhando seu atendimento. Que bom ter você aqui 😊 Se já for nosso cliente, me avise. Qual assunto você quer resolver?", 45), true);
  assert.equal(pareceRespostaAutomatica("👨🏻‍💻 Vou te transferir para o nosso atendente.\n\nSó um momento.", 900), true);
  assert.equal(pareceRespostaAutomatica("Olá! 👋 Seja bem-vindo(a) ao Filipe Ramasco Advocacia Trabalhista.\n\nPara melhor atendê-lo(a), por favor, informe seu nome e nos conte brevemente sobre o seu caso.", 3), true);
  assert.equal(pareceRespostaAutomatica("*Dentista 24 Horas Campinas* 😊\n\nNão atendemos convênios.\n\nMe conta: \nPrecisa de atendimento com urgência?\n\nQual é o seu caso?", 4), true);
  // gente de verdade
  assert.equal(pareceRespostaAutomatica("Oi Ana, pode mandar sim", 300), false);
  assert.equal(pareceRespostaAutomatica("Bom dia! Como posso ajudar?", 3600), false); // saudação genérica muito depois do envio: é pessoa
  assert.equal(pareceRespostaAutomatica("Quanto custa?", 20), false);
});

import { extractMedia, parseWebhook } from "../src/lib/evolution.ts";

test("mídia: pega áudio, imagem e documento que o Evolution GO manda em base64", () => {
  const a = extractMedia({ base64: "T2dnUw==", audioMessage: { mimetype: "audio/ogg; codecs=opus", PTT: true } });
  assert.equal(a?.tipo, "audio");
  assert.match(a!.mimetype, /audio\/ogg/);
  const i = extractMedia({ base64: "abc", imageMessage: { mimetype: "image/jpeg", caption: "meu cartão" } });
  assert.equal(i?.tipo, "imagem");
  assert.equal(i?.legenda, "meu cartão");
  const d = extractMedia({ base64: "abc", documentMessage: { mimetype: "application/pdf", fileName: "proposta.pdf" } });
  assert.equal(d?.nome, "proposta.pdf");
  assert.equal(extractMedia({ conversation: "oi" }), undefined);
  const msg = parseWebhook({ event: "Message", data: { Info: { ID: "1", Chat: "5519988961006@s.whatsapp.net" }, Message: { base64: "abc", imageMessage: { mimetype: "image/png" } } } });
  assert.equal(msg?.messageType, "imageMessage");
  assert.equal(msg?.media?.tipo, "imagem");
});

import { separarEmBaloes } from "../src/lib/diagnostico-perfil.ts";
test("WhatsApp num bloco só vira 3 balões: apresentação, conteúdo e pergunta", () => {
  const t = "Tudo bem? Aqui é a Ana de novo, da DemandIA 😊 Te chamei esses dias sobre o perfil da Agrofera no Google e fiquei pensando numa coisa. Não encontramos Instagram ligado ao perfil, e isso pode tirar um canal de contato. Como vocês cuidam disso hoje?";
  assert.equal(
    separarEmBaloes(t),
    "Tudo bem? Aqui é a Ana de novo, da DemandIA 😊 Te chamei esses dias sobre o perfil da Agrofera no Google e fiquei pensando numa coisa.\n\nNão encontramos Instagram ligado ao perfil, e isso pode tirar um canal de contato.\n\nComo vocês cuidam disso hoje?",
  );
  const pronto = "Tudo bem? Aqui é a Ana.\n\nConteúdo.\n\nPosso?";
  assert.equal(separarEmBaloes(pronto), pronto);
});

import { ajustarTempo } from "../src/lib/outreach-email.ts";
test("e-mails seguintes não dizem que o WhatsApp foi hoje cedo", () => {
  assert.equal(ajustarTempo("Sou a Ana. Te chamei no WhatsApp hoje cedo.", 3), "Sou a Ana. Te chamei no WhatsApp esses dias.");
  assert.equal(ajustarTempo("Te chamei no WhatsApp hoje cedo.", 1), "Te chamei no WhatsApp hoje cedo.");
});

test("e-mail não sai no feriado nem no sábado", () => {
  const cfg = { send_days: [1, 2, 3, 4, 5, 6], send_start_hour: 9, send_end_hour: 18 };
  assert.equal(dentroDaJanela(cfg, new Date("2026-11-02T13:00:00Z")), false); // Finados
  assert.equal(dentroDaJanela(cfg, new Date("2026-10-31T13:00:00Z")), false); // sábado
  assert.equal(dentroDaJanela(cfg, new Date("2026-11-03T13:00:00Z")), true); // terça
});

test("robôs vistos em 30/10 contam como resposta automática", () => {
  for (const m of [
    "Desculpe, “Perfeito” não está entre as opções.",
    "Essa resposta é inválida, por favor, siga as orientações da mensagem anterior.",
    "Olá, podemos continuar seu atendimento?",
    "Não posso ajudar com esse assunto específico. Aqui atendemos apenas questões relacionadas aos nossos serviços.",
    "Vou encerrar seu atendimento por aqui para não te atrapalhar.",
    "Ultima tentativa, caso não responda, sua conversa será encerrada.",
    "De 0 a 10, qual sua nota para o atendimento que você recebeu hoje?",
    "Para agilizar o atendimento, informe seu nome completo e CPF, por favor.",
  ]) assert.ok(pareceRespostaAutomatica(m, 600), m);
  for (const m of [
    "Bom dia, tudo bem? Sou a Joyce, vou dar continuidade em seu atendimento. Poderia encaminhar um e-mail para contato@x.com.br",
    "Bom dia! Vamos encaminhar para os responsáveis",
    "Pode enviar aqui que eu reforço com o setor.",
  ]) assert.ok(!pareceRespostaAutomatica(m, 600), m);
});

test("balões: pergunta sozinha no fim, no máximo 3, e número com ponto não quebra", () => {
  assert.equal(
    separarEmBaloes("Tudo bem? Aqui é a Ana 😊\n\nA gente ajuda empresas de Indaiatuba.\n\nVocês estão em 4º, com 514 avaliações. Posso te mandar a análise?"),
    "Tudo bem? Aqui é a Ana 😊 A gente ajuda empresas de Indaiatuba.\n\nVocês estão em 4º, com 514 avaliações.\n\nPosso te mandar a análise?",
  );
  const r = separarEmBaloes("Tudo bem? Aqui é a Ana, da DemandIA 😊 Fiz uma análise rápida da Consultare. Vocês são 1º com 2.795 avaliações. Posso te mandar?");
  assert.ok(r.includes("2.795"), r);
  assert.equal(r.split("\n\n").length, 3);
});

import { extrairContatos } from "../src/lib/enriquecer.ts";
import { emailsNoTexto } from "../src/lib/rascunho-email.ts";
test("site: acha o e-mail do próprio domínio e o Instagram", () => {
  const html = `<a href="mailto:joao@gmail.com">x</a> contato@clinicax.com.br <img src="logo@2x.png"> <a href="https://www.instagram.com/clinicax/">ig</a> <a href="https://instagram.com/p/abc">post</a>`;
  const c = extrairContatos(html, "https://www.clinicax.com.br/");
  assert.equal(c.emails[0], "contato@clinicax.com.br");
  assert.ok(!c.emails.includes("logo@2x.png"));
  assert.equal(c.instagram, "https://www.instagram.com/clinicax/");
});

test("conversa: pega o e-mail que a recepção passou", () => {
  assert.deepEqual(
    emailsNoTexto("Pode enviar nesse e-mail: luanna.lima@bbzadvocacia.com.br / marjorie.camilo@bbzadvocacia.com.br."),
    ["luanna.lima@bbzadvocacia.com.br", "marjorie.camilo@bbzadvocacia.com.br"],
  );
  assert.deepEqual(emailsNoTexto("Bom dia, tudo bem?"), []);
});

import { leadsDosItens, nichoDoTermo, proximasBuscas, todasAsBuscas } from "../src/lib/auto.ts";
test("automática: buscas em rodízio por cidade e termo, dando a volta", () => {
  const nichos = [{ nicho: "Odontologia", termos: ["dentista"] }, { nicho: "Advocacia", termos: ["advogado"] }];
  const a = proximasBuscas(["Itu", "Salto"], nichos, 0, 3);
  assert.deepEqual(a.buscas.map((b) => b.termo), ["dentista Itu", "advogado Itu", "dentista Salto"]);
  const b = proximasBuscas(["Itu", "Salto"], nichos, a.cursor, 3);
  assert.deepEqual(b.buscas.map((x) => x.termo), ["advogado Salto", "dentista Itu", "advogado Itu"]);
});

test("automática: item do Google Maps vira lead com nicho, posição e total da busca", () => {
  assert.equal(nichoDoTermo("clínica odontológica Campinas", []), "Odontologia");
  const leads = leadsDosItens(
    [
      { placeId: "a", title: "Clínica A", city: "Itu", phone: "+55 11 99999-0000", searchString: "dentista Itu", rank: 1, reviewsCount: 50, reviews: [{ responseFromOwnerText: "obrigado" }, {}] },
      { placeId: "b", title: "Clínica B", searchString: "dentista Itu", rank: 2, permanentlyClosed: true },
    ],
    [{ nicho: "Odontologia", termos: ["dentista"] }],
  );
  assert.equal(leads.length, 1);
  assert.equal(leads[0].nicho, "Odontologia");
  assert.equal(leads[0].total_busca, 2);
  assert.equal(leads[0].responde_avaliacoes, 50);
});

import { passaNosFiltros } from "../src/lib/auto.ts";
test("automática: estado entra na busca e filtros de site, nota e avaliações", () => {
  const a = proximasBuscas(["Itu"], [{ nicho: "Odontologia", termos: ["dentista"] }], 0, 1, "SP");
  assert.equal(a.buscas[0].termo, "dentista Itu SP");
  const l = { site: null, nota: 4.2, avaliacoes: 40 };
  assert.equal(passaNosFiltros(l, null), true);
  assert.equal(passaNosFiltros(l, { so_com_site: true }), false);
  assert.equal(passaNosFiltros(l, { nota_min: 4.5 }), false);
  assert.equal(passaNosFiltros(l, { avaliacoes_min: 10, avaliacoes_max: 300 }), true);
  assert.equal(passaNosFiltros(l, { avaliacoes_max: 30 }), false);
});

test("prospecção: 1º contato com áudio deixa a análise como pendente", () => {
  const base = {
    empresa: "X", nicho: null, cidade: null, decisor: null, cargo_decisor: null, site: null, instagram: null, observacoes: null,
    wa_message: "Oi, bom dia! 😊\n\nTudo bem?\n\n[Áudio da Ana] Oi, prazer, aqui é a Ana, da DemandIA.",
    wa_sent_at: "2026-11-04T11:00:00Z", ultimo_toque_em: "2026-11-04T11:00:00Z",
    sequencia: [
      { n: 0, canal: "whatsapp", texto: "Fiz uma análise do perfil: vocês aparecem em 7º no Google." },
      { n: 1, canal: "whatsapp", texto: "Conseguiu ver a mensagem?" },
    ],
  };
  const p0 = { ...base, toque_atual: 0 };
  const r0 = toquesRecebidos(p0);
  assert.match(r0, /áudio seu/);
  assert.doesNotMatch(r0, /7º no Google/);
  assert.match(contextoProspeccao(p0 as never), /AINDA NÃO foi enviada[\s\S]*7º no Google/);
  // Depois que a análise saiu (toque 1), ela aparece como recebida e some o aviso de pendente
  const p1 = { ...base, toque_atual: 1 };
  assert.match(toquesRecebidos(p1), /7º no Google/);
  assert.doesNotMatch(contextoProspeccao(p1 as never), /AINDA NÃO foi enviada/);
  assert.equal(ehDisparoDaProspeccao(p0, "Tudo bem?", new Date("2026-11-05T12:00:00Z")), true);
});

import { systemPrompt } from "../src/lib/prompt.ts";

test("prospecção: prompt sem entrevista/BANT e com convite de 2 horários; inbound mantém o BANT", () => {
  const lead = { id: "x", phone: "5519999999999", nome: null, empresa: null, segmento: null, email: null, faturamento_mensal: null, autoridade: null, dores: [], necessidade_resumo: null, prazo: null, bant_score: 0, status: "novo" } as never;
  const now = new Date("2026-11-04T15:00:00Z");
  const p = systemPrompt(lead, null, now, prosp as never);
  assert.doesNotMatch(p, /Critérios BANT/);
  assert.doesNotMatch(p, /Acolher e descobrir o negócio/);
  assert.match(p, /Sem entrevista/);
  assert.match(p, /DOIS horários reais/);
  assert.match(p, /nunca "enviei"/);
  const i = systemPrompt(lead, null, now, null);
  assert.match(i, /Critérios BANT/);
  assert.doesNotMatch(i, /Sem entrevista/);
});

import { pareceRespostaAutomatica as auto } from "../src/lib/prospeccao.ts";

test("04/11: boas-vindas de robô fora dos 90s e 'não temos interesse' de gente", () => {
  assert.equal(auto("Ortosol agradece seu contato. Como podemos ajudar?", 14000), true);
  assert.equal(auto("Olá! Damos as boas-vindas ao consultório da Dra. Priscilla Benfica", 1500), true);
  assert.equal(auto("Olá! Sou a Dra. Jéssica Carvalho. 😊 Se eu não responder imediatamente, é possível que esteja realizando um atendimento.", 300), true);
  assert.equal(auto("Olá, Ana! Obrigada pelo contato, mas no momento não temos interesse nesse tipo de serviço.", 30), false);
  assert.equal(auto("Bom dia!!! Não tenho interesse", 30), false);
  assert.equal(auto("Sim", 30), false);
});

test("07/12: buscas intercaladas pelo peso, com cidades por nicho", () => {
  const nichos = [
    { nicho: "Atacado", termos: ["atacadista"], cidades: ["São Paulo", "Campinas", "Sorocaba", "Ribeirão Preto"], peso: 3 },
    { nicho: "Academia", termos: ["academia"], peso: 1 },
  ];
  const t = todasAsBuscas(["Indaiatuba", "Itu"], nichos, "SP");
  assert.equal(t.length, 6);
  assert.deepEqual(t.slice(0, 4).map((b) => b.nicho), ["Atacado", "Academia", "Atacado", "Atacado"]);
  assert.equal(t.filter((b) => b.nicho === "Academia").map((b) => b.cidade).join(","), "Indaiatuba,Itu");
  assert.equal(t[0].termo, "atacadista São Paulo SP");
});

test("12/12: chave da IA com janela programada e exceções", async () => {
  const { estaLigada, iaLigada, _definirCache } = await import("../src/lib/ia-controle.ts");
  const base = { ligado: false, janela_inicio: "2026-12-14T11:30:00Z", janela_fim: "2026-12-14T22:00:00Z", excecoes: ["sequencia_ana"] };
  assert.equal(estaLigada(base, new Date("2026-12-14T12:00:00Z")), true);
  assert.equal(estaLigada(base, new Date("2026-12-13T12:00:00Z")), false);
  assert.equal(estaLigada({ ...base, ligado: true }, new Date("2026-12-13T12:00:00Z")), true);
  _definirCache({ ...base, janela_inicio: null, janela_fim: null });
  assert.equal(await iaLigada(), false);
  assert.equal(await iaLigada("followup"), false);
  assert.equal(await iaLigada("sequencia_ana"), true);
  _definirCache(undefined);
});

test("12/12: tira saudação repetida do WhatsApp da sequência", async () => {
  const { semSaudacao } = await import("../src/lib/diagnostico-perfil.ts");
  assert.equal(semSaudacao("Oi, tudo bem? Tudo bem? Aqui é a Gabi"), "Tudo bem? Aqui é a Gabi");
  assert.equal(semSaudacao("Oi, boa tarde! 🙂 Tudo bem? Aqui é a Gabi"), "Tudo bem? Aqui é a Gabi");
  assert.equal(semSaudacao("Tudo bem? Aqui é a Gabi"), "Tudo bem? Aqui é a Gabi");
});

test("14/12: aviso de QR Code na queda e depois a cada 2h", async () => {
  const { shouldAlertQr } = await import("../src/lib/whatsapp-health.ts");
  const agora = new Date("2026-12-14T15:00:00Z");
  assert.equal(shouldAlertQr(null, agora), true);
  assert.equal(shouldAlertQr("2026-12-14T14:00:00Z", agora), false);
  assert.equal(shouldAlertQr("2026-12-14T08:59:00Z", agora), true);
});

test("14/12: ligações automáticas — horário de montar a fila e telefone do Callface", async () => {
  const { horaDeMontar, telefoneCallface } = await import("../src/lib/ligacoes-auto.ts");
  const cfg = { hora: "08:30", dias: [1, 2, 3, 4, 5], ultimo_dia: null as string | null };
  // terça 15/12 08:20 BRT = 11:20Z -> ainda não
  assert.equal(horaDeMontar(cfg, new Date("2026-12-15T11:20:00Z")).ok, false);
  // 08:31 -> sim
  const r = horaDeMontar(cfg, new Date("2026-12-15T11:31:00Z"));
  assert.equal(r.ok, true);
  assert.equal(r.hoje, "2026-12-15");
  // já montou hoje -> não
  assert.equal(horaDeMontar({ ...cfg, ultimo_dia: "2026-12-15" }, new Date("2026-12-15T12:00:00Z")).ok, false);
  // sábado -> não
  assert.equal(horaDeMontar(cfg, new Date("2026-12-19T12:00:00Z")).ok, false);
  assert.equal(telefoneCallface("5511963608302"), "11963608302");
  assert.equal(telefoneCallface("551540038728"), "1540038728");
});

test("14/12: histórico da ligação automática traz o que aconteceu e o objetivo", async () => {
  const { montarHistorico, saudacaoAgora } = await import("../src/lib/ligacoes-auto.ts");
  const h = montarHistorico(
    { temperatura: "quente", temperatura_motivo: "Perguntou o custo", contexto: { resumo: "Pediu valores", objetivo_ligacao: "Marcar a consultoria esta semana" } },
    "📞 Ligação 01/12 10:00: Retorno combinado\nPediu para ligar depois\nGravação: https://x/y.mp3",
  );
  assert.match(h, /O que já aconteceu: Pediu valores/);
  assert.match(h, /Última ligação: .*Pediu para ligar depois/);
  assert.doesNotMatch(h, /https:\/\/x/);
  assert.match(h, /Objetivo desta ligação: Marcar a consultoria esta semana/);
  assert.match(montarHistorico({ temperatura: "morno", temperatura_motivo: null, contexto: null }, null), /consultoria gratuita de 20 minutos/);
  assert.equal(saudacaoAgora(new Date("2026-12-15T11:30:00Z")), "bom dia");
  assert.equal(saudacaoAgora(new Date("2026-12-15T16:00:00Z")), "boa tarde");
});

test("14/12: histórico da ligação sem nome do Kelvin e sem 'diagnóstico'", async () => {
  const { limparRegras } = await import("../src/lib/ligacoes-auto.ts");
  const t = limparRegras("falar com a Marcia e combinar um horário com o Kelvin para apresentar o diagnóstico em 20 a 30 minutos");
  assert.doesNotMatch(t, /Kelvin|diagn/i);
  assert.match(t, /nosso especialista/);
  assert.match(t, /consultoria gratuita/);
  assert.match(t, /20 minutos/);
});

test("14/12: relatório do dia às 12h30 e 18h, uma vez cada", async () => {
  const { qualRelatorio } = await import("../src/lib/relatorio-dia.ts");
  assert.equal(qualRelatorio(new Date("2026-12-15T15:20:00Z"), {}).tipo, null); // 12h20
  assert.equal(qualRelatorio(new Date("2026-12-15T15:31:00Z"), {}).tipo, "meio"); // 12h31
  assert.equal(qualRelatorio(new Date("2026-12-15T15:41:00Z"), { dia: "2026-12-15", meio: true }).tipo, null);
  assert.equal(qualRelatorio(new Date("2026-12-15T17:01:00Z"), { dia: "2026-12-15", meio: true }).tipo, "tarde"); // 14h01
  assert.equal(qualRelatorio(new Date("2026-12-15T21:01:00Z"), { dia: "2026-12-15", meio: true, tarde: true }).tipo, "fim"); // 18h01
  assert.equal(qualRelatorio(new Date("2026-12-15T21:11:00Z"), { dia: "2026-12-15", meio: true, tarde: true, fim: true }).tipo, null);
  assert.equal(qualRelatorio(new Date("2026-12-16T15:31:00Z"), { dia: "2026-12-15", meio: true, fim: true }).tipo, "meio"); // outro dia
  assert.equal(qualRelatorio(new Date("2026-12-20T15:31:00Z"), {}).tipo, null); // domingo
});

test("14/12: fechamento do dia às 20h30", async () => {
  const { qualRelatorio } = await import("../src/lib/relatorio-dia.ts");
  assert.equal(qualRelatorio(new Date("2026-12-15T23:20:00Z"), { dia: "2026-12-15", meio: true, fim: true }).tipo, null); // 20h20
  assert.equal(qualRelatorio(new Date("2026-12-15T23:31:00Z"), { dia: "2026-12-15", meio: true, fim: true }).tipo, "fecho"); // 20h31
  assert.equal(qualRelatorio(new Date("2026-12-15T23:41:00Z"), { dia: "2026-12-15", meio: true, fim: true, fecho: true }).tipo, null);
});

test("16/12: telefone do Callface põe o 9 no celular que veio sem", async () => {
  const { telefoneCallface } = await import("../src/lib/ligacoes-auto.ts");
  assert.equal(telefoneCallface("551999345557"), "19999345557"); // celular sem o 9
  assert.equal(telefoneCallface("551939345557"), "1939345557"); // fixo (começa com 3)
  assert.equal(telefoneCallface("5511963608302"), "11963608302");
  assert.equal(telefoneCallface("1937435000"), "1937435000"); // fixo fica igual
});

test("16/12: alerta de ligações que não completam", async () => {
  const { deveAlertarLigacoes } = await import("../src/lib/ligacoes-auto.ts");
  const env = ["2026-12-17T11:31:00Z", "2026-12-17T11:33:00Z", "2026-12-17T11:41:00Z", "2026-12-17T11:43:00Z", "2026-12-17T11:51:00Z", "2026-12-17T11:53:00Z"];
  assert.equal(deveAlertarLigacoes(env, 0, new Date("2026-12-17T12:20:00Z")), false); // menos de 1h
  assert.equal(deveAlertarLigacoes(env, 0, new Date("2026-12-17T12:35:00Z")), true);
  assert.equal(deveAlertarLigacoes(env, 2, new Date("2026-12-17T12:35:00Z")), false); // teve ligação
  assert.equal(deveAlertarLigacoes(env.slice(0, 3), 0, new Date("2026-12-17T12:35:00Z")), false); // poucos
});
