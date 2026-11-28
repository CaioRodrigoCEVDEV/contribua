import { Router } from "express";
import { randomUUID } from "node:crypto";
import { pool, query } from "../db.js";
import { loadBuffet, toQuantity, buffetSummary } from "../buffet.js";

const router = Router();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function loadBySlug(slug) {
  const { rows } = await query("SELECT * FROM payment_tables WHERE slug = $1", [slug]);
  return rows[0] || null;
}

async function loadImages(table) {
  const { rows } = await query(
    "SELECT id FROM table_images WHERE table_id = $1 ORDER BY position, created_at",
    [table.id]
  );
  return rows.map((row) => ({ id: row.id, url: `/api/public/${table.slug}/images/${row.id}` }));
}

function publicShape(table, participants, images = [], buffet = []) {
  const total = participants.length;
  const paid = participants.filter((p) => p.paid).length;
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
    header_image: table.header_image,
    location_address: table.location_address,
    location_url: table.location_url,
    images,
    allow_public_edit: table.allow_public_edit,
    summary: {
      total,
      paid,
      pending: total - paid,
      received_cents: paid * table.installment_cents,
      pending_cents: (total - paid) * table.installment_cents
    },
    participants: participants.map((p) => ({ id: p.id, name: p.name, paid: p.paid, note: p.note })),
    buffet,
    buffet_summary: buffetSummary(buffet)
  };
}

async function loadParticipants(tableId) {
  const { rows } = await query(
    "SELECT id, name, paid, note FROM participants WHERE table_id = $1 ORDER BY position, name",
    [tableId]
  );
  return rows;
}

async function publicTable(table) {
  return publicShape(
    table,
    await loadParticipants(table.id),
    await loadImages(table),
    await loadBuffet(table)
  );
}

router.get("/:slug", async (req, res, next) => {
  try {
    const { rows: tableRows } = await query(
      "UPDATE payment_tables SET visits = visits + 1 WHERE slug = $1 RETURNING *",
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
  try {
    const table = await loadBySlug(req.params.slug);
    if (!table) return res.status(404).json({ error: "Tabela não encontrada." });
    if (!table.allow_public_edit) {
      return res.status(403).json({ error: "Esta tabela não permite edição pelo link." });
    }

    const participantId = String(req.body?.participantId || "");
    const { rows } = await query(
      `UPDATE participants
          SET paid = NOT paid, updated_at = now()
        WHERE id = $1 AND table_id = $2
        RETURNING id, name, paid, note`,
      [participantId, table.id]
    );
    if (!rows[0]) return res.status(404).json({ error: "Participante não encontrado." });

    res.json({ table: await publicTable(table) });
  } catch (error) {
    next(error);
  }
});

router.post("/:slug/buffet/:itemId/claim", async (req, res, next) => {
  let client;
  try {
    const table = await loadBySlug(req.params.slug);
    if (!table) return res.status(404).json({ error: "Tabela não encontrada." });
    if (!table.allow_public_edit) {
      return res.status(403).json({ error: "Esta tabela não permite edição pelo link." });
    }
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
    const quantity = toQuantity(req.body?.quantity, 1);

    client = await pool.connect();
    await client.query("BEGIN");
    const { rows: itemRows } = await client.query(
      "SELECT id, quantity FROM buffet_items WHERE id = $1 AND table_id = $2 FOR UPDATE",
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
     * A quantidade do item é só uma referência: o item pode receber várias
     * pessoas mesmo que a meta já tenha sido atingida.
     */
    const token = randomUUID();
    let claimRows;
    try {
      ({ rows: claimRows } = await client.query(
        `INSERT INTO buffet_claims (item_id, participant_id, name, quantity, token)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, participant_id, name, quantity`,
        [item.id, participant ? participant.id : null, name, quantity, token]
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
    if (!table.allow_public_edit) {
      return res.status(403).json({ error: "Esta tabela não permite edição pelo link." });
    }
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
