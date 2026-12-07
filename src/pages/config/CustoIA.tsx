import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

// 07/12/2026 (Kelvin): quanto cada rotina do portal gasta na OpenAI, em real e em dólar.
// Dados de ia_uso_dia (migration 0053), gravados pelo ia-sdr a cada chamada à IA.

type Linha = {
  dia: string;
  rotina: string;
  chamadas: number;
  tokens_entrada: number;
  tokens_cache: number;
  tokens_saida: number;
  custo_usd: number;
  custo_brl: number;
  sem_preco: number;
};

const NOMES: Record<string, string> = {
  callface_leitura: "Leitura das ligações (Callface)",
  followup: "Follow-ups da Gabi e da Marina",
  resposta_whatsapp: "Respostas no WhatsApp (Gabi e Marina)",
  contexto_card: "Contexto e temperatura dos cards",
  retomadas: "Retomadas",
  canal_kelvin: "Conversa com você (Ana/Gabi/Marina)",
  conversa_time: "Conversa do time",
  insights_diarios: "Relatório diário de insights",
  seo_diario: "SEO diário (com busca na web)",
  diagnostico_rita: "Diagnósticos (Rita)",
  previa_site: "Prévia de site (Duda)",
  direct_instagram: "Directs do Instagram",
  rascunho_email: "Rascunhos de e-mail",
  pos_demo: "Pós-demonstração",
  demo_whatsapp: "Demonstração no WhatsApp",
  transcricao_audio: "Transcrição de áudios",
  leitura_imagem_doc: "Leitura de imagens e documentos",
  analise_logo: "Análise de logo",
  estudio: "Estúdio de conteúdo",
  outros: "Outros",
};

const PERIODOS = [
  { dias: 1, nome: "Hoje" },
  { dias: 7, nome: "7 dias" },
  { dias: 30, nome: "30 dias" },
  { dias: 0, nome: "Este mês" },
];

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const usd = (v: number) => `US$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (v: number) => v.toLocaleString("pt-BR");

function inicioDoPeriodo(dias: number): string {
  const hoje = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  const d = dias === 0 ? new Date(hoje.getFullYear(), hoje.getMonth(), 1) : new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - (dias - 1));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function CustoIA() {
  const [dias, setDias] = useState(7);
  const desde = inicioDoPeriodo(dias);
  const { data, isLoading, error } = useQuery({
    queryKey: ["ia_uso_dia", desde],
    queryFn: async () => {
      const { data, error } = await supabase.from("ia_uso_dia").select("*").gte("dia", desde).limit(5000);
      if (error) throw new Error(error.message);
      return (data ?? []) as Linha[];
    },
    refetchInterval: 5 * 60_000,
  });

  const { porRotina, total, porDia } = useMemo(() => {
    const m = new Map<string, Linha>();
    const d = new Map<string, number>();
    const t = { chamadas: 0, custo_brl: 0, custo_usd: 0, tokens_entrada: 0, tokens_cache: 0, sem_preco: 0 };
    for (const l of data ?? []) {
      const a = m.get(l.rotina) ?? { ...l, chamadas: 0, tokens_entrada: 0, tokens_cache: 0, tokens_saida: 0, custo_usd: 0, custo_brl: 0, sem_preco: 0 };
      a.chamadas += Number(l.chamadas);
      a.tokens_entrada += Number(l.tokens_entrada);
      a.tokens_cache += Number(l.tokens_cache);
      a.tokens_saida += Number(l.tokens_saida);
      a.custo_usd += Number(l.custo_usd);
      a.custo_brl += Number(l.custo_brl);
      a.sem_preco += Number(l.sem_preco);
      m.set(l.rotina, a);
      d.set(l.dia, (d.get(l.dia) ?? 0) + Number(l.custo_brl));
      t.chamadas += Number(l.chamadas);
      t.custo_brl += Number(l.custo_brl);
      t.custo_usd += Number(l.custo_usd);
      t.tokens_entrada += Number(l.tokens_entrada);
      t.tokens_cache += Number(l.tokens_cache);
      t.sem_preco += Number(l.sem_preco);
    }
    return {
      porRotina: [...m.values()].sort((a, b) => b.custo_usd - a.custo_usd),
      total: t,
      porDia: [...d.entries()].sort((a, b) => a[0].localeCompare(b[0])),
    };
  }, [data]);

  const maxDia = Math.max(0.01, ...porDia.map(([, v]) => v));
  const cacheTotal = total.tokens_entrada ? Math.round((total.tokens_cache / total.tokens_entrada) * 100) : 0;

  return (
    <div className="mb-8">
      <div className="mb-[14px] flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-[20px] font-semibold">Custo da IA (OpenAI)</div>
          <div className="mt-1 text-[13px] text-muted">
            Quanto cada rotina do portal gastou, convertido pelo dólar do momento de cada chamada. Só conta o que o portal usa (chave DemandIA SDR); N8N e Tonabe ficam de fora.
          </div>
        </div>
        <div className="flex gap-1 rounded-lg border border-border bg-surface p-1">
          {PERIODOS.map((p) => (
            <button
              key={p.dias}
              onClick={() => setDias(p.dias)}
              className={`rounded-md px-3 py-1 text-[12px] ${dias === p.dias ? "bg-primary text-white" : "text-muted hover:text-ink"}`}
            >
              {p.nome}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="mb-2 text-[13px] text-red-400">{(error as Error).message}</div>}

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Cartao titulo="Gasto" valor={isLoading ? "…" : brl(total.custo_brl)} sub={isLoading ? "" : usd(total.custo_usd)} />
        <Cartao titulo="Chamadas à IA" valor={isLoading ? "…" : num(total.chamadas)} />
        <Cartao titulo="Custo médio por chamada" valor={isLoading || !total.chamadas ? "…" : brl(total.custo_brl / total.chamadas)} />
        <Cartao titulo="Aproveitamento do cache" valor={isLoading ? "…" : `${cacheTotal}%`} sub="quanto maior, mais barato" />
      </div>

      {porDia.length > 1 && (
        <div className="mb-4 rounded-xl border border-border bg-surface px-4 py-3">
          <div className="mb-2 text-[12px] text-muted">Gasto por dia (R$)</div>
          <div className="flex h-[90px] items-end gap-1">
            {porDia.map(([dia, v]) => (
              <div key={dia} className="flex flex-1 flex-col items-center gap-1" title={`${dia.split("-").reverse().join("/")}: ${brl(v)}`}>
                <div className="w-full rounded-t bg-primary" style={{ height: `${Math.max(2, (v / maxDia) * 70)}px` }} />
                <div className="text-[10px] text-muted">{dia.slice(8, 10)}/{dia.slice(5, 7)}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-border bg-surface">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-border text-left text-[12px] text-muted">
              <th className="px-4 py-2 font-medium">Rotina</th>
              <th className="px-4 py-2 text-right font-medium">Chamadas</th>
              <th className="px-4 py-2 text-right font-medium">Tokens por chamada</th>
              <th className="px-4 py-2 text-right font-medium">Cache</th>
              <th className="px-4 py-2 text-right font-medium">Gasto (R$)</th>
              <th className="px-4 py-2 text-right font-medium">US$</th>
              <th className="px-4 py-2 text-right font-medium">% do total</th>
            </tr>
          </thead>
          <tbody>
            {!isLoading && porRotina.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-muted">
                  Ainda sem registros neste período. O registro começou em 07/12/2026.
                </td>
              </tr>
            )}
            {porRotina.map((r) => (
              <tr key={r.rotina} className="border-b border-border last:border-0">
                <td className="px-4 py-2">
                  {NOMES[r.rotina] ?? r.rotina}
                  {r.sem_preco > 0 && <span className="ml-2 text-[11px] text-attention">({r.sem_preco} sem preço)</span>}
                </td>
                <td className="px-4 py-2 text-right">{num(r.chamadas)}</td>
                <td className="px-4 py-2 text-right">{r.chamadas ? num(Math.round((r.tokens_entrada + r.tokens_saida) / r.chamadas)) : "–"}</td>
                <td className="px-4 py-2 text-right">{r.tokens_entrada ? `${Math.round((r.tokens_cache / r.tokens_entrada) * 100)}%` : "–"}</td>
                <td className="px-4 py-2 text-right font-medium">{brl(r.custo_brl)}</td>
                <td className="px-4 py-2 text-right text-muted">{usd(r.custo_usd)}</td>
                <td className="px-4 py-2 text-right text-muted">{total.custo_usd ? `${Math.round((r.custo_usd / total.custo_usd) * 100)}%` : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 text-[11px] text-muted">
        Valores calculados pela tabela de preços da OpenAI e pelo dólar comercial. A fatura do cartão pode vir um pouco maior por causa do IOF e do câmbio do banco.
      </div>
    </div>
  );
}

function Cartao({ titulo, valor, sub }: { titulo: string; valor: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-border bg-surface px-4 py-3">
      <div className="text-[12px] text-muted">{titulo}</div>
      <div className="mt-1 text-[20px] font-semibold">{valor}</div>
      {sub && <div className="text-[12px] text-muted">{sub}</div>}
    </div>
  );
}
