import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createUserStore, startServer, jsonRequest } from "./helpers.js";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "team-test-secret";
process.env.DATABASE_URL = "postgres://postgres:postgres@127.0.0.1:5432/contribua_test";

const { accountLoader, requireOwner, signToken } = await import("../src/auth.js");
const { createSettingsRouter } = await import("../src/routes/settings.js");

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

const OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const COLLABORATOR = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function auth(userId) {
  return { Authorization: `Bearer ${signToken(userId)}` };
}

function invoke(middleware, req) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      payload: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.payload = payload;
        resolve({ stopped: true, status: this.statusCode, payload });
      }
    };
    middleware(req, res, (error) => resolve({ stopped: false, error }));
  });
}

function fakeQuery(row) {
  return async () => ({ rows: row ? [row] : [], rowCount: row ? 1 : 0 });
}

test("resolve o papel do usuário a cada requisição", async () => {
  const req = { userId: COLLABORATOR };
  const result = await invoke(
    accountLoader(fakeQuery({ id: COLLABORATOR, role: "buffet", owner_id: OWNER })),
    req
  );
  assert.equal(result.stopped, false);
  assert.equal(req.account.role, "buffet");
  assert.equal(req.account.id, COLLABORATOR);
  assert.equal(req.account.ownerId, OWNER);

  const ownerReq = { userId: OWNER };
  await invoke(accountLoader(fakeQuery({ id: OWNER, role: "owner", owner_id: null })), ownerReq);
  assert.equal(ownerReq.account.role, "owner");
  assert.equal(ownerReq.account.ownerId, OWNER);

  const legacyReq = { userId: OWNER };
  await invoke(accountLoader(fakeQuery({ id: OWNER })), legacyReq);
  assert.equal(legacyReq.account.role, "owner");
});

test("usuário removido perde a sessão na hora", async () => {
  const req = { userId: COLLABORATOR };
  const result = await invoke(accountLoader(fakeQuery(null)), req);
  assert.equal(result.stopped, true);
  assert.equal(result.status, 401);
});

test("colaborador não passa pela área do organizador", async () => {
  const blocked = await invoke(
    requireOwner,
    { account: { id: COLLABORATOR, role: "buffet", ownerId: OWNER } }
  );
  assert.equal(blocked.stopped, true);
  assert.equal(blocked.status, 403);

  const allowed = await invoke(requireOwner, { account: { id: OWNER, role: "owner", ownerId: OWNER } });
  assert.equal(allowed.stopped, false);
});

test("colaborador não acessa as configurações do organizador", async () => {
  const store = createUserStore([
    { id: OWNER },
    { id: COLLABORATOR, role: "buffet", owner_id: OWNER }
  ]);
  const app = express();
  app.use(express.json());
  app.use("/api/settings", createSettingsRouter({ query: store.query }));
  const server = await startServer(app);
  try {
    const blocked = await jsonRequest(`${server.base}/api/settings`, { headers: auth(COLLABORATOR) });
    assert.equal(blocked.status, 403);

    const allowed = await jsonRequest(`${server.base}/api/settings`, { headers: auth(OWNER) });
    assert.equal(allowed.status, 200);
  } finally {
    await server.close();
  }
});

test("schema guarda papel, organizador e tabelas liberadas", async () => {
  const schema = await readFile(join(root, "src", "schema.sql"), "utf8");
  assert.match(schema, /ALTER TABLE users ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'owner'/);
  assert.match(schema, /ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES users\(id\) ON DELETE CASCADE/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS buffet_editors/);
  assert.match(schema, /PRIMARY KEY \(user_id, table_id\)/);
});

test("rotas do buffet aceitam colaborador e o restante é do organizador", async () => {
  const tables = await readFile(join(root, "src", "routes", "tables.js"), "utf8");
  assert.match(tables, /router\.use\(requireAuth, accountLoader\(query\)\)/);
  assert.match(tables, /function loadManagedTable/);
  assert.match(tables, /JOIN buffet_editors e ON e\.table_id = t\.id/);
  assert.match(tables, /router\.post\("\/", requireOwner/);
  assert.match(tables, /router\.put\("\/:id", requireOwner/);
  assert.match(tables, /router\.delete\("\/:id", requireOwner/);
  assert.match(tables, /router\.post\("\/:id\/participants", requireOwner/);
  assert.match(tables, /router\.delete\("\/:id\/images\/:imageId", requireOwner/);
  assert.match(tables, /router\.get\("\/:id\/buffet"/);
  assert.match(tables, /router\.post\("\/:id\/buffet"/);
  assert.doesNotMatch(tables, /router\.post\("\/:id\/buffet", requireOwner/);

  const settings = await readFile(join(root, "src", "routes", "settings.js"), "utf8");
  assert.match(settings, /router\.use\(requireAuth, accountLoader\(query\), requireOwner\)/);
  const integrations = await readFile(join(root, "src", "routes", "integrations.js"), "utf8");
  assert.match(integrations, /router\.use\(requireAuth, accountLoader\(query\), requireOwner\)/);
});

test("organizador cria, edita e remove acessos de buffet", async () => {
  const router = await readFile(join(root, "src", "routes", "collaborators.js"), "utf8");
  assert.match(router, /createCollaboratorsRouter/);
  assert.match(router, /router\.use\(requireAuth, accountLoader\(query\), requireOwner\)/);
  assert.match(router, /role = 'buffet'/);
  assert.match(router, /VALUES \(\$1, \$2, \$3, 'buffet', \$4\)/);
  assert.match(router, /bcrypt\.hash/);
  assert.match(router, /password\.length < 6/);
  assert.match(router, /SELECT id FROM payment_tables WHERE user_id = \$1 AND id = ANY/);
  assert.match(router, /DELETE FROM buffet_editors WHERE user_id = \$1/);
  assert.match(router, /router\.delete\("\/:id"/);
  assert.match(router, /router\.put\("\/:id"/);

  const server = await readFile(join(root, "src", "server.js"), "utf8");
  assert.match(server, /app\.use\("\/api\/collaborators", collaboratorRoutes\)/);
  assert.match(server, /app\.get\("\/buffet-admin"/);
});

test("painel do organizador ganha a tela de equipe", async () => {
  const html = await readFile(join(root, "public", "dashboard.html"), "utf8");
  assert.match(html, /id="team-button"/);
  assert.match(html, /id="team-modal"/);
  assert.match(html, /id="team-form"/);
  assert.match(html, /id="team-tables"/);

  const js = await readFile(join(root, "public", "dashboard.js"), "utf8");
  assert.match(js, /async function openTeam/);
  assert.match(js, /\/api\/collaborators/);
  assert.match(js, /data-role="edit"/);
  assert.match(js, /window\.location\.replace\("\/buffet-admin"\)/);

  const css = await readFile(join(root, "public", "platform.css"), "utf8");
  assert.match(css, /\.team-item\s*\{/);
  assert.match(css, /\.event-chip\s*\{/);
});

test("colaborador tem uma página própria só com o buffet", async () => {
  const html = await readFile(join(root, "public", "buffet-admin.html"), "utf8");
  assert.match(html, /id="admin-events"/);
  assert.match(html, /id="admin-list"/);
  assert.match(html, /id="admin-form"/);
  assert.match(html, /id="admin-public"/);
  assert.match(html, /id="admin-fab"/);
  assert.match(html, /id="item-modal"/);
  assert.match(html, /src="buffet-admin\.js"/);

  const js = await readFile(join(root, "public", "buffet-admin.js"), "utf8");
  assert.match(js, /\/api\/tables\/\$\{currentId\}\/buffet/);
  assert.match(js, /method: "POST"/);
  assert.match(js, /method: "PUT"/);
  assert.match(js, /method: "DELETE"/);
  assert.match(js, /publicLink\.href = `\/t\/\$\{encodeURIComponent\(table\.slug\)\}\/buffet`/);
  assert.match(js, /function openItemModal/);
  assert.match(js, /function closeItemModal/);
  assert.match(js, /itemModalSlot\.appendChild\(form\)/);
  assert.doesNotMatch(js, /installment_cents|pix_key|participants_bulk/);

  const css = await readFile(join(root, "public", "platform.css"), "utf8");
  assert.match(css, /\.fab\s*\{/);
  assert.match(css, /@media\s*\(max-width:\s*640px\)\s*\{[\s\S]*?\.fab:not\(\[hidden\]\)\s*\{\s*display:\s*grid/);
  assert.match(css, /@media\s*\(max-width:\s*640px\)\s*\{[\s\S]*?#form-host\s+\.buffet-form\s*\{\s*display:\s*none/);

  const index = await readFile(join(root, "public", "index.js"), "utf8");
  assert.match(index, /user\.role === "buffet" \? "\/buffet-admin" : "\/dashboard"/);

  const sw = await readFile(join(root, "public", "sw.js"), "utf8");
  assert.match(sw, /"\/buffet-admin\.html"/);
  assert.match(sw, /"\/buffet-admin\.js"/);
});
