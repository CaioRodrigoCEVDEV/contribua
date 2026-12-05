import { Router } from "express";
import { query as defaultQuery } from "../db.js";
import { requireAuth, accountLoader, requireOwner } from "../auth.js";
import { decryptSecret as defaultDecrypt } from "../crypto.js";
import { summarizeParticipants } from "../finance.js";
import { generateReminderContent } from "../notification-message.js";
import notificationStore, { createNotificationStore } from "../notification-store.js";
import {
  DEFAULT_REMINDER_DAYS,
  DEFAULT_TIME_ZONE,
  PERIODS,
  PERIOD_LABELS,
  WEEKDAY_LABELS,
  addDaysToKey,
  civilDayDifference,
  countdownLabel,
  formatDateKeyBr,
  localDateTimeParts,
  nextScheduledRun,
  normalizePeriods,
  normalizeReminderDays,
  normalizeTime,
  normalizeWeekdays,
  parseCivilDate,
  periodForRotation,
  resolveReminderStage,
  stageLabel
} from "../reminders.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DELIVERY_STATUSES = ["pending", "processing", "sent", "failed", "cancelled"];
const APP_TIME_ZONE = process.env.NOTIFICATION_TIME_ZONE || DEFAULT_TIME_ZONE;

function isValidTime(value) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || "").trim());
}

function settingsPayload(settings) {
  return {
    enabled: Boolean(settings.enabled),
    paused: Boolean(settings.paused),
    status: !settings.enabled ? "disabled" : settings.paused ? "paused" : "active",
    schedule_mode: settings.schedule_mode === "fixed" ? "fixed" : "rotation",
    frequency: settings.frequency === "weekdays" ? "weekdays" : "daily",
    weekdays: normalizeWeekdays(settings.weekdays),
    fixed_periods: normalizePeriods(settings.fixed_periods),
    times: {
      manha: normalizeTime(settings.morning_time, "09:00"),
      tarde: normalizeTime(settings.afternoon_time, "14:00"),
      noite: normalizeTime(settings.evening_time, "19:00")
    },
    reminder_days: normalizeReminderDays(settings.reminder_days),
    timezone: settings.timezone || APP_TIME_ZONE,
    rotation_anchor_date: settings.rotation_anchor_date || null,
    last_run_at: settings.last_run_at || null
  };
}

function dateValue(value) {
  if (!value) return null;
  if (typeof value === "string") return value.slice(0, 10);
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  }
  return String(value).slice(0, 10);
}

function deliveryPayload(row) {
  return {
    id: row.id,
    scheduled_date: dateValue(row.scheduled_date),
    period: row.period,
    period_label: PERIOD_LABELS[row.period] || row.period,
    stage: row.stage,
    stage_label: stageLabel(row.stage),
    status: row.status,
    message: row.message,
    message_source: row.message_source,
    ai_error: row.ai_error,
    participants_active: Number(row.participants_active || 0),
    participants_paid: Number(row.participants_paid || 0),
    participants_pending: Number(row.participants_pending || 0),
    received_cents: Number(row.received_cents || 0),
    pending_cents: Number(row.pending_cents || 0),
    attempt_count: Number(row.attempt_count || 0),
    unknown_result: Boolean(row.unknown_result),
    error: row.error,
    crm_execution_id: row.crm_execution_id,
    crm_message_id: row.crm_message_id,
    created_at: row.created_at,
    finished_at: row.finished_at
  };
}

function countdownState(table, now, timeZone) {
  const due = parseCivilDate(table.installment_due);
  if (!due) {
    return {
      valid: false,
      date: null,
      date_br: String(table.installment_due || ""),
      days_until: null,
      countdown: "Sem vencimento válido",
      stage: null,
      stage_label: ""
    };
  }
  const local = localDateTimeParts(now, timeZone);
  const daysUntil = civilDayDifference(local.dateKey, due.key);
  const stage = resolveReminderStage(daysUntil, DEFAULT_REMINDER_DAYS);
  return {
    valid: true,
    date: due.key,
    date_br: formatDateKeyBr(due.key),
    days_until: daysUntil,
    countdown: countdownLabel(daysUntil),
    stage: stage ? stage.key : null,
    stage_label: stage ? stageLabel(stage.key) : ""
  };
}

function crmState(user, decrypt) {
  if (!user) return { status: "unavailable", configured: false };
  const secret = decrypt(user.crm_secret || "");
  const configured = Boolean(user.crm_enabled && user.crm_endpoint_url && secret);
  return {
    enabled: Boolean(user.crm_enabled),
    configured,
    status: !user.crm_enabled ? "disabled" : configured ? "ready" : "incomplete"
  };
}

function normalizeSettingsBody(body, current) {
  const errors = [];
  const next = {
    enabled: body.enabled === undefined ? Boolean(current.enabled) : Boolean(body.enabled),
    paused: body.paused === undefined ? Boolean(current.paused) : Boolean(body.paused),
    schedule_mode: current.schedule_mode === "fixed" ? "fixed" : "rotation",
    frequency: current.frequency === "weekdays" ? "weekdays" : "daily",
    weekdays: normalizeWeekdays(current.weekdays),
    fixed_periods: normalizePeriods(current.fixed_periods),
    morning_time: normalizeTime(current.morning_time, "09:00"),
    afternoon_time: normalizeTime(current.afternoon_time, "14:00"),
    evening_time: normalizeTime(current.evening_time, "19:00"),
    reminder_days: normalizeReminderDays(current.reminder_days),
    timezone: current.timezone || APP_TIME_ZONE
  };

  if (body.schedule_mode !== undefined) {
    const mode = String(body.schedule_mode).trim();
    if (!["rotation", "fixed"].includes(mode)) errors.push("Modo de envio inválido.");
    else next.schedule_mode = mode;
  }

  if (body.frequency !== undefined) {
    const frequency = String(body.frequency).trim();
    if (!["daily", "weekdays"].includes(frequency)) errors.push("Frequência inválida.");
    else next.frequency = frequency;
  }

  if (body.weekdays !== undefined) {
    if (!Array.isArray(body.weekdays)) errors.push("Dias da semana inválidos.");
    else next.weekdays = normalizeWeekdays(body.weekdays);
    if (next.frequency === "weekdays" && !next.weekdays.length) {
      errors.push("Selecione ao menos um dia da semana.");
    }
  }

  if (body.fixed_periods !== undefined) {
    if (!Array.isArray(body.fixed_periods)) errors.push("Períodos inválidos.");
    else next.fixed_periods = normalizePeriods(body.fixed_periods);
    if (next.schedule_mode === "fixed" && !next.fixed_periods.length) {
      errors.push("Selecione ao menos um período para os horários fixos.");
    }
  }

  for (const [field, bodyKey] of [
    ["morning_time", "morning_time"],
    ["afternoon_time", "afternoon_time"],
    ["evening_time", "evening_time"]
  ]) {
    if (body[bodyKey] === undefined) continue;
    if (!isValidTime(body[bodyKey])) {
      errors.push("Horário inválido. Use o formato HH:MM.");
      continue;
    }
    next[field] = normalizeTime(body[bodyKey], next[field]);
  }

  if (body.reminder_days !== undefined) {
    if (!Array.isArray(body.reminder_days)) errors.push("Etapas da contagem inválidas.");
    else next.reminder_days = normalizeReminderDays(body.reminder_days);
  }

  return { next, errors };
}

function previewLink(req, table) {
  const requested = String(req.body?.origin || "").trim().replace(/\/+$/, "");
  if (/^https?:\/\//i.test(requested)) return `${requested}/t/${table.slug}`;
  const configured = String(process.env.PUBLIC_BASE_URL || process.env.APP_URL || "")
    .trim()
    .replace(/\/+$/, "");
  return /^https?:\/\//i.test(configured) ? `${configured}/t/${table.slug}` : "";
}

function previewPeriods(config, anchor, dateKey) {
  if (config.schedule_mode === "fixed") {
    const periods = normalizePeriods(config.fixed_periods);
    return periods.length ? periods : ["manha"];
  }
  return [periodForRotation(anchor, dateKey, config.frequency, config.weekdays)];
}

export function createNotificationsRouter({
  query = defaultQuery,
  decrypt = defaultDecrypt,
  store = createNotificationStore({ query })
} = {}) {
  const router = Router();
  router.use(requireAuth, accountLoader(query), requireOwner);

  async function loadTable(req) {
    if (!UUID_RE.test(String(req.params.tableId))) return null;
    return store.loadTableForOwner(req.params.tableId, req.userId);
  }

  async function loadUser(userId) {
    if (typeof query !== "function") return null;
    const { rows } = await query(
      "SELECT crm_enabled, crm_endpoint_url, crm_secret FROM users WHERE id = $1",
      [userId]
    );
    return rows[0] || null;
  }

  async function stateFor(table, settings, now = new Date()) {
    const participants = await store.loadParticipants(table.id);
    const summary = summarizeParticipants(participants, {
      installmentCents: table.installment_cents,
      totalGoalCents: table.total_goal_cents
    });
    const config = {
      ...settingsPayload(settings),
      reminder_days: settings.reminder_days,
      enabled: settings.enabled,
      paused: settings.paused,
      schedule_mode: settings.schedule_mode,
      frequency: settings.frequency,
      weekdays: settings.weekdays,
      fixed_periods: settings.fixed_periods,
      morning_time: settings.morning_time,
      afternoon_time: settings.afternoon_time,
      evening_time: settings.evening_time,
      rotation_anchor_date: settings.rotation_anchor_date
    };
    const due = countdownState(table, now, settings.timezone || APP_TIME_ZONE);
    const user = await loadUser(table.user_id);
    const last = await store.lastDelivery(table.id);
    const nextRun = summary.active_pending > 0 && summary.pending_cents > 0 && due.valid
      ? nextScheduledRun(config, {
        dueDateKey: due.date,
        now,
        timeZone: settings.timezone || APP_TIME_ZONE
      })
      : null;

    return {
      settings: settingsPayload(settings),
      table: {
        id: table.id,
        slug: table.slug,
        title: table.title,
        subtitle: table.subtitle,
        event_status: table.event_status || "active"
      },
      due,
      summary: {
        total: summary.total,
        active: summary.active,
        withdrawn: summary.withdrawn,
        paid: summary.active_paid,
        pending: summary.active_pending,
        received_cents: summary.received_cents,
        pending_cents: summary.pending_cents,
        per_participant_cents: summary.per_participant_cents,
        is_complete: summary.is_complete
      },
      next_run: nextRun,
      crm: crmState(user, decrypt),
      last_delivery: last ? deliveryPayload(last) : null,
      weekdays: WEEKDAY_LABELS,
      periods: PERIODS.map((period) => ({ key: period, label: PERIOD_LABELS[period] }))
    };
  }

  router.get("/:tableId", async (req, res, next) => {
    try {
      const table = await loadTable(req);
      if (!table) return res.status(404).json({ error: "Evento não encontrado." });
      const settings = await store.ensureSettings(table.id);
      if (!settings) return res.status(500).json({ error: "Não foi possível carregar as notificações." });
      res.json({ notifications: await stateFor(table, settings) });
    } catch (error) {
      next(error);
    }
  });

  router.put("/:tableId", async (req, res, next) => {
    try {
      const table = await loadTable(req);
      if (!table) return res.status(404).json({ error: "Evento não encontrado." });
      const current = await store.ensureSettings(table.id);
      if (!current) return res.status(500).json({ error: "Não foi possível carregar as notificações." });

      const { next, errors } = normalizeSettingsBody(req.body || {}, current);
      if (errors.length) return res.status(400).json({ error: errors[0], errors });

      const enabling = next.enabled && !current.enabled;
      if (enabling) next.paused = false;
      const localToday = localDateTimeParts(new Date(), next.timezone).dateKey;
      const anchor = next.enabled && (!current.enabled || !current.rotation_anchor_date)
        ? localToday
        : current.rotation_anchor_date;

      const settings = await store.updateSettings(table.id, {
        ...next,
        rotation_anchor_date: anchor
      });
      res.json({ notifications: await stateFor(table, settings) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/:tableId/preview", async (req, res, next) => {
    try {
      const table = await loadTable(req);
      if (!table) return res.status(404).json({ error: "Evento não encontrado." });
      const current = await store.ensureSettings(table.id);
      if (!current) return res.status(500).json({ error: "Não foi possível carregar as notificações." });

      const { next, errors } = normalizeSettingsBody(req.body || {}, current);
      if (errors.length) return res.status(400).json({ error: errors[0], errors });

      const due = parseCivilDate(table.installment_due);
      if (!due) {
        return res.json({
          previews: [],
          unavailable_reason: "Cadastre uma data de vencimento válida para ver a prévia."
        });
      }

      const link = previewLink(req, table);
      if (!table.pix_key || !table.pix_name) {
        return res.json({
          previews: [],
          unavailable_reason: "Cadastre a chave PIX e o nome do recebedor para ver a prévia."
        });
      }
      if (!link) {
        return res.json({
          previews: [],
          unavailable_reason: "A URL pública do evento não está configurada."
        });
      }

      const participants = await store.loadParticipants(table.id);
      const summary = summarizeParticipants(participants, {
        installmentCents: table.installment_cents,
        totalGoalCents: table.total_goal_cents
      });
      if (summary.active_pending === 0 || summary.pending_cents <= 0) {
        return res.json({
          previews: [],
          unavailable_reason: "Não há participantes ativos pendentes. Nenhuma cobrança será enviada."
        });
      }

      const anchor = current.rotation_anchor_date
        || localDateTimeParts(new Date(), next.timezone).dateKey;
      const dataBase = {
        eventName: [table.title, table.subtitle].filter(Boolean).join(" — ") || "nossa contribuição",
        active: summary.active,
        paid: summary.active_paid,
        pending: summary.active_pending,
        receivedCents: summary.received_cents,
        pendingCents: summary.pending_cents
      };

      const previews = [];
      const stages = [
        ...normalizeReminderDays(next.reminder_days).map((days) => ({
          stage: days === 0 ? "due" : `${days}d`,
          daysUntil: days,
          dateKey: addDaysToKey(due.key, -days)
        })),
        {
          stage: "overdue",
          daysUntil: -1,
          dateKey: addDaysToKey(due.key, 1)
        }
      ];

      for (const item of stages) {
        for (const period of previewPeriods(next, anchor, item.dateKey)) {
          try {
            const content = await generateReminderContent({
              data: {
                ...dataBase,
                stage: item.stage,
                daysUntil: item.daysUntil,
                period,
                previousMessages: []
              },
              pixKey: table.pix_key,
              pixName: table.pix_name,
              link,
              variant: Math.abs(item.daysUntil) + period.length,
              previousMessages: [],
              aiConfig: {}
            });
            previews.push({
              stage: item.stage,
              stage_label: stageLabel(item.stage),
              days_until: item.daysUntil,
              period,
              period_label: PERIOD_LABELS[period],
              message: content.message,
              message_source: "preview"
            });
          } catch {
            /* Uma etapa sem dados suficientes não impede as demais. */
          }
        }
      }

      res.json({
        previews,
        unavailable_reason: previews.length ? "" : "Não foi possível montar a prévia com os dados atuais."
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/:tableId/status", async (req, res, next) => {
    try {
      const table = await loadTable(req);
      if (!table) return res.status(404).json({ error: "Evento não encontrado." });
      const current = await store.ensureSettings(table.id);
      if (!current) return res.status(500).json({ error: "Não foi possível carregar as notificações." });

      const action = String(req.body?.action || "").trim();
      if (!["enable", "pause", "resume", "disable"].includes(action)) {
        return res.status(400).json({ error: "Ação inválida." });
      }

      const localToday = localDateTimeParts(new Date(), current.timezone || APP_TIME_ZONE).dateKey;
      let enabled = Boolean(current.enabled);
      let paused = Boolean(current.paused);
      let anchor = current.rotation_anchor_date;

      if (action === "enable" || action === "resume") {
        enabled = true;
        paused = false;
        if (!anchor) anchor = localToday;
      } else if (action === "pause") {
        if (!enabled) return res.status(409).json({ error: "Ative as notificações antes de pausar." });
        paused = true;
      } else if (action === "disable") {
        enabled = false;
        paused = false;
      }

      const settings = await store.setStatus(table.id, { enabled, paused, rotationAnchor: anchor });
      res.json({ notifications: await stateFor(table, settings) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:tableId/history", async (req, res, next) => {
    try {
      const table = await loadTable(req);
      if (!table) return res.status(404).json({ error: "Evento não encontrado." });
      await store.ensureSettings(table.id);

      const status = String(req.query.status || "").trim();
      if (status && !DELIVERY_STATUSES.includes(status)) {
        return res.status(400).json({ error: "Situação inválida." });
      }
      const from = String(req.query.from || "").trim();
      const to = String(req.query.to || "").trim();
      if ((from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) || (to && !/^\d{4}-\d{2}-\d{2}$/.test(to))) {
        return res.status(400).json({ error: "Período inválido." });
      }

      const rows = await store.listDeliveries(table.id, {
        status,
        from,
        to,
        limit: req.query.limit
      });
      res.json({
        deliveries: rows.map(deliveryPayload),
        filters: { status, from, to }
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

export default createNotificationsRouter();
