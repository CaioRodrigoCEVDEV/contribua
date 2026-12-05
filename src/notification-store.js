import { randomUUID } from "node:crypto";
import { query as defaultQuery } from "./db.js";

/*
 * Acesso ao banco das notificações automáticas.
 *
 * O contrato é pequeno de propósito para permitir testes com um store em
 * memória sem acoplar o agendador ao Postgres.
 */

function dateText(value) {
  if (!value) return null;
  if (typeof value === "string") return value.slice(0, 10);
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  }
  return null;
}

function mapSettings(row) {
  if (!row) return null;
  return {
    ...row,
    rotation_anchor_date: dateText(row.rotation_anchor_date),
    weekdays: Array.isArray(row.weekdays) ? row.weekdays.map(Number) : [],
    fixed_periods: Array.isArray(row.fixed_periods) ? row.fixed_periods : [],
    reminder_days: Array.isArray(row.reminder_days) ? row.reminder_days.map(Number) : [],
    morning_time: String(row.morning_time || "09:00").slice(0, 5),
    afternoon_time: String(row.afternoon_time || "14:00").slice(0, 5),
    evening_time: String(row.evening_time || "19:00").slice(0, 5)
  };
}

function mapEvent(row) {
  return {
    ...row,
    rotation_anchor_date: dateText(row.rotation_anchor_date),
    weekdays: Array.isArray(row.weekdays) ? row.weekdays.map(Number) : [],
    fixed_periods: Array.isArray(row.fixed_periods) ? row.fixed_periods : [],
    reminder_days: Array.isArray(row.reminder_days) ? row.reminder_days.map(Number) : [],
    morning_time: String(row.morning_time || "09:00").slice(0, 5),
    afternoon_time: String(row.afternoon_time || "14:00").slice(0, 5),
    evening_time: String(row.evening_time || "19:00").slice(0, 5)
  };
}

export function createNotificationStore({ query = defaultQuery } = {}) {
  async function ensureSettings(tableId) {
    await query(
      `INSERT INTO event_notification_settings (table_id)
       VALUES ($1)
       ON CONFLICT (table_id) DO NOTHING`,
      [tableId]
    );
    return getSettings(tableId);
  }

  async function getSettings(tableId) {
    const { rows } = await query(
      "SELECT * FROM event_notification_settings WHERE table_id = $1",
      [tableId]
    );
    return mapSettings(rows[0]);
  }

  async function loadTableForOwner(tableId, userId) {
    const { rows } = await query(
      "SELECT * FROM payment_tables WHERE id = $1 AND user_id = $2",
      [tableId, userId]
    );
    return rows[0] || null;
  }

  async function updateSettings(tableId, fields) {
    const { rows } = await query(
      `UPDATE event_notification_settings
          SET enabled = $2,
              paused = $3,
              schedule_mode = $4,
              frequency = $5,
              weekdays = $6,
              fixed_periods = $7,
              morning_time = $8,
              afternoon_time = $9,
              evening_time = $10,
              reminder_days = $11,
              timezone = $12,
              rotation_anchor_date = COALESCE($13, rotation_anchor_date),
              updated_at = now()
        WHERE table_id = $1
        RETURNING *`,
      [
        tableId,
        fields.enabled,
        fields.paused,
        fields.schedule_mode,
        fields.frequency,
        fields.weekdays,
        fields.fixed_periods,
        fields.morning_time,
        fields.afternoon_time,
        fields.evening_time,
        fields.reminder_days,
        fields.timezone,
        fields.rotation_anchor_date || null
      ]
    );
    return mapSettings(rows[0]);
  }

  async function setStatus(tableId, { enabled, paused, rotationAnchor }) {
    const { rows } = await query(
      `UPDATE event_notification_settings
          SET enabled = $2,
              paused = $3,
              rotation_anchor_date = COALESCE($4, rotation_anchor_date),
              updated_at = now()
        WHERE table_id = $1
        RETURNING *`,
      [tableId, enabled, paused, rotationAnchor || null]
    );
    return mapSettings(rows[0]);
  }

  async function listEnabledEvents() {
    const { rows } = await query(
      `SELECT t.id AS table_id, t.user_id, t.slug, t.title, t.subtitle,
              t.installment_due, t.installment_cents, t.total_goal_cents,
              t.pix_name, t.pix_key, t.event_status,
              s.enabled, s.paused, s.schedule_mode, s.frequency, s.weekdays,
              s.fixed_periods, s.morning_time, s.afternoon_time, s.evening_time,
              s.reminder_days, s.timezone, s.rotation_anchor_date::text AS rotation_anchor_date,
              s.created_at AS settings_created_at,
              u.openai_key, u.openai_model, u.openai_base_url,
              u.crm_enabled, u.crm_endpoint_url, u.crm_secret, u.crm_send_image
         FROM event_notification_settings s
         JOIN payment_tables t ON t.id = s.table_id
         JOIN users u ON u.id = t.user_id
        WHERE s.enabled = true AND s.paused = false
        ORDER BY t.id`
    );
    return rows.map(mapEvent);
  }

  async function loadParticipants(tableId) {
    const { rows } = await query(
      `SELECT id, name, paid, paid_cents, participation_status, note, position
         FROM participants
        WHERE table_id = $1
        ORDER BY CASE WHEN participation_status = 'withdrawn' THEN 0 ELSE 1 END,
                 position, name`,
      [tableId]
    );
    return rows;
  }

  async function recentSentMessages(tableId, limit = 5) {
    const { rows } = await query(
      `SELECT message
         FROM event_notification_deliveries
        WHERE table_id = $1 AND status = 'sent' AND message <> ''
        ORDER BY finished_at DESC NULLS LAST, created_at DESC
        LIMIT $2`,
      [tableId, Math.max(1, Math.min(20, Number(limit) || 5))]
    );
    return rows.map((row) => row.message).filter(Boolean);
  }

  async function lastDelivery(tableId) {
    const { rows } = await query(
      `SELECT *
         FROM event_notification_deliveries
        WHERE table_id = $1
        ORDER BY created_at DESC
        LIMIT 1`,
      [tableId]
    );
    return rows[0] || null;
  }

  async function claimDelivery(record) {
    const idempotencyKey = record.crm_idempotency_key || randomUUID();
    const { rows } = await query(
      `INSERT INTO event_notification_deliveries
         (table_id, dedupe_key, scheduled_date, period, stage,
          participants_active, participants_paid, participants_pending,
          received_cents, pending_cents, crm_idempotency_key)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (dedupe_key) DO NOTHING
       RETURNING *`,
      [
        record.table_id,
        record.dedupe_key,
        record.scheduled_date,
        record.period,
        record.stage,
        record.participants_active,
        record.participants_paid,
        record.participants_pending,
        record.received_cents,
        record.pending_cents,
        idempotencyKey
      ]
    );
    if (rows[0]) return { delivery: rows[0], created: true };

    const { rows: existing } = await query(
      "SELECT * FROM event_notification_deliveries WHERE dedupe_key = $1",
      [record.dedupe_key]
    );
    return { delivery: existing[0] || null, created: false };
  }

  async function markProcessing(id, { now = new Date(), maxAttempts = 3 } = {}) {
    const { rows } = await query(
      `UPDATE event_notification_deliveries
          SET status = 'processing',
              attempt_count = attempt_count + 1,
              started_at = $2,
              finished_at = NULL,
              next_attempt_at = NULL,
              updated_at = now()
        WHERE id = $1
          AND unknown_result = false
          AND attempt_count < $3
          AND (
            status = 'pending'
            OR (status = 'failed' AND next_attempt_at IS NOT NULL AND next_attempt_at <= $2)
          )
        RETURNING *`,
      [id, now, Math.max(1, Number(maxAttempts) || 3)]
    );
    return rows[0] || null;
  }

  async function markSent(id, { message, messageSource, aiError, execution, now = new Date() } = {}) {
    const { rows } = await query(
      `UPDATE event_notification_deliveries
          SET status = 'sent',
              message = $2,
              message_source = $3,
              ai_error = $4,
              error = '',
              crm_execution_id = $5,
              crm_message_id = $6,
              unknown_result = false,
              next_attempt_at = NULL,
              finished_at = $7,
              updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [
        id,
        String(message || ""),
        String(messageSource || "fallback"),
        String(aiError || "").slice(0, 500),
        execution?.execution_id || null,
        execution?.external_message_id || execution?.message_id || null,
        now
      ]
    );
    return rows[0] || null;
  }

  async function markCrmProcessing(id, { message, messageSource, aiError, execution, now = new Date() } = {}) {
    const { rows } = await query(
      `UPDATE event_notification_deliveries
          SET status = 'processing',
              message = $2,
              message_source = $3,
              ai_error = $4,
              crm_execution_id = $5,
              updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [
        id,
        String(message || ""),
        String(messageSource || "fallback"),
        String(aiError || "").slice(0, 500),
        execution?.execution_id || null
      ]
    );
    return rows[0] || null;
  }

  async function markFailed(id, {
    message,
    messageSource,
    aiError,
    error,
    unknownResult = false,
    nextAttemptAt = null,
    now = new Date()
  } = {}) {
    const { rows } = await query(
      `UPDATE event_notification_deliveries
          SET status = 'failed',
              message = CASE WHEN $2 <> '' THEN $2 ELSE message END,
              message_source = $3,
              ai_error = $4,
              error = $5,
              unknown_result = $6,
              next_attempt_at = $7,
              finished_at = CASE WHEN $7::timestamptz IS NULL THEN $8::timestamptz ELSE NULL END,
              updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [
        id,
        String(message || ""),
        String(messageSource || "fallback"),
        String(aiError || "").slice(0, 500),
        String(error || "Falha no envio.").slice(0, 1000),
        Boolean(unknownResult),
        nextAttemptAt,
        now
      ]
    );
    return rows[0] || null;
  }

  async function recoverStale(before) {
    const { rowCount } = await query(
      `UPDATE event_notification_deliveries
          SET status = 'failed',
              unknown_result = true,
              error = CASE
                WHEN error = '' THEN 'Execução interrompida durante o envio. O resultado é desconhecido; não reenviado automaticamente para evitar duplicidade.'
                ELSE error
              END,
              next_attempt_at = NULL,
              finished_at = now(),
              updated_at = now()
        WHERE status = 'processing'
          AND COALESCE(started_at, updated_at) < $1`,
      [before]
    );
    return rowCount || 0;
  }

  async function touchRun(tableId, now = new Date()) {
    await query(
      "UPDATE event_notification_settings SET last_run_at = $2 WHERE table_id = $1",
      [tableId, now]
    );
  }

  async function listDeliveries(tableId, { status, from, to, limit = 50 } = {}) {
    const where = ["table_id = $1"];
    const values = [tableId];
    if (status) {
      values.push(status);
      where.push(`status = $${values.length}`);
    }
    if (from) {
      values.push(from);
      where.push(`scheduled_date >= $${values.length}`);
    }
    if (to) {
      values.push(to);
      where.push(`scheduled_date <= $${values.length}`);
    }
    values.push(Math.max(1, Math.min(100, Number(limit) || 50)));
    const { rows } = await query(
      `SELECT *
         FROM event_notification_deliveries
        WHERE ${where.join(" AND ")}
        ORDER BY created_at DESC
        LIMIT $${values.length}`,
      values
    );
    return rows;
  }

  return {
    ensureSettings,
    getSettings,
    loadTableForOwner,
    updateSettings,
    setStatus,
    listEnabledEvents,
    loadParticipants,
    recentSentMessages,
    lastDelivery,
    claimDelivery,
    markProcessing,
    markSent,
    markCrmProcessing,
    markFailed,
    recoverStale,
    touchRun,
    listDeliveries
  };
}

export const notificationStore = createNotificationStore();
export default notificationStore;
