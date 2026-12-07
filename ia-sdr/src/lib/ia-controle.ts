/**
 * Chave geral da IA (07/12/2026, Kelvin): um botão no portal liga e desliga tudo que gasta token ou crédito
 * (OpenAI e Apify) no Time Comercial IA e no Time de Marketing IA. Desligada, nada roda: os relógios saem
 * sem fazer nada e qualquer chamada paga é barrada aqui, mesmo se alguém apertar um botão no portal.
 *
 * Fica na tabela ia_controle (linha 1). Lida com cache de 20 s para não consultar o banco a cada chamada.
 * Se a leitura falhar, considera LIGADA (para um problema no banco não derrubar o atendimento) e registra.
 */
import { db } from "./db.ts";

export class IaDesligadaError extends Error {
  constructor(rotina?: string) {
    super(`IA desligada no portal${rotina ? ` (${rotina})` : ""}: nada roda até ligar de novo.`);
    this.name = "IaDesligadaError";
  }
}

let cache: { ligada: boolean; em: number } | null = null;

export async function iaLigada(): Promise<boolean> {
  if (cache && Date.now() - cache.em < 20_000) return cache.ligada;
  try {
    const { data, error } = await db().from("ia_controle").select("ligado").eq("id", 1).maybeSingle();
    if (error) throw error;
    const ligada = (data as { ligado?: boolean } | null)?.ligado !== false;
    cache = { ligada, em: Date.now() };
    return ligada;
  } catch (e) {
    console.warn("[ia-controle] não consegui ler a chave; seguindo como ligada:", (e as Error)?.message ?? e);
    return true;
  }
}

/** Barra a chamada paga quando a chave está desligada. */
export async function exigirIaLigada(rotina?: string): Promise<void> {
  if (!(await iaLigada())) throw new IaDesligadaError(rotina);
}

/** Resposta padrão dos relógios quando a chave está desligada. */
export const respostaDesligada = () => Response.json({ ok: true, desligado: "IA desligada no portal: nada rodou" });

/** Só para testes. */
export function _definirCache(ligada: boolean | null) {
  cache = ligada === null ? null : { ligada, em: Date.now() };
}
