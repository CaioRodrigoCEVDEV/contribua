/*
 * Motor de datas e janelas de envio das notificações automáticas.
 *
 * Todas as contas de "quantos dias faltam" são feitas com datas civis (ano,
 * mês e dia), em UTC, e nunca com diferenças de 24 horas. Isso evita o clássico
 * erro de um dia na virada do horário de verão ou em fusos diferentes.
 */

export const DEFAULT_TIME_ZONE = "America/Sao_Paulo";
export const PERIODS = Object.freeze(["manha", "tarde", "noite"]);
export const PERIOD_LABELS = Object.freeze({
  manha: "Manhã",
  tarde: "Tarde",
  noite: "Noite"
});
export const DEFAULT_PERIOD_TIMES = Object.freeze({
  manha: "09:00",
  tarde: "14:00",
  noite: "19:00"
});
export const DEFAULT_REMINDER_DAYS = Object.freeze([7, 5, 3, 2, 1, 0]);
export const MAX_REMINDER_DAYS = 365;
export const WEEKDAY_LABELS = Object.freeze([
  "Domingo",
  "Segunda",
  "Terça",
  "Quarta",
  "Quinta",
  "Sexta",
  "Sábado"
]);

const MONTH_NAMES = Object.freeze({
  janeiro: 1,
  fevereiro: 2,
  marco: 3,
  abril: 4,
  maio: 5,
  junho: 6,
  julho: 7,
  agosto: 8,
  setembro: 9,
  outubro: 10,
  novembro: 11,
  dezembro: 12
});

function pad2(value) {
  return String(value).padStart(2, "0");
}

function isLeapYear(year) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function daysInMonth(year, month) {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function buildDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (year < 1900 || year > 9999) return null;
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day, key: `${year}-${pad2(month)}-${pad2(day)}` };
}

function normalizeTwoDigitYear(year) {
  const value = Number(year);
  if (!Number.isInteger(value)) return null;
  if (String(year).length <= 2) return value >= 69 ? 1900 + value : 2000 + value;
  return value;
}

function normalizeText(value) {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/**
 * Aceita as formas usadas no cadastro atual e em registros antigos:
 * 24/12/2026, 24-12-2026, 24.12.2026, 2026-12-24, 24/12/26
 * e "24 de dezembro de 2026". Texto extra ao redor é ignorado.
 */
export function parseCivilDate(value) {
  if (value == null) return null;

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return buildDate(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate());
  }

  const text = String(value).trim();
  if (!text) return null;

  let match = text.match(/(?:^|\D)(\d{4})-(\d{1,2})-(\d{1,2})(?:\D|$)/);
  if (match) {
    return buildDate(Number(match[1]), Number(match[2]), Number(match[3]));
  }

  match = text.match(/(?:^|\D)(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?:\D|$)/);
  if (match) {
    return buildDate(
      normalizeTwoDigitYear(match[3]),
      Number(match[2]),
      Number(match[1])
    );
  }

  const normalized = normalizeText(text);
  match = normalized.match(/(\d{1,2})\s+de\s+([a-z]+)\s+de\s+(\d{4})/);
  if (match) {
    const month = MONTH_NAMES[match[2]];
    if (month) return buildDate(Number(match[3]), month, Number(match[1]));
  }

  return null;
}

export function dateKeyFromParts(year, month, day) {
  return buildDate(year, month, day)?.key || "";
}

export function isDateKey(value) {
  if (typeof value !== "string") return false;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return Boolean(match && buildDate(Number(match[1]), Number(match[2]), Number(match[3])));
}

function keyParts(key) {
  const match = String(key || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

export function keyToUtcMs(key) {
  const parts = keyParts(key);
  if (!parts) return NaN;
  return Date.UTC(parts.year, parts.month - 1, parts.day);
}

export function addDaysToKey(key, amount) {
  const parts = keyParts(key);
  if (!parts) return "";
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + Number(amount || 0)));
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

/** Diferença em dias civis: `toKey - fromKey`. */
export function civilDayDifference(fromKey, toKey) {
  const from = keyToUtcMs(fromKey);
  const to = keyToUtcMs(toKey);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  return Math.round((to - from) / 86_400_000);
}

export function weekdayOfKey(key) {
  const ms = keyToUtcMs(key);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).getUTCDay();
}

export function formatDateKeyBr(key) {
  const parts = keyParts(key);
  if (!parts) return "";
  return `${pad2(parts.day)}/${pad2(parts.month)}/${parts.year}`;
}

/** Partes da data/hora local no fuso informado (America/Sao_Paulo por padrão). */
export function localDateTimeParts(now = new Date(), timeZone = DEFAULT_TIME_ZONE) {
  const date = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(date.getTime())) {
    throw new TypeError("Data/hora inválida.");
  }

  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || DEFAULT_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    });
    const values = {};
    for (const part of formatter.formatToParts(date)) {
      if (part.type !== "literal") values[part.type] = part.value;
    }
    const dateKey = `${values.year}-${values.month}-${values.day}`;
    const hour = Number(values.hour);
    const minute = Number(values.minute);
    return {
      dateKey,
      hour,
      minute,
      minutes: hour * 60 + minute,
      weekday: weekdayOfKey(dateKey)
    };
  } catch {
    /*
     * Builds do Node sem ICU completo podem não conhecer o fuso. O Brasil não
     * usa horário de verão desde 2019; UTC-3 é o fallback seguro.
     */
    const shifted = new Date(date.getTime() - 3 * 60 * 60 * 1000);
    const dateKey = `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
    const hours = shifted.getUTCHours();
    const minutes = shifted.getUTCMinutes();
    return {
      dateKey,
      hour: hours,
      minute: minutes,
      minutes: hours * 60 + minutes,
      weekday: weekdayOfKey(dateKey)
    };
  }
}

export function normalizeTime(value, fallback = "09:00") {
  const match = String(value == null ? "" : value).trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match) return fallback;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return fallback;
  }
  return `${pad2(hour)}:${pad2(minute)}`;
}

export function timeToMinutes(value) {
  const normalized = normalizeTime(value, "");
  if (!normalized) return null;
  const [hour, minute] = normalized.split(":").map(Number);
  return hour * 60 + minute;
}

export function normalizeReminderDays(value) {
  const source = Array.isArray(value) ? value : DEFAULT_REMINDER_DAYS;
  const unique = new Set();
  for (const item of source) {
    const days = Number(item);
    if (Number.isInteger(days) && days >= 0 && days <= MAX_REMINDER_DAYS) unique.add(days);
  }
  const list = [...unique].sort((a, b) => b - a);
  return list;
}

export function normalizeWeekdays(value) {
  const source = Array.isArray(value) ? value : [0, 1, 2, 3, 4, 5, 6];
  const unique = new Set();
  for (const item of source) {
    const day = Number(item);
    if (Number.isInteger(day) && day >= 0 && day <= 6) unique.add(day);
  }
  return [...unique].sort((a, b) => a - b);
}

export function normalizePeriods(value) {
  const source = Array.isArray(value) ? value : PERIODS;
  const unique = new Set();
  for (const item of source) {
    const period = String(item || "").trim().toLowerCase();
    if (PERIODS.includes(period)) unique.add(period);
  }
  return PERIODS.filter((period) => unique.has(period));
}

export function resolveReminderStage(daysUntil, reminderDays = DEFAULT_REMINDER_DAYS) {
  const days = Number(daysUntil);
  if (!Number.isInteger(days)) return null;
  if (days < 0) return { key: "overdue", kind: "overdue", days_until: days };
  const configured = normalizeReminderDays(reminderDays);
  if (!configured.includes(days)) return null;
  return {
    key: days === 0 ? "due" : `${days}d`,
    kind: days === 0 ? "due" : "reminder",
    days_until: days
  };
}

export function stageLabel(stage) {
  if (!stage) return "";
  if (stage === "due") return "No dia do vencimento";
  if (stage === "overdue") return "Após o vencimento";
  if (/^\d+d$/.test(stage)) {
    const days = Number(stage.slice(0, -1));
    return days === 1 ? "1 dia antes" : `${days} dias antes`;
  }
  return stage;
}

/** Rótulo em português sem valores negativos ou inconsistentes. */
export function countdownLabel(daysUntil) {
  if (daysUntil === null || daysUntil === undefined || daysUntil === "") return "Sem vencimento válido";
  const days = Number(daysUntil);
  if (!Number.isInteger(days)) return "Sem vencimento válido";
  if (days > 1) return `Faltam ${days} dias`;
  if (days === 1) return "Falta 1 dia";
  if (days === 0) return "Hoje é o dia do vencimento";
  const late = Math.abs(days);
  return late === 1 ? "Venceu há 1 dia" : `Venceu há ${late} dias`;
}

export function isWeekdayAllowed(dateKey, frequency = "daily", weekdays = [0, 1, 2, 3, 4, 5, 6]) {
  if (frequency !== "weekdays") return true;
  const day = weekdayOfKey(dateKey);
  if (day == null) return false;
  return normalizeWeekdays(weekdays).includes(day);
}

/**
 * Índice do rodízio (0=manhã, 1=tarde, 2=noite). No modo "dias específicos",
 * conta apenas os dias permitidos para que a alternância não "pule" à toa.
 */
export function rotationIndex(anchorKey, dateKey, frequency = "daily", weekdays = [0, 1, 2, 3, 4, 5, 6]) {
  if (!isDateKey(anchorKey) || !isDateKey(dateKey) || anchorKey > dateKey) return 0;
  if (frequency !== "weekdays") {
    const difference = civilDayDifference(anchorKey, dateKey);
    return difference == null ? 0 : ((difference % 3) + 3) % 3;
  }

  let eligible = 0;
  let cursor = anchorKey;
  for (let guard = 0; guard <= MAX_REMINDER_DAYS * 2 && cursor <= dateKey; guard += 1) {
    if (isWeekdayAllowed(cursor, frequency, weekdays)) eligible += 1;
    cursor = addDaysToKey(cursor, 1);
  }
  return eligible > 0 ? (eligible - 1) % 3 : 0;
}

export function periodForRotation(anchorKey, dateKey, frequency = "daily", weekdays = [0, 1, 2, 3, 4, 5, 6]) {
  return PERIODS[rotationIndex(anchorKey, dateKey, frequency, weekdays)];
}

/*
 * O período é "manha"/"tarde"/"noite", mas as colunas do banco (e o payload
 * da API) usam "morning_time"/"afternoon_time"/"evening_time". Manter o mapa
 * explícito evita que o agendador ignore o horário escolhido pelo usuário e
 * caia sempre no padrão.
 */
const PERIOD_TIME_FIELDS = Object.freeze({
  manha: "morning_time",
  tarde: "afternoon_time",
  noite: "evening_time"
});

export function slotTimeForPeriod(config = {}, period) {
  const field = PERIOD_TIME_FIELDS[period];
  const fallback = DEFAULT_PERIOD_TIMES[period];
  if (!field) return normalizeTime("", fallback);
  const value = config[field] || config[`${period}_time`];
  return normalizeTime(value, fallback);
}

function withinSlotWindow(nowMinutes, slotTime, graceMinutes) {
  const slot = timeToMinutes(slotTime);
  if (slot == null) return false;
  const grace = Math.max(0, Math.min(360, Number(graceMinutes) || 0));
  return nowMinutes >= slot && nowMinutes <= Math.min(1439, slot + grace);
}

/** Períodos cujo horário está na janela atual. */
export function duePeriodsAt(config, dateKey, nowMinutes, graceMinutes = 0) {
  const mode = config?.schedule_mode === "fixed" ? "fixed" : "rotation";
  const frequency = config?.frequency === "weekdays" ? "weekdays" : "daily";
  const weekdays = normalizeWeekdays(config?.weekdays);

  let periods;
  if (mode === "rotation") {
    const anchor = isDateKey(config?.rotation_anchor_date)
      ? config.rotation_anchor_date
      : dateKey;
    periods = [periodForRotation(anchor, dateKey, frequency, weekdays)];
  } else {
    periods = normalizePeriods(config?.fixed_periods);
  }

  return periods
    .map((period) => ({
      period,
      time: slotTimeForPeriod(config, period)
    }))
    .filter((slot) => withinSlotWindow(nowMinutes, slot.time, graceMinutes));
}

/**
 * Próxima execução teórica para a interface. Não considera pagamentos futuros:
 * é apenas uma prévia do calendário, não uma promessa de envio.
 */
export function nextScheduledRun(config, { dueDateKey, now = new Date(), timeZone = DEFAULT_TIME_ZONE, horizonDays = 120 } = {}) {
  if (!config?.enabled || config?.paused || !isDateKey(dueDateKey)) return null;
  const local = localDateTimeParts(now, timeZone);
  const frequency = config?.frequency === "weekdays" ? "weekdays" : "daily";
  const weekdays = normalizeWeekdays(config?.weekdays);
  if (frequency === "weekdays" && !weekdays.length) return null;

  for (let offset = 0; offset <= Math.max(1, Math.min(366, horizonDays)); offset += 1) {
    const dateKey = addDaysToKey(local.dateKey, offset);
    if (!isWeekdayAllowed(dateKey, frequency, weekdays)) continue;

    const daysUntil = civilDayDifference(dateKey, dueDateKey);
    const stage = resolveReminderStage(daysUntil, config?.reminder_days);
    if (!stage) continue;

    const anchor = isDateKey(config?.rotation_anchor_date) ? config.rotation_anchor_date : local.dateKey;
    const periods = config?.schedule_mode === "fixed"
      ? normalizePeriods(config?.fixed_periods)
      : [periodForRotation(anchor, dateKey, frequency, weekdays)];

    const slots = periods
      .map((period) => ({ period, time: slotTimeForPeriod(config, period) }))
      .sort((a, b) => timeToMinutes(a.time) - timeToMinutes(b.time));

    for (const slot of slots) {
      const minutes = timeToMinutes(slot.time);
      if (offset === 0 && minutes < local.minutes) continue;
      return {
        date: dateKey,
        date_br: formatDateKeyBr(dateKey),
        time: slot.time,
        period: slot.period,
        period_label: PERIOD_LABELS[slot.period],
        stage: stage.key,
        stage_label: stageLabel(stage.key),
        days_until: daysUntil
      };
    }
  }
  return null;
}
