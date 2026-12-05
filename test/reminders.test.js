import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_REMINDER_DAYS,
  addDaysToKey,
  civilDayDifference,
  countdownLabel,
  dateKeyFromParts,
  duePeriodsAt,
  formatDateKeyBr,
  isWeekdayAllowed,
  localDateTimeParts,
  nextScheduledRun,
  normalizeReminderDays,
  parseCivilDate,
  periodForRotation,
  resolveReminderStage,
  rotationIndex,
  slotTimeForPeriod,
  stageLabel,
  weekdayOfKey
} from "../src/reminders.js";

test("interpreta os formatos de vencimento usados no cadastro", () => {
  const expected = "2026-12-24";
  for (const value of [
    "24/12/2026",
    "24-12-2026",
    "24.12.2026",
    "2026-12-24",
    "24/12/26",
    "24 de dezembro de 2026",
    "Vence em 24/12/2026 às 19h"
  ]) {
    assert.equal(parseCivilDate(value)?.key, expected, value);
  }

  assert.equal(parseCivilDate("31/02/2026"), null);
  assert.equal(parseCivilDate("00/12/2026"), null);
  assert.equal(parseCivilDate("24/13/2026"), null);
  assert.equal(parseCivilDate(""), null);
  assert.equal(parseCivilDate(null), null);
  assert.equal(parseCivilDate("sem data"), null);
});

test("aceita 29 de fevereiro apenas em ano bissexto", () => {
  assert.equal(parseCivilDate("29/02/2028")?.key, "2028-02-29");
  assert.equal(parseCivilDate("29/02/2026"), null);
});

test("calcula a contagem regressiva em datas civis", () => {
  const due = "2026-12-24";
  assert.equal(civilDayDifference("2026-12-17", due), 7);
  assert.equal(civilDayDifference("2026-12-19", due), 5);
  assert.equal(civilDayDifference("2026-12-21", due), 3);
  assert.equal(civilDayDifference("2026-12-22", due), 2);
  assert.equal(civilDayDifference("2026-12-23", due), 1);
  assert.equal(civilDayDifference("2026-12-24", due), 0);
  assert.equal(civilDayDifference("2026-12-25", due), -1);
});

test("trata virada de mês, virada de ano e ano bissexto", () => {
  assert.equal(civilDayDifference("2027-01-02", "2026-12-24"), -9);
  assert.equal(civilDayDifference("2025-12-31", "2026-01-01"), 1);
  assert.equal(civilDayDifference("2026-02-28", "2026-03-01"), 1);
  assert.equal(civilDayDifference("2028-02-28", "2028-03-01"), 2);
  assert.equal(addDaysToKey("2026-12-31", 1), "2027-01-01");
  assert.equal(addDaysToKey("2026-03-01", -1), "2026-02-28");
});

test("usa o fuso de São Paulo e não erra a data na virada da noite", () => {
  const lateNightUtc = new Date("2026-12-24T02:30:00Z"); // 23:30 de 23/12 em SP
  const local = localDateTimeParts(lateNightUtc, "America/Sao_Paulo");
  assert.equal(local.dateKey, "2026-12-23");
  assert.equal(local.hour, 23);
  assert.equal(local.minute, 30);

  const aroundMidnightUtc = new Date("2026-12-24T03:05:00Z"); // 00:05 de 24/12 em SP
  assert.equal(localDateTimeParts(aroundMidnightUtc, "America/Sao_Paulo").dateKey, "2026-12-24");
});

test("resolve a etapa correta e não inventa etapa para dias não configurados", () => {
  assert.equal(resolveReminderStage(7)?.key, "7d");
  assert.equal(resolveReminderStage(5)?.key, "5d");
  assert.equal(resolveReminderStage(3)?.key, "3d");
  assert.equal(resolveReminderStage(2)?.key, "2d");
  assert.equal(resolveReminderStage(1)?.key, "1d");
  assert.equal(resolveReminderStage(0)?.key, "due");
  assert.equal(resolveReminderStage(-1)?.key, "overdue");
  assert.equal(resolveReminderStage(4), null);
  assert.equal(resolveReminderStage(8), null);
  assert.equal(resolveReminderStage(10, [10, 0])?.key, "10d");
  assert.deepEqual(normalizeReminderDays([7, 7, 0, 3, 999, -1]), [7, 3, 0]);
  assert.deepEqual(normalizeReminderDays([]), []);
});

test("rótulos não exibem dias negativos nem quebram com data inválida", () => {
  assert.equal(countdownLabel(7), "Faltam 7 dias");
  assert.equal(countdownLabel(1), "Falta 1 dia");
  assert.equal(countdownLabel(0), "Hoje é o dia do vencimento");
  assert.equal(countdownLabel(-1), "Venceu há 1 dia");
  assert.equal(countdownLabel(-9), "Venceu há 9 dias");
  assert.equal(countdownLabel(null), "Sem vencimento válido");
  assert.equal(stageLabel("7d"), "7 dias antes");
  assert.equal(stageLabel("1d"), "1 dia antes");
  assert.equal(stageLabel("due"), "No dia do vencimento");
  assert.equal(stageLabel("overdue"), "Após o vencimento");
});

test("respeita os dias da semana", () => {
  // 17/12/2026 é quinta-feira; 20/12/2026 é domingo.
  assert.equal(weekdayOfKey("2026-12-17"), 4);
  assert.equal(weekdayOfKey("2026-12-20"), 0);
  assert.equal(isWeekdayAllowed("2026-12-20", "daily", [1, 2, 3, 4, 5]), true);
  assert.equal(isWeekdayAllowed("2026-12-20", "weekdays", [1, 2, 3, 4, 5]), false);
  assert.equal(isWeekdayAllowed("2026-12-20", "weekdays", [0]), true);
});

test("rodízio alterna manhã, tarde e noite e continua na virada do mês", () => {
  const anchor = "2026-12-21";
  assert.equal(periodForRotation(anchor, "2026-12-21"), "manha");
  assert.equal(periodForRotation(anchor, "2026-12-22"), "tarde");
  assert.equal(periodForRotation(anchor, "2026-12-23"), "noite");
  assert.equal(periodForRotation(anchor, "2026-12-24"), "manha");
  assert.equal(periodForRotation(anchor, "2027-01-01"), "noite");
});

test("rodízio com dias específicos conta apenas os dias permitidos", () => {
  const anchor = "2026-12-21"; // segunda
  const weekdays = [1, 3, 5]; // seg, qua, sex
  assert.equal(rotationIndex(anchor, "2026-12-21", "weekdays", weekdays), 0);
  assert.equal(rotationIndex(anchor, "2026-12-23", "weekdays", weekdays), 1);
  assert.equal(rotationIndex(anchor, "2026-12-25", "weekdays", weekdays), 2);
  assert.equal(rotationIndex(anchor, "2026-12-28", "weekdays", weekdays), 0);
});

test("janela de horário fixo respeita o horário e a tolerância", () => {
  const config = {
    schedule_mode: "fixed",
    frequency: "daily",
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    fixed_periods: ["manha", "tarde", "noite"],
    morning_time: "09:00",
    afternoon_time: "14:00",
    evening_time: "19:00"
  };
  assert.deepEqual(duePeriodsAt(config, "2026-12-17", 9 * 60, 20), [
    { period: "manha", time: "09:00" }
  ]);
  assert.deepEqual(duePeriodsAt(config, "2026-12-17", 9 * 60 + 20, 20), [
    { period: "manha", time: "09:00" }
  ]);
  assert.deepEqual(duePeriodsAt(config, "2026-12-17", 9 * 60 + 21, 20), []);
  assert.deepEqual(duePeriodsAt(config, "2026-12-17", 14 * 60, 0), [
    { period: "tarde", time: "14:00" }
  ]);
  assert.deepEqual(duePeriodsAt(config, "2026-12-17", 19 * 60, 0), [
    { period: "noite", time: "19:00" }
  ]);
  assert.deepEqual(duePeriodsAt({ ...config, fixed_periods: ["noite"] }, "2026-12-17", 9 * 60, 20), []);
});

test("mapeia cada período para a coluna de horário configurada", () => {
  const config = {
    morning_time: "08:30",
    afternoon_time: "14:15",
    evening_time: "20:45"
  };
  assert.equal(slotTimeForPeriod(config, "manha"), "08:30");
  assert.equal(slotTimeForPeriod(config, "tarde"), "14:15");
  assert.equal(slotTimeForPeriod(config, "noite"), "20:45");
  assert.equal(slotTimeForPeriod({}, "manha"), "09:00");
  assert.equal(slotTimeForPeriod({}, "tarde"), "14:00");
  assert.equal(slotTimeForPeriod({}, "noite"), "19:00");
});

test("janela de horário fixo usa o horário escolhido pelo usuário", () => {
  const config = {
    schedule_mode: "fixed",
    frequency: "daily",
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    fixed_periods: ["manha", "tarde", "noite"],
    morning_time: "08:30",
    afternoon_time: "14:15",
    evening_time: "20:45"
  };
  assert.deepEqual(duePeriodsAt(config, "2026-12-17", 8 * 60 + 30, 5), [
    { period: "manha", time: "08:30" }
  ]);
  // 09:00 é o padrão antigo; não pode casar quando o usuário escolheu 08:30.
  assert.deepEqual(duePeriodsAt(config, "2026-12-17", 9 * 60, 5), []);
  assert.deepEqual(duePeriodsAt(config, "2026-12-17", 14 * 60 + 15, 0), [
    { period: "tarde", time: "14:15" }
  ]);
  assert.deepEqual(duePeriodsAt(config, "2026-12-17", 20 * 60 + 45, 0), [
    { period: "noite", time: "20:45" }
  ]);
});

test("calcula a próxima execução teórica a partir do vencimento", () => {
  const config = {
    enabled: true,
    paused: false,
    schedule_mode: "rotation",
    frequency: "daily",
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    fixed_periods: ["manha", "tarde", "noite"],
    morning_time: "09:00",
    afternoon_time: "14:00",
    evening_time: "19:00",
    reminder_days: DEFAULT_REMINDER_DAYS,
    rotation_anchor_date: "2026-12-20"
  };
  const now = new Date("2026-12-20T12:00:00Z"); // 09:00 em SP, faltam 4 dias
  const next = nextScheduledRun(config, { dueDateKey: "2026-12-24", now, timeZone: "America/Sao_Paulo" });
  assert.equal(next.date, "2026-12-21"); // faltam 3 dias, primeiro dia com etapa
  assert.equal(next.period, "tarde"); // anchor 20/manhã, 21/tarde
  assert.equal(next.time, "14:00");
  assert.equal(next.stage, "3d");

  const disabled = nextScheduledRun({ ...config, enabled: false }, {
    dueDateKey: "2026-12-24",
    now,
    timeZone: "America/Sao_Paulo"
  });
  assert.equal(disabled, null);
});

test("próxima execução teórica usa o horário configurado", () => {
  const config = {
    enabled: true,
    paused: false,
    schedule_mode: "fixed",
    frequency: "daily",
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    fixed_periods: ["manha"],
    morning_time: "08:30",
    afternoon_time: "14:15",
    evening_time: "20:45",
    reminder_days: DEFAULT_REMINDER_DAYS,
    rotation_anchor_date: "2026-12-20"
  };
  const now = new Date("2026-12-20T10:00:00Z"); // 07:00 em SP, faltam 4 dias
  const next = nextScheduledRun(config, {
    dueDateKey: "2026-12-24",
    now,
    timeZone: "America/Sao_Paulo"
  });
  assert.equal(next.date, "2026-12-21"); // faltam 3 dias
  assert.equal(next.period, "manha");
  assert.equal(next.time, "08:30");
});

test("formata datas para o padrão brasileiro", () => {
  assert.equal(formatDateKeyBr("2026-12-24"), "24/12/2026");
  assert.equal(dateKeyFromParts(2026, 12, 24), "2026-12-24");
});
