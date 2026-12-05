import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

process.env.DATABASE_URL ||= "postgres://postgres:postgres@127.0.0.1:5432/contribua_test";
const { buildBuffet, buffetSummary, normalizeCategory, correctLegacyAutoImage } = await import("../src/buffet.js");

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

const items = [
  { id: "b1", name: "Peru", description: "Assado", image: "/buffet/peru.jpg", category: "principais" },
  { id: "b2", name: "Gelo", description: "", image: "", category: "outros" }
];

const claims = [
  { id: "c1", item_id: "b1", participant_id: "p1", name: "Ana" },
  { id: "c2", item_id: "b1", name: "Bruno" }
];

test("valida a categoria do item", () => {
  assert.equal(normalizeCategory("principais"), "principais");
  assert.equal(normalizeCategory(" Princiais "), "");
  assert.equal(normalizeCategory("sobremesas"), "sobremesas");
  assert.equal(normalizeCategory(""), "");
});

test("monta o buffet com reservas e URL da imagem", () => {
  const buffet = buildBuffet(items, claims, "festa");
  assert.equal(buffet.length, 2);

  assert.deepEqual(buffet[0], {
    id: "b1",
    name: "Peru",
    description: "Assado",
    category: "principais",
    has_image: true,
    image_url: "/buffet/peru.jpg",
    claims: [
      { id: "c1", participant_id: "p1", name: "Ana" },
      { id: "c2", participant_id: null, name: "Bruno" }
    ],
    claimants: 2
  });

  assert.equal(buffet[1].image_url, "");
  assert.equal(buffet[1].claimants, 0);
});

test("aceita várias pessoas no mesmo item", () => {
  const crowded = buildBuffet(
    [{ id: "b1", name: "Bolo", description: "", image: "", category: "sobremesas" }],
    [
      { id: "c1", item_id: "b1", participant_id: "p1", name: "Ana" },
      { id: "c2", item_id: "b1", participant_id: "p2", name: "Bruno" },
      { id: "c3", item_id: "b1", participant_id: "p3", name: "Carla" }
    ],
    "festa"
  );

  assert.equal(crowded[0].claims.length, 3);
  assert.equal(crowded[0].claimants, 3);
  assert.deepEqual(
    crowded[0].claims.map((claim) => claim.participant_id),
    ["p1", "p2", "p3"]
  );
});

test("usa a rota pública para fotos enviadas pelo organizador", () => {
  const uploaded = buildBuffet(
    [{ id: "b3", name: "Bolo", description: "", image: "data:image/png;base64,abc", category: "sobremesas" }],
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
  assert.equal(suggest("Copo descartável"), "/buffet/copos-descartaveis.jpg");
  assert.equal(suggest("Pratos descartáveis"), "/buffet/pratos-descartaveis.jpg");
  assert.equal(suggest("Talheres descartáveis"), "/buffet/talheres-descartaveis.jpg");
  assert.equal(suggest("Carvão"), "/buffet/carvao.jpg");
  assert.equal(suggest("Sal grosso"), "/buffet/sal-grosso.jpg");
  assert.equal(suggest("Papel-toalha"), "/buffet/papel-toalha.jpg");
  assert.equal(suggest("Papel toalha"), "/buffet/papel-toalha.jpg");
  assert.equal(suggest("Sacos de lixo"), "/buffet/sacos-de-lixo.jpg");
  assert.equal(suggest("Guardanapos"), "/buffet/descartaveis.jpg");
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
  assert.equal(correctLegacyAutoImage("/buffet/descartaveis.jpg", "Pratos descartáveis"), "/buffet/pratos-descartaveis.jpg");
  assert.equal(correctLegacyAutoImage("/buffet/descartaveis.jpg", "Copos descartáveis"), "/buffet/copos-descartaveis.jpg");
  assert.equal(correctLegacyAutoImage("/buffet/descartaveis.jpg", "Talheres descartáveis"), "/buffet/talheres-descartaveis.jpg");
  assert.equal(correctLegacyAutoImage("/buffet/descartaveis.jpg", "Carvão"), "/buffet/carvao.jpg");
  assert.equal(correctLegacyAutoImage("/buffet/descartaveis.jpg", "Sal grosso"), "/buffet/sal-grosso.jpg");
  assert.equal(correctLegacyAutoImage("/buffet/descartaveis.jpg", "Papel-toalha"), "/buffet/papel-toalha.jpg");
  assert.equal(correctLegacyAutoImage("/buffet/descartaveis.jpg", "Sacos de lixo"), "/buffet/sacos-de-lixo.jpg");
  assert.equal(correctLegacyAutoImage("/buffet/descartaveis.jpg", "Guardanapos"), "/buffet/descartaveis.jpg");
  assert.equal(correctLegacyAutoImage("data:image/png;base64,abc", "Farofa"), "data:image/png;base64,abc");
});

test("buildBuffet já devolve a foto corrigida de itens antigos", () => {
  const fixed = buildBuffet(
    [{ id: "b9", name: "Salpicão", description: "", image: "/buffet/salada.jpg", category: "acompanhamentos" }],
    [],
    "festa"
  );
  assert.equal(fixed[0].image_url, "/buffet/salpicao.jpg");
});

test("nunca expõe o token da reserva na listagem pública", () => {
  const buffet = buildBuffet(items, claims, "festa");
  assert.equal(JSON.stringify(buffet).includes("token"), false);
});

test("resume itens e pessoas do buffet", () => {
  const buffet = buildBuffet(items, claims, "festa");
  assert.deepEqual(buffetSummary(buffet), { items: 2, covered: 1, claimants: 2 });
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
  assert.doesNotMatch(sql, /quantity\s+integer NOT NULL DEFAULT 1/);

  const tables = await readFile(join(root, "src", "routes", "tables.js"), "utf8");
  assert.match(tables, /BUFFET_IMAGE_RE/);
  assert.match(tables, /function sanitizeBuffetImage/);

  const migrate = await readFile(join(root, "src", "migrate.js"), "utf8");
  assert.match(migrate, /correctLegacyAutoImage/);
  assert.match(migrate, /UPDATE buffet_items SET image/);
});

test("editor oferece seção de buffet com foto e reservas", async () => {
  const html = await readFile(join(root, "public", "dashboard.html"), "utf8");
  assert.match(html, /id="block-buffet"/);
  assert.match(html, /id="buffet-list"/);
  assert.match(html, /id="buffet-name"/);
  assert.doesNotMatch(html, /id="buffet-quantity"/);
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
  assert.match(js, /body = \{ name, description, category \}/);
  assert.doesNotMatch(js, /buffetQuantity/);
  assert.match(js, /\/api\/tables\/\$\{current\.id\}\/buffet/);
  assert.match(js, /data-role="del-claim"/);
  assert.match(js, /blockBuffet\.hidden = true/);
  assert.match(js, /blockBuffet\.hidden = false/);

  const css = await readFile(join(root, "public", "platform.css"), "utf8");
  assert.match(css, /\.buffet-admin-item\s*\{/);
  assert.match(css, /\.buffet-form\s*\{/);
  assert.doesNotMatch(css, /\.buffet-admin-progress/);
});

test("título do evento fica acima de pagamentos e buffet fecha a página", async () => {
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
  assert.ok(paymentIndex > stageIndex, "pagamentos devem vir depois do título/hero");
  assert.ok(buffetIndex > paymentIndex, "buffet deve vir depois da seção de pagamentos");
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

test("página dedicada do buffet agrupa, filtra e reserva os itens", async () => {
  const html = await readFile(join(root, "public", "buffet-page.html"), "utf8");
  assert.match(html, /id="buffet-groups"/);
  assert.match(html, /id="buffet-index"/);
  assert.match(html, /id="buffet-filters"/);
  assert.match(html, /id="buffet-print"/);
  assert.match(html, /id="buffet-share-modal"/);
  assert.match(html, /id="buffet-progress"/);
  assert.match(html, /src="\/vendor\/html2canvas\.min\.js"/);
  assert.match(html, /src="\/buffet-page.js"/);

  const js = await readFile(join(root, "public", "buffet-page.js"), "utf8");
  assert.match(js, /function groupSection/);
  assert.match(js, /function renderFilters/);
  assert.match(js, /function filteredItems/);
  assert.match(js, /data-filter="\$\{filter\.id\}"/);
  assert.match(js, /Faltando/);
  assert.match(js, /Com alguém/);
  assert.match(js, /function listText/);
  assert.match(js, /function buildPrintNode/);
  assert.match(js, /html2canvas/);
  assert.match(js, /categoryOf/);
  assert.match(js, /\/buffet\/\$\{item\.id\}\/claim/);
  assert.match(js, /\/buffet\/claims\/\$\{claimId\}/);
  assert.match(js, /body: \{ token: stored\.token \}/);
  assert.match(js, /is-mine/);
  assert.match(js, /grupo-\$\{group\.id\}/);
  assert.match(js, /function sendTextToWhatsApp/);
  assert.match(js, /action === "text"/);
  assert.match(js, /Falta preencher/);
  assert.match(js, /Já confirmado/);
  assert.doesNotMatch(js, /ainda sem contribuinte/);
  assert.doesNotMatch(js, /text: listText\(\)/);
  assert.doesNotMatch(js, /item\.quantity/);
  assert.doesNotMatch(js, /item\.remaining/);

  assert.match(html, /data-share="text"/);
  assert.match(html, /data-share="image"/);
  assert.match(html, /Compartilhar lista/);

  const css = await readFile(join(root, "public", "buffet-page.css"), "utf8");
  assert.match(css, /\.buffet-group\s*\{/);
  assert.match(css, /\.buffet-progress-card\s*\{/);
  assert.match(css, /\.buffet-filters\s*\{/);
  assert.match(css, /\.buffet-filter\s*\{/);
  assert.match(css, /\.buffet-print\s*\{/);
  assert.doesNotMatch(css, /\.buffet-bar/);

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
  assert.match(js, /body: \{ participantId: participantId \|\| undefined, name \}/);

  const route = await readFile(join(root, "src", "routes", "public.js"), "utf8");
  assert.match(route, /participantId/);
  assert.match(route, /INSERT INTO buffet_claims \(item_id, participant_id, name, token\)/);
  assert.doesNotMatch(route, /quantity/);
  assert.doesNotMatch(route, /Este item já foi todo reservado/);
  assert.doesNotMatch(route, /Restam apenas/);

  const tables = await readFile(join(root, "src", "routes", "tables.js"), "utf8");
  assert.doesNotMatch(tables, /toQuantity/);
  assert.doesNotMatch(tables, /quantity/);

  const css = await readFile(join(root, "public", "poster.css"), "utf8");
  assert.match(css, /\.buffet-claim-field\s*\{/);
  assert.match(css, /\.buffet-claim-form select/);
  assert.doesNotMatch(css, /\.buffet-claim-qty/);
});

test("reservas do buffet ficam liberadas mesmo sem edição pública", async () => {
  const route = await readFile(join(root, "src", "routes", "public.js"), "utf8");
  const toggleStart = route.indexOf('router.post("/:slug/toggle"');
  const claimStart = route.indexOf('router.post("/:slug/buffet/:itemId/claim"');
  const deleteStart = route.indexOf('router.delete("/:slug/buffet/claims/:claimId"');

  assert.ok(toggleStart >= 0 && claimStart > toggleStart && deleteStart > claimStart);
  assert.match(
    route.slice(toggleStart, claimStart),
    /allow_public_edit/,
    "marcar pagamento continua controlado por allow_public_edit"
  );
  assert.doesNotMatch(
    route.slice(claimStart),
    /allow_public_edit/,
    "reservar e cancelar itens do buffet não deve depender de allow_public_edit"
  );

  const js = await readFile(join(root, "public", "buffet-page.js"), "utf8");
  assert.doesNotMatch(js, /allow_public_edit/, "a página do buffet sempre exibe as ações de reserva");
});
