import * as React from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Segmented } from "@/components/ui/segmented";
import { useAuth } from "@/hooks/useAuth";
import { useCanal } from "@/hooks/useCrm";
import { chamarSdr, useOutreachLeads } from "@/hooks/useProspeccao";
import { supabase } from "@/lib/supabase";
import { NumerosEnvio, StatusOperacao } from "./Prospeccao";
import { AprovacaoTab } from "./prospeccao/AprovacaoTab";
import { AgendaTab } from "./prospeccao/AgendaTab";
import { LeadsTab } from "./prospeccao/LeadsTab";
import { AutomaticoTab } from "./prospeccao/AutomaticoTab";
import { ControlesTab } from "./prospeccao/ControlesTab";
import { AtividadeTab } from "./prospeccao/AtividadeTab";
import { InboundTab } from "./crm/InboundTab";
import { ConversasTab } from "./crm/ConversasTab";
import { CanalTab } from "./crm/CanalTab";
import { PlaybookTab } from "./time/PlaybookTab";
import { PromptGabiTab } from "./time/PromptGabiTab";
import { WhatsAppSdrsTab } from "./time/WhatsAppSdrsTab";
import { useContatos } from "@/hooks/useCrm";
import { sdrDoContato } from "./crm/CanalTab";
import { FunilKanban } from "./time/FunilKanban";
import { ListaDoLeo } from "./time/ListaDoLeo";
import { EtapaRitaDuda } from "./time/EtapaRitaDuda";
import { IndicadoresTab } from "./time/IndicadoresTab";
import { InsightsTab } from "./time/InsightsTab";
import { QualidadeTab } from "./time/QualidadeTab";
import { RetomadasTab } from "./time/RetomadasTab";
import { LigacoesWebhookTab, MetasTab } from "./time/MetasTab";
import { LigacoesAutoPanel } from "./time/LigacoesAutoPanel";
import { useInsights } from "@/hooks/useComercial";

export const ABAS_TIME = ["central", "qualidade", "aprovacao", "envios", "funil", "retomadas", "indicadores", "insights", "conversas", "contatos", "ana", "marina", "playbook", "config"] as const;
export type AbaTime = (typeof ABAS_TIME)[number];

/** Endereços antigos do CRM (?aba=...) caem na aba certa daqui. */
export const ABA_ANTIGA: Record<string, AbaTime> = {
  oportunidades: "funil",
  prospeccao: "aprovacao",
  inbound: "contatos",
  conversas: "conversas",
  ana: "ana",
};

/**
 * Comercial · Time Comercial IA: o time de agentes (Ana coordena; Léo, Rita, Bia, Duda, Rui, Caio, Gabi e Marina)
 * e o CRM no mesmo lugar. A Central mostra o time trabalhando com os números reais; as outras abas são onde
 * você aprova, acompanha o funil, conversa e ajusta o playbook. Só o dono acessa.
 */
export default function TimeComercial() {
  const { perfil, isColaborador } = useAuth();
  const [params, setParams] = useSearchParams();
  const { data: canal = [] } = useCanal();
  const { data: leads = [] } = useOutreachLeads();
  const { data: ins } = useInsights();
  const insightsPendentes = (ins?.insights ?? []).filter((i) => i.status === "pendente").length;

  const bruta = params.get("aba") ?? "";
  const aba: AbaTime = (ABAS_TIME as readonly string[]).includes(bruta) ? (bruta as AbaTime) : (ABA_ANTIGA[bruta] ?? "central");
  const [alturaCentral, setAlturaCentral] = React.useState<number | null>(null);
  const irPara = React.useCallback(
    (a: AbaTime, extra: Record<string, string> = {}) => setParams({ aba: a, ...extra }, { replace: true }),
    [setParams],
  );

  // A Central (HTML na mesma origem) lê os números com o login do portal e pede para abrir as abas daqui
  React.useEffect(() => {
    const w = window as unknown as { __demandSupabase?: typeof supabase; __demandChamarSdr?: typeof chamarSdr };
    w.__demandSupabase = supabase;
    // A conversa com os agentes (texto ou áudio) vai para o servidor da Ana
    w.__demandChamarSdr = chamarSdr;
    const ouvir = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      const d = e.data as { tipo?: string; aba?: string; lead?: string; h?: number } | null;
      if (d?.tipo === "time-comercial:altura" && typeof d.h === "number") setAlturaCentral(Math.max(640, d.h));
      if (d?.tipo === "time-comercial:ir" && d.aba && (ABAS_TIME as readonly string[]).includes(d.aba)) {
        irPara(d.aba as AbaTime, d.lead ? { lead: d.lead } : {});
      }
    };
    window.addEventListener("message", ouvir);
    return () => window.removeEventListener("message", ouvir);
  }, [irPara]);

  if (isColaborador || (perfil && perfil.papel !== "dono")) return <Navigate to="/" replace />;

  const esperando = canal.filter((m) => m.status === "pendente" || m.status === "aguardando_ok").length;
  // Gabi e Marina (16/11): cada aba "Você e a ..." conta o que espera você nos leads dela
  const { contatos } = useContatos();
  const esperandoMarina = canal.filter((m) => (m.status === "pendente" || m.status === "aguardando_ok") && m.lead_id && sdrDoContato(contatos, m.lead_id) === "marina").length;
  const esperandoGabi = esperando - esperandoMarina;
  const paraRevisar =
    leads.filter((l) => l.wa_status === "pendente" && l.msg_status === "rascunho").length +
    leads.filter((l) => l.wa_status === "pendente" && l.leo_status === "pendente" && ["sem", "gerando"].includes(l.msg_status)).length +
    leads.filter((l) => l.wa_status === "pendente" && (l.rita_status === "pendente" || l.duda_status === "pendente")).length;
  const abrirConversa = (id: string) => irPara("conversas", { lead: id });

  // Etapa 3 do visual (14/11/2026): 11 abas viraram 6. As antigas continuam valendo no endereço (?aba=...)
  // e aparecem como sub-abas dentro da principal: nada sumiu, só foi agrupado.
  const principal = PRINCIPAL_DA_ABA[aba];
  const sub = (opcoes: { value: AbaTime; label: string }[]) => <Segmented value={aba} onChange={(v) => irPara(v)} opcoes={opcoes} />;

  return (
    <Tabs value={principal} onValueChange={(v) => irPara(PRIMEIRA_DA_PRINCIPAL[v as Principal])}>
      <TabsList className="flex-wrap">
        <TabsTrigger value="visao">Visão geral{insightsPendentes ? ` (${insightsPendentes})` : ""}</TabsTrigger>
        <TabsTrigger value="aprovacao">Aprovações{paraRevisar ? ` (${paraRevisar})` : ""}</TabsTrigger>
        <TabsTrigger value="conversas">Conversas{esperando ? ` (${esperando})` : ""}</TabsTrigger>
        <TabsTrigger value="envios">Envios</TabsTrigger>
        <TabsTrigger value="funil">Funil e contatos</TabsTrigger>
        <TabsTrigger value="ajustes">Ajustes</TabsTrigger>
      </TabsList>

      {["aprovacao", "envios", "ajustes"].includes(principal) && <StatusOperacao />}

      <TabsContent value="visao">
        {sub([
          { value: "central", label: "Central do time" },
          { value: "qualidade", label: "Qualidade e ligações" },
          { value: "indicadores", label: "Indicadores" },
          { value: "insights", label: `Insights${insightsPendentes ? ` (${insightsPendentes})` : ""}` },
        ])}
        {aba === "central" ? (
          <iframe
            src="/central-comercial.html"
            title="Central do Time Comercial IA"
            className="block w-full rounded-[12px] border-0"
            scrolling="no"
            allow="microphone"
            style={{ height: alturaCentral ?? "calc(100vh - 140px)", minHeight: 640 }}
          />
        ) : aba === "qualidade" ? (
          <QualidadeTab />
        ) : aba === "indicadores" ? (
          <IndicadoresTab irPara={(a) => irPara(a)} />
        ) : (
          <InsightsTab />
        )}
      </TabsContent>
      <TabsContent value="aprovacao">
        <Aprovacoes />
      </TabsContent>
      <TabsContent value="conversas">
        {sub([
          { value: "conversas", label: "Conversas com os leads" },
          { value: "ana", label: `Você e a Gabi${esperandoGabi ? ` (${esperandoGabi})` : ""}` },
          { value: "marina", label: `Você e a Marina${esperandoMarina ? ` (${esperandoMarina})` : ""}` },
        ])}
        {aba === "ana" ? (
          <CanalTab key="gabi" abrirConversa={abrirConversa} />
        ) : aba === "marina" ? (
          <CanalTab key="marina" agente="marina" abrirConversa={abrirConversa} />
        ) : (
          <ConversasTab leadId={params.get("lead")} escolher={abrirConversa} />
        )}
      </TabsContent>
      <TabsContent value="envios">
        <NumerosEnvio />
        <AgendaTab />
      </TabsContent>
      <TabsContent value="funil">
        {sub([
          { value: "funil", label: "Funil" },
          { value: "contatos", label: "Contatos" },
          { value: "retomadas", label: "Retomadas" },
        ])}
        {aba === "contatos" ? (
          <Contatos abrirConversa={abrirConversa} />
        ) : aba === "retomadas" ? (
          <RetomadasTab abrirConversa={abrirConversa} />
        ) : (
          <FunilKanban abrirConversa={abrirConversa} />
        )}
      </TabsContent>
      <TabsContent value="ajustes">
        <Configuracoes playbook={aba === "playbook"} />
      </TabsContent>
    </Tabs>
  );
}

type Principal = "visao" | "aprovacao" | "conversas" | "envios" | "funil" | "ajustes";
const PRINCIPAL_DA_ABA: Record<AbaTime, Principal> = {
  central: "visao",
  qualidade: "visao",
  indicadores: "visao",
  insights: "visao",
  aprovacao: "aprovacao",
  conversas: "conversas",
  ana: "conversas",
  marina: "conversas",
  envios: "envios",
  funil: "funil",
  contatos: "funil",
  retomadas: "funil",
  playbook: "ajustes",
  config: "ajustes",
};
const PRIMEIRA_DA_PRINCIPAL: Record<Principal, AbaTime> = {
  visao: "central",
  aprovacao: "aprovacao",
  conversas: "conversas",
  envios: "envios",
  funil: "funil",
  ajustes: "config",
};

/**
 * Aprovações por etapa do time: primeiro a lista do Léo, depois o raio-x e as mensagens (Rita, Bia e Rui).
 * Nada segue para a próxima etapa sem o seu ok.
 */
function Aprovacoes() {
  const { data: leads = [] } = useOutreachLeads();
  const naFila = leads.filter((l) => l.wa_status === "pendente");
  const leo = naFila.filter((l) => l.leo_status === "pendente" && ["sem", "gerando"].includes(l.msg_status)).length;
  const rita = naFila.filter((l) => l.rita_status === "pendente").length;
  const duda = naFila.filter((l) => l.duda_status === "pendente").length;
  const msgs = naFila.filter((l) => l.msg_status === "rascunho").length;
  const primeira = leo ? "leo" : rita ? "rita" : duda ? "duda" : msgs ? "mensagens" : "leo";
  const [visao, setVisao] = React.useState<"leo" | "rita" | "duda" | "mensagens">(primeira);
  const n = (x: number) => (x ? ` (${x})` : "");
  return (
    <div>
      <Segmented
        value={visao}
        onChange={setVisao}
        opcoes={[
          { value: "leo", label: `1. Lista · Léo${n(leo)}` },
          { value: "rita", label: `2. Diagnóstico · Rita${n(rita)}` },
          { value: "duda", label: `3. Relatório e site · Duda${n(duda)}` },
          { value: "mensagens", label: `4. Mensagens e cadência · Bia, Rui e Caio${n(msgs)}` },
        ]}
      />
      {visao === "leo" ? <ListaDoLeo /> : visao === "rita" ? <EtapaRitaDuda etapa="rita" /> : visao === "duda" ? <EtapaRitaDuda etapa="duda" /> : <AprovacaoTab />}
    </div>
  );
}

/** Contatos: a lista do Léo (prospecção) e quem chegou sozinho (inbound). */
function Contatos({ abrirConversa }: { abrirConversa: (id: string) => void }) {
  const [visao, setVisao] = React.useState<"lista" | "inbound">("lista");
  return (
    <div>
      <Segmented
        value={visao}
        onChange={setVisao}
        opcoes={[
          { value: "lista", label: "Lista da prospecção" },
          { value: "inbound", label: "Inbound" },
        ]}
      />
      {visao === "lista" ? <LeadsTab /> : <InboundTab abrirConversa={abrirConversa} />}
    </div>
  );
}

/** Ajustes: Prompt System da Gabi, Playbook, prospecção automática, limites e controles, metas do funil, webhook das ligações e o registro do que o robô fez. */
function Configuracoes({ playbook }: { playbook: boolean }) {
  const [params, setParams] = useSearchParams();
  type Visao = "prompt" | "prompt_marina" | "whatsapp" | "playbook" | "automatico" | "controles" | "metas" | "ligacoes" | "atividade";
  const visoes: Visao[] = ["prompt", "prompt_marina", "whatsapp", "playbook", "automatico", "controles", "metas", "ligacoes", "atividade"];
  const v = params.get("config") as Visao | null;
  const visao: Visao = playbook ? "playbook" : v && visoes.includes(v) ? v : "prompt";
  // O Playbook tem endereço próprio (?aba=playbook), que a Central usa para abrir direto
  const setVisao = (n: Visao) => setParams(n === "playbook" ? { aba: "playbook" } : { aba: "config", config: n }, { replace: true });
  return (
    <div>
      <Segmented
        value={visao}
        onChange={setVisao}
        opcoes={[
          { value: "prompt", label: "Prompt System da Gabi" },
          { value: "prompt_marina", label: "Prompt System da Marina" },
          { value: "whatsapp", label: "WhatsApp das SDRs" },
          { value: "playbook", label: "Playbook" },
          { value: "automatico", label: "Automático" },
          { value: "controles", label: "Controles" },
          { value: "metas", label: "Metas do funil" },
          { value: "ligacoes", label: "Ligações · webhook" },
          { value: "atividade", label: "Registro de atividade" },
        ]}
      />
      {visao === "prompt" ? (
        <PromptGabiTab key="gabi" />
      ) : visao === "prompt_marina" ? (
        <PromptGabiTab key="marina" agente="marina" />
      ) : visao === "whatsapp" ? (
        <WhatsAppSdrsTab />
      ) : visao === "playbook" ? (
        <PlaybookTab />
      ) : visao === "automatico" ? (
        <AutomaticoTab />
      ) : visao === "controles" ? (
        <ControlesTab />
      ) : visao === "metas" ? (
        <MetasTab />
      ) : visao === "ligacoes" ? (
        <div className="space-y-4">
          <LigacoesAutoPanel />
          <LigacoesWebhookTab />
        </div>
      ) : (
        <AtividadeTab />
      )}
    </div>
  );
}
