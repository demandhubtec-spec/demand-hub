import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Power } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";

/**
 * Chave geral da IA (07/12/2026, Kelvin): liga e desliga tudo que gasta token ou crédito no Time Comercial IA
 * e no Time de Marketing IA (OpenAI, Apify, Google). Desligada, nada roda: nem relógio, nem resposta, nem disparo.
 * Só o dono vê e mexe.
 */
export function ChaveIA() {
  const { perfil, session } = useAuth();
  const qc = useQueryClient();
  const dono = perfil?.papel === "dono";
  const q = useQuery({
    queryKey: ["ia_controle"],
    enabled: dono,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("ia_controle").select("ligado, atualizado_em, janela_inicio, janela_fim").eq("id", 1).maybeSingle();
      if (error) throw error;
      return (data ?? { ligado: true, atualizado_em: null, janela_inicio: null, janela_fim: null }) as { ligado: boolean; atualizado_em: string | null; janela_inicio: string | null; janela_fim: string | null };
    },
  });
  const mudar = useMutation({
    mutationFn: async (ligado: boolean) => {
      const { error } = await supabase
        .from("ia_controle")
        .update({ ligado, atualizado_em: new Date().toISOString(), atualizado_por: session?.user?.id ?? null })
        .eq("id", 1);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["ia_controle"] }),
  });

  if (!dono || !q.data) return null;
  const ligada = q.data.ligado;
  // 12/12: janela programada (ex.: só a segunda-feira) com a chave desligada
  const ini = q.data.janela_inicio ? new Date(q.data.janela_inicio) : null;
  const fim = q.data.janela_fim ? new Date(q.data.janela_fim) : null;
  const agora = Date.now();
  const janelaAtiva = !ligada && ini && fim && agora >= ini.getTime() && agora < fim.getTime();
  const janelaFutura = !ligada && ini && fim && agora < ini.getTime();
  const fmt = (d: Date) => d.toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const alternar = () => {
    const msg = ligada
      ? "Desligar a IA?\n\nNada vai rodar até você ligar de novo: a Gabi e a Marina não respondem nem mandam mensagem, os follow-ups, a coleta de leads, o Léo, o score e o Time de Marketing param. Nenhum token gasto."
      : "Ligar a IA de novo?\n\nTudo volta a rodar: respostas, follow-ups, prospecção, coleta e Time de Marketing.";
    if (window.confirm(msg)) mudar.mutate(!ligada);
  };

  return (
    <button
      onClick={alternar}
      disabled={mudar.isPending}
      title={
        ligada
          ? "IA ligada: clique para desligar tudo que gasta token"
          : janelaAtiva
            ? `IA rodando na janela programada até ${fmt(fim!)}`
            : janelaFutura
              ? `IA desligada; programada para rodar de ${fmt(ini!)} a ${fmt(fim!)}`
              : "IA desligada: nada roda até ligar de novo"
      }
      className={cn(
        "flex h-9 items-center gap-2 whitespace-nowrap rounded-[8px] border px-3 text-[12.5px] font-semibold transition-colors",
        ligada
          ? "border-positive bg-positive-tint text-positive"
          : "border-negative bg-negative-tint text-negative",
      )}
    >
      <Power className="h-4 w-4" />
      <span className="max-sm:hidden">{ligada ? "IA ligada" : janelaAtiva ? "IA ligada (janela)" : janelaFutura ? `IA desligada · roda ${ini!.toLocaleDateString("pt-BR", { weekday: "short" })}` : "IA desligada"}</span>
      <span
        className={cn("relative inline-flex h-[18px] w-8 items-center rounded-full transition-colors", ligada ? "bg-positive" : "bg-negative")}
      >
        <span className={cn("absolute h-[14px] w-[14px] rounded-full bg-white transition-transform", ligada ? "translate-x-[16px]" : "translate-x-[2px]")} />
      </span>
    </button>
  );
}
