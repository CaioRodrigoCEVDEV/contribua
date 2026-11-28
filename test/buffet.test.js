import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

process.env.DATABASE_URL ||= "postgres://postgres:postgres@127.0.0.1:5432/contribua_test";
const { toQuantity, buildBuffet, buffetSummary, normalizeCategory, correctLegacyAutoImage } = await import("../src/buffet.js");

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

const items = [
  { id: "b1", name: "Peru", description: "Assado", quantity: 2, image: "/buffet/peru.jpg", category: "principais" },
  { id: "b2", name: "Gelo", description: "", quantity: 1, image: "", category: "outros" }
];

const claims = [
  { id: "c1", item_id: "b1", participant_id: "p1", name: "Ana", quantity: 1 },
  { id: "c2", item_id: "b1", name: "Bruno", quantity: 1 }
];

test("valida a categoria do item", () => {
  assert.equal(normalizeCategory("principais"), "principais");
  assert.equal(normalizeCategory(" Princiais "), "");
  assert.equal(normalizeCategory("sobremesas"), "sobremesas");
  assert.equal(normalizeCategory(""), "");
});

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
    category: "principais",
    has_image: true,
    image_url: "/buffet/peru.jpg",
    claims: [
      { id: "c1", participant_id: "p1", name: "Ana", quantity: 1 },
      { id: "c2", participant_id: null, name: "Bruno", quantity: 1 }
    ],
    claimed: 2,
    remaining: 0
  });

  assert.equal(buffet[1].image_url, "");
  assert.equal(buffet[1].claimed, 0);
  assert.equal(buffet[1].remaining, 1);
});

test("aceita várias pessoas no mesmo item mesmo com quantidade 1", () => {
  const crowded = buildBuffet(
    [{ id: "b1", name: "Bolo", description: "", quantity: 1, image: "", category: "sobremesas" }],
    [
      { id: "c1", item_id: "b1", participant_id: "p1", name: "Ana", quantity: 1 },
      { id: "c2", item_id: "b1", participant_id: "p2", name: "Bruno", quantity: 1 },
      { id: "c3", item_id: "b1", participant_id: "p3", name: "Carla", quantity: 1 }
    ],
    "festa"
  );

  assert.equal(crowded[0].claims.length, 3);
  assert.equal(crowded[0].claimed, 3);
  assert.equal(crowded[0].remaining, 0);
  assert.deepEqual(
    crowded[0].claims.map((claim) => claim.participant_id),
    ["p1", "p2", "p3"]
  );
});

test("usa a rota pública para fotos enviadas pelo organizador", () => {
  const uploaded = buildBuffet(
    [{ id: "b3", name: "Bolo", description: "", quantity: 1, image: "data:image/png;base64,abc", category: "sobremesas" }],
    [],
    "festa"
  );
  assert.equal(uploaded[0].category, "sobremesas");
  assert.equal(uploaded[0].has_image, true);
  assert.equal(uploaded[0].image_url, "/api/public/festa/buffet/b3/image");
});

test("escolhe foto automática pelo nome do item e todas existem", async () => {
  const code = await readFile(join(root, "public", "buffet-images.js"), "utf8");
  const window = {};
  vm.runInNewContext(code, { window });
  const { suggest, suggestCategory, groupFor, groups, fallback, images } = window.BuffetImages;

  assert.equal(suggest("Carne bovina"), "/buffet/carne.jpg");
  assert.equal(suggest("Linguiça"), "/buffet/linguica.jpg");
  assert.equal(suggest("Peru de Natal"), "/buffet/peru.jpg");
  assert.equal(suggest("Salada de frutas"), "/buffet/frutas.jpg");
  assert.equal(suggest("Refrigerante 2L"), "/buffet/bebidas.jpg");
  assert.equal(suggest("Copo descartável"), "/buffet/descartaveis.jpg");
  assert.equal(suggest("Pão de queijo"), "/buffet/paes.jpg");
  assert.equal(suggest("Salpicão"), "/buffet/salpicao.jpg");
  assert.equal(suggest("Salada de maionese"), "/buffet/maionese.jpg");
  assert.equal(suggest("Farofa"), "/buffet/farofa.jpg");
  assert.equal(suggest("Vinagrete"), "/buffet/vinagrete.jpg");
  assert.equal(suggest("Mousse de maracujá"), "/buffet/mousse-maracuja.jpg");
  assert.equal(suggest("Pudim"), "/buffet/pudim.jpg");
  assert.equal(suggest("Panetone recheado"), "/buffet/panetone.jpg");
  assert.equal(suggest("Item esquisito"), fallback);
  assert.equal(suggest(""), "");

  assert.equal(suggestCategory("Carne bovina"), "principais");
  assert.equal(suggestCategory("Costelinha"), "principais");
  assert.equal(suggestCategory("Farofa"), "acompanhamentos");
  assert.equal(suggestCategory("Salpicão"), "acompanhamentos");
  assert.equal(suggestCategory("Panetone recheado"), "sobremesas");
  assert.equal(suggestCategory("Pudim"), "sobremesas");
  assert.equal(suggestCategory("Cerveja"), "bebidas");
  assert.equal(suggestCategory("Carvão"), "outros");
  assert.equal(suggestCategory("Item esquisito"), "outros");

  const examples = [
    ["Carne bovina", "principais"],
    ["Frango assado", "principais"],
    ["Costelinha", "principais"],
    ["Peru", "principais"],
    ["Arroz", "acompanhamentos"],
    ["Farofa", "acompanhamentos"],
    ["Salpicão", "acompanhamentos"],
    ["Maionese", "acompanhamentos"],
    ["Vinagrete", "acompanhamentos"],
    ["Pavê", "sobremesas"],
    ["Panetone recheado", "sobremesas"],
    ["Pudim", "sobremesas"],
    ["Refrigerante", "bebidas"],
    ["Suco", "bebidas"],
    ["Água", "bebidas"],
    ["Cerveja", "bebidas"],
    ["Pratos", "outros"],
    ["Copos", "outros"],
    ["Talheres", "outros"],
    ["Guardanapos", "outros"],
    ["Gelo", "outros"],
    ["Carvão", "outros"]
  ];
  for (const [name, group] of examples) {
    assert.equal(suggestCategory(name), group, name);
  }
  assert.deepEqual(Array.from(groups, (group) => group.id), [
    "principais", "acompanhamentos", "sobremesas", "bebidas", "outros"
  ]);
  assert.equal(groupFor("sobremesas").label, "Sobremesas");
  assert.equal(groupFor("desconhecido").id, "outros");

  assert.equal(new Set(images).size, images.length);
  for (const image of images) {
    await access(join(root, "public", image));
  }
});

test("corrige fotos automáticas antigas para o item certo", () => {
  assert.equal(correctLegacyAutoImage("/buffet/salada.jpg", "Salpicão"), "/buffet/salpicao.jpg");
  assert.equal(correctLegacyAutoImage("/buffet/salada.jpg", "Salada de maionese"), "/buffet/maionese.jpg");
  assert.equal(correctLegacyAutoImage("/buffet/salada.jpg", "Vinagrete"), "/buffet/vinagrete.jpg");
  assert.equal(correctLegacyAutoImage("/buffet/arroz.jpg", "Farofa"), "/buffet/farofa.jpg");
  assert.equal(correctLegacyAutoImage("/buffet/doces.jpg", "Mousse de maracujá"), "/buffet/mousse-maracuja.jpg");
  assert.equal(correctLegacyAutoImage("/buffet/doces.jpg", "Pudim de leite"), "/buffet/pudim.jpg");
  assert.equal(correctLegacyAutoImage("/buffet/doces.jpg", "Panetone recheado"), "/buffet/panetone.jpg");
  assert.equal(correctLegacyAutoImage("/buffet/salada.jpg", "Salada verde"), "/buffet/salada.jpg");
  assert.equal(correctLegacyAutoImage("data:image/png;base64,abc", "Farofa"), "data:image/png;base64,abc");
});

test("buildBuffet já devolve a foto corrigida de itens antigos", () => {
  const fixed = buildBuffet(
    [{ id: "b9", name: "Salpicão", description: "", quantity: 1, image: "/buffet/salada.jpg", category: "acompanhamentos" }],
    [],
    "festa"
  );
  assert.equal(fixed[0].image_url, "/buffet/salpicao.jpg");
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
  assert.match(sql, /ALTER TABLE buffet_claims\s+ADD COLUMN IF NOT EXISTS participant_id/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS buffet_claims_participant_item_idx/);
  assert.match(sql, /ALTER TABLE buffet_items ADD COLUMN IF NOT EXISTS category/);
  assert.match(sql, /ON DELETE CASCADE/);

  const tables = await readFile(join(root, "src", "routes", "tables.js"), "utf8");
  assert.match(tables, /BUFFET_IMAGE_RE/);
  assert.match(tables, /function sanitizeBuffetImage/);

  const migrate = await readFile(join(root, "src", "migrate.js"), "utf8");
  assert.match(migrate, /correctLegacyAutoImage/);
  assert.match(migrate, /UPDATE buffet_items SET image/);
});

test("editor oferece seção de buffet com quantidade, foto e reservas", async () => {
  const html = await readFile(join(root, "public", "dashboard.html"), "utf8");
  assert.match(html, /id="block-buffet"/);
  assert.match(html, /id="buffet-list"/);
  assert.match(html, /id="buffet-name"/);
  assert.match(html, /id="buffet-quantity"/);
  assert.match(html, /id="buffet-description"/);
  assert.match(html, /id="buffet-category"/);
  assert.match(html, /id="buffet-image-input"/);
  assert.match(html, /id="buffet-image-auto"/);
  assert.match(html, /src="buffet-images.js"/);
  assert.match(html, /id="buffet-save"/);

  const js = await readFile(join(root, "public", "dashboard.js"), "utf8");
  assert.match(js, /function renderBuffet/);
  assert.match(js, /function applyBuffetAutoImage/);
  assert.match(js, /BuffetImages\.suggest/);
  assert.match(js, /BuffetImages\.suggestCategory/);
  assert.match(js, /body = \{ name, description, quantity, category \}/);
  assert.match(js, /\/api\/tables\/\$\{current\.id\}\/buffet/);
  assert.match(js, /data-role="del-claim"/);
  assert.match(js, /blockBuffet\.hidden = true/);
  assert.match(js, /blockBuffet\.hidden = false/);

  const css = await readFile(join(root, "public", "platform.css"), "utf8");
  assert.match(css, /\.buffet-admin-item\s*\{/);
  assert.match(css, /\.buffet-form\s*\{/);
});

test("título do evento fica acima do buffet e pagamentos no final", async () => {
  const html = await readFile(join(root, "public", "poster.html"), "utf8");
  assert.match(html, /id="buffet"/);
  assert.match(html, /id="buffet-groups"/);
  assert.match(html, /id="buffet-open"/);
  assert.match(html, /id="buffet-progress"/);
  assert.match(html, /buffet-summary-card/);
  const buffetIndex = html.indexOf('id="buffet"');
  const stageIndex = html.indexOf('class="poster-stage"');
  assert.ok(stageIndex >= 0 && buffetIndex > stageIndex, "título/hero deve vir antes do buffet");
  const paymentIndex = html.indexOf('id="payment-section"');
  const dashboardIndex = html.indexOf('class="dashboard"');
  assert.ok(paymentIndex > buffetIndex, "buffet deve vir antes da seção de pagamentos");
  assert.ok(dashboardIndex > paymentIndex, "tabela deve ficar dentro da seção de pagamentos");

  const js = await readFile(join(root, "public", "poster.js"), "utf8");
  assert.match(js, /function renderBuffet/);
  assert.match(js, /BuffetImages\.groups/);
  assert.match(js, /\/t\/\$\{encodeURIComponent\(slug\)\}\/buffet/);
  assert.match(js, /buffet-open/);
  assert.match(js, /payment-dashboard-slot/);
  assert.match(js, /poster\.appendChild\(dashboard\)/);

  const css = await readFile(join(root, "public", "poster.css"), "utf8");
  assert.match(css, /\.buffet-summary-card,\s*\.page-section-card\s*\{/);
  assert.match(css, /\.buffet-group-grid\s*\{/);
  assert.match(css, /\.buffet-group-tile\s*\{/);
  assert.match(css, /\.buffet-open\s*\{/);
});

test("página dedicada do buffet agrupa e reserva os itens", async () => {
  const html = await readFile(join(root, "public", "buffet-page.html"), "utf8");
  assert.match(html, /id="buffet-groups"/);
  assert.match(html, /id="buffet-index"/);
  assert.match(html, /id="buffet-progress"/);
  assert.match(html, /src="\/buffet-page.js"/);

  const js = await readFile(join(root, "public", "buffet-page.js"), "utf8");
  assert.match(js, /function groupSection/);
  assert.match(js, /categoryOf/);
  assert.match(js, /\/buffet\/\$\{item\.id\}\/claim/);
  assert.match(js, /\/buffet\/claims\/\$\{claimId\}/);
  assert.match(js, /body: \{ token: stored\.token \}/);
  assert.match(js, /is-mine/);
  assert.match(js, /grupo-\$\{group\.id\}/);

  const css = await readFile(join(root, "public", "buffet-page.css"), "utf8");
  assert.match(css, /\.buffet-group\s*\{/);
  assert.match(css, /\.buffet-progress-card\s*\{/);

  const server = await readFile(join(root, "src", "server.js"), "utf8");
  assert.match(server, /app\.get\("\/t\/:slug\/buffet"/);
});

test("página pública permite escolher participantes e várias pessoas por item", async () => {
  const js = await readFile(join(root, "public", "buffet-page.js"), "utf8");
  assert.match(js, /function registeredParticipants/);
  assert.match(js, /select name="participant"/);
  assert.match(js, /participantId/);
  assert.match(js, /Reservar também/);
  assert.doesNotMatch(js, /Já reservado/);
  assert.doesNotMatch(js, /item\.remaining > 0/);
  assert.doesNotMatch(js, /max="\$\{item\.remaining\}"/);
  assert.match(js, /body: \{ participantId: participantId \|\| undefined, name, quantity \}/);

  const route = await readFile(join(root, "src", "routes", "public.js"), "utf8");
  assert.match(route, /participantId/);
  assert.match(route, /INSERT INTO buffet_claims \(item_id, participant_id, name, quantity, token\)/);
  assert.doesNotMatch(route, /Este item já foi todo reservado/);
  assert.doesNotMatch(route, /Restam apenas/);

  const css = await readFile(join(root, "public", "poster.css"), "utf8");
  assert.match(css, /\.buffet-claim-field\s*\{/);
  assert.match(css, /\.buffet-claim-form select/);
});
