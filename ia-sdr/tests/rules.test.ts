import { test } from "node:test";
import assert from "node:assert/strict";
import { candidateSlots, freeSlots, isValidSlot, pickOptions } from "../src/lib/schedule.ts";
import { clampToBusinessTime, isBusinessTime, nextFollowUpAt } from "../src/lib/followup.ts";
import { formatBR, fromLocal, toLocal } from "../src/lib/time.ts";

const hhmm = (d: Date) => {
  const l = toLocal(d);
  return `${String(l.h).padStart(2, "0")}:${String(l.min).padStart(2, "0")}`;
};

const DIA_TODO = Array.from({ length: 22 }, (_, i) => `${String(9 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);

test("dias úteis: reuniões de 30 min das 9h às 20h (28/12)", () => {
  const now = fromLocal(2026, 10, 20, 18, 0); // terça 18:00 → quarta inteira livre
  const day = candidateSlots(now).filter((s) => toLocal(s.start).d === 21);
  assert.deepEqual(day.map((s) => hhmm(s.start)), DIA_TODO);
  assert.equal(hhmm(day[day.length - 1].end), "20:00");
});

test("sábado: das 9h às 17h (28/12)", () => {
  const now = fromLocal(2026, 10, 21, 9, 0);
  const sat = candidateSlots(now).filter((s) => toLocal(s.start).d === 24);
  assert.deepEqual(sat.map((s) => hhmm(s.start)), DIA_TODO.slice(0, 16));
});

test("domingo não tem reunião", () => {
  const now = fromLocal(2026, 10, 21, 9, 0);
  assert.equal(candidateSlots(now).filter((s) => toLocal(s.start).dow === 0).length, 0);
});

test("nunca reunião no mesmo dia (28/12)", () => {
  const today = candidateSlots(fromLocal(2026, 10, 21, 8, 0)).filter((s) => toLocal(s.start).d === 21);
  assert.deepEqual(today.map((s) => hhmm(s.start)), []);
  const amanha = candidateSlots(fromLocal(2026, 10, 21, 8, 0)).filter((s) => toLocal(s.start).d === 22);
  assert.equal(hhmm(amanha[0].start), "09:00");
});

test("recesso: nenhuma reunião até 03/01/2027 (28/12)", () => {
  const s = candidateSlots(fromLocal(2026, 12, 28, 9, 0));
  assert.ok(s.length > 0);
  assert.equal(toLocal(s[0].start).d, 4);
  assert.equal(toLocal(s[0].start).m, 1);
});

test("remove horários ocupados no Google Agenda", () => {
  const now = fromLocal(2026, 10, 21, 14, 0);
  const busy = [{ start: fromLocal(2026, 10, 22, 17, 45), end: fromLocal(2026, 10, 22, 18, 15) }];
  const dia = freeSlots(now, busy).filter((s) => toLocal(s.start).d === 22).map((s) => hhmm(s.start));
  assert.ok(dia.includes("17:00") && dia.includes("18:30") && !dia.includes("17:30") && !dia.includes("18:00"));
});

test("oferece 2 opções em dias diferentes (19/11)", () => {
  const now = fromLocal(2026, 10, 21, 9, 0);
  const opts = pickOptions(freeSlots(now, []));
  assert.equal(opts.length, 2);
  assert.equal(new Set(opts.map((o) => toLocal(o.start).d)).size, 2);
  assert.notEqual(toLocal(opts[0].start).d, 21); // nunca no mesmo dia
  assert.ok(formatBR(opts[0].start).length > 0);
});

test("valida horário escolhido", () => {
  const now = fromLocal(2026, 10, 21, 9, 0);
  assert.ok(isValidSlot(fromLocal(2026, 10, 22, 10, 30), now));
  assert.ok(!isValidSlot(fromLocal(2026, 10, 22, 10, 15), now));
  assert.ok(isValidSlot(fromLocal(2026, 10, 22, 19, 30), now)); // termina 20:00
  assert.ok(!isValidSlot(fromLocal(2026, 10, 22, 20, 0), now)); // termina 20:30
  assert.ok(!isValidSlot(fromLocal(2026, 10, 21, 15, 0), now)); // mesmo dia
  assert.ok(!isValidSlot(fromLocal(2026, 10, 25, 10, 0), now)); // domingo
});

test("horário comercial do follow-up: dias úteis 08–18h", () => {
  assert.ok(isBusinessTime(fromLocal(2026, 10, 21, 8, 0)));
  assert.ok(isBusinessTime(fromLocal(2026, 10, 21, 17, 59)));
  assert.ok(!isBusinessTime(fromLocal(2026, 10, 21, 18, 0)));
  assert.ok(!isBusinessTime(fromLocal(2026, 10, 21, 3, 0)));
  assert.ok(!isBusinessTime(fromLocal(2026, 10, 24, 10, 0))); // sábado
  assert.ok(!isBusinessTime(fromLocal(2026, 11, 2, 10, 0))); // finados
  assert.ok(!isBusinessTime(fromLocal(2026, 11, 20, 10, 0))); // consciência negra
});

test("follow-up de madrugada/fim de semana vai para o próximo dia útil 08:00", () => {
  const sexta22h = fromLocal(2026, 10, 23, 22, 0);
  const r = toLocal(clampToBusinessTime(sexta22h));
  assert.deepEqual([r.dow, r.h, r.min], [1, 8, 0]); // segunda 08:00
  const q6h = toLocal(clampToBusinessTime(fromLocal(2026, 10, 21, 6, 0)));
  assert.deepEqual([q6h.d, q6h.h], [21, 8]);
});

test("cadência 1, 3, 7 dias intercalando e limite de 12", () => {
  const from = fromLocal(2026, 10, 21, 10, 0); // quarta 10:00
  const a0 = toLocal(nextFollowUpAt(from, 0)!);
  assert.deepEqual([a0.d, a0.h], [22, 10]); // +1 dia
  const a1 = toLocal(nextFollowUpAt(from, 1)!);
  assert.deepEqual([a1.d, a1.dow, a1.h], [26, 1, 8]); // +3 = sábado → segunda 08:00
  const a2 = toLocal(nextFollowUpAt(from, 2)!);
  assert.deepEqual([a2.d, a2.h], [28, 10]); // +7
  const a3 = toLocal(nextFollowUpAt(from, 3)!);
  assert.equal(a3.d, 22); // volta para +1
  assert.ok(nextFollowUpAt(from, 11));
  assert.equal(nextFollowUpAt(from, 12), null);
});

test("nenhum follow-up gerado cai fora do horário comercial", () => {
  let t = fromLocal(2026, 10, 23, 19, 45);
  for (let i = 0; i < 12; i++) {
    const n = nextFollowUpAt(t, i)!;
    assert.ok(isBusinessTime(n), `tentativa ${i + 1} fora do horário: ${formatBR(n)}`);
    t = n;
  }
});
