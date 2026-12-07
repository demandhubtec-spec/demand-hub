/**
 * 07/12/2026 (Kelvin): registro do gasto com a OpenAI por rotina, em dólar e em real.
 * Cada chamada grava uma linha em `ia_uso` (migration 0053). Nunca derruba a rotina: se falhar, só loga.
 */
import { db } from "./db.ts";

/** Preço em US$ por 1 milhão de tokens (tabela oficial da OpenAI, conferida em 07/12/2026). */
const PRECOS: Record<string, { entrada: number; cache: number; saida: number }> = {
  "gpt-5.4-mini": { entrada: 0.75, cache: 0.075, saida: 4.5 },
  "gpt-5.4-nano": { entrada: 0.2, cache: 0.02, saida: 1.25 },
  "gpt-5.4": { entrada: 2.5, cache: 0.25, saida: 15 },
  "gpt-4o-mini": { entrada: 0.15, cache: 0.075, saida: 0.6 },
  "gpt-4o": { entrada: 2.5, cache: 1.25, saida: 10 },
  // transcrição cobrada por token (áudio de entrada, texto de saída)
  "gpt-4o-mini-transcribe": { entrada: 1.25, cache: 1.25, saida: 5 },
  "gpt-4o-transcribe": { entrada: 2.5, cache: 2.5, saida: 10 },
};
/** Transcrição de áudio: US$ por minuto. */
const PRECO_MINUTO_AUDIO: Record<string, number> = { "gpt-4o-mini-transcribe": 0.003, "gpt-4o-transcribe": 0.006, "whisper-1": 0.006 };

function precoDoModelo(modelo: string) {
  const m = modelo.toLowerCase();
  // "gpt-5.4-mini-2026-03-17" → "gpt-5.4-mini" (o mais específico primeiro)
  const chave = Object.keys(PRECOS).sort((a, b) => b.length - a.length).find((k) => m === k || m.startsWith(`${k}-`));
  return chave ? PRECOS[chave] : null;
}

export interface UsoOpenAI {
  prompt_tokens?: number;
  completion_tokens?: number;
  input_tokens?: number;
  output_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number };
  input_tokens_details?: { cached_tokens?: number };
}

/** Custo em US$ de uma chamada de texto (null se o modelo não tem preço cadastrado). */
export function custoTexto(modelo: string, uso: UsoOpenAI | null | undefined): { entrada: number; cache: number; saida: number; usd: number | null } {
  const entrada = uso?.prompt_tokens ?? uso?.input_tokens ?? 0;
  const cache = uso?.prompt_tokens_details?.cached_tokens ?? uso?.input_tokens_details?.cached_tokens ?? 0;
  const saida = uso?.completion_tokens ?? uso?.output_tokens ?? 0;
  const p = precoDoModelo(modelo);
  const usd = p ? ((entrada - cache) * p.entrada + cache * p.cache + saida * p.saida) / 1_000_000 : null;
  return { entrada, cache, saida, usd };
}

// Dólar comercial, guardado por 6 h. Tenta duas fontes gratuitas; sem nenhuma, USD_BRL da Vercel; sem isso, null
// (o painel usa então a última cotação gravada).
let cotacao: { valor: number; em: number } | null = null;
const FONTES_DOLAR: { url: string; ler: (j: any) => unknown }[] = [
  { url: "https://economia.awesomeapi.com.br/json/last/USD-BRL", ler: (j) => j?.USDBRL?.bid },
  { url: "https://open.er-api.com/v6/latest/USD", ler: (j) => j?.rates?.BRL },
];
async function dolarHoje(): Promise<number | null> {
  if (cotacao && Date.now() - cotacao.em < 6 * 3600_000) return cotacao.valor;
  for (const f of FONTES_DOLAR) {
    try {
      const r = await fetch(f.url, { signal: AbortSignal.timeout(4000), headers: { "User-Agent": "demandia-sdr" } });
      if (!r.ok) continue;
      const v = Number(f.ler(await r.json()));
      if (Number.isFinite(v) && v > 1 && v < 20) {
        cotacao = { valor: v, em: Date.now() };
        return v;
      }
    } catch {
      // tenta a próxima
    }
  }
  const reserva = Number(process.env.USD_BRL);
  return cotacao?.valor ?? (Number.isFinite(reserva) && reserva > 0 ? reserva : null);
}

export async function registrarUso(r: {
  rotina: string;
  modelo: string;
  uso?: UsoOpenAI | null;
  segundosAudio?: number;
  imagens?: number;
  custoUsd?: number | null;
  leadId?: string | null;
  ok?: boolean;
}): Promise<void> {
  try {
    const t = custoTexto(r.modelo, r.uso);
    let usd = r.custoUsd !== undefined ? r.custoUsd : t.usd;
    if (r.segundosAudio != null && r.custoUsd === undefined) {
      const pm = PRECO_MINUTO_AUDIO[r.modelo];
      usd = pm != null ? (r.segundosAudio / 60) * pm : null;
    }
    const { error } = await db().from("ia_uso").insert({
      rotina: r.rotina,
      modelo: r.modelo,
      tokens_entrada: t.entrada,
      tokens_cache: t.cache,
      tokens_saida: t.saida,
      segundos_audio: r.segundosAudio ?? null,
      imagens: r.imagens ?? null,
      custo_usd: usd,
      cotacao_brl: await dolarHoje(),
      lead_id: r.leadId ?? null,
      ok: r.ok ?? true,
    });
    if (error) console.error("ia_uso:", error.message);
  } catch (e) {
    console.error("ia_uso:", e);
  }
}
