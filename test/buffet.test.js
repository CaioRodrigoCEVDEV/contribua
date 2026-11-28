import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

process.env.DATABASE_URL ||= "postgres://postgres:postgres@127.0.0.1:5432/contribua_test";
const { toQuantity, buildBuffet, buffetSummary } = await import("../src/buffet.js");

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

const items = [
  { id: "b1", name: "Peru", description: "Assado", quantity: 2, image: "/buffet/peru.jpg" },
  { id: "b2", name: "Gelo", description: "", quantity: 1, image: "" }
];

const claims = [
  { id: "c1", item_id: "b1", name: "Ana", quantity: 1 },
  { id: "c2", item_id: "b1", name: "Bruno", quantity: 1 }
];

test("normaliza a quantidade do item entre 1 e 99", () => {
  assert.equal(toQuantity(undefined), 1);
  assert.equal(toQuantity("4"), 4);
  assert.equal(toQuantity(3.6), 4);
  assert.equal(toQuantity(0), 1);
  assert.equal(toQuantity(500), 99);
  assert.equal(toQuantity("abc", 7), 7);
});

test("monta o buffet com reservas, restante e URL da imagem", () => {
  const buffet = buildBuffet(items, claims, "festa");
  assert.equal(buffet.length, 2);

  assert.deepEqual(buffet[0], {
    id: "b1",
    name: "Peru",
    description: "Assado",
    quantity: 2,
    has_image: true,
    image_url: "/buffet/peru.jpg",
    claims: [
      { id: "c1", name: "Ana", quantity: 1 },
      { id: "c2", name: "Bruno", quantity: 1 }
    ],
    claimed: 2,
    remaining: 0
  });

  assert.equal(buffet[1].image_url, "");
  assert.equal(buffet[1].claimed, 0);
  assert.equal(buffet[1].remaining, 1);
});

test("usa a rota pública para fotos enviadas pelo organizador", () => {
  const uploaded = buildBuffet(
    [{ id: "b3", name: "Bolo", description: "", quantity: 1, image: "data:image/png;base64,abc" }],
    [],
    "festa"
  );
  assert.equal(uploaded[0].has_image, true);
  assert.equal(uploaded[0].image_url, "/api/public/festa/buffet/b3/image");
});

test("escolhe foto automática pelo nome do item e todas existem", async () => {
  const code = await readFile(join(root, "public", "buffet-images.js"), "utf8");
  const window = {};
  vm.runInNewContext(code, { window });
  const { suggest, fallback, images } = window.BuffetImages;

  assert.equal(suggest("Carne bovina"), "/buffet/carne.jpg");
  assert.equal(suggest("Linguiça"), "/buffet/linguica.jpg");
  assert.equal(suggest("Peru de Natal"), "/buffet/peru.jpg");
  assert.equal(suggest("Salada de frutas"), "/buffet/frutas.jpg");
  assert.equal(suggest("Refrigerante 2L"), "/buffet/bebidas.jpg");
  assert.equal(suggest("Copo descartável"), "/buffet/descartaveis.jpg");
  assert.equal(suggest("Pão de queijo"), "/buffet/paes.jpg");
  assert.equal(suggest("Item esquisito"), fallback);
  assert.equal(suggest(""), "");

  assert.equal(new Set(images).size, images.length);
  for (const image of images) {
    await access(join(root, "public", image));
  }
});

test("nunca expõe o token da reserva na listagem pública", () => {
  const buffet = buildBuffet(items, claims, "festa");
  assert.equal(JSON.stringify(buffet).includes("token"), false);
});

test("resume unidades e reservas do buffet", () => {
  const buffet = buildBuffet(items, claims, "festa");
  assert.deepEqual(buffetSummary(buffet), { items: 2, units: 3, claimed: 2 });
});

test("schema guarda itens e reservas com token de cancelamento", async () => {
  const sql = await readFile(join(root, "src", "schema.sql"), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS buffet_items/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS buffet_claims/);
  assert.match(sql, /token\s+text NOT NULL DEFAULT ''/);
  assert.match(sql, /ALTER TABLE buffet_claims ADD COLUMN IF NOT EXISTS token/);
  assert.match(sql, /ON DELETE CASCADE/);

  const tables = await readFile(join(root, "src", "routes", "tables.js"), "utf8");
  assert.match(tables, /BUFFET_IMAGE_RE/);
  assert.match(tables, /function sanitizeBuffetImage/);
});

test("editor oferece seção de buffet com quantidade, foto e reservas", async () => {
  const html = await readFile(join(root, "public", "dashboard.html"), "utf8");
  assert.match(html, /id="block-buffet"/);
  assert.match(html, /id="buffet-list"/);
  assert.match(html, /id="buffet-name"/);
  assert.match(html, /id="buffet-quantity"/);
  assert.match(html, /id="buffet-description"/);
  assert.match(html, /id="buffet-image-input"/);
  assert.match(html, /id="buffet-image-auto"/);
  assert.match(html, /src="buffet-images.js"/);
  assert.match(html, /id="buffet-save"/);

  const js = await readFile(join(root, "public", "dashboard.js"), "utf8");
  assert.match(js, /function renderBuffet/);
  assert.match(js, /function applyBuffetAutoImage/);
  assert.match(js, /BuffetImages\.suggest/);
  assert.match(js, /\/api\/tables\/\$\{current\.id\}\/buffet/);
  assert.match(js, /data-role="del-claim"/);
  assert.match(js, /blockBuffet\.hidden = true/);
  assert.match(js, /blockBuffet\.hidden = false/);

  const css = await readFile(join(root, "public", "platform.css"), "utf8");
  assert.match(css, /\.buffet-admin-item\s*\{/);
  assert.match(css, /\.buffet-form\s*\{/);
});

test("página pública reserva e cancela itens do buffet", async () => {
  const html = await readFile(join(root, "public", "poster.html"), "utf8");
  assert.match(html, /id="buffet"/);
  assert.match(html, /id="buffet-grid"/);
  assert.match(html, /id="buffet-progress"/);

  const js = await readFile(join(root, "public", "poster.js"), "utf8");
  assert.match(js, /function renderBuffet/);
  assert.match(js, /\/buffet\/\$\{item\.id\}\/claim/);
  assert.match(js, /\/buffet\/claims\/\$\{claimId\}/);
  assert.match(js, /body: \{ token: stored\.token \}/);
  assert.match(js, /buffetOpenForm/);
  assert.match(js, /is-mine/);

  const css = await readFile(join(root, "public", "poster.css"), "utf8");
  assert.match(css, /\.buffet-card\s*\{/);
  assert.match(css, /\.buffet-claims li\.is-mine/);
});
