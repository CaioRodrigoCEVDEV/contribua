import { Router } from "express";
import bcrypt from "bcryptjs";
import { query as defaultQuery } from "../db.js";
import { requireAuth, accountLoader, requireOwner } from "../auth.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_COLLABORATORS = 10;
const MAX_TABLES = 100;

function publicCollaborator(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    table_ids: Array.isArray(row.table_ids) ? row.table_ids : [],
    created_at: row.created_at
  };
}

function cleanTableIds(value) {
  if (!Array.isArray(value)) return [];
  const unique = new Set();
  value.slice(0, MAX_TABLES).forEach((id) => {
    const str = String(id);
    if (UUID_RE.test(str)) unique.add(str);
  });
  return [...unique];
}

/* Só aceita tabelas que realmente pertencem ao organizador. */
async function ownedTableIds(query, ownerId, value) {
  const ids = cleanTableIds(value);
  if (!ids.length) return [];
  const { rows } = await query(
    "SELECT id FROM payment_tables WHERE user_id = $1 AND id = ANY($2::uuid[])",
    [ownerId, ids]
  );
  return rows.map((row) => row.id);
}

async function replaceAccess(query, userId, tableIds) {
  await query("DELETE FROM buffet_editors WHERE user_id = $1", [userId]);
  if (!tableIds.length) return;
  await query(
    `INSERT INTO buffet_editors (user_id, table_id)
     SELECT $1, unnest($2::uuid[])
     ON CONFLICT DO NOTHING`,
    [userId, tableIds]
  );
}

export function createCollaboratorsRouter({
  query = defaultQuery,
  hash = (password) => bcrypt.hash(password, 10)
} = {}) {
  const router = Router();
  router.use(requireAuth, accountLoader(query), requireOwner);

  router.get("/", async (req, res, next) => {
    try {
      const { rows } = await query(
        `SELECT u.id, u.name, u.email, u.created_at,
                COALESCE(array_agg(e.table_id) FILTER (WHERE e.table_id IS NOT NULL), '{}') AS table_ids
           FROM users u
           LEFT JOIN buffet_editors e ON e.user_id = u.id
          WHERE u.owner_id = $1 AND u.role = 'buffet'
          GROUP BY u.id
          ORDER BY u.name`,
        [req.account.id]
      );
      res.json({ collaborators: rows.map(publicCollaborator) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/", async (req, res, next) => {
    try {
      const name = String(req.body?.name || "").trim().slice(0, 80);
      const email = String(req.body?.email || "").trim().toLowerCase();
      const password = String(req.body?.password || "");

      if (name.length < 2) return res.status(400).json({ error: "Informe o nome do colaborador." });
      if (!EMAIL_RE.test(email)) return res.status(400).json({ error: "E-mail inválido." });
      if (password.length < 6) {
        return res.status(400).json({ error: "A senha precisa ter ao menos 6 caracteres." });
      }

      const { rows: countRows } = await query(
        "SELECT COUNT(*)::int AS n FROM users WHERE owner_id = $1 AND role = 'buffet'",
        [req.account.id]
      );
      if (countRows[0].n >= MAX_COLLABORATORS) {
        return res.status(400).json({ error: `Limite de ${MAX_COLLABORATORS} colaboradores atingido.` });
      }

      const tableIds = await ownedTableIds(query, req.account.id, req.body?.table_ids);
      if (!tableIds.length) {
        return res.status(400).json({ error: "Selecione ao menos um evento que ele poderá gerenciar." });
      }

      const exists = await query("SELECT 1 FROM users WHERE email = $1", [email]);
      if (exists.rowCount > 0) return res.status(409).json({ error: "Este e-mail já está cadastrado." });

      const passwordHash = await hash(password);
      const { rows } = await query(
        `INSERT INTO users (name, email, password_hash, role, owner_id)
         VALUES ($1, $2, $3, 'buffet', $4)
         RETURNING id, name, email, created_at`,
        [name, email, passwordHash, req.account.id]
      );
      const collaborator = rows[0];

      try {
        await replaceAccess(query, collaborator.id, tableIds);
      } catch (error) {
        await query("DELETE FROM users WHERE id = $1", [collaborator.id]).catch(() => {});
        throw error;
      }

      res.status(201).json({ collaborator: publicCollaborator({ ...collaborator, table_ids: tableIds }) });
    } catch (error) {
      if (error?.code === "23505") {
        return res.status(409).json({ error: "Este e-mail já está cadastrado." });
      }
      next(error);
    }
  });

  router.put("/:id", async (req, res, next) => {
    try {
      if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: "Colaborador não encontrado." });
      const { rows } = await query(
        "SELECT id FROM users WHERE id = $1 AND owner_id = $2 AND role = 'buffet'",
        [req.params.id, req.account.id]
      );
      const existing = rows[0];
      if (!existing) return res.status(404).json({ error: "Colaborador não encontrado." });

      const name = req.body?.name === undefined
        ? null
        : String(req.body.name).trim().slice(0, 80);
      if (name !== null && name.length < 2) {
        return res.status(400).json({ error: "Informe o nome do colaborador." });
      }
      if (name !== null) {
        await query("UPDATE users SET name = $1 WHERE id = $2", [name, existing.id]);
      }

      const password = req.body?.password === undefined ? "" : String(req.body.password);
      if (password) {
        if (password.length < 6) {
          return res.status(400).json({ error: "A senha precisa ter ao menos 6 caracteres." });
        }
        await query("UPDATE users SET password_hash = $1 WHERE id = $2", [await hash(password), existing.id]);
      }

      if (req.body?.table_ids !== undefined) {
        const tableIds = await ownedTableIds(query, req.account.id, req.body.table_ids);
        await replaceAccess(query, existing.id, tableIds);
      }

      const { rows: updated } = await query(
        `SELECT u.id, u.name, u.email, u.created_at,
                COALESCE(array_agg(e.table_id) FILTER (WHERE e.table_id IS NOT NULL), '{}') AS table_ids
           FROM users u
           LEFT JOIN buffet_editors e ON e.user_id = u.id
          WHERE u.id = $1
          GROUP BY u.id`,
        [existing.id]
      );
      res.json({ collaborator: publicCollaborator(updated[0]) });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/:id", async (req, res, next) => {
    try {
      if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: "Colaborador não encontrado." });
      const { rowCount } = await query(
        "DELETE FROM users WHERE id = $1 AND owner_id = $2 AND role = 'buffet'",
        [req.params.id, req.account.id]
      );
      if (!rowCount) return res.status(404).json({ error: "Colaborador não encontrado." });
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

export default createCollaboratorsRouter();
