/**
 * 28/12/2026: a sexta (5) saiu dos dias de 1º contato por causa do Natal (25/12) e do Ano Novo (01/01), que caem
 * na sexta. O disparo de 1º contato (função outreach-wa-tick) não conhece feriado, então a sexta fica fora até
 * passar o 01/01. A partir de 02/01/2027 o relógio devolve a sexta sozinho, uma vez.
 */
import { db } from "./db.ts";

export async function devolverSextaDepoisDoAnoNovo(now = new Date()) {
  if (now.getTime() < Date.parse("2027-01-02T03:00:00Z")) return { skipped: "antes de 02/01" };
  const { data } = await db().from("outreach_config").select("send_days").eq("id", 1).maybeSingle();
  const dias = ((data as { send_days?: number[] } | null)?.send_days ?? []).slice();
  if (dias.includes(5)) return { skipped: "sexta já está" };
  dias.push(5);
  dias.sort((a, b) => a - b);
  await db().from("outreach_config").update({ send_days: dias }).eq("id", 1);
  return { devolvida: true, dias };
}
