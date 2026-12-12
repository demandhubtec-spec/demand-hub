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

type Estado = { ligado: boolean; janela_inicio: string | null; janela_fim: string | null; excecoes: string[] | null };
let cache: { estado: Estado | null; em: number } | null = null;

async function lerEstado(): Promise<Estado | null> {
  if (cache && Date.now() - cache.em < 20_000) return cache.estado;
  try {
    const { data, error } = await db().from("ia_controle").select("ligado, janela_inicio, janela_fim, excecoes").eq("id", 1).maybeSingle();
    if (error) throw error;
    cache = { estado: (data as Estado | null) ?? null, em: Date.now() };
    return cache.estado;
  } catch (e) {
    console.warn("[ia-controle] não consegui ler a chave; seguindo como ligada:", (e as Error)?.message ?? e);
    return null;
  }
}

/** Ligada = chave ligada, ou agora dentro da janela programada (12/12: ex. só a segunda-feira inteira). */
export function estaLigada(e: Estado | null, agora = new Date()): boolean {
  if (!e) return true;
  if (e.ligado !== false) return true;
  if (e.janela_inicio && e.janela_fim) {
    const t = agora.getTime();
    if (t >= new Date(e.janela_inicio).getTime() && t < new Date(e.janela_fim).getTime()) return true;
  }
  return false;
}

/**
 * A IA pode rodar? Sem rotina: só se estiver ligada (ou na janela). Com rotina: também se a rotina estiver
 * nas exceções (12/12: ex. só a Ana escrevendo as sequências, com o resto desligado).
 */
export async function iaLigada(rotina?: string): Promise<boolean> {
  const e = await lerEstado();
  if (estaLigada(e)) return true;
  return !!rotina && !!e?.excecoes?.includes(rotina);
}

/** Barra a chamada paga quando a chave está desligada. */
export async function exigirIaLigada(rotina?: string): Promise<void> {
  if (!(await iaLigada(rotina))) throw new IaDesligadaError(rotina);
}

/** Resposta padrão dos relógios quando a chave está desligada. */
export const respostaDesligada = () => Response.json({ ok: true, desligado: "IA desligada no portal: nada rodou" });

/** Só para testes. */
export function _definirCache(estado: Estado | null | undefined) {
  cache = estado === undefined ? null : { estado, em: Date.now() };
}
