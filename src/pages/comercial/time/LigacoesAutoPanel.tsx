import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PhoneCall } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import { supabase } from "@/lib/supabase";

/**
 * Ligações automáticas (14/12/2026, pedido do Kelvin): sem computador ligado, o relógio do ia-sdr manda os
 * mornos e quentes para o webhook de entrada do Callface no horário escolhido, e a Gabi 2 (agente de
 * prospecção) liga sozinha. O token do Callface é colado aqui uma vez e não aparece de novo.
 */
interface Cfg { ligado: boolean; hora: string; max_dia: number; token: string | null; ultimo_dia: string | null }
interface Item { id: string; nome: string | null; phone: string; status: string; ligar_em: string; erro: string | null }

export function LigacoesAutoPanel() {
  const qc = useQueryClient();
  const { showToast } = useToast();
  const cfg = useQuery({
    queryKey: ["ligacoes_auto_config"],
    queryFn: async () => (await supabase.from("ligacoes_auto_config").select("ligado,hora,max_dia,token,ultimo_dia").eq("id", 1).maybeSingle()).data as Cfg | null,
  });
  const fila = useQuery({
    queryKey: ["ligacoes_auto_fila"],
    refetchInterval: 30_000,
    queryFn: async () =>
      ((await supabase.from("ligacoes_auto_fila").select("id,nome,phone,status,ligar_em,erro").order("ligar_em", { ascending: false }).limit(30)).data ?? []) as Item[],
  });
  const [token, setToken] = React.useState("");
  const salvar = async (campos: Partial<Cfg>) => {
    const { error } = await supabase.from("ligacoes_auto_config").update({ ...campos, atualizado_em: new Date().toISOString() }).eq("id", 1);
    if (error) showToast(`Não salvou: ${error.message}`);
    else {
      showToast("Salvo.");
      qc.invalidateQueries({ queryKey: ["ligacoes_auto_config"] });
    }
  };
  const c = cfg.data;
  if (!c) return null;
  return (
    <Card className="p-5 space-y-4">
      <div className="flex items-center gap-2">
        <PhoneCall className="h-4 w-4" />
        <div className="text-[16px] font-semibold">Ligações automáticas da Gabi (Callface)</div>
      </div>
      <p className="text-[13px] text-muted-foreground">
        De segunda a sexta, no horário abaixo, o portal manda os leads mornos e quentes para o Callface e a Gabi 2 liga sozinha (um a cada ~5 min).
        Não depende de computador ligado. Fica de fora quem já tem reunião marcada, quem recusou e quem recebeu ligação automática nos últimos 3 dias.
      </p>
      <div className="flex flex-wrap items-center gap-6">
        <label className="flex items-center gap-2 text-[13px]">
          <Switch checked={c.ligado} onCheckedChange={(v) => salvar({ ligado: v })} /> {c.ligado ? "Ligado" : "Desligado"}
        </label>
        <label className="flex items-center gap-2 text-[13px]">
          Horário
          <Input type="time" className="w-28" defaultValue={c.hora} onBlur={(e) => e.target.value && e.target.value !== c.hora && salvar({ hora: e.target.value })} />
        </label>
        <label className="flex items-center gap-2 text-[13px]">
          Máximo por dia
          <Input type="number" min={0} max={200} className="w-20" defaultValue={c.max_dia} onBlur={(e) => Number(e.target.value) !== c.max_dia && salvar({ max_dia: Number(e.target.value) || 0 })} />
        </label>
      </div>
      <div className="space-y-1">
        <div className="text-[13px]">
          Token de entrada do Callface: {c.token ? <span className="text-positive">configurado</span> : <span className="text-negative">falta colar</span>}
        </div>
        <div className="text-[12px] text-muted-foreground">No Callface: Integração › Webhooks › Entrada › Gerar token. Cole aqui (ele só aparece uma vez lá).</div>
        <div className="flex gap-2">
          <Input type="password" autoComplete="off" placeholder={c.token ? "colar outro token para trocar" : "colar o token"} value={token} onChange={(e) => setToken(e.target.value)} />
          <Button disabled={!token.trim()} onClick={() => salvar({ token: token.trim() }).then(() => setToken(""))}>Salvar token</Button>
        </div>
      </div>
      <div>
        <div className="text-[13px] font-medium mb-1">Fila{c.ultimo_dia ? ` · última montagem ${c.ultimo_dia.split("-").reverse().join("/")}` : ""}</div>
        {(fila.data ?? []).length === 0 ? (
          <div className="text-[12px] text-muted-foreground">Nada na fila ainda.</div>
        ) : (
          <div className="text-[12px] divide-y">
            {(fila.data ?? []).map((f) => (
              <div key={f.id} className="py-1 flex gap-3">
                <span className="w-24 tabular-nums">{new Date(f.ligar_em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>
                <span className="flex-1 truncate">{f.nome || f.phone}</span>
                <span className={f.status === "erro" ? "text-negative" : f.status === "enviado" ? "text-positive" : ""} title={f.erro ?? ""}>{f.status}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
