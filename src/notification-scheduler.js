import { CRM_MAX_MESSAGE_LENGTH, CrmSendError, sendCrmMessage } from "./crm.js";
import { decryptSecret } from "./crypto.js";
import { summarizeParticipants } from "./finance.js";
import { generateReminderContent } from "./notification-message.js";
import notificationStore, { createNotificationStore } from "./notification-store.js";
import {
  DEFAULT_TIME_ZONE,
  PERIOD_LABELS,
  civilDayDifference,
  duePeriodsAt,
  isWeekdayAllowed,
  localDateTimeParts,
  normalizeWeekdays,
  parseCivilDate,
  resolveReminderStage
} from "./reminders.js";

const DEFAULT_GRACE_MINUTES = 20;
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_RETRY_DELAY_MINUTES = 5;
const DEFAULT_RECOVER_AFTER_MINUTES = 10;

function toDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function eventName(event) {
  return [event.title, event.subtitle].filter(Boolean).join(" — ") || "nossa contribuição";
}

export function resolvePublicBaseUrl(env = process.env) {
  const raw = String(env.PUBLIC_BASE_URL || env.APP_URL || "").trim().replace(/\/+$/, "");
  if (raw) {
    try {
      const url = new URL(raw);
      if (url.protocol === "http:" || url.protocol === "https:") return raw;
    } catch {
      return "";
    }
    return "";
  }
  if (env.NODE_ENV !== "production") {
    return `http://localhost:${Number(env.PORT) || 3000}`;
  }
  return "";
}

/**
 * Pré-verificação pura de data, estágio e janela de horário. Não depende dos
 * participantes, então o agendador só vai ao banco buscar participantes
 * quando o evento realmente está dentro de uma janela de envio.
 */
function planEventTiming(event, {
  now = new Date(),
  timeZone = DEFAULT_TIME_ZONE,
  graceMinutes = DEFAULT_GRACE_MINUTES
} = {}) {
  if (event.event_status && event.event_status !== "active") {
    return { skip: "event_not_active" };
  }
  const effectiveTimeZone = event.timezone || timeZone || DEFAULT_TIME_ZONE;
  const due = parseCivilDate(event.installment_due);
  if (!due) return { skip: "invalid_due_date" };

  let local;
  try {
    local = localDateTimeParts(now, effectiveTimeZone);
  } catch {
    return { skip: "invalid_time_zone" };
  }

  const daysUntil = civilDayDifference(local.dateKey, due.key);
  if (!Number.isInteger(daysUntil)) return { skip: "invalid_due_date" };

  const stage = resolveReminderStage(daysUntil, event.reminder_days);
  if (!stage) return { skip: "no_stage", due, daysUntil, local };

  const frequency = event.frequency === "weekdays" ? "weekdays" : "daily";
  const weekdays = normalizeWeekdays(event.weekdays);
  if (frequency === "weekdays" && !weekdays.length) {
    return { skip: "no_weekdays", due, daysUntil, local, stage };
  }
  if (!isWeekdayAllowed(local.dateKey, frequency, weekdays)) {
    return { skip: "weekday_not_allowed", due, daysUntil, local, stage };
  }

  const anchor = event.rotation_anchor_date
    || (event.settings_created_at
      ? localDateTimeParts(new Date(event.settings_created_at), effectiveTimeZone).dateKey
      : local.dateKey);

  const config = { ...event, rotation_anchor_date: anchor };
  const slots = duePeriodsAt(config, local.dateKey, local.minutes, graceMinutes);
  if (!slots.length) return { skip: "outside_slot", due, daysUntil, local, stage, slots };

  return {
    skip: null,
    due,
    daysUntil,
    local,
    stage,
    slots,
    anchor,
    frequency,
    timeZone: effectiveTimeZone
  };
}

function planWithParticipants(event, participants, timing) {
  const { due, daysUntil, local, stage } = timing;
  const summary = summarizeParticipants(participants, {
    installmentCents: event.installment_cents,
    totalGoalCents: event.total_goal_cents
  });

  if (summary.active === 0) return { skip: "no_active_participants", due, daysUntil, local, stage, summary };
  if (summary.active_pending === 0) return { skip: "all_paid", due, daysUntil, local, stage, summary };
  if (summary.pending_cents <= 0) return { skip: "nothing_pending", due, daysUntil, local, stage, summary };

  return { ...timing, summary };
}

/**
 * Decide, para um evento e um instante, se existe uma notificação a enviar.
 * Função pura (não escreve no banco) usada pelo agendador e pelos testes.
 */
export function planEventNotifications(event, participants, options = {}) {
  const timing = planEventTiming(event, options);
  if (timing.skip) return timing;
  return planWithParticipants(event, participants, timing);
}

function buildDedupeKey(tableId, dateKey, period, stage) {
  return `${tableId}:${dateKey}:${period}:${stage}`;
}

function safeLog(logger, method, ...args) {
  if (logger && typeof logger[method] === "function") logger[method](...args);
}

async function processEvent(event, {
  now,
  store,
  crmSend,
  generateContent,
  decrypt,
  publicBaseUrl,
  graceMinutes,
  maxAttempts,
  retryDelayMinutes,
  fetchImpl,
  timeoutMs,
  logger
}) {
  const timing = planEventTiming(event, { now, graceMinutes });
  if (timing.skip) {
    return { sent: 0, failed: 0, skipped: timing.skip };
  }

  const participants = await store.loadParticipants(event.table_id);
  const plan = planWithParticipants(event, participants, timing);

  if (plan.skip) {
    return { sent: 0, failed: 0, skipped: plan.skip };
  }

  const previousMessages = await store.recentSentMessages(event.table_id, 5);
  const secret = decrypt(event.crm_secret || "");
  const aiKey = decrypt(event.openai_key || "");
  const link = publicBaseUrl ? `${publicBaseUrl}/t/${event.slug}` : "";
  const imageUrl = publicBaseUrl && event.crm_send_image !== false
    ? `${publicBaseUrl}/t/${event.slug}/og-image`
    : undefined;

  let sent = 0;
  let failed = 0;

  for (const slot of plan.slots) {
    const stageKey = plan.stage.key;
    const dedupeKey = buildDedupeKey(event.table_id, plan.local.dateKey, slot.period, stageKey);
    const { delivery } = await store.claimDelivery({
      table_id: event.table_id,
      dedupe_key: dedupeKey,
      scheduled_date: plan.local.dateKey,
      period: slot.period,
      stage: stageKey,
      participants_active: plan.summary.active,
      participants_paid: plan.summary.active_paid,
      participants_pending: plan.summary.active_pending,
      received_cents: plan.summary.received_cents,
      pending_cents: plan.summary.pending_cents
    });

    if (!delivery) continue;
    if (delivery.status === "sent" || delivery.status === "processing" || delivery.status === "cancelled") continue;
    if (delivery.unknown_result) continue;

    const attemptCount = Number(delivery.attempt_count) || 0;
    if (attemptCount >= maxAttempts) continue;
    if (delivery.status === "failed") {
      const nextAttempt = toDate(delivery.next_attempt_at);
      if (!nextAttempt || nextAttempt.getTime() > now.getTime()) continue;
    }

    const processing = await store.markProcessing(delivery.id, { now, maxAttempts });
    if (!processing) continue;

    const data = {
      eventName: eventName(event),
      stage: stageKey,
      daysUntil: plan.daysUntil,
      active: plan.summary.active,
      paid: plan.summary.active_paid,
      pending: plan.summary.active_pending,
      receivedCents: plan.summary.received_cents,
      pendingCents: plan.summary.pending_cents,
      period: slot.period,
      previousMessages
    };

    let content;
    try {
      content = await generateContent({
        data,
        pixKey: event.pix_key,
        pixName: event.pix_name,
        link,
        variant: Math.abs(plan.daysUntil) + slot.period.length,
        previousMessages,
        aiConfig: {
          apiKey: aiKey,
          baseUrl: event.openai_base_url,
          model: event.openai_model,
          fetchImpl,
          timeoutMs
        }
      });
    } catch (error) {
      failed += 1;
      const detail = `${error?.code || "MESSAGE_ERROR"}: ${error?.message || "Não foi possível montar a mensagem."}`;
      await store.markFailed(delivery.id, {
        error: detail,
        messageSource: "fallback",
        aiError: "",
        unknownResult: false,
        nextAttemptAt: null,
        now
      });
      safeLog(logger, "warn", `[notificações] ${event.slug}: ${detail}`);
      continue;
    }

    if (!content || typeof content.message !== "string" || !content.message
      || content.message.length > CRM_MAX_MESSAGE_LENGTH) {
      failed += 1;
      await store.markFailed(delivery.id, {
        message: content?.message || "",
        messageSource: content?.source || "fallback",
        aiError: content?.ai_error || "",
        error: content?.message ? "MESSAGE_TOO_LONG" : "MESSAGE_ERROR: conteúdo vazio.",
        unknownResult: false,
        nextAttemptAt: null,
        now
      });
      continue;
    }

    if (!event.crm_enabled || !event.crm_endpoint_url || !secret) {
      failed += 1;
      await store.markFailed(delivery.id, {
        message: content.message,
        messageSource: content.source,
        aiError: content.ai_error,
        error: "CRM_NOT_CONFIGURED: a integração com o CRM está desativada ou incompleta.",
        unknownResult: false,
        nextAttemptAt: null,
        now
      });
      safeLog(logger, "warn", `[notificações] ${event.slug}: CRM não configurado.`);
      continue;
    }

    try {
      const result = await crmSend({
        endpoint: event.crm_endpoint_url,
        secret,
        message: content.message,
        imageUrl,
        idempotencyKey: delivery.crm_idempotency_key,
        fetchImpl,
        timeoutMs
      });

      if (result?.status === "processing") {
        await store.markCrmProcessing(delivery.id, {
          message: content.message,
          messageSource: content.source,
          aiError: content.ai_error,
          execution: result.execution,
          now
        });
        safeLog(logger, "info", `[notificações] ${event.slug}: CRM ainda processando (${slot.period}/${stageKey}).`);
        continue;
      }

      await store.markSent(delivery.id, {
        message: content.message,
        messageSource: content.source,
        aiError: content.ai_error,
        execution: result?.execution,
        now
      });
      sent += 1;
      safeLog(logger, "info", `[notificações] ${event.slug}: enviado (${slot.period}/${stageKey}).`);
    } catch (error) {
      failed += 1;
      const unknown = Boolean(error?.unknownResult);
      const retryable = Boolean(error?.keepIdempotencyKey) && !unknown;
      const nextAttemptAt = retryable && attemptCount + 1 < maxAttempts
        ? new Date(now.getTime() + retryDelayMinutes * 60 * 1000)
        : null;
      const code = error instanceof CrmSendError ? error.code : (error?.code || "CRM_ERROR");
      await store.markFailed(delivery.id, {
        message: content.message,
        messageSource: content.source,
        aiError: content.ai_error,
        error: `${code}: ${error?.message || "Falha ao enviar ao CRM."}`,
        unknownResult: unknown,
        nextAttemptAt,
        now
      });
      safeLog(logger, "warn", `[notificações] ${event.slug}: ${code}.`);
    }
  }

  await store.touchRun(event.table_id, now);
  return { sent, failed, skipped: null };
}

/**
 * Uma varredura do agendador. Chamada pelo serviço embutido no servidor
 * principal (src/notification-service.js) e pelos testes.
 */
export async function runNotificationSweep({
  now = new Date(),
  store = notificationStore,
  crmSend = sendCrmMessage,
  generateContent = generateReminderContent,
  decrypt = decryptSecret,
  publicBaseUrl = resolvePublicBaseUrl(),
  graceMinutes = Number(process.env.NOTIFICATION_SLOT_GRACE_MINUTES ?? DEFAULT_GRACE_MINUTES),
  maxAttempts = Number(process.env.NOTIFICATION_MAX_ATTEMPTS ?? DEFAULT_MAX_ATTEMPTS),
  retryDelayMinutes = Number(process.env.NOTIFICATION_RETRY_DELAY_MINUTES ?? DEFAULT_RETRY_DELAY_MINUTES),
  recoverAfterMinutes = Number(process.env.NOTIFICATION_RECOVER_AFTER_MINUTES ?? DEFAULT_RECOVER_AFTER_MINUTES),
  fetchImpl,
  timeoutMs,
  logger = console
} = {}) {
  const staleBefore = new Date(now.getTime() - Math.max(1, recoverAfterMinutes) * 60 * 1000);
  if (typeof store.recoverStale === "function") {
    await store.recoverStale(staleBefore);
  }

  const events = await store.listEnabledEvents();
  const totals = { events: events.length, sent: 0, failed: 0, skipped: 0 };

  for (const event of events) {
    try {
      const result = await processEvent(event, {
        now,
        store,
        crmSend,
        generateContent,
        decrypt,
        publicBaseUrl,
        graceMinutes,
        maxAttempts,
        retryDelayMinutes,
        fetchImpl,
        timeoutMs,
        logger
      });
      totals.sent += result.sent;
      totals.failed += result.failed;
      if (result.skipped) totals.skipped += 1;
    } catch (error) {
      totals.failed += 1;
      safeLog(logger, "error", `[notificações] evento ${event.slug || event.table_id}: ${error?.message || error}`);
    }
  }

  return totals;
}

/** Store novo com a conexão padrão (usado pelo serviço embutido/testes). */
export function createStore(options) {
  return createNotificationStore(options);
}

export { PERIOD_LABELS, processEvent };
