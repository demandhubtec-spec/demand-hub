/**
 * Chamada à API da OpenAI (Chat Completions) com function calling.
 */
import { env } from "./env.ts";
import { registrarUso } from "./uso-ia.ts";
import { exigirIaLigada } from "./ia-controle.ts";

export interface Tool {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export interface LLMResponse {
  message: { role: "assistant"; content: string | null; tool_calls?: ToolCall[] };
  finish_reason: string;
}

export async function callLLM(opts: {
  system: string;
  messages: ChatMessage[];
  tools?: Tool[];
  maxTokens?: number;
  /** Força a resposta em JSON (response_format json_object). */
  json?: boolean;
  /** 07/12: nome da rotina para o painel de custo (ex.: "followup", "callface_leitura"). */
  rotina?: string;
  leadId?: string | null;
}): Promise<LLMResponse> {
  await exigirIaLigada(opts.rotina);
  const body: Record<string, unknown> = {
    model: env.openaiModel,
    messages: [{ role: "system", content: opts.system }, ...opts.messages],
    max_completion_tokens: opts.maxTokens ?? 2000,
  };
  if (env.openaiReasoningEffort) body.reasoning_effort = env.openaiReasoningEffort;
  if (opts.json) body.response_format = { type: "json_object" };
  if (opts.tools?.length) {
    body.tools = opts.tools.map((t) => ({
      type: "function",
      function: { name: t.name, description: t.description, parameters: t.input_schema },
    }));
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.openaiKey}` },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      const json = (await res.json()) as { choices: LLMResponse[]; model?: string; usage?: Parameters<typeof registrarUso>[0]["uso"] };
      await registrarUso({ rotina: opts.rotina ?? "outros", modelo: json.model ?? String(body.model), uso: json.usage, leadId: opts.leadId });
      return json.choices[0];
    }
    const erro = await res.text();
    // 07/12: sem crédito na OpenAI não adianta tentar de novo (no dia 04/12 isso triplicou os erros)
    const semCredito = res.status === 429 && /insufficient_quota|credit|billing/i.test(erro);
    if (!semCredito && [429, 500, 502, 503].includes(res.status) && attempt < 2) {
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      continue;
    }
    throw new Error(`OpenAI API ${res.status}: ${erro}`);
  }
  throw new Error("OpenAI API: sem resposta");
}

export function parseArgs(call: ToolCall): Record<string, unknown> {
  try {
    return JSON.parse(call.function.arguments || "{}");
  } catch {
    return {};
  }
}
