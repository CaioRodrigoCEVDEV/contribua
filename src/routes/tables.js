import { Router } from "express";
import { pool, query } from "../db.js";
import { requireAuth, accountLoader, requireOwner } from "../auth.js";
import { uniqueSlug } from "../slug.js";
import { decryptSecret } from "../crypto.js";
import { generateWhatsappMessage } from "../openai.js";
import { loadBuffet, normalizeCategory } from "../buffet.js";
import { setRemainderPayment } from "../remainder.js";
import {
  PARTICIPATION_WITHDRAWN,
  calculateRecalculation,
  isValidParticipationStatus,
  normalizeParticipationStatus,
  participantDueCents,
  participantRemovalCents,
  summarizeTable,
  withParticipantAmounts
} from "../finance.js";

const router = Router();
router.use(requireAuth, accountLoader(query));

function toCents(value, fallback = 0) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n < 0) return fallback;
  return n;
}

function sanitizeImage(value, fallback = "") {
  if (value === undefined) return fallback;
  const str = String(value).trim();
  if (!str) return "";
  if (!/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(str)) return fallback;
  return str.length > 2_000_000 ? fallback : str;
}

/*
 * Foto do buffet: aceita upload em data URL ou uma das fotos automáticas
 * servidas em /buffet. O padrão impede caminhos arbitrários.
 */
const BUFFET_IMAGE_RE = /^\/buffet\/[a-z0-9-]+\.(?:jpe?g|png|webp)$/i;

function sanitizeBuffetImage(value, fallback = "") {
  if (value === undefined) return fallback;
  const str = String(value).trim();
  if (!str) return "";
  if (BUFFET_IMAGE_RE.test(str)) return str;
  return sanitizeImage(value, fallback);
}

function sanitizeUrl(value, fallback = "") {
  if (value === undefined) return fallback;
  const str = String(value).trim();
  if (!str) return "";
  if (!/^https?:\/\//i.test(str)) return fallback;
  return str.slice(0, 500);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EVENT_STATUSES = ["active", "completed", "cancelled"];

function sanitizeFields(body, existing = {}) {
  const pick = (key, fallback = "") => (body[key] === undefined ? fallback : String(body[key]).trim());
  const requestedStatus = pick("event_status", existing.event_status || "active");
  return {
    title: pick("title", existing.title || "").slice(0, 80),
    subtitle: pick("subtitle", existing.subtitle ?? "").slice(0, 80),
    installment_label: pick("installment_label", existing.installment_label ?? "1ª PARCELA").slice(0, 60),
    installment_due: pick("installment_due", existing.installment_due ?? "").slice(0, 40),
    installment_cents: toCents(body.installment_cents ?? existing.installment_cents ?? 5000, 5000),
    total_goal_cents: toCents(body.total_goal_cents ?? existing.total_goal_cents ?? 0, 0),
    pix_name: pick("pix_name", existing.pix_name ?? "").slice(0, 80),
    pix_key: pick("pix_key", existing.pix_key ?? "").slice(0, 120),
    header_image: sanitizeImage(body.header_image, existing.header_image ?? ""),
    location_address: pick("location_address", existing.location_address ?? "").slice(0, 160),
    location_url: sanitizeUrl(body.location_url, existing.location_url ?? ""),
    allow_public_edit: body.allow_public_edit === undefined
      ? existing.allow_public_edit ?? true
      : Boolean(body.allow_public_edit),
    event_status: EVENT_STATUSES.includes(requestedStatus)
      ? requestedStatus
      : (existing.event_status || "active")
  };
}

async function loadOwned(tableId, userId) {
  const { rows } = await query(
    "SELECT * FROM payment_tables WHERE id = $1 AND user_id = $2",
    [tableId, userId]
  );
  return rows[0] || null;
}

/*
 * Organizador enxerga as próprias tabelas; colaborador só as que o organizador
 * liberou em buffet_editors — e sempre dentro da conta de quem o criou.
 */
async function loadManagedTable(tableId, account) {
  if (!UUID_RE.test(String(tableId))) return null;
  if (account.role !== "buffet") return loadOwned(tableId, account.id);
  const { rows } = await query(
    `SELECT t.* FROM payment_tables t
       JOIN buffet_editors e ON e.table_id = t.id
      WHERE t.id = $1 AND e.user_id = $2 AND t.user_id = $3`,
    [tableId, account.id, account.ownerId]
  );
  return rows[0] || null;
}

async function loadParticipants(tableId, runner = query) {
  const { rows } = await runner(
    `SELECT id, name, paid, paid_cents, participation_status, note, position,
            COALESCE((
              SELECT SUM(remainder.amount_cents)
                FROM participant_remainder_payments remainder
               WHERE remainder.participant_id = participants.id
                 AND remainder.reverted_at IS NULL
            ), 0)::int AS extra_paid_cents
       FROM participants
      WHERE table_id = $1
      ORDER BY CASE WHEN participation_status = 'withdrawn' THEN 0 ELSE 1 END,
               position, name`,
    [tableId]
  );
  return rows;
}

async function loadLatestRecalculation(tableId, runner = query) {
  const { rows } = await runner(
    `SELECT *
       FROM table_recalculations
      WHERE table_id = $1 AND reverted_at IS NULL
      ORDER BY created_at DESC, id DESC
      LIMIT 1`,
    [tableId]
  );
  return rows[0] || null;
}

async function loadRecalculations(tableId, runner = query) {
  const { rows } = await runner(
    `SELECT *
       FROM table_recalculations
      WHERE table_id = $1
      ORDER BY created_at DESC, id DESC
      LIMIT 100`,
    [tableId]
  );
  return rows;
}

/*
 * Mantém o formato antigo da tabela e acrescenta o resumo financeiro
 * recalculado, para que painel e link público não precisem refazer a conta.
 * Quando existe um recálculo, ele orienta a cota e a diferença individual.
 */
function withSummary(table, participants, latestRecalculation = null) {
  const summary = summarizeTable(table, participants, {
    recalculation: latestRecalculation
  });
  const referenceSummary = latestRecalculation
    ? summarizeTable(table, participants)
    : null;
  return {
    ...withStats(table),
    total_participants: summary.total,
    paid_participants: summary.paid_all,
    active_participants: summary.active,
    withdrawn_participants: summary.withdrawn,
    active_paid_participants: summary.active_paid,
    active_pending_participants: summary.active_pending,
    participants: withParticipantAmounts(participants, summary, { referenceSummary }),
    summary
  };
}

async function loadImages(table) {
  const { rows } = await query(
    "SELECT id FROM table_images WHERE table_id = $1 ORDER BY position, created_at",
    [table.id]
  );
  return rows.map((row) => ({ id: row.id, url: `/api/public/${table.slug}/images/${row.id}` }));
}

function headerImageUrl(slug, updatedAt) {
  const stamp = updatedAt ? new Date(updatedAt).getTime() : NaN;
  const version = Number.isFinite(stamp) ? `?v=${stamp}` : "";
  return `/api/public/${encodeURIComponent(slug)}/header-image${version}`;
}

function withStats(row) {
  const headerImage = row.header_image !== undefined
    ? row.header_image
    : row.has_header_image
      ? headerImageUrl(row.slug, row.updated_at)
      : "";
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    subtitle: row.subtitle,
    installment_label: row.installment_label,
    installment_due: row.installment_due,
    installment_cents: row.installment_cents,
    total_goal_cents: row.total_goal_cents,
    pix_name: row.pix_name,
    pix_key: row.pix_key,
    header_image: headerImage,
    location_address: row.location_address,
    location_url: row.location_url,
    allow_public_edit: row.allow_public_edit,
    event_status: row.event_status || "active",
    visits: Number(row.visits ?? 0),
    total_participants: Number(row.total_participants ?? 0),
    paid_participants: Number(row.paid_participants ?? 0),
    active_participants: Number(row.active_participants ?? 0),
    withdrawn_participants: Number(row.withdrawn_participants ?? 0),
    active_paid_participants: Number(row.active_paid_participants ?? 0),
    active_pending_participants: Number(row.active_pending_participants ?? 0),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

router.get("/", async (req, res, next) => {
  try {
    if (req.account.role === "buffet") {
      const { rows } = await query(
        `SELECT t.id, t.slug, t.title, t.subtitle, t.updated_at,
                (t.header_image <> '') AS has_header_image,
                COUNT(b.id)::int AS buffet_items
           FROM payment_tables t
           JOIN buffet_editors e ON e.table_id = t.id
           LEFT JOIN buffet_items b ON b.table_id = t.id
          WHERE e.user_id = $1 AND t.user_id = $2
          GROUP BY t.id
          ORDER BY t.created_at DESC`,
        [req.account.id, req.account.ownerId]
      );
      const tables = rows.map(({ has_header_image: hasHeaderImage, updated_at: updatedAt, ...row }) => ({
        ...row,
        header_image: hasHeaderImage ? headerImageUrl(row.slug, updatedAt) : ""
      }));
      return res.json({ tables, role: "buffet" });
    }

    const { rows } = await query(
      `SELECT t.id, t.slug, t.title, t.subtitle, t.installment_label,
              t.installment_due, t.installment_cents, t.total_goal_cents,
              t.pix_name, t.pix_key, t.location_address, t.location_url,
              t.allow_public_edit, t.event_status, t.visits, t.created_at,
              t.updated_at, (t.header_image <> '') AS has_header_image,
              COUNT(p.id) AS total_participants,
              COUNT(p.id) FILTER (WHERE p.paid) AS paid_participants,
              COUNT(p.id) FILTER (WHERE p.participation_status = 'active') AS active_participants,
              COUNT(p.id) FILTER (WHERE p.participation_status = 'withdrawn') AS withdrawn_participants,
              COUNT(p.id) FILTER (WHERE p.participation_status = 'active' AND p.paid) AS active_paid_participants,
              COUNT(p.id) FILTER (WHERE p.participation_status = 'active' AND NOT p.paid) AS active_pending_participants
         FROM payment_tables t
         LEFT JOIN participants p ON p.table_id = t.id
        WHERE t.user_id = $1
        GROUP BY t.id
        ORDER BY t.created_at DESC`,
      [req.userId]
    );
    res.json({ tables: rows.map(withStats), role: "owner" });
  } catch (error) {
    next(error);
  }
});

router.post("/", requireOwner, async (req, res, next) => {
  const client = await pool.connect();
  try {
    const fields = sanitizeFields(req.body || {});
    if (!fields.title) return res.status(400).json({ error: "Informe o título da tabela." });

    const slug = await uniqueSlug(fields.title);
    const names = Array.isArray(req.body?.participants) ? req.body.participants : [];
    const cleanNames = names.map((n) => String(n).trim()).filter(Boolean).slice(0, 500);

    await client.query("BEGIN");
    const { rows } = await client.query(
      `INSERT INTO payment_tables
         (user_id, slug, title, subtitle, installment_label, installment_due,
          installment_cents, total_goal_cents, pix_name, pix_key, header_image,
          location_address, location_url, allow_public_edit, event_status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       RETURNING *`,
      [
        req.userId, slug, fields.title, fields.subtitle, fields.installment_label,
        fields.installment_due, fields.installment_cents, fields.total_goal_cents,
        fields.pix_name, fields.pix_key, fields.header_image,
        fields.location_address, fields.location_url, fields.allow_public_edit,
        fields.event_status
      ]
    );
    const table = rows[0];

    if (cleanNames.length) {
      await client.query(
        `INSERT INTO participants (table_id, name, position)
         SELECT $1, input.name, input.ord::int - 1
           FROM unnest($2::text[]) WITH ORDINALITY AS input(name, ord)`,
        [table.id, cleanNames]
      );
    }

    await client.query("COMMIT");
    const participants = await loadParticipants(table.id);
    res.status(201).json({ table: withSummary(table, participants) });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    next(error);
  } finally {
    client.release();
  }
});

router.post("/:id/duplicate", requireOwner, async (req, res, next) => {
  const client = await pool.connect();
  try {
    const source = await loadOwned(req.params.id, req.userId);
    if (!source) return res.status(404).json({ error: "Tabela não encontrada." });

    const requested = req.body?.title === undefined ? "" : String(req.body.title).trim();
    const title = (requested || `${source.title} (cópia)`).slice(0, 80);
    const slug = await uniqueSlug(title);

    await client.query("BEGIN");
    const { rows } = await client.query(
      `INSERT INTO payment_tables
         (user_id, slug, title, subtitle, installment_label, installment_due,
          installment_cents, total_goal_cents, pix_name, pix_key, header_image,
          location_address, location_url, allow_public_edit)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       RETURNING *`,
      [
        req.userId, slug, title, source.subtitle, source.installment_label, source.installment_due,
        source.installment_cents, source.total_goal_cents, source.pix_name, source.pix_key,
        source.header_image, source.location_address, source.location_url, source.allow_public_edit
      ]
    );
    const table = rows[0];

    await client.query(
      `INSERT INTO participants (table_id, name, paid, note, position)
       SELECT $1, name, false, '', position FROM participants WHERE table_id = $2 ORDER BY position, name`,
      [table.id, source.id]
    );

    await client.query(
      `INSERT INTO table_images (table_id, image, position)
       SELECT $1, image, position FROM table_images WHERE table_id = $2 ORDER BY position, created_at`,
      [table.id, source.id]
    );

    await client.query(
      `INSERT INTO buffet_items (table_id, name, description, image, category, position)
       SELECT $1, name, description, image, category, position
         FROM buffet_items WHERE table_id = $2 ORDER BY position, created_at`,
      [table.id, source.id]
    );

    await client.query("COMMIT");
    const participants = await loadParticipants(table.id);
    res.status(201).json({ table: withSummary(table, participants) });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    next(error);
  } finally {
    client.release();
  }
});

router.get("/:id", requireOwner, async (req, res, next) => {
  try {
    const table = await loadOwned(req.params.id, req.userId);
    if (!table) return res.status(404).json({ error: "Tabela não encontrada." });
    const [participants, latestRecalculation, recalculations, images, buffet] = await Promise.all([
      loadParticipants(table.id),
      loadLatestRecalculation(table.id),
      loadRecalculations(table.id),
      loadImages(table),
      loadBuffet(table)
    ]);
    res.json({
      table: {
        ...withSummary(table, participants, latestRecalculation),
        recalculations,
        images,
        buffet
      }
    });
  } catch (error) {
    next(error);
  }
});

router.put("/:id", requireOwner, async (req, res, next) => {
  try {
    const table = await loadOwned(req.params.id, req.userId);
    if (!table) return res.status(404).json({ error: "Tabela não encontrada." });

    const fields = sanitizeFields(req.body || {}, table);
    if (!fields.title) return res.status(400).json({ error: "Informe o título da tabela." });

    const { rows } = await query(
      `UPDATE payment_tables
          SET title=$1, subtitle=$2, installment_label=$3, installment_due=$4,
              installment_cents=$5, total_goal_cents=$6, pix_name=$7, pix_key=$8,
              header_image=$9, location_address=$10, location_url=$11,
              allow_public_edit=$12, event_status=$13, updated_at=now()
        WHERE id=$14 AND user_id=$15
        RETURNING *`,
      [
        fields.title, fields.subtitle, fields.installment_label, fields.installment_due,
        fields.installment_cents, fields.total_goal_cents, fields.pix_name, fields.pix_key,
        fields.header_image, fields.location_address, fields.location_url,
        fields.allow_public_edit, fields.event_status, req.params.id, req.userId
      ]
    );
    const [participants, latestRecalculation] = await Promise.all([
      loadParticipants(req.params.id),
      loadLatestRecalculation(req.params.id)
    ]);
    res.json({ table: withSummary(rows[0], participants, latestRecalculation) });
  } catch (error) {
    next(error);
  }
});

router.post("/:id/message", requireOwner, async (req, res, next) => {
  try {
    const table = await loadOwned(req.params.id, req.userId);
    if (!table) return res.status(404).json({ error: "Tabela não encontrada." });

    const { rows: userRows } = await query(
      "SELECT openai_key, openai_model, openai_base_url FROM users WHERE id = $1",
      [req.userId]
    );
    const user = userRows[0] || {};
    const apiKey = decryptSecret(user.openai_key);
    if (!apiKey) {
      return res.status(400).json({ error: "Configure sua API key em Configurações para gerar mensagens." });
    }

    const participants = await loadParticipants(table.id);
    const latestRecalculation = await loadLatestRecalculation(table.id);
    const summary = summarizeTable(table, participants, { recalculation: latestRecalculation });
    const referenceSummary = latestRecalculation
      ? summarizeTable(table, participants)
      : null;
    const messageParticipants = withParticipantAmounts(participants, summary, { referenceSummary })
      .filter((participant) => participant.participation_status !== PARTICIPATION_WITHDRAWN)
      .map((participant) => {
        const settled = summary.is_recalculated
          ? Math.max(0, Number(participant.remaining_cents) || 0) <= 0
          : Boolean(participant.paid);
        const amountCents = settled
          ? Math.max(0, Number(participant.total_paid_cents) || 0)
          : Math.max(0, Number(participant.due_cents) || 0);
        return {
          name: participant.name,
          paid: settled,
          amountCents
        };
      });
    const isParticipantsMessage = String(req.body?.type || "").trim().toLowerCase() === "participantes";
    const complete = !isParticipantsMessage && summary.is_complete;
    const installmentCents = summary.has_active_pending
      ? summary.per_participant_cents
      : table.installment_cents;

    const context = String(req.body?.context || "").trim().slice(0, 500);
    const requestedOrigin = String(req.body?.origin || "").trim().replace(/\/+$/, "");
    const base = /^https?:\/\//i.test(requestedOrigin)
      ? requestedOrigin
      : `${req.protocol}://${req.get("host")}`;
    const link = `${base}/t/${table.slug}`;
    const imageUrl = `${base}/t/${table.slug}/og-image`;

    let message;
    try {
      message = await generateWhatsappMessage({
        apiKey,
        baseUrl: user.openai_base_url,
        model: user.openai_model,
        data: {
          title: table.title,
          subtitle: table.subtitle,
          installmentLabel: table.installment_label,
          installmentDue: table.installment_due,
          installmentCents,
          totalGoalCents: summary.goal_cents,
          pixName: table.pix_name,
          pixKey: table.pix_key,
          totalParticipants: summary.active,
          paidParticipants: summary.active_paid,
          pendingParticipants: summary.active_pending,
          receivedCents: summary.received_cents,
          pendingCents: summary.pending_cents,
          participants: messageParticipants,
          link
        },
        variant: req.body?.variant,
        context,
        period: req.body?.period,
        type: req.body?.type
      });
    } catch (error) {
      return res.status(502).json({ error: error.message || "Falha ao gerar a mensagem." });
    }

    res.json({ message, image_url: imageUrl, complete });
  } catch (error) {
    next(error);
  }
});

router.delete("/:id", requireOwner, async (req, res, next) => {
  try {
    const { rowCount } = await query(
      "DELETE FROM payment_tables WHERE id = $1 AND user_id = $2",
      [req.params.id, req.userId]
    );
    if (rowCount === 0) return res.status(404).json({ error: "Tabela não encontrada." });
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

router.post("/:id/participants", requireOwner, async (req, res, next) => {
  try {
    const table = await loadOwned(req.params.id, req.userId);
    if (!table) return res.status(404).json({ error: "Tabela não encontrada." });

    const name = String(req.body?.name || "").trim();
    if (!name) return res.status(400).json({ error: "Informe o nome do participante." });

    const { rows: posRows } = await query(
      "SELECT COALESCE(MAX(position), -1) + 1 AS next FROM participants WHERE table_id = $1",
      [table.id]
    );
    const { rows } = await query(
      `INSERT INTO participants (table_id, name, position)
       VALUES ($1, $2, $3)
       RETURNING id, name, paid, participation_status, note, position`,
      [table.id, name.slice(0, 80), posRows[0].next]
    );
    const [participants, latestRecalculation] = await Promise.all([
      loadParticipants(table.id),
      loadLatestRecalculation(table.id)
    ]);
    const view = withSummary(table, participants, latestRecalculation);
    res.status(201).json({
      participant: view.participants.find((p) => p.id === rows[0].id) || rows[0],
      summary: view.summary,
      table: view
    });
  } catch (error) {
    next(error);
  }
});

async function ownedParticipant(participantId, userId) {
  const { rows } = await query(
    `SELECT p.* FROM participants p
       JOIN payment_tables t ON t.id = p.table_id
      WHERE p.id = $1 AND t.user_id = $2`,
    [participantId, userId]
  );
  return rows[0] || null;
}

router.put("/:id/participants/:pid", requireOwner, async (req, res, next) => {
  try {
    const existing = await ownedParticipant(req.params.pid, req.userId);
    if (!existing || existing.table_id !== req.params.id) {
      return res.status(404).json({ error: "Participante não encontrado." });
    }
    const name = req.body?.name === undefined ? existing.name : String(req.body.name).trim().slice(0, 80);
    const paid = req.body?.paid === undefined ? existing.paid : Boolean(req.body.paid);
    const note = req.body?.note === undefined ? existing.note : String(req.body.note).trim().slice(0, 120);
    if (!name) return res.status(400).json({ error: "Informe o nome do participante." });

    let participationStatus = normalizeParticipationStatus(existing.participation_status);
    if (req.body?.participation_status !== undefined) {
      if (!isValidParticipationStatus(req.body.participation_status)) {
        return res.status(400).json({ error: "Status de participação inválido." });
      }
      participationStatus = normalizeParticipationStatus(req.body.participation_status);
    }

    const [table, beforeParticipants, latestRecalculation] = await Promise.all([
      loadOwned(req.params.id, req.userId),
      loadParticipants(existing.table_id),
      loadLatestRecalculation(existing.table_id)
    ]);

    /*
     * Ao marcar como pago, congela o valor da cota daquele momento. Assim, um
     * participante que já estava com valor recalculado não volta a valer a
     * parcela original. Desistente que paga entra pelo valor histórico da
     * parcela, pois não participa da divisão do saldo.
     */
    let paidCents = existing.paid_cents ?? null;
    if (!paid) {
      paidCents = null;
    } else if (!existing.paid) {
      const pricedParticipants = beforeParticipants.map((participant) => (
        participant.id === existing.id
          ? { ...participant, participation_status: participationStatus }
          : participant
      ));
      const pricedSummary = summarizeTable(table, pricedParticipants, {
        recalculation: latestRecalculation
      });
      paidCents = participationStatus === PARTICIPATION_WITHDRAWN
        ? Number(table.installment_cents) || 0
        : participantDueCents({ ...existing, participation_status: participationStatus }, pricedSummary);
    }

    const { rows } = await query(
      `UPDATE participants
          SET name=$1, paid=$2, paid_cents=$3, participation_status=$4,
              note=$5, updated_at=now()
        WHERE id=$6
        RETURNING id, name, paid, paid_cents, participation_status, note, position`,
      [name, paid, paidCents, participationStatus, note, existing.id]
    );
    const participants = await loadParticipants(existing.table_id);
    const view = withSummary(table, participants, latestRecalculation);
    res.json({
      participant: view.participants.find((p) => p.id === rows[0].id) || rows[0],
      summary: view.summary,
      table: view
    });
  } catch (error) {
    next(error);
  }
});

router.delete("/:id/participants/:pid", requireOwner, async (req, res, next) => {
  let client;
  let inTransaction = false;
  try {
    if (!UUID_RE.test(String(req.params.id)) || !UUID_RE.test(String(req.params.pid))) {
      return res.status(404).json({ error: "Participante não encontrado." });
    }
    client = await pool.connect();
    await client.query("BEGIN");
    inTransaction = true;

    // Trava a tabela e o participante para remover sem disputar com recálculos
    // ou edições simultâneas.
    const { rows: tableRows } = await client.query(
      "SELECT * FROM payment_tables WHERE id = $1 AND user_id = $2 FOR UPDATE",
      [req.params.id, req.userId]
    );
    const table = tableRows[0];
    if (!table) {
      await client.query("ROLLBACK");
      inTransaction = false;
      return res.status(404).json({ error: "Participante não encontrado." });
    }
    const { rows: participantRows } = await client.query(
      "SELECT * FROM participants WHERE id = $1 AND table_id = $2 FOR UPDATE",
      [req.params.pid, table.id]
    );
    const existing = participantRows[0];
    if (!existing) {
      await client.query("ROLLBACK");
      inTransaction = false;
      return res.status(404).json({ error: "Participante não encontrado." });
    }

    const run = (sql, params) => client.query(sql, params);
    const participantsBefore = await loadParticipants(table.id, run);
    const { rows: latestRows } = await client.query(
      `SELECT *
         FROM table_recalculations
        WHERE table_id = $1 AND reverted_at IS NULL
        ORDER BY created_at DESC, id DESC
        LIMIT 1
        FOR UPDATE`,
      [table.id]
    );
    const latest = latestRows[0] || null;
    const summaryBefore = summarizeTable(table, participantsBefore, {
      recalculation: latest
    });
    // A remoção por engano não redistribui a cota dos pendentes restantes:
    // retiramos do total apenas o que esse participante representava.
    const removalCents = participantRemovalCents(existing, summaryBefore);

    await client.query("DELETE FROM participants WHERE id = $1", [existing.id]);

    let updatedLatest = latest;
    if (latest) {
      const newTotalCents = Math.max(0, (Number(latest.new_total_cents) || 0) - removalCents);
      const remaining = await loadParticipants(table.id, run);
      const plan = calculateRecalculation(remaining, {
        installmentCents: table.installment_cents,
        newTotalCents,
        estornoCents: latest.estorno_cents,
        originalTotalCents: latest.original_total_cents,
        previousTotalCents: latest.previous_total_cents,
        notes: latest.notes
      });
      const { rows: updatedRows } = await client.query(
        `UPDATE table_recalculations
            SET new_total_cents = $1, active_count = $2, withdrawn_count = $3,
                quota_base_cents = $4, quota_remainder_cents = $5,
                per_participant_cents = $6, paid_total_cents = $7,
                remaining_total_cents = $8, surplus_cents = $9,
                withdrawn_paid_cents = $10, distribution = $11
          WHERE id = $12
          RETURNING *`,
        [
          plan.new_total_cents,
          plan.active_count,
          plan.withdrawn_count,
          plan.quota_base_cents,
          plan.quota_remainder_cents,
          plan.per_participant_cents,
          plan.paid_total_cents,
          plan.remaining_total_cents,
          plan.surplus_cents,
          plan.withdrawn_paid_cents,
          JSON.stringify(plan.distribution),
          latest.id
        ]
      );
      updatedLatest = updatedRows[0] || { ...latest, new_total_cents: newTotalCents };
    } else {
      const newGoalCents = Math.max(0, (Number(summaryBefore.goal_cents) || 0) - removalCents);
      await client.query(
        "UPDATE payment_tables SET total_goal_cents = $1, updated_at = now() WHERE id = $2",
        [newGoalCents, table.id]
      );
      table.total_goal_cents = newGoalCents;
    }

    const participants = await loadParticipants(table.id, run);
    const view = withSummary(table, participants, updatedLatest);
    await client.query("COMMIT");
    inTransaction = false;
    res.json({
      ok: true,
      summary: view.summary,
      table: view
    });
  } catch (error) {
    if (inTransaction && client) await client.query("ROLLBACK").catch(() => {});
    next(error);
  } finally {
    if (client) client.release();
  }
});

/* ---------- Recálculo de contribuições (somente organizador) ---------- */

function parseRecalculationCents(value, label, { required = false } = {}) {
  if (value === undefined || value === null || String(value).trim() === "") {
    if (required) return { error: `Informe ${label}.` };
    return { value: 0 };
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return { error: `${label} inválido.` };
  const rounded = Math.round(n);
  if (!Number.isSafeInteger(rounded) || rounded > 2_000_000_000) {
    return { error: `${label} inválido.` };
  }
  return { value: rounded };
}

function legacyGoalCents(table, participants) {
  const explicit = toCents(table?.total_goal_cents, 0);
  if (explicit > 0) return explicit;
  return participants.length * toCents(table?.installment_cents, 0);
}

/*
 * Lê os valores do recálculo e recalcula tudo no servidor a partir dos
 * participantes atuais do banco. O cliente só informa os parâmetros; nunca
 * envia a distribuição nem a quantidade de ativos como fonte de verdade.
 */
function parseRecalculationInput(body, table, participants, latest) {
  const newTotal = parseRecalculationCents(body?.new_total_cents, "o novo valor total", { required: true });
  if (newTotal.error) return { error: newTotal.error };
  if (newTotal.value <= 0) return { error: "Informe um novo valor total maior que zero." };

  const estorno = parseRecalculationCents(body?.estorno_cents ?? 0, "o valor de estorno/despesas");
  if (estorno.error) return { error: estorno.error };

  const legacyGoal = legacyGoalCents(table, participants);
  const fallbackOriginal = latest?.original_total_cents !== undefined && latest?.original_total_cents !== null
    ? Number(latest.original_total_cents)
    : legacyGoal;
  const original = parseRecalculationCents(
    body?.original_total_cents === undefined ? fallbackOriginal : body.original_total_cents,
    "o valor original"
  );
  if (original.error) return { error: original.error };

  const previousTotalCents = latest ? Number(latest.new_total_cents) || 0 : legacyGoal;
  const notes = String(body?.notes ?? "").trim().slice(0, 500);

  return {
    values: {
      newTotalCents: newTotal.value,
      estornoCents: estorno.value,
      originalTotalCents: original.value,
      previousTotalCents,
      notes
    }
  };
}

function buildRecalculationPlan(table, participants, latest, body) {
  const parsed = parseRecalculationInput(body, table, participants, latest);
  if (parsed.error) return { error: parsed.error, status: 400 };
  const plan = calculateRecalculation(participants, {
    installmentCents: table.installment_cents,
    ...parsed.values
  });
  if (plan.active_count === 0) {
    return { error: "Não há participantes ativos para recalcular.", status: 400 };
  }
  return { plan, values: parsed.values };
}

router.get("/:id/recalculations", requireOwner, async (req, res, next) => {
  try {
    if (!UUID_RE.test(String(req.params.id))) {
      return res.status(404).json({ error: "Tabela não encontrada." });
    }
    const table = await loadOwned(req.params.id, req.userId);
    if (!table) return res.status(404).json({ error: "Tabela não encontrada." });
    res.json({ recalculations: await loadRecalculations(table.id) });
  } catch (error) {
    next(error);
  }
});

router.post("/:id/recalculations/preview", requireOwner, async (req, res, next) => {
  try {
    if (!UUID_RE.test(String(req.params.id))) {
      return res.status(404).json({ error: "Tabela não encontrada." });
    }
    const table = await loadOwned(req.params.id, req.userId);
    if (!table) return res.status(404).json({ error: "Tabela não encontrada." });
    const [participants, latest] = await Promise.all([
      loadParticipants(table.id),
      loadLatestRecalculation(table.id)
    ]);
    const built = buildRecalculationPlan(table, participants, latest, req.body || {});
    if (built.error) return res.status(built.status).json({ error: built.error });
    res.json({ preview: built.plan });
  } catch (error) {
    next(error);
  }
});

router.post("/:id/recalculations", requireOwner, async (req, res, next) => {
  let client;
  let inTransaction = false;
  try {
    if (!UUID_RE.test(String(req.params.id))) {
      return res.status(404).json({ error: "Tabela não encontrada." });
    }

    client = await pool.connect();
    await client.query("BEGIN");
    inTransaction = true;

    // Trava a tabela do tenant e os participantes para o cálculo e a gravação
    // do histórico acontecerem sobre o mesmo retrato consistente.
    const { rows: tableRows } = await client.query(
      "SELECT * FROM payment_tables WHERE id = $1 AND user_id = $2 FOR UPDATE",
      [req.params.id, req.userId]
    );
    const table = tableRows[0];
    if (!table) {
      await client.query("ROLLBACK");
      inTransaction = false;
      return res.status(404).json({ error: "Tabela não encontrada." });
    }

    const { rows: participantRows } = await client.query(
      `SELECT id, name, paid, paid_cents, participation_status, note, position,
              COALESCE((
                SELECT SUM(remainder.amount_cents)
                  FROM participant_remainder_payments remainder
                 WHERE remainder.participant_id = participants.id
                   AND remainder.reverted_at IS NULL
              ), 0)::int AS extra_paid_cents
         FROM participants
        WHERE table_id = $1
        ORDER BY CASE WHEN participation_status = 'withdrawn' THEN 0 ELSE 1 END,
                 position, name
        FOR UPDATE`,
      [table.id]
    );
    const { rows: latestRows } = await client.query(
      `SELECT *
         FROM table_recalculations
        WHERE table_id = $1 AND reverted_at IS NULL
        ORDER BY created_at DESC, id DESC
        LIMIT 1`,
      [table.id]
    );
    const latest = latestRows[0] || null;

    const built = buildRecalculationPlan(table, participantRows, latest, req.body || {});
    if (built.error) {
      await client.query("ROLLBACK");
      inTransaction = false;
      return res.status(built.status).json({ error: built.error });
    }
    const { plan, values } = built;

    const { rows: inserted } = await client.query(
      `INSERT INTO table_recalculations
         (table_id, user_id, original_total_cents, previous_total_cents,
          new_total_cents, estorno_cents, active_count, withdrawn_count,
          quota_base_cents, quota_remainder_cents, per_participant_cents,
          paid_total_cents, remaining_total_cents, surplus_cents,
          withdrawn_paid_cents, notes, distribution)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       RETURNING *`,
      [
        table.id,
        req.userId,
        values.originalTotalCents,
        values.previousTotalCents,
        plan.new_total_cents,
        plan.estorno_cents,
        plan.active_count,
        plan.withdrawn_count,
        plan.quota_base_cents,
        plan.quota_remainder_cents,
        plan.per_participant_cents,
        plan.paid_total_cents,
        plan.remaining_total_cents,
        plan.surplus_cents,
        plan.withdrawn_paid_cents,
        plan.notes,
        JSON.stringify(plan.distribution)
      ]
    );
    const recalculation = inserted[0];

    await client.query("COMMIT");
    inTransaction = false;

    res.status(201).json({
      recalculation,
      table: withSummary(table, participantRows, recalculation)
    });
  } catch (error) {
    if (inTransaction && client) await client.query("ROLLBACK").catch(() => {});
    next(error);
  } finally {
    if (client) client.release();
  }
});

router.post("/:id/recalculations/:recalculationId/rollback", requireOwner, async (req, res, next) => {
  let client;
  let inTransaction = false;
  try {
    if (!UUID_RE.test(String(req.params.id))) {
      return res.status(404).json({ error: "Tabela não encontrada." });
    }
    if (!UUID_RE.test(String(req.params.recalculationId))) {
      return res.status(404).json({ error: "Recálculo não encontrado." });
    }

    client = await pool.connect();
    await client.query("BEGIN");
    inTransaction = true;

    // Mesma ordem de trava da confirmação do recálculo: primeiro a tabela
    // do tenant, depois o histórico. Assim rollback e novo recálculo não
    // produzem estados divergentes em requisições simultâneas.
    const { rows: tableRows } = await client.query(
      "SELECT * FROM payment_tables WHERE id = $1 AND user_id = $2 FOR UPDATE",
      [req.params.id, req.userId]
    );
    const table = tableRows[0];
    if (!table) {
      await client.query("ROLLBACK");
      inTransaction = false;
      return res.status(404).json({ error: "Tabela não encontrada." });
    }

    const { rows: targetRows } = await client.query(
      `SELECT *
         FROM table_recalculations
        WHERE id = $1 AND table_id = $2
        FOR UPDATE`,
      [req.params.recalculationId, table.id]
    );
    const target = targetRows[0];
    if (!target) {
      await client.query("ROLLBACK");
      inTransaction = false;
      return res.status(404).json({ error: "Recálculo não encontrado." });
    }
    if (target.reverted_at) {
      await client.query("ROLLBACK");
      inTransaction = false;
      return res.status(409).json({ error: "Este recálculo já foi desfeito." });
    }

    const { rows: latestRows } = await client.query(
      `SELECT id
         FROM table_recalculations
        WHERE table_id = $1 AND reverted_at IS NULL
        ORDER BY created_at DESC, id DESC
        LIMIT 1
        FOR UPDATE`,
      [table.id]
    );
    if (!latestRows[0] || latestRows[0].id !== target.id) {
      await client.query("ROLLBACK");
      inTransaction = false;
      return res.status(409).json({ error: "Só é possível desfazer o recálculo mais recente." });
    }

    // Rollback lógico: o registro e a distribuição continuam no histórico,
    // apenas marcados como desfeitos. Pagamentos e outras tabelas não mudam.
    const { rows: revertedRows } = await client.query(
      `UPDATE table_recalculations
          SET reverted_at = now()
        WHERE id = $1 AND table_id = $2 AND reverted_at IS NULL
        RETURNING *`,
      [target.id, table.id]
    );
    const reverted = revertedRows[0];

    const { rows: participantRows } = await client.query(
      `SELECT id, name, paid, paid_cents, participation_status, note, position,
              COALESCE((
                SELECT SUM(remainder.amount_cents)
                  FROM participant_remainder_payments remainder
                 WHERE remainder.participant_id = participants.id
                   AND remainder.reverted_at IS NULL
              ), 0)::int AS extra_paid_cents
         FROM participants
        WHERE table_id = $1
        ORDER BY CASE WHEN participation_status = 'withdrawn' THEN 0 ELSE 1 END,
                 position, name`,
      [table.id]
    );
    const { rows: activeRows } = await client.query(
      `SELECT *
         FROM table_recalculations
        WHERE table_id = $1 AND reverted_at IS NULL
        ORDER BY created_at DESC, id DESC
        LIMIT 1`,
      [table.id]
    );
    const latest = activeRows[0] || null;
    const { rows: historyRows } = await client.query(
      `SELECT *
         FROM table_recalculations
        WHERE table_id = $1
        ORDER BY created_at DESC, id DESC
        LIMIT 100`,
      [table.id]
    );

    await client.query("COMMIT");
    inTransaction = false;

    res.json({
      recalculation: reverted,
      table: withSummary(table, participantRows, latest),
      recalculations: historyRows
    });
  } catch (error) {
    if (inTransaction && client) await client.query("ROLLBACK").catch(() => {});
    next(error);
  } finally {
    if (client) client.release();
  }
});

router.post("/:id/images", requireOwner, async (req, res, next) => {
  try {
    const table = await loadOwned(req.params.id, req.userId);
    if (!table) return res.status(404).json({ error: "Tabela não encontrada." });

    const image = sanitizeImage(req.body?.image, "");
    if (!image) return res.status(400).json({ error: "Selecione uma imagem válida." });

    const { rows: countRows } = await query(
      "SELECT COUNT(*)::int AS n FROM table_images WHERE table_id = $1",
      [table.id]
    );
    if (countRows[0].n >= 12) return res.status(400).json({ error: "Limite de 12 fotos atingido." });

    const { rows: posRows } = await query(
      "SELECT COALESCE(MAX(position), -1) + 1 AS next FROM table_images WHERE table_id = $1",
      [table.id]
    );
    const { rows } = await query(
      "INSERT INTO table_images (table_id, image, position) VALUES ($1, $2, $3) RETURNING id",
      [table.id, image, posRows[0].next]
    );
    res.status(201).json({ image: { id: rows[0].id, url: `/api/public/${table.slug}/images/${rows[0].id}` } });
  } catch (error) {
    next(error);
  }
});

router.delete("/:id/images/:imageId", requireOwner, async (req, res, next) => {
  try {
    const table = await loadOwned(req.params.id, req.userId);
    if (!table) return res.status(404).json({ error: "Tabela não encontrada." });
    if (!UUID_RE.test(req.params.imageId)) return res.status(404).json({ error: "Imagem não encontrada." });
    await query("DELETE FROM table_images WHERE id = $1 AND table_id = $2", [req.params.imageId, table.id]);
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

/* ---------- Buffet (organizador e colaboradores com acesso) ---------- */

/*
 * Leitura do buffet para a tela do colaborador: devolve só o necessário para
 * editar a lista, sem valores, participantes ou chaves Pix da campanha.
 */
router.get("/:id/buffet", async (req, res, next) => {
  try {
    const table = await loadManagedTable(req.params.id, req.account);
    if (!table) return res.status(404).json({ error: "Tabela não encontrada." });
    res.json({
      table: {
        id: table.id,
        slug: table.slug,
        title: table.title,
        subtitle: table.subtitle,
        header_image: table.header_image
      },
      buffet: await loadBuffet(table)
    });
  } catch (error) {
    next(error);
  }
});

router.post("/:id/buffet", async (req, res, next) => {
  try {
    const table = await loadManagedTable(req.params.id, req.account);
    if (!table) return res.status(404).json({ error: "Tabela não encontrada." });

    const name = String(req.body?.name || "").trim().slice(0, 80);
    if (!name) return res.status(400).json({ error: "Informe o nome do item." });
    const description = String(req.body?.description || "").trim().slice(0, 160);
    const category = normalizeCategory(req.body?.category);
    const image = sanitizeBuffetImage(req.body?.image, "");

    const { rows: countRows } = await query(
      "SELECT COUNT(*)::int AS n FROM buffet_items WHERE table_id = $1",
      [table.id]
    );
    if (countRows[0].n >= 30) {
      return res.status(400).json({ error: "Limite de 30 itens no buffet." });
    }

    const { rows: posRows } = await query(
      "SELECT COALESCE(MAX(position), -1) + 1 AS next FROM buffet_items WHERE table_id = $1",
      [table.id]
    );
    await query(
      `INSERT INTO buffet_items (table_id, name, description, image, category, position)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [table.id, name, description, image, category, posRows[0].next]
    );

    res.status(201).json({ buffet: await loadBuffet(table) });
  } catch (error) {
    next(error);
  }
});

router.put("/:id/buffet/:itemId", async (req, res, next) => {
  try {
    const table = await loadManagedTable(req.params.id, req.account);
    if (!table) return res.status(404).json({ error: "Tabela não encontrada." });
    if (!UUID_RE.test(req.params.itemId)) return res.status(404).json({ error: "Item não encontrado." });

    const { rows } = await query(
      "SELECT * FROM buffet_items WHERE id = $1 AND table_id = $2",
      [req.params.itemId, table.id]
    );
    const existing = rows[0];
    if (!existing) return res.status(404).json({ error: "Item não encontrado." });

    const name = req.body?.name === undefined
      ? existing.name
      : String(req.body.name).trim().slice(0, 80);
    if (!name) return res.status(400).json({ error: "Informe o nome do item." });
    const description = req.body?.description === undefined
      ? existing.description
      : String(req.body.description).trim().slice(0, 160);
    const category = req.body?.category === undefined
      ? existing.category
      : normalizeCategory(req.body.category) || existing.category;
    const image = req.body?.image === undefined
      ? existing.image
      : sanitizeBuffetImage(req.body.image, existing.image);

    await query(
      `UPDATE buffet_items
          SET name = $1, description = $2, image = $3, category = $4
        WHERE id = $5 AND table_id = $6`,
      [name, description, image, category, existing.id, table.id]
    );

    res.json({ buffet: await loadBuffet(table) });
  } catch (error) {
    next(error);
  }
});

router.delete("/:id/buffet/claims/:claimId", async (req, res, next) => {
  try {
    const table = await loadManagedTable(req.params.id, req.account);
    if (!table) return res.status(404).json({ error: "Tabela não encontrada." });
    if (!UUID_RE.test(req.params.claimId)) return res.status(404).json({ error: "Reserva não encontrada." });

    const { rowCount } = await query(
      `DELETE FROM buffet_claims
        WHERE id = $1
          AND item_id IN (SELECT id FROM buffet_items WHERE table_id = $2)`,
      [req.params.claimId, table.id]
    );
    if (!rowCount) return res.status(404).json({ error: "Reserva não encontrada." });

    res.json({ buffet: await loadBuffet(table) });
  } catch (error) {
    next(error);
  }
});

router.delete("/:id/buffet/:itemId", async (req, res, next) => {
  try {
    const table = await loadManagedTable(req.params.id, req.account);
    if (!table) return res.status(404).json({ error: "Tabela não encontrada." });
    if (!UUID_RE.test(req.params.itemId)) return res.status(404).json({ error: "Item não encontrado." });

    const { rowCount } = await query(
      "DELETE FROM buffet_items WHERE id = $1 AND table_id = $2",
      [req.params.itemId, table.id]
    );
    if (!rowCount) return res.status(404).json({ error: "Item não encontrado." });

    res.json({ buffet: await loadBuffet(table) });
  } catch (error) {
    next(error);
  }
});

router.post("/:id/participants/:pid/remaining", requireOwner, async (req, res, next) => {
  let client;
  let inTransaction = false;
  try {
    if (!UUID_RE.test(String(req.params.id))) {
      return res.status(404).json({ error: "Tabela não encontrada." });
    }
    if (!UUID_RE.test(String(req.params.pid))) {
      return res.status(404).json({ error: "Participante não encontrado." });
    }
    if (typeof req.body?.paid !== "boolean") {
      return res.status(400).json({ error: "Informe se o restante foi pago." });
    }

    client = await pool.connect();
    await client.query("BEGIN");
    inTransaction = true;

    const { rows: tableRows } = await client.query(
      "SELECT * FROM payment_tables WHERE id = $1 AND user_id = $2 FOR UPDATE",
      [req.params.id, req.userId]
    );
    const table = tableRows[0];
    if (!table) {
      await client.query("ROLLBACK");
      inTransaction = false;
      return res.status(404).json({ error: "Tabela não encontrada." });
    }

    const { rows: participantRows } = await client.query(
      `SELECT id, name, paid, paid_cents, participation_status, note, position
         FROM participants
        WHERE id = $1 AND table_id = $2
        FOR UPDATE`,
      [req.params.pid, table.id]
    );
    const participant = participantRows[0];
    if (!participant) {
      await client.query("ROLLBACK");
      inTransaction = false;
      return res.status(404).json({ error: "Participante não encontrado." });
    }

    const runner = client.query.bind(client);
    const participants = await loadParticipants(table.id, runner);
    const latest = await loadLatestRecalculation(table.id, runner);
    const summary = summarizeTable(table, participants, { recalculation: latest });
    const result = await setRemainderPayment(client, {
      table,
      participant,
      summary,
      paid: req.body.paid
    });
    if (result.error) {
      await client.query("ROLLBACK");
      inTransaction = false;
      return res.status(result.status).json({ error: result.error });
    }

    const afterParticipants = await loadParticipants(table.id, runner);
    const view = withSummary(table, afterParticipants, latest);
    await client.query("COMMIT");
    inTransaction = false;

    res.json({
      ok: true,
      changed: Boolean(result.changed),
      participant: view.participants.find((p) => p.id === participant.id) || participant,
      summary: view.summary,
      table: view
    });
  } catch (error) {
    if (inTransaction && client) await client.query("ROLLBACK").catch(() => {});
    next(error);
  } finally {
    if (client) client.release();
  }
});

export default router;

