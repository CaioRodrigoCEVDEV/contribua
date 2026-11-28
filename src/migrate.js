import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { pool } from "./db.js";
import { correctLegacyAutoImage } from "./buffet.js";

const here = dirname(fileURLToPath(import.meta.url));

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
  console.error("Falha na migração:", error.message);
  process.exit(1);
});
