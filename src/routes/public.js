import { Router } from "express";
import { randomUUID } from "node:crypto";
import { pool, query } from "../db.js";
import { loadBuffet, buffetSummary } from "../buffet.js";
import { setRemainderPayment } from "../remainder.js";
import {
  PARTICIPATION_WITHDRAWN,
  participantDueCents,
  summarizeTable,
  withParticipantAmounts
} from "../finance.js";

const router = Router();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PUBLIC_TABLE_COLUMNS = `id, slug, title, subtitle, installment_label, installment_due,
  installment_cents, total_goal_cents, pix_name, pix_key, location_address,
  location_url, allow_public_edit, updated_at, (header_image <> '') AS has_header_image`;

function headerImageUrl(slug, updatedAt) {
  const stamp = updatedAt ? new Date(updatedAt).getTime() : NaN;
  const version = Number.isFinite(stamp) ? `?v=${stamp}` : "";
  return `/api/public/${encodeURIComponent(slug)}/header-image${version}`;
}

async function loadBySlug(slug) {
  const { rows } = await query(
    `SELECT ${PUBLIC_TABLE_COLUMNS} FROM payment_tables WHERE slug = $1`,
    [slug]
  );
  return rows[0] || null;
}

async function loadImages(table) {
  const { rows } = await query(
    "SELECT id FROM table_images WHERE table_id = $1 ORDER BY position, created_at",
    [table.id]
  );
  return rows.map((row) => ({ id: row.id, url: `/api/public/${table.slug}/images/${row.id}` }));
}

function publicShape(table, participants, images = [], buffet = [], latestRecalculation = null) {
  const summary = summarizeTable(table, participants, {
    recalculation: latestRecalculation
  });
  const referenceSummary = latestRecalculation
    ? summarizeTable(table, participants)
    : null;
  const hasHeaderImage = table.header_image ? true : Boolean(table.has_header_image);
  return {
    slug: table.slug,
    title: table.title,
    subtitle: table.subtitle,
    installment_label: table.installment_label,
    installment_due: table.installment_due,
    installment_cents: table.installment_cents,
    total_goal_cents: table.total_goal_cents,
    pix_name: table.pix_name,
    pix_key: table.pix_key,
    header_image: hasHeaderImage ? headerImageUrl(table.slug, table.updated_at) : "",
    location_address: table.location_address,
    location_url: table.location_url,
    images,
    allow_public_edit: table.allow_public_edit,
    summary,
    participants: withParticipantAmounts(participants, summary, { referenceSummary }).map((p) => ({
      id: p.id,
      name: p.name,
      paid: p.paid,
      participation_status: p.participation_status,
      due_cents: p.due_cents,
      paid_amount_cents: p.paid_amount_cents,
      extra_paid_cents: p.extra_paid_cents,
      total_paid_cents: p.total_paid_cents,
      quota_cents: p.quota_cents,
      is_recalculated: p.is_recalculated,
      reference_cents: p.reference_cents,
      remaining_cents: p.remaining_cents,
      remaining_paid: p.remaining_paid,
      can_mark_remaining: p.can_mark_remaining,
      can_unmark_remaining: p.can_unmark_remaining,
      note: p.note
    })),
    buffet,
    buffet_summary: buffetSummary(buffet)
  };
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

async function publicTable(table) {
  const [participants, images, buffet, latestRecalculation] = await Promise.all([
    loadParticipants(table.id),
    loadImages(table),
    loadBuffet(table),
    loadLatestRecalculation(table.id)
  ]);
  return publicShape(table, participants, images, buffet, latestRecalculation);
}

router.get("/:slug/header-image", async (req, res, next) => {
  try {
    const { rows } = await query(
      "SELECT header_image FROM payment_tables WHERE slug = $1",
      [req.params.slug]
    );
    const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(rows[0]?.header_image || "");
    if (!match) {
      res.set("Cache-Control", "no-store");
      return res.status(404).end();
    }
    res.set(
      "Cache-Control",
      req.query.v ? "public, max-age=31536000, immutable" : "public, max-age=3600"
    );
    res.type(match[1]).send(Buffer.from(match[2], "base64"));
  } catch (error) {
    next(error);
  }
});

router.get("/:slug", async (req, res, next) => {
  try {
    const { rows: tableRows } = await query(
      `UPDATE payment_tables SET visits = visits + 1
        WHERE slug = $1
        RETURNING ${PUBLIC_TABLE_COLUMNS}`,
      [req.params.slug]
    );
    const table = tableRows[0];
    if (!table) return res.status(404).json({ error: "Tabela não encontrada." });
    res.json({ table: await publicTable(table) });
  } catch (error) {
    next(error);
  }
});

router.get("/:slug/images/:imageId", async (req, res, next) => {
  try {
    if (!UUID_RE.test(req.params.imageId)) return res.status(404).end();
    const { rows } = await query(
      `SELECT ti.image FROM table_images ti
         JOIN payment_tables t ON t.id = ti.table_id
        WHERE ti.id = $1 AND t.slug = $2`,
      [req.params.imageId, req.params.slug]
    );
    const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(rows[0]?.image || "");
    if (!match) return res.status(404).end();
    res.set("Cache-Control", "public, max-age=86400");
    res.type(match[1]).send(Buffer.from(match[2], "base64"));
  } catch (error) {
    next(error);
  }
});

router.get("/:slug/buffet/:itemId/image", async (req, res, next) => {
  try {
    if (!UUID_RE.test(req.params.itemId)) return res.status(404).end();
    const { rows } = await query(
      `SELECT bi.image FROM buffet_items bi
         JOIN payment_tables t ON t.id = bi.table_id
        WHERE bi.id = $1 AND t.slug = $2`,
      [req.params.itemId, req.params.slug]
    );
    const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(rows[0]?.image || "");
    if (!match) return res.status(404).end();
    res.set("Cache-Control", "public, max-age=86400");
    res.type(match[1]).send(Buffer.from(match[2], "base64"));
  } catch (error) {
    next(error);
  }
});

router.post("/:slug/toggle", async (req, res, next) => {
  let client;
  try {
    const table = await loadBySlug(req.params.slug);
    if (!table) return res.status(404).json({ error: "Tabela não encontrada." });
    if (!table.allow_public_edit) {
      return res.status(403).json({ error: "Esta tabela não permite edição pelo link." });
    }

    const participantId = String(req.body?.participantId || "");
    if (!UUID_RE.test(participantId)) {
      return res.status(404).json({ error: "Participante não encontrado." });
    }

    client = await pool.connect();
    await client.query("BEGIN");
    const { rows: participantRows } = await client.query(
      `SELECT id, name, paid, paid_cents, participation_status, note, position
         FROM participants
        WHERE id = $1 AND table_id = $2
        FOR UPDATE`,
      [participantId, table.id]
    );
    const participant = participantRows[0];
    if (!participant) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Participante não encontrado." });
    }

    const paid = !participant.paid;
    let paidCents = null;
    if (paid) {
      const participants = await loadParticipants(table.id, client.query.bind(client));
      const latestRecalculation = await loadLatestRecalculation(table.id, client.query.bind(client));
      const summary = summarizeTable(table, participants, {
        recalculation: latestRecalculation
      });
      paidCents = participant.participation_status === PARTICIPATION_WITHDRAWN
        ? Number(table.installment_cents) || 0
        : participantDueCents(participant, summary);
    }

    await client.query(
      `UPDATE participants
          SET paid = $1, paid_cents = $2, updated_at = now()
        WHERE id = $3 AND table_id = $4`,
      [paid, paidCents, participant.id, table.id]
    );
    await client.query("COMMIT");
    client.release();
    client = null;

    res.json({ table: await publicTable(table) });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    next(error);
  } finally {
    if (client) client.release();
  }
});

router.post("/:slug/remaining", async (req, res, next) => {
  let client;
  let inTransaction = false;
  try {
    const initialTable = await loadBySlug(req.params.slug);
    if (!initialTable) return res.status(404).json({ error: "Tabela não encontrada." });

    const participantId = String(req.body?.participantId || "");
    if (!UUID_RE.test(participantId)) {
      return res.status(404).json({ error: "Participante não encontrado." });
    }
    if (typeof req.body?.paid !== "boolean") {
      return res.status(400).json({ error: "Informe se o restante foi pago." });
    }

    client = await pool.connect();
    await client.query("BEGIN");
    inTransaction = true;

    const { rows: tableRows } = await client.query(
      `SELECT ${PUBLIC_TABLE_COLUMNS} FROM payment_tables WHERE id = $1 FOR UPDATE`,
      [initialTable.id]
    );
    const table = tableRows[0];
    if (!table) {
      await client.query("ROLLBACK");
      inTransaction = false;
      return res.status(404).json({ error: "Tabela não encontrada." });
    }
    if (!table.allow_public_edit) {
      await client.query("ROLLBACK");
      inTransaction = false;
      return res.status(403).json({ error: "Esta tabela não permite edição pelo link." });
    }

    const { rows: participantRows } = await client.query(
      `SELECT id, name, paid, paid_cents, participation_status, note, position
         FROM participants
        WHERE id = $1 AND table_id = $2
        FOR UPDATE`,
      [participantId, table.id]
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

    await client.query("COMMIT");
    inTransaction = false;
    client.release();
    client = null;

    res.json({ table: await publicTable(table) });
  } catch (error) {
    if (inTransaction && client) await client.query("ROLLBACK").catch(() => {});
    next(error);
  } finally {
    if (client) client.release();
  }
});

router.post("/:slug/buffet/:itemId/claim", async (req, res, next) => {
  let client;
  try {
    const table = await loadBySlug(req.params.slug);
    if (!table) return res.status(404).json({ error: "Tabela não encontrada." });
    if (!UUID_RE.test(req.params.itemId)) {
      return res.status(404).json({ error: "Item não encontrado." });
    }

    /*
     * A reserva pode vir de um participante já cadastrado (preferencial) ou de
     * alguém fora da lista, que digita o próprio nome. O vínculo pelo id evita
     * duplicar a mesma pessoa no item e mantém o nome atualizado pelo cadastro.
     */
    const participantId = String(req.body?.participantId || "").trim();
    let participant = null;
    let name = "";
    if (participantId) {
      if (!UUID_RE.test(participantId)) {
        return res.status(404).json({ error: "Participante não encontrado." });
      }
      const { rows } = await query(
        "SELECT id, name FROM participants WHERE id = $1 AND table_id = $2",
        [participantId, table.id]
      );
      participant = rows[0];
      if (!participant) return res.status(404).json({ error: "Participante não encontrado." });
      name = participant.name;
    } else {
      name = String(req.body?.name || "").trim().slice(0, 80);
      if (!name) return res.status(400).json({ error: "Escolha quem vai levar." });
    }

    client = await pool.connect();
    await client.query("BEGIN");
    const { rows: itemRows } = await client.query(
      "SELECT id FROM buffet_items WHERE id = $1 AND table_id = $2 FOR UPDATE",
      [req.params.itemId, table.id]
    );
    const item = itemRows[0];
    if (!item) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Item não encontrado." });
    }

    if (participant) {
      const { rows: existing } = await client.query(
        "SELECT id FROM buffet_claims WHERE item_id = $1 AND participant_id = $2",
        [item.id, participant.id]
      );
      if (existing[0]) {
        await client.query("ROLLBACK");
        return res.status(409).json({ error: `${name} já está nesta reserva.` });
      }
    }

    /*
     * Não há limite de quantidade: o item pode receber várias pessoas.
     */
    const token = randomUUID();
    let claimRows;
    try {
      ({ rows: claimRows } = await client.query(
        `INSERT INTO buffet_claims (item_id, participant_id, name, token)
         VALUES ($1, $2, $3, $4)
         RETURNING id, participant_id, name`,
        [item.id, participant ? participant.id : null, name, token]
      ));
    } catch (error) {
      if (error.code === "23505") {
        await client.query("ROLLBACK");
        return res.status(409).json({ error: `${name} já está nesta reserva.` });
      }
      throw error;
    }
    await client.query("COMMIT");

    res.status(201).json({
      claim: { ...claimRows[0], token },
      table: await publicTable(table)
    });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    next(error);
  } finally {
    if (client) client.release();
  }
});

router.delete("/:slug/buffet/claims/:claimId", async (req, res, next) => {
  try {
    const table = await loadBySlug(req.params.slug);
    if (!table) return res.status(404).json({ error: "Tabela não encontrada." });
    if (!UUID_RE.test(req.params.claimId)) {
      return res.status(404).json({ error: "Reserva não encontrada." });
    }

    const token = String(req.body?.token || "").trim();
    if (!token) {
      return res.status(403).json({ error: "Só é possível cancelar reservas feitas neste navegador." });
    }

    const { rowCount } = await query(
      `DELETE FROM buffet_claims
        WHERE id = $1
          AND token = $2
          AND item_id IN (SELECT id FROM buffet_items WHERE table_id = $3)`,
      [req.params.claimId, token, table.id]
    );
    if (!rowCount) return res.status(404).json({ error: "Reserva não encontrada." });

    res.json({ table: await publicTable(table) });
  } catch (error) {
    next(error);
  }
});

export default router;
