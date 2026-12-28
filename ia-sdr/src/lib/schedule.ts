import { SDR_CONFIG } from "../config/sdr.ts";
import { atLocalMinutes, hm, localDayStart, toLocal } from "./time.ts";

export interface Interval {
  start: Date;
  end: Date;
}

/** 28/12/2026 (Kelvin): recesso de fim de ano, a agenda abre em 04/01/2027 (00:00 de Brasília). */
export const REUNIOES_A_PARTIR_DE = Date.parse("2027-01-04T03:00:00Z");
const RECESSO_INICIO = Date.parse("2026-12-28T03:00:00Z");

/** Todos os horários possíveis de reunião (sem olhar a agenda), dentro dos próximos N dias. */
type CfgReuniao = typeof SDR_CONFIG.reuniao & { liberarDias?: string[] };

/** 28/12 (Kelvin): exceções ao recesso por lead (dias "AAAA-MM-DD" liberados só para ele). */
export const RECESSO_LIBERADO: Record<string, string[]> = {
  // Sueli (19 99710-6880), indicada pela MarcIA da imobiliária: pode 29 ou 30/12, ou a partir de 04/01
  "d2b1fbab-3b37-41c2-bc8b-04adf1c2808d": ["2026-12-29", "2026-12-30"],
};

export function cfgDoLead(leadId: string, cfg: CfgReuniao = SDR_CONFIG.reuniao): CfgReuniao {
  return RECESSO_LIBERADO[leadId] ? { ...cfg, liberarDias: RECESSO_LIBERADO[leadId] } : cfg;
}

export function candidateSlots(now: Date, cfg: CfgReuniao = SDR_CONFIG.reuniao): Interval[] {
  const step = cfg.duracaoMin + cfg.intervaloEntreReunioesMin;
  const earliest = now.getTime() + cfg.antecedenciaMinimaHoras * 3_600_000;
  const slots: Interval[] = [];

  // 28/12 (Kelvin): nunca reunião no mesmo dia; sempre a partir do dia seguinte
  for (let day = 1; day <= cfg.diasAFrente; day++) {
    const dayStart = localDayStart(now, day);
    const dow = toLocal(dayStart).dow;
    // 19/11: a Gabi ofereceu sexta 20/11 (feriado) para três leads. Feriado não tem horário de reunião.
    if (ehFeriado(dayStart)) continue;
    // 28/12 (Kelvin): recesso, nenhuma reunião de 28/12/2026 a 03/01/2027; só a partir de segunda, 04/01/2027
    if (dayStart.getTime() >= RECESSO_INICIO && dayStart.getTime() < REUNIOES_A_PARTIR_DE) {
      const l = toLocal(dayStart);
      const chave = `${l.y}-${String(l.m).padStart(2, "0")}-${String(l.d).padStart(2, "0")}`;
      if (!cfg.liberarDias?.includes(chave)) continue;
    }
    for (const [ini, fim] of cfg.janelas[dow] ?? []) {
      for (let t = hm(ini); t + cfg.duracaoMin <= hm(fim); t += step) {
        const start = atLocalMinutes(dayStart, t);
        if (start.getTime() < earliest) continue;
        slots.push({ start, end: new Date(start.getTime() + cfg.duracaoMin * 60_000) });
      }
    }
  }
  return slots;
}

/** Feriado da lista do SDR (fixos "MM-DD" e extras "AAAA-MM-DD"), pela data local. */
export function ehFeriado(d: Date): boolean {
  const l = toLocal(d);
  const mmdd = `${String(l.m).padStart(2, "0")}-${String(l.d).padStart(2, "0")}`;
  const f = SDR_CONFIG.followUp as unknown as { feriadosFixos?: string[]; feriadosExtras?: string[] };
  return !!(f.feriadosFixos?.includes(mmdd) || f.feriadosExtras?.includes(`${l.y}-${mmdd}`));
}

export function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}

/** Horários livres = candidatos que não batem com nenhum compromisso ocupado do Google Agenda. */
export function freeSlots(now: Date, busy: Interval[], cfg: CfgReuniao = SDR_CONFIG.reuniao): Interval[] {
  return candidateSlots(now, cfg).filter((s) => !busy.some((b) => overlaps(s, b)));
}

/**
 * Escolhe poucas opções bem distribuídas para oferecer ao lead
 * (no máximo uma por dia, priorizando os dias mais próximos).
 */
export function pickOptions(slots: Interval[], max = SDR_CONFIG.reuniao.maxOpcoesOferecidas): Interval[] {
  const byDay = new Map<string, Interval>();
  for (const s of slots) {
    const l = toLocal(s.start);
    const k = `${l.y}-${l.m}-${l.d}`;
    if (!byDay.has(k)) byDay.set(k, s);
  }
  const picked = [...byDay.values()].slice(0, max);
  return picked.length >= max ? picked : slots.slice(0, max);
}

/** Confere se um horário escolhido pelo lead é válido pelas regras da agenda. */
export function isValidSlot(start: Date, now: Date, cfg: CfgReuniao = SDR_CONFIG.reuniao): boolean {
  return candidateSlots(now, cfg).some((s) => s.start.getTime() === start.getTime());
}

/** Quando mandar confirmação e lembrete de uma reunião. */
export function reminderTimes(start: Date, now: Date) {
  const L = SDR_CONFIG.lembretes;
  const local = toLocal(start);
  const confirm =
    local.h >= 12
      ? atLocalMinutes(localDayStart(start), hm(L.confirmacaoMesmoDiaHora))
      : atLocalMinutes(localDayStart(start, -1), hm(L.confirmacaoDiaAnteriorHora));
  const reminder = new Date(start.getTime() - L.lembreteAntesMin * 60_000);
  return {
    confirm_at: confirm.toISOString(),
    // Se a reunião foi marcada depois do horário da confirmação, não precisa confirmar de novo
    confirm_sent_at: confirm <= now ? now.toISOString() : null,
    reminder_at: reminder.toISOString(),
    reminder_sent_at: reminder <= now ? now.toISOString() : null,
  };
}

