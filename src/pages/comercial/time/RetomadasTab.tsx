import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageCircle, Phone } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Segmented } from "@/components/ui/segmented";
import { EmptyState } from "@/components/shared/EmptyState";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { fmtTelefone } from "../prospeccao/shared";

/**
 * Retomadas (30/11/2026, Kelvin): a auditoria de novembro dentro do CRM.
 * Leads quentes e mornos que estavam ficando para trás (WhatsApp da Gabi e da Marina + ligações do Callface),
 * com o que cada um disse, o próximo passo e quando. O Kelvin marca o que já foi feito.
 */

interface Retomada {
  id: number;
  ordem: number;
  empresa: string;
  telefone: string | null;
  temperatura: string | null;
  grupo: string | null;
  disse: string | null;
  proximo_passo: string | null;
  quando: string | null;
  situacao: string | null;
  feito: boolean;
}

const GRUPOS = ["Ligar 01/12", "Mensagem 01/12", "Kelvin responde", "Janeiro", "Mais pra frente", "Acompanhar", "Fora do perfil"];
const COR_TEMP: Record<string, string> = {
  Quente: "bg-red-500/15 text-red-600 dark:text-red-400",
  Morno: "bg-orange-500/15 text-orange-600 dark:text-orange-400",
  Frio: "bg-sky-500/15 text-sky-600 dark:text-sky-400",
};

export function RetomadasTab({ abrirConversa }: { abrirConversa: (id: string) => void }) {
  const qc = useQueryClient();
  const lista = useQuery({
    queryKey: ["comercial_retomadas"],
    queryFn: async () => {
      const { data, error } = await supabase.from("comercial_retomadas").select("*").order("ordem", { ascending: true });
      if (error) throw error;
      return (data ?? []) as Retomada[];
    },
  });
  const telefones = (lista.data ?? []).map((r) => r.telefone).filter(Boolean) as string[];
  const conversas = useQuery({
    queryKey: ["comercial_retomadas_conversas", telefones.length],
    enabled: telefones.length > 0,
    queryFn: async () => {
      const { data } = await supabase.from("sdr_leads").select("id,phone").in("phone", telefones);
      const m = new Map<string, string>();
      for (const s of (data ?? []) as { id: string; phone: string }[]) m.set(s.phone, s.id);
      return m;
    },
  });
  const marcar = useMutation({
    mutationFn: async ({ id, feito }: { id: number; feito: boolean }) => {
      const { error } = await supabase.from("comercial_retomadas").update({ feito, atualizado_em: new Date().toISOString() }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["comercial_retomadas"] }),
  });

  const [filtro, setFiltro] = React.useState<string>("todos");
  const [temp, setTemp] = React.useState<string>("todas");
  const [esconderFeitos, setEsconderFeitos] = React.useState(false);

  const todos = lista.data ?? [];
  const visiveis = todos.filter(
    (r) => (filtro === "todos" || r.grupo === filtro) && (temp === "todas" || r.temperatura === temp) && (!esconderFeitos || !r.feito),
  );
  const conta = (g: string) => todos.filter((r) => r.grupo === g).length;

  if (lista.isLoading) return <p className="mt-4 text-[13px] text-muted">Carregando…</p>;
  if (!todos.length) return <EmptyState>Nenhuma retomada carregada ainda.</EmptyState>;

  return (
    <div className="mt-4 space-y-4">
      <Card className="p-4">
        <p className="text-[15px] font-semibold">Auditoria de novembro · {todos.length} leads para retomar</p>
        <p className="mt-1 text-[13px] text-muted">
          Leads quentes e mornos que estavam ficando para trás, das conversas da Gabi e da Marina e das ligações do Callface (1º a 30/11).
          {" "}Quentes: <b>{todos.filter((r) => r.temperatura === "Quente").length}</b> · Feitos: <b>{todos.filter((r) => r.feito).length}</b>
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Segmented
            className="mb-0 flex-wrap"
            value={filtro}
            onChange={(v) => setFiltro(v)}
            opcoes={[{ value: "todos", label: `Todos (${todos.length})` }, ...GRUPOS.filter(conta).map((g) => ({ value: g, label: `${g} (${conta(g)})` }))]}
          />
          <Segmented
            className="mb-0"
            value={temp}
            onChange={(v) => setTemp(v)}
            opcoes={[
              { value: "todas", label: "Todas" },
              { value: "Quente", label: "Quentes" },
              { value: "Morno", label: "Mornos" },
              { value: "Frio", label: "Frios" },
            ]}
          />
          <label className="ml-auto flex items-center gap-2 text-[13px] text-muted">
            <input type="checkbox" checked={esconderFeitos} onChange={(e) => setEsconderFeitos(e.target.checked)} />
            Esconder feitos
          </label>
        </div>
      </Card>

      <div className="space-y-2">
        {visiveis.map((r) => {
          const fone = (r.telefone ?? "").replace(/\D/g, "");
          const sdrId = r.telefone ? conversas.data?.get(r.telefone) : undefined;
          return (
            <Card key={r.id} className={cn("p-4", r.feito && "opacity-55")}>
              <div className="flex flex-wrap items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-1"
                  title="Marcar como feito"
                  checked={r.feito}
                  onChange={(e) => marcar.mutate({ id: r.id, feito: e.target.checked })}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-semibold">{r.empresa}</span>
                    {r.temperatura && (
                      <span className={cn("whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium", COR_TEMP[r.temperatura] ?? "bg-muted")}>{r.temperatura}</span>
                    )}
                    {r.grupo && <span className="whitespace-nowrap rounded-full border border-border px-2 py-0.5 text-[11px] text-muted">{r.grupo}</span>}
                    {r.telefone && <span className="text-[12px] text-muted">{fmtTelefone(r.telefone)}</span>}
                  </div>
                  {r.disse && <p className="mt-1.5 text-[13px]">{r.disse}</p>}
                  <p className="mt-1.5 text-[13px] text-muted">
                    <b className="text-foreground">Próximo passo:</b> {r.proximo_passo ?? "—"}
                    {r.quando ? ` · ${r.quando}` : ""}
                    {r.situacao ? ` · ${r.situacao}` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {sdrId && (
                    <button
                      onClick={() => abrirConversa(sdrId)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-[12px] hover:border-primary-bright"
                    >
                      <MessageCircle className="h-3.5 w-3.5" /> Conversa
                    </button>
                  )}
                  {fone.length >= 10 && (
                    <a
                      href={`https://wa.me/${fone}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-[12px] hover:border-primary-bright"
                    >
                      <Phone className="h-3.5 w-3.5" /> WhatsApp
                    </a>
                  )}
                </div>
              </div>
            </Card>
          );
        })}
        {!visiveis.length && <p className="text-[13px] text-muted">Nada neste filtro.</p>}
      </div>
    </div>
  );
}
