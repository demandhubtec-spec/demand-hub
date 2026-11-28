import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Phone, Sparkles, Target, Users } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { EmptyState } from "@/components/shared/EmptyState";
import { useOutreachLeads } from "@/hooks/useProspeccao";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { fmtTelefone } from "../prospeccao/shared";

/**
 * Qualidade e ligações (28/11/2026, Kelvin): a visão do que decide as reuniões.
 * 1. Funil do período (contato → pessoa → conversa → dono → reunião), comparado com o período anterior.
 * 2. Qualidade da fila: score A/B/C, dono identificado, sinais de intenção e fichas que o Léo está pesquisando.
 * 3. Lista de ligação sugerida (A e B, dono identificado primeiro), com a planilha pronta para o Callface.
 * 4. Último relatório semanal de aprendizado.
 */

interface Funil {
  contatados: number;
  responderam: number;
  conversaram: number;
  dono: number;
  reunioes: number;
  ligacoes: number;
  reunioes_ligacao: number;
}

interface LinhaLigacao {
  place_id: string;
  empresa: string;
  nicho: string | null;
  cidade: string | null;
  whatsapp: string | null;
  decisor: string | null;
  cargo_decisor: string | null;
  socios: { nome: string }[] | null;
  email: string | null;
  cnpj_email: string | null;
  score: number | null;
  score_faixa: "A" | "B" | "C" | null;
  score_dor: string | null;
  sinais: { reclama_atendimento?: { trecho?: string } | null } | null;
  wa_status: string;
  dono_identificado: boolean;
}

interface Relatorio {
  id: number;
  semana: string;
  texto: string;
  criado_em: string;
}

const FILA = ["sem", "gerando", "rascunho", "aprovada"];
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "-");
const primeiroNome = (n: string | null | undefined) => {
  const p = (n ?? "").replace(/^(dr|dra)\.?\s+/i, "").trim().split(/\s+/)[0] ?? "";
  return p ? p[0].toUpperCase() + p.slice(1).toLowerCase() : "";
};
const donoDe = (l: { decisor: string | null; socios: { nome: string }[] | null }) => l.decisor || l.socios?.[0]?.nome || null;

function useFunil(dias: number, offset: number) {
  return useQuery({
    queryKey: ["funil_prospeccao", dias, offset],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("funil_prospeccao", { p_dias: dias, p_offset: offset });
      if (error) throw error;
      return data as Funil;
    },
  });
}

function Etapa({ nome, atual, anterior, base, dica }: { nome: string; atual?: number; anterior?: number; base?: number; dica?: string }) {
  const delta = atual != null && anterior != null ? atual - anterior : null;
  return (
    <div className="flex min-w-[130px] flex-1 flex-col gap-1 rounded-[12px] border border-border bg-surface p-3" title={dica}>
      <div className="text-[12px] text-muted">{nome}</div>
      <div className="text-[26px] font-bold leading-none">{atual ?? "…"}</div>
      <div className="text-[12px] text-muted">
        {base != null && atual != null ? `${pct(atual, base)} da etapa anterior` : " "}
      </div>
      {delta != null && (
        <div className={cn("text-[12px] font-semibold", delta > 0 ? "text-positive" : delta < 0 ? "text-attention" : "text-muted")}>
          {delta > 0 ? `+${delta}` : delta} vs período anterior ({anterior})
        </div>
      )}
    </div>
  );
}

function baixarParaCallface(lista: LinhaLigacao[]) {
  const cel = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const linhas = lista.map((l) => {
    const dono = donoDe(l);
    const nome = primeiroNome(dono);
    const historico = [
      `Qualidade do lead: ${l.score_faixa} (${l.score ?? "?"}/100).`,
      dono ? `Quem decide: ${dono}${l.cargo_decisor ? ` (${l.cargo_decisor})` : ""}. Peça para falar com ${nome || "ele"}.` : "Ainda não sabemos quem decide: descubra o nome e o melhor horário.",
      l.score_dor ? `Hipótese de dor (não afirme; conte como situação comum do nicho e pergunte): ${l.score_dor}.` : "",
      l.wa_status !== "pendente" ? "Já recebeu mensagem nossa no WhatsApp." : "",
    ]
      .filter(Boolean)
      .join(" ");
    const tel = (l.whatsapp ?? "").replace(/\D/g, "").replace(/^55/, "");
    return [tel, nome || l.empresa, l.empresa, l.nicho ?? "", l.email || l.cnpj_email || "", historico, nome].map(cel).join(",");
  });
  const csv = [["Telefone", "nome", "empresa", "segmento", "email", "historico", "saudacao"].map(cel).join(","), ...linhas].join("\r\n");
  const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `ligacoes-callface-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function QualidadeTab() {
  const [dias, setDias] = React.useState(7);
  const atual = useFunil(dias, 0);
  const anterior = useFunil(dias, dias);
  const { data: leads = [] } = useOutreachLeads();
  const ligacoes = useQuery({
    queryKey: ["ligacao_sugerida"],
    queryFn: async () => {
      const { data, error } = await supabase.from("ligacao_sugerida").select("*").limit(300);
      if (error) throw error;
      return (data ?? []) as LinhaLigacao[];
    },
  });
  const relatorio = useQuery({
    queryKey: ["relatorios_prospeccao"],
    queryFn: async () => {
      const { data, error } = await supabase.from("relatorios_prospeccao").select("id,semana,texto,criado_em").order("criado_em", { ascending: false }).limit(1);
      if (error) throw error;
      return ((data ?? []) as Relatorio[])[0] ?? null;
    },
  });
  const [soDono, setSoDono] = React.useState(false);

  const f = atual.data;
  const p = anterior.data;

  // Qualidade da fila (quem ainda vai receber o 1º contato)
  const fila = leads.filter((l) => l.wa_status === "pendente" && !!l.whatsapp && FILA.includes(l.msg_status));
  const faixa = (x: string) => fila.filter((l) => l.score_faixa === x).length;
  const semScore = fila.filter((l) => !l.score_faixa).length;
  const comDono = fila.filter((l) => l.decisor || (l.socios?.length ?? 0) > 0).length;
  const comSinal = fila.filter((l) => l.sinais?.reclama_atendimento).length;
  const pesquisando = fila.filter((l) => {
    const e = l.enriquecimento as unknown as { reaberto?: string; etapa?: string } | null;
    return !!e?.reaberto && e.etapa !== "ok";
  }).length;
  const aComDono = fila.filter((l) => l.score_faixa === "A" && (l.decisor || (l.socios?.length ?? 0) > 0)).length;

  const lista = (ligacoes.data ?? []).filter((l) => !soDono || l.dono_identificado);

  return (
    <div className="flex flex-col gap-5">
      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold">
            <Target className="h-4 w-4" /> Funil da prospecção
          </div>
          <Segmented
            className="mb-0"
            value={String(dias)}
            onChange={(v) => setDias(Number(v))}
            opcoes={[
              { value: "7", label: "7 dias" },
              { value: "14", label: "14 dias" },
              { value: "30", label: "30 dias" },
            ]}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Etapa nome="Contatados" atual={f?.contatados} anterior={p?.contatados} />
          <Etapa nome="Responderam (pessoa)" atual={f?.responderam} anterior={p?.responderam} base={f?.contatados} dica="Sem contar robô e resposta automática" />
          <Etapa nome="Conversaram" atual={f?.conversaram} anterior={p?.conversaram} base={f?.responderam} />
          <Etapa nome="Chegaram no dono" atual={f?.dono} anterior={p?.dono} base={f?.contatados} dica="Meta: sair de ~9% para 18% dos contatados" />
          <Etapa nome="Reuniões marcadas" atual={f?.reunioes} anterior={p?.reunioes} base={f?.dono} />
        </div>
        <div className="mt-2 text-[12px] text-muted">
          Ligações registradas no período: {f?.ligacoes ?? "…"} ({f?.reunioes_ligacao ?? "…"} viraram reunião). Meta de chegada no dono: 18% dos contatados.
          {atual.error && <span className="text-attention"> Não consegui carregar o funil: {(atual.error as Error).message}</span>}
        </div>
      </Card>

      <Card className="p-4">
        <div className="mb-3 flex items-center gap-2 font-semibold">
          <Sparkles className="h-4 w-4" /> Qualidade da fila (antes do 1º contato)
        </div>
        <div className="flex flex-wrap gap-2">
          <Etapa nome="Score A" atual={faixa("A")} dica="70+ : liga primeiro e WhatsApp personalizado" />
          <Etapa nome="Score B" atual={faixa("B")} dica="50 a 69: WhatsApp pela situação do nicho" />
          <Etapa nome="Score C" atual={faixa("C")} dica="abaixo de 50: mensagem leve, fim da fila" />
          <Etapa nome="Dono identificado" atual={comDono} dica={`${aComDono} deles são A`} />
          <Etapa nome="Com sinal de intenção" atual={comSinal} dica="Avaliação no Google falando de demora no atendimento" />
          <Etapa nome="Léo pesquisando o dono" atual={pesquisando} dica="Fichas A/B reabertas para achar CNPJ, sócios e dono" />
        </div>
        <div className="mt-2 text-[12px] text-muted">
          {fila.length} empresas na fila{semScore ? `, ${semScore} ainda sem score (o cálculo roda a cada 10 minutos)` : ""}. O score usa Google, Instagram, CNPJ e os sinais: sem
          Instagram e CNPJ lidos, quase ninguém chega a A.
        </div>
      </Card>

      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold">
            <Phone className="h-4 w-4" /> Lista de ligação sugerida ({lista.length})
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-[13px]">
              <input type="checkbox" checked={soDono} onChange={(e) => setSoDono(e.target.checked)} /> Só com dono identificado
            </label>
            <Button size="sm" variant="outline" disabled={!lista.length} onClick={() => baixarParaCallface(lista)} title="CSV no formato da campanha do Callface (Telefone, nome, empresa, segmento, email, historico, saudacao)">
              <Download /> Planilha para o Callface
            </Button>
          </div>
        </div>
        <div className="mb-2 text-[12px] text-muted">
          Leads A e B que ainda não receberam ligação, com quem decide primeiro. O histórico da planilha já leva a faixa, o nome do dono e a hipótese de dor (como pergunta, nunca
          afirmação).
        </div>
        {ligacoes.isLoading ? (
          <div className="text-[13px] text-muted">Carregando…</div>
        ) : !lista.length ? (
          <EmptyState>Nenhum lead A ou B esperando ligação{soDono ? " com dono identificado" : ""}.</EmptyState>
        ) : (
          <div className="overflow-x-auto rounded-[12px] border border-border">
            <table className="w-full min-w-[900px] text-[13px]">
              <thead className="bg-surface-2/60 text-left text-[12px] text-muted">
                <tr>
                  <th className="p-2.5">Empresa</th>
                  <th className="p-2.5">Score</th>
                  <th className="p-2.5">Dono</th>
                  <th className="p-2.5">Hipótese de dor</th>
                  <th className="p-2.5">WhatsApp</th>
                </tr>
              </thead>
              <tbody>
                {lista.slice(0, 120).map((l) => (
                  <tr key={l.place_id} className="border-t border-border align-top">
                    <td className="p-2.5">
                      <div className="font-semibold">{l.empresa}</div>
                      <div className="text-muted">{[l.nicho, l.cidade, l.wa_status !== "pendente" && "já recebeu WhatsApp"].filter(Boolean).join(" · ")}</div>
                    </td>
                    <td className="p-2.5">
                      <span className={cn("whitespace-nowrap rounded-full px-2 py-[2px] text-[12px] font-semibold", l.score_faixa === "A" ? "bg-positive-tint text-positive" : "bg-primary-tint text-primary-bright")}>
                        {l.score_faixa} · {l.score}
                      </span>
                    </td>
                    <td className="p-2.5">
                      {donoDe(l) ? (
                        <>
                          <div className="flex items-center gap-1 font-semibold">
                            <Users className="h-3.5 w-3.5" /> {donoDe(l)}
                          </div>
                          {l.cargo_decisor && <div className="text-muted">{l.cargo_decisor}</div>}
                        </>
                      ) : (
                        <span className="text-muted">a descobrir</span>
                      )}
                    </td>
                    <td className="max-w-[320px] p-2.5">
                      {l.score_dor ?? <span className="text-muted">-</span>}
                      {l.sinais?.reclama_atendimento && <div className="mt-1 text-attention">Sinal: avaliação fala de demora no atendimento</div>}
                    </td>
                    <td className="p-2.5">{l.whatsapp ? fmtTelefone(l.whatsapp) : "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="p-4">
        <div className="mb-2 font-semibold">Relatório semanal de aprendizado</div>
        {relatorio.data ? (
          <>
            <div className="mb-2 text-[12px] text-muted">
              Semana de {new Date(relatorio.data.semana + "T12:00:00").toLocaleDateString("pt-BR")} · gerado em {new Date(relatorio.data.criado_em).toLocaleString("pt-BR")}
            </div>
            <div className="whitespace-pre-wrap text-[14px] leading-relaxed">{relatorio.data.texto}</div>
          </>
        ) : (
          <div className="text-[13px] text-muted">O primeiro relatório sai na segunda às 7h37: funil por nicho, faixa e canal, o que funcionou e 3 recomendações.</div>
        )}
      </Card>
    </div>
  );
}

