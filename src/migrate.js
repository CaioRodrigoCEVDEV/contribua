import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { pool } from "./db.js";
import { correctLegacyAutoImage } from "./buffet.js";

const here = dirname(fileURLToPath(import.meta.url));

function explainMigrationError(error) {
  console.error("Falha na migração:", error.message);
  if (error.detail) console.error("Detalhe:", error.detail);
  if (error.hint) console.error("Dica:", error.hint);

  const message = String(error.message || "");
  if (error.code === "42501" || /permission denied/i.test(message)) {
    console.error(
      "O usuário da DATABASE_URL precisa ser dono das tabelas (ou ter privilégio para criá-las e alterá-las)."
    );
    if (/pgcrypto/i.test(message)) {
      console.error(
        "Em PostgreSQL anterior à versão 13, a extensão pgcrypto precisa ser criada uma vez por um superusuário:"
      );
      console.error("  CREATE EXTENSION IF NOT EXISTS pgcrypto;");
    }
  }
  if (/must be owner of/i.test(message)) {
    console.error(
      "As tabelas existentes pertencem a outro usuário. Ajuste o dono (ALTER TABLE ... OWNER TO ...) ou use a mesma conta que criou o schema."
    );
  }
}

async function migrate() {
  const sql = await readFile(join(here, "schema.sql"), "utf8");
  await pool.query(sql);
  console.log("Migração concluída: schema aplicado.");

  const { rows: buffetItems } = await pool.query(
    "SELECT id, name, image FROM buffet_items WHERE image LIKE '/buffet/%'"
  );
  let fixed = 0;
  for (const item of buffetItems) {
    const image = correctLegacyAutoImage(item.image, item.name);
    if (image !== item.image) {
      await pool.query("UPDATE buffet_items SET image = $1 WHERE id = $2", [image, item.id]);
      fixed += 1;
    }
  }
  if (fixed) console.log(`Fotos automáticas corrigidas: ${fixed}.`);
  await pool.end();
}

migrate().catch((error) => {
  explainMigrationError(error);
  process.exit(1);
});
