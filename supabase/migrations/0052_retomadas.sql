-- 30/11/2026 (Kelvin): a auditoria de novembro (leads mornos e quentes que estavam ficando para trás) dentro do CRM.
-- Aparece em Comercial › Time Comercial IA › Funil e contatos › Retomadas. Só o dono vê; ele marca o que já foi feito.
create table if not exists public.comercial_retomadas (
  id bigserial primary key,
  auditoria text not null default 'novembro-2026',
  ordem int not null default 0,
  empresa text not null,
  telefone text,
  temperatura text,
  grupo text,
  disse text,
  proximo_passo text,
  quando text,
  situacao text,
  feito boolean not null default false,
  nota_kelvin text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index if not exists comercial_retomadas_aud_tel on public.comercial_retomadas (auditoria, telefone);
alter table public.comercial_retomadas enable row level security;
drop policy if exists comercial_retomadas_dono_ver on public.comercial_retomadas;
create policy comercial_retomadas_dono_ver on public.comercial_retomadas for select to authenticated using (public.meu_papel() = 'dono');
drop policy if exists comercial_retomadas_dono_editar on public.comercial_retomadas;
create policy comercial_retomadas_dono_editar on public.comercial_retomadas for update to authenticated using (public.meu_papel() = 'dono') with check (public.meu_papel() = 'dono');
revoke all on public.comercial_retomadas from anon;
grant select, update (feito, nota_kelvin, atualizado_em) on public.comercial_retomadas to authenticated;

insert into public.comercial_retomadas (ordem, empresa, telefone, temperatura, grupo, disse, proximo_passo, quando, situacao) values
  (1, 'A&R Construções e Reformas', '5511963608302', 'Quente', 'Ligar 01/12', 'Atendida pela Gabi (ligação 26/11 + WhatsApp). Fatura uns R$ 100 mil/mês, retomando desde junho; dois decisores; querem captar clientes no residencial e no corporativo "a todo vapor". Têm agência com contrato perto de vencer. Faltou fechar horário e e-mail.', 'WhatsApp 9h25 avisando da ligação + ligação Callface às 10h. Objetivo: consultoria com o Kelvin ainda esta semana', '01/12 9h25 e 10h', 'Programado + campanha Callface'),
  (2, 'SR Elétrica e Climatização', '5519989866190', 'Quente', 'Ligar 01/12', 'Perguntou "qual investimento?" e pediu para enviar por aqui (18/11). Depois sumiu.', 'Ligação Callface: responder que o valor sai da consultoria de 20 min', '01/12 10h', 'Campanha Callface'),
  (3, 'Dentarys Odontologia (Juliana)', '5519996465384', 'Quente', 'Ligar 01/12', 'Topou conversar "amanhã às 9" (09/11), mas o horário nunca foi fechado.', 'Ligação Callface para fechar horário e e-mail', '01/12 10h', 'Campanha Callface'),
  (4, 'Buffet Moleka Fest (Cláudia)', '5519991152928', 'Quente', 'Ligar 01/12', 'Marcou conversa para 23/11 às 10h e a reunião não aconteceu por falha nossa. Já pedimos desculpa em 28/11, sem resposta.', 'Ligação começando pela desculpa e oferecendo novo horário', '01/12 10h', 'Campanha Callface'),
  (5, 'Letec Controle de Pragas (Hildo)', '5511977638660', 'Morno', 'Ligar 01/12', 'Responsável. Disse "pode deixar que eu chamo você" e "hoje estou na rua" (18 e 19/11).', 'Ligação Callface', '01/12 10h', 'Campanha Callface'),
  (6, 'Lanza Imóveis', '5519998052853', 'Morno', 'Ligar 01/12', 'Perguntaram "como posso fazer para melhorar?", mas o responsável não tinha horário. Estava marcado como desqualificado.', 'Ligação pedindo para falar com o responsável', '01/12 10h', 'Campanha Callface'),
  (7, 'Rotisserie Della Mamma (Rafael)', '5511984678463', 'Morno', 'Ligar 01/12', 'A equipe indicou o Rafael como responsável (26/11), mas o material foi para o número da loja. Ele nunca foi contatado direto.', 'Primeira ligação direta', '01/12 10h', 'Campanha Callface'),
  (8, 'Clínica Ito (Dr. Benê)', '5519974091188', 'Morno', 'Ligar 01/12', 'Pediu um vídeo de apresentação; diz que nunca teve agenda vazia.', 'Ligação Callface', '01/12 10h', 'Campanha Callface'),
  (9, 'Neo Onco', '551938254580', 'Morno', 'Ligar 01/12', 'Recepção passou para o administrativo/financeiro.', 'Ligação pedindo o administrativo', '01/12 10h', 'Campanha Callface'),
  (10, 'One Studios (Viviane)', '5519992513255', 'Morno', 'Ligar 01/12', 'A assistente encaminhou para a Viviane, responsável comercial.', 'Ligação pedindo a Viviane', '01/12 10h', 'Campanha Callface'),
  (11, 'Rede Pizza Pré-Assada Paraíso', '5535999048837', 'Morno', 'Ligar 01/12', 'Respondeu "pode sim" e parou.', 'Ligação Callface', '01/12 10h', 'Campanha Callface'),
  (12, 'Agro Carioca (Luciana)', '5519993066178', 'Morno', 'Ligar 01/12', 'Ligação: combinou falar com a Luciana em 26/11 à tarde. Ninguém ligou.', 'Ligação Callface pedindo desculpa', '01/12 14h20', 'Campanha de retornos'),
  (13, 'Cozinha do Rica (Lana)', '551933183096', 'Morno', 'Ligar 01/12', 'Ligação: combinou ligar 27/11 às 10h para falar com a Lana. Ninguém ligou.', 'Ligação Callface', '01/12 14h20', 'Campanha de retornos'),
  (14, 'Clínica Climedis Sorocaba', '551532323649', 'Morno', 'Ligar 01/12', 'Ligação: combinou ligar 27/11 às 16h. Ninguém ligou.', 'Ligação Callface', '01/12 14h20', 'Campanha de retornos'),
  (15, 'Três Patinhas Pet Shop (Francisco)', '5519986093772', 'Morno', 'Ligar 01/12', 'Ligação: combinou ligar 27/11 às 19h com o Francisco. Ninguém ligou.', 'Ligação Callface', '01/12 14h20', 'Campanha de retornos'),
  (16, 'Hey Ho! Travel Store (Rodrigo)', '551938352449', 'Morno', 'Ligar 01/12', 'Ligação: combinou ligar esta semana depois do meio-dia com o Rodrigo.', 'Ligação Callface', '01/12 14h20', 'Campanha de retornos'),
  (17, 'Infinitz Buffet', '5519994730526', 'Morno', 'Mensagem 01/12', '"Não consigo falar nesta semana, entre em contato na próxima." A Gabi prometeu voltar 01/12 às 9h30, mas nada estava agendado.', 'WhatsApp (Gabi)', '01/12 09:30', 'Programado'),
  (18, 'Let''s Eat Indaiatuba', '551933922672', 'Morno', 'Mensagem 01/12', 'Sem retomada desde 24/11.', 'WhatsApp (Marina)', '01/12 09:30', 'Programado'),
  (19, 'Clínica Equiphe', '5519992421813', 'Morno', 'Mensagem 01/12', 'A responsável do administrativo voltava de férias em 30/11. A retomada prometida para 30/11 não aconteceu.', 'WhatsApp (Gabi)', '01/12 09:35', 'Programado'),
  (20, 'Clínica do Rogério (sistema Feegow)', '551540038728', 'Quente', 'Mensagem 01/12', 'Perguntou se integramos com o Feegow via API (30/11). A Gabi ficou de confirmar com o especialista.', 'WhatsApp convidando para ver o Feegow ao vivo com o Kelvin. Kelvin: ter a resposta sobre o Feegow pronta', '01/12 09:40', 'Programado'),
  (21, 'Marcia Paccor Decoração de Eventos', '5519981291125', 'Quente', 'Mensagem 01/12', '"Qual o custo?" e "te chamo amanhã e combinamos" (23/11). Não voltou.', 'WhatsApp (Gabi)', '01/12 09:45', 'Programado'),
  (22, 'Lu Cestas & Presentes', '5527988276943', 'Morno', 'Mensagem 01/12', 'Topou o bate-papo, mas sugerimos um dia de feriado.', 'WhatsApp (Marina)', '01/12 09:50', 'Programado'),
  (23, 'Odontologia Tridont (Isabel)', '5511991289981', 'Morno', 'Mensagem 01/12', '"Fico no aguardo" depois do diagnóstico (23/11).', 'WhatsApp (Gabi)', '01/12 09:55', 'Programado'),
  (24, 'Dra. Larissa Avelino (odontologia)', '5519989923124', 'Morno', 'Mensagem 01/12', 'Ligação 26/11: pediu as informações no WhatsApp para mostrar à responsável. O material foi, ela não respondeu e não havia follow-up.', 'WhatsApp (Gabi)', '01/12 10:30', 'Programado'),
  (25, 'Dra. Melissa Zákia (endocrinologia)', '5519991599565', 'Morno', 'Mensagem 01/12', 'Ligação 25/11 cortando; ela pediu para seguir pelo WhatsApp. Material foi, sem resposta e sem follow-up.', 'WhatsApp (Gabi)', '01/12 10:35', 'Programado'),
  (26, 'AC Solution Ar Condicionado (Jackson)', '5519974170101', 'Morno', 'Mensagem 01/12', 'Ligação 26/11: o dono mora nos EUA; Leonardo (administrativo) passou o WhatsApp do Jackson, diretor-geral.', 'WhatsApp (Gabi) para o Jackson', '01/12 10:40', 'Programado'),
  (27, 'Donelita Locações de Utensílios', '5519989218687', 'Quente', 'Kelvin responde', 'Pediu site, cases e valores e perguntou "cadê o diagnóstico?" (26/11). Robô pausado, ninguém respondeu.', 'Kelvin responder pessoalmente no WhatsApp', '01/12', 'Robô pausado'),
  (28, 'Nova Opção Turismo (Beatriz)', '5519997296622', 'Quente', 'Kelvin responde', 'Maior desafio: fazer os vídeos do Instagram chegarem a mais perfis. E-mail: beatriz@novaopcaoturismo.com.br (26/11). Robô pausado.', 'Kelvin responder pessoalmente', '01/12', 'Robô pausado'),
  (29, 'Ibrahim (Porto Alegre)', '555192510992', 'Morno', 'Kelvin responde', '06/11: "vamos combinar sim". Contato do Kelvin.', 'Kelvin cuida', null, 'Com o Kelvin'),
  (30, 'Ivianh (festas de casamento)', '5519974061829', 'Quente', 'Janeiro', '"Aguardo seu contato a partir de 19/01/27." Investe R$ 1.500/mês no casamentos.com, chega lead que não fecha; quer 3x mais resultado gastando até R$ 2 mil.', 'WhatsApp (Gabi) retomando o cenário dela', '19/01/27 09:30', 'Programado'),
  (31, 'Check-up Campinas', '5519998086766', 'Morno', 'Janeiro', '"Acredito que ele só vai pensar nisso ano que vem." Vai ver com o diretor.', 'WhatsApp (Gabi)', '12/01/27 09:30', 'Programado'),
  (32, 'Dra. Carla Zanchettin Medicina e Beleza', '5519971175550', 'Morno', 'Janeiro', 'Agenda lotada até o fim de dezembro; a Dra. prefere avaliar uma proposta por escrito.', 'WhatsApp (Gabi)', '12/01/27 10:00', 'Programado'),
  (33, 'Antonio Claret', '5519993231000', 'Morno', 'Janeiro', 'Pediu para retomar quando estiver disponível.', 'WhatsApp (Gabi)', '13/01/27 09:30', 'Programado'),
  (34, 'Commed (Janete)', '551933284559', 'Morno', 'Janeiro', 'Ligação 26/11: tem fornecedor de Google e Instagram até dezembro, atualiza o sistema de agendamento no fim de dezembro e reavalia tudo em janeiro. Combinou retorno em 05/01.', 'Ligação (telefone fixo)', '05/01/27', 'Campanha de janeiro'),
  (35, 'Bittencourt Odontologia (Josiane)', '551938343736', 'Frio', 'Janeiro', 'Ligação 26/11: têm equipe de marketing e chat; a gerência não quer nada este ano, mas pediu retorno em janeiro.', 'Ligação', '04/01/27', 'Retorno já estava no sistema'),
  (36, 'Clínica de Sorocaba (Quis e Omar)', '551532326146', 'Morno', 'Janeiro', 'Ligação 26/11: quem cuida do administrativo são o Quis e o Omar, de férias até o ano que vem. Combinou ligar a partir de 20/01.', 'Ligação pedindo Quis ou Omar', '20/01/27', 'Campanha de janeiro'),
  (37, 'Restaurante Requinte Caseiro', '551140225271', 'Frio', 'Janeiro', 'Ligação 25/11: o responsável disse que já tinham conversado no WhatsApp e deixaram para o ano que vem.', 'Ligação', 'janeiro/27', 'Campanha de janeiro'),
  (38, 'Espaço Lummi', '5519998726861', 'Frio', 'Mais pra frente', 'A Dra. Caroline entra em licença; pediram contato a partir de abril/27.', 'Retomada do robô', '05/04/27', 'Já estava programado'),
  (39, 'Dedetizadora Nova São Carlos', '5516997028363', 'Frio', 'Mais pra frente', 'Têm contrato com outra empresa de marketing até o meio de 2027.', 'WhatsApp (Marina)', '01/06/27 09:30', 'Programado'),
  (40, 'Val Faturi Buffet', '5519989084480', 'Morno', 'Acompanhar', 'Respondeu "sim" a várias perguntas.', 'Robô segue', '02/12', 'Follow-up do robô'),
  (41, 'Stagione Pizzas', '5519995035216', 'Morno', 'Acompanhar', 'O atendente virtual da pizzaria disse que repassou ao responsável (30/11).', 'Aguardar o responsável; se não vier, ligar', null, 'Sem follow-up agendado'),
  (42, 'One Odonto Itu', '5511940752024', 'Morno', 'Acompanhar', '"Já envio para os meus diretores" (24/11).', 'Aguardar; se não vier, ligar na semana', null, 'Sem follow-up agendado'),
  (43, 'Clínica Integra (Sara)', '5511959303090', 'Frio', 'Acompanhar', 'Pediram contato por e-mail aos cuidados da Sara: integrasaudeebemestar@gmail.com.', 'E-mail com o material', null, 'Não enviado'),
  (44, 'IPA Ar Condicionado', '5519991049566', 'Morno', 'Fora do perfil', '"Interessante, vou enviar amanhã" (17/11). Ar-condicionado está fora do nicho.', 'Kelvin decide se retoma', null, 'Parado'),
  (45, 'Lambeijos Pet', '5519989212186', 'Morno', 'Fora do perfil', '"Gostei da ideia, achei bem interessante", mas sem interesse agora. Pet está fora do nicho.', 'Kelvin decide se retoma', null, 'Parado'),
  (46, 'Produtos para Piscina', '5519992055758', 'Frio', 'Fora do perfil', 'Vão esperar virar o ano por causa da tributação. Piscina está fora do nicho.', 'Kelvin decide se retoma em janeiro', null, 'Parado')
on conflict (auditoria, telefone) do nothing;
