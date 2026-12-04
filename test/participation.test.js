import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";

import {
  PARTICIPATION_ACTIVE,
  PARTICIPATION_WITHDRAWN,
  isValidParticipationStatus,
  normalizeParticipationStatus,
  participantDueCents,
  summarizeParticipants
} from "../src/finance.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

function makeParticipants({ paid = 4, total = 17 } = {}) {
  return Array.from({ length: total }, (_, index) => ({
    id: `p${index}`,
    name: `Pessoa ${index + 1}`,
    paid: index < paid,
    participation_status: PARTICIPATION_ACTIVE,
    note: "",
    position: index
  }));
}

function withStatus(participants, ids, status) {
  const changing = new Set(ids);
  return participants.map((participant) => (
    changing.has(participant.id) ? { ...participant, participation_status: status } : participant
  ));
}

function sumDistribution(summary) {
  return summary.distribution.reduce((total, entry) => total + entry.amount_cents, 0);
}

test("participante novo começa ativo e status inválido é rejeitado", () => {
  assert.equal(normalizeParticipationStatus(undefined), PARTICIPATION_ACTIVE);
  assert.equal(normalizeParticipationStatus(""), PARTICIPATION_ACTIVE);
  assert.equal(normalizeParticipationStatus("WITHDRAWN"), PARTICIPATION_WITHDRAWN);
  assert.equal(isValidParticipationStatus("active"), true);
  assert.equal(isValidParticipationStatus("withdrawn"), true);
  assert.equal(isValidParticipationStatus("cancelado"), false);

  const summary = summarizeParticipants([
    { id: "novo", paid: false, participation_status: undefined }
  ], { installmentCents: 5000, totalGoalCents: 5000 });
  assert.equal(summary.active, 1);
  assert.equal(summary.withdrawn, 0);
});

test("marca pendente como desistente sem gerar nova cobrança", () => {
  const participants = makeParticipants();
  const updated = withStatus(participants, ["p10"], PARTICIPATION_WITHDRAWN);
  const summary = summarizeParticipants(updated, { installmentCents: 5000, totalGoalCents: 85000 });

  assert.equal(summary.total, 17);
  assert.equal(summary.active, 16);
  assert.equal(summary.withdrawn, 1);
  assert.equal(summary.withdrawn_pending, 1);
  assert.equal(summary.received_cents, 20000);
  assert.equal(participantDueCents(updated[10], summary), 0);
});

test("marca pago como desistente preservando o valor recebido", () => {
  const participants = makeParticipants();
  const updated = withStatus(participants, ["p0"], PARTICIPATION_WITHDRAWN);
  const summary = summarizeParticipants(updated, { installmentCents: 5000, totalGoalCents: 85000 });

  assert.equal(summary.active, 16);
  assert.equal(summary.withdrawn, 1);
  assert.equal(summary.withdrawn_paid, 1);
  assert.equal(summary.received_cents, 20000);
  assert.equal(summary.pending_cents, 65000);
  assert.equal(participantDueCents(updated[0], summary), 5000);
});

test("reativar o participante devolve a cobrança e atualiza a divisão", () => {
  const participants = makeParticipants();
  const withdrawn = withStatus(participants, ["p14"], PARTICIPATION_WITHDRAWN);
  const before = summarizeParticipants(withdrawn, { installmentCents: 5000, totalGoalCents: 85000 });
  const after = summarizeParticipants(participants, { installmentCents: 5000, totalGoalCents: 85000 });

  assert.equal(before.active_pending, 12);
  assert.equal(after.active_pending, 13);
  assert.equal(before.pending_cents, after.pending_cents);
  assert.notEqual(before.per_participant_cents, after.per_participant_cents);
  assert.equal(sumDistribution(after), 65000);
});

test("desistentes pagos e pendentes compõem os indicadores corretamente", () => {
  let participants = makeParticipants();
  participants = withStatus(participants, ["p0"], PARTICIPATION_WITHDRAWN);
  participants = withStatus(participants, ["p13"], PARTICIPATION_WITHDRAWN);
  const summary = summarizeParticipants(participants, { installmentCents: 5000, totalGoalCents: 85000 });

  assert.equal(summary.total, 17);
  assert.equal(summary.active, 15);
  assert.equal(summary.withdrawn, 2);
  assert.equal(summary.active_paid, 3);
  assert.equal(summary.active_pending, 12);
  assert.equal(summary.withdrawn_paid, 1);
  assert.equal(summary.withdrawn_pending, 1);
  assert.equal(summary.received_cents, 20000);
  assert.equal(summary.pending_cents, 65000);
  assert.equal(summary.goal_cents, 85000);
});

test("mantém um valor fixo arredondado para cima para todos", () => {
  let participants = makeParticipants();
  participants = withStatus(participants, ["p0", "p13"], PARTICIPATION_WITHDRAWN);
  const summary = summarizeParticipants(participants, { installmentCents: 5000, totalGoalCents: 85000 });

  assert.equal(summary.active_pending, 12);
  assert.equal(summary.distribution.length, 12);
  assert.equal(summary.per_participant_cents, 5417);
  assert.equal(summary.share_base_cents, 5417);
  assert.equal(summary.share_remainder_cents, 0);
  assert.equal(summary.distribution_total_cents, 65004);
  assert.equal(summary.rounding_cents, 4);
  assert.deepEqual(
    summary.distribution.map((entry) => entry.amount_cents),
    Array.from({ length: 12 }, () => 5417)
  );
  // O saldo real continua sendo 650,00; a arrecadação pode passar 4 centavos.
  assert.equal(summary.pending_cents, 65000);
  assert.equal(sumDistribution(summary), 65004);
});

test("pagamento de cota recalculada congela o valor e não volta à parcela original", () => {
  let participants = makeParticipants();
  participants = withStatus(participants, ["p0", "p13"], PARTICIPATION_WITHDRAWN);
  const before = summarizeParticipants(participants, { installmentCents: 5000, totalGoalCents: 85000 });
  const targetId = before.distribution[0].id;
  const dueCents = before.distribution[0].amount_cents;
  assert.equal(dueCents, 5417);

  participants = participants.map((participant) => (
    participant.id === targetId
      ? { ...participant, paid: true, paid_cents: dueCents }
      : participant
  ));
  const after = summarizeParticipants(participants, { installmentCents: 5000, totalGoalCents: 85000 });

  assert.equal(after.received_cents, 25417);
  assert.equal(after.pending_cents, 59583);
  assert.equal(after.active_pending, 11);
  assert.equal(after.per_participant_cents, 5417);
  assert.equal(after.rounding_cents, 4);
  assert.equal(sumDistribution(after), 59587);
  assert.equal(after.per_participant_cents <= before.per_participant_cents, true);
  assert.equal(participantDueCents(participants.find((p) => p.id === targetId), after), 5417);
});

test("pagamentos antigos sem valor congelado usam a parcela da tabela", () => {
  const legacy = summarizeParticipants([
    { id: "antigo", paid: true, paid_cents: null, participation_status: "active" }
  ], { installmentCents: 5000, totalGoalCents: 10000 });
  assert.equal(legacy.received_cents, 5000);

  const frozen = summarizeParticipants([
    { id: "novo", paid: true, paid_cents: 5417, participation_status: "active" }
  ], { installmentCents: 5000, totalGoalCents: 10000 });
  assert.equal(frozen.received_cents, 5417);
  assert.equal(participantDueCents({ id: "novo", paid: true, paid_cents: 5417 }, frozen), 5417);
});

test("evento sem ativos pendentes não divide por zero", () => {
  const allPaid = makeParticipants({ paid: 17 });
  const settled = summarizeParticipants(allPaid, { installmentCents: 5000, totalGoalCents: 85000 });
  assert.equal(settled.active_pending, 0);
  assert.equal(settled.pending_cents, 0);
  assert.equal(settled.per_participant_cents, 0);
  assert.deepEqual(settled.distribution, []);
  assert.equal(settled.is_complete, true);

  const allWithdrawn = withStatus(makeParticipants(), makeParticipants().map((p) => p.id), PARTICIPATION_WITHDRAWN);
  const summary = summarizeParticipants(allWithdrawn, { installmentCents: 5000, totalGoalCents: 85000 });
  assert.equal(summary.active, 0);
  assert.equal(summary.withdrawn, 17);
  assert.equal(summary.active_pending, 0);
  assert.equal(summary.pending_cents, 65000);
  assert.equal(summary.per_participant_cents, 0);
  assert.deepEqual(summary.distribution, []);
});

test("saldo quitado ou ultrapassado não gera valor negativo", () => {
  const participants = makeParticipants({ paid: 17 });
  const summary = summarizeParticipants(participants, { installmentCents: 5000, totalGoalCents: 80000 });
  assert.equal(summary.received_cents, 85000);
  assert.equal(summary.pending_cents, 0);
  assert.equal(summary.surplus_cents, 5000);
  assert.equal(summary.per_participant_cents, 0);
});

test("eventos antigos sem meta usam o valor original dos cadastrados", () => {
  let participants = makeParticipants();
  const before = summarizeParticipants(participants, { installmentCents: 5000, totalGoalCents: 0 });
  assert.equal(before.goal_cents, 85000);
  assert.equal(before.pending_cents, 65000);

  participants = withStatus(participants, ["p0", "p13"], PARTICIPATION_WITHDRAWN);
  const after = summarizeParticipants(participants, { installmentCents: 5000, totalGoalCents: 0 });
  assert.equal(after.goal_cents, 85000);
  assert.equal(after.pending_cents, 65000);
  assert.equal(after.per_participant_cents, 5417);
  assert.equal(sumDistribution(after), 65004);
});

test("status de participação não altera o pagamento", () => {
  const participants = makeParticipants();
  const updated = withStatus(participants, ["p0", "p1"], PARTICIPATION_WITHDRAWN);
  assert.equal(updated[0].paid, participants[0].paid);
  assert.equal(updated[1].paid, participants[1].paid);
  assert.equal(updated[2].paid, participants[2].paid);
});

test("schema e rotas implementam o status de participação", async () => {
  const schema = await readFile(join(root, "src", "schema.sql"), "utf8");
  assert.match(schema, /participation_status text NOT NULL DEFAULT 'active'/);
  assert.match(schema, /ADD COLUMN IF NOT EXISTS participation_status/);
  assert.match(schema, /CHECK \(participation_status IN \('active', 'withdrawn'\)\)/);
  assert.match(schema, /paid_cents\s+integer/);
  assert.match(schema, /ADD COLUMN IF NOT EXISTS paid_cents integer/);
  assert.match(schema, /SET paid_cents = t\.installment_cents/);

  const tables = await readFile(join(root, "src", "routes", "tables.js"), "utf8");
  assert.match(tables, /from "\.\.\/finance\.js"/);
  assert.match(tables, /isValidParticipationStatus/);
  assert.match(tables, /paid_cents=\$3, participation_status=\$4/);
  assert.match(tables, /Status de participação inválido/);
  assert.match(tables, /summarizeTable/);
  assert.match(tables, /CASE WHEN participation_status = 'withdrawn' THEN 0 ELSE 1 END/);

  const publicRoute = await readFile(join(root, "src", "routes", "public.js"), "utf8");
  assert.match(publicRoute, /summarizeTable/);
  assert.match(publicRoute, /participation_status/);
  assert.match(publicRoute, /due_cents/);
  assert.match(publicRoute, /CASE WHEN participation_status = 'withdrawn' THEN 0 ELSE 1 END/);
});

test("painel e página pública exibem participação e resumo financeiro", async () => {
  const dashboard = await readFile(join(root, "public", "dashboard.js"), "utf8");
  assert.match(dashboard, /data-role="participation"/);
  assert.match(dashboard, /participation_status: withdrawn \? "active" : "withdrawn"/);
  assert.match(dashboard, /renderFinanceSummary/);
  assert.match(dashboard, /Marcar como desistente/);
  assert.match(dashboard, /is-withdrawn/);
  assert.match(dashboard, /function sortParticipantRows/);
  assert.match(dashboard, /sortParticipantRows\(\)/);

  const dashboardHtml = await readFile(join(root, "public", "dashboard.html"), "utf8");
  assert.match(dashboardHtml, /id="finance-summary"/);
  assert.match(dashboardHtml, /id="finance-per-person"/);
  assert.match(dashboardHtml, /Participação/);

  const poster = await readFile(join(root, "public", "poster.js"), "utf8");
  assert.match(poster, /participation-badge/);
  assert.match(poster, /Desistente/);
  assert.match(poster, /p\.due_cents/);
  assert.match(poster, /summary\.has_active_pending/);

  const posterHtml = await readFile(join(root, "public", "poster.html"), "utf8");
  assert.match(posterHtml, /payment-legend/);
  assert.match(posterHtml, /id="active-count"/);
  assert.match(posterHtml, /id="withdrawn-count"/);

  const css = await readFile(join(root, "public", "poster.css"), "utf8");
  assert.match(css, /\.participation-badge\.active/);
  assert.match(css, /\.participation-badge\.withdrawn/);
  assert.match(css, /\.per-person strong\s*\{[^}]*white-space:\s*nowrap/);
  assert.match(css, /\.per-person strong\s*\{[^}]*flex-shrink:\s*0/);

  const platform = await readFile(join(root, "public", "platform.css"), "utf8");
  assert.match(platform, /\.participation-toggle/);
  assert.match(platform, /\.finance-summary/);
});

/* ---------------------------------------------------------------------------
 * Integração opcional com um Postgres de teste.
 * Rode com TEST_DATABASE_URL=postgres://.../contribua_test npm test.
 * Sem a variável, os testes acima continuam cobrindo toda a regra financeira.
 * ------------------------------------------------------------------------- */

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
let sharedPool = null;
let testServer = null;

after(async () => {
  if (testServer) await testServer.close();
  if (sharedPool) await sharedPool.end();
});

test("rotas reais: desistência, reativação, pagamento e página pública", { skip: !testDatabaseUrl }, async () => {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.JWT_SECRET = "participation-test-secret";
  process.env.NODE_ENV = "test";

  const express = (await import("express")).default;
  const { pool } = await import("../src/db.js");
  const tablesRouter = (await import("../src/routes/tables.js")).default;
  const publicRouter = (await import("../src/routes/public.js")).default;
  const { signToken } = await import("../src/auth.js");
  const { startServer, jsonRequest } = await import("./helpers.js");

  sharedPool = pool;
  const schema = await readFile(join(root, "src", "schema.sql"), "utf8");
  await pool.query(schema);

  const ownerId = randomUUID();
  await pool.query(
    "INSERT INTO users (id, name, email, password_hash) VALUES ($1, $2, $3, $4)",
    [ownerId, "Dono do teste", `dono-${ownerId}@example.com`, "hash"]
  );

  const app = express();
  app.use(express.json());
  app.use("/api/tables", tablesRouter);
  app.use("/api/public", publicRouter);
  testServer = await startServer(app);

  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${signToken(ownerId)}`
  };

  try {
    const created = await jsonRequest(`${testServer.base}/api/tables`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        title: "Espaço Mirante — Natal 2026",
        installment_cents: 5000,
        total_goal_cents: 85000,
        allow_public_edit: true,
        participants: Array.from({ length: 17 }, (_, index) => `Pessoa ${index + 1}`)
      })
    });
    assert.equal(created.status, 201);
    const table = created.data.table;
    assert.equal(table.summary.total, 17);
    assert.equal(table.summary.active, 17);
    assert.equal(table.participants.every((p) => p.participation_status === "active"), true);

    // Quatro primeiros pagos, como no cenário real.
    for (const participant of table.participants.slice(0, 4)) {
      const paid = await jsonRequest(`${testServer.base}/api/tables/${table.id}/participants/${participant.id}`, {
        method: "PUT",
        headers,
        body: JSON.stringify({ paid: true })
      });
      assert.equal(paid.status, 200);
      assert.equal(paid.data.participant.participation_status, "active");
      assert.equal(paid.data.participant.paid, true);
    }

    const fresh = await jsonRequest(`${testServer.base}/api/tables/${table.id}`, { headers });
    assert.equal(fresh.status, 200);
    const participants = fresh.data.table.participants;
    const paidWithdrawn = participants.find((p) => p.paid);
    const pendingWithdrawn = participants.find((p) => !p.paid);

    const withdrawPaid = await jsonRequest(`${testServer.base}/api/tables/${table.id}/participants/${paidWithdrawn.id}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ participation_status: "withdrawn" })
    });
    assert.equal(withdrawPaid.status, 200);
    assert.equal(withdrawPaid.data.participant.paid, true);
    assert.equal(withdrawPaid.data.summary.withdrawn_paid, 1);
    assert.equal(withdrawPaid.data.summary.received_cents, 20000);

    const withdrawPending = await jsonRequest(`${testServer.base}/api/tables/${table.id}/participants/${pendingWithdrawn.id}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ participation_status: "withdrawn" })
    });
    assert.equal(withdrawPending.status, 200);
    assert.equal(withdrawPending.data.participant.paid, false);
    const summary = withdrawPending.data.summary;
    assert.equal(summary.total, 17);
    assert.equal(summary.active, 15);
    assert.equal(summary.withdrawn, 2);
    assert.equal(summary.active_pending, 12);
    assert.equal(summary.received_cents, 20000);
    assert.equal(summary.pending_cents, 65000);
    assert.equal(summary.per_participant_cents, 5417);
    assert.equal(summary.distribution.reduce((sum, item) => sum + item.amount_cents, 0), 65004);
    assert.equal(summary.distribution.filter((item) => item.amount_cents === 5417).length, 12);
    assert.equal(summary.distribution.filter((item) => item.amount_cents === 5416).length, 0);

    const publicPage = await jsonRequest(`${testServer.base}/api/public/${table.slug}`);
    assert.equal(publicPage.status, 200);
    assert.equal(publicPage.data.table.participants.length, 17);
    assert.equal(publicPage.data.table.participants.filter((p) => p.participation_status === "withdrawn").length, 2);
    assert.equal(publicPage.data.table.participants[0].participation_status, "withdrawn");
    assert.equal(publicPage.data.table.participants[1].participation_status, "withdrawn");
    assert.equal(publicPage.data.table.summary.active, 15);
    assert.equal(publicPage.data.table.summary.withdrawn, 2);

    // Marca como pago um participante cuja cota já foi recalculada. O valor
    // recebido sobe pela cota recalculada (54,17), não pela parcela original.
    const recalculated = publicPage.data.table.participants.find(
      (p) => p.participation_status === "active" && !p.paid && p.due_cents === 5417
    );
    assert.ok(recalculated);
    const markRecalculatedPaid = await jsonRequest(
      `${testServer.base}/api/tables/${table.id}/participants/${recalculated.id}`,
      { method: "PUT", headers, body: JSON.stringify({ paid: true }) }
    );
    assert.equal(markRecalculatedPaid.status, 200);
    assert.equal(markRecalculatedPaid.data.participant.paid, true);
    assert.equal(markRecalculatedPaid.data.participant.paid_cents, 5417);
    assert.equal(markRecalculatedPaid.data.summary.received_cents, 25417);
    assert.equal(markRecalculatedPaid.data.summary.pending_cents, 59583);
    assert.equal(markRecalculatedPaid.data.summary.active_pending, 11);

    const reactivate = await jsonRequest(`${testServer.base}/api/tables/${table.id}/participants/${pendingWithdrawn.id}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ participation_status: "active" })
    });
    assert.equal(reactivate.status, 200);
    assert.equal(reactivate.data.participant.participation_status, "active");
    assert.equal(reactivate.data.participant.paid, false);
    assert.equal(reactivate.data.summary.active_pending, 12);
    assert.equal(reactivate.data.summary.received_cents, 25417);
    assert.equal(reactivate.data.summary.pending_cents, 59583);

    // O mesmo congelamento vale para o link público.
    const publicBeforeToggle = await jsonRequest(`${testServer.base}/api/public/${table.slug}`);
    const publicTarget = publicBeforeToggle.data.table.participants.find(
      (p) => p.participation_status === "active" && !p.paid
    );
    assert.ok(publicTarget);
    const toggle = await jsonRequest(`${testServer.base}/api/public/${table.slug}/toggle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ participantId: publicTarget.id })
    });
    assert.equal(toggle.status, 200);
    const toggledRow = toggle.data.table.participants.find((p) => p.id === publicTarget.id);
    assert.equal(toggledRow.paid, true);
    assert.equal(toggledRow.due_cents, publicTarget.due_cents);
    assert.equal(toggle.data.table.summary.received_cents, 25417 + publicTarget.due_cents);
    assert.equal(toggle.data.table.summary.pending_cents, 59583 - publicTarget.due_cents);

    const invalid = await jsonRequest(`${testServer.base}/api/tables/${table.id}/participants/${pendingWithdrawn.id}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ participation_status: "cancelado" })
    });
    assert.equal(invalid.status, 400);

    const other = await jsonRequest(`${testServer.base}/api/tables`, {
      method: "POST",
      headers,
      body: JSON.stringify({ title: "Outro evento", participants: ["Pessoa X"] })
    });
    const crossEvent = await jsonRequest(`${testServer.base}/api/tables/${other.data.table.id}/participants/${pendingWithdrawn.id}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ participation_status: "withdrawn" })
    });
    assert.equal(crossEvent.status, 404);
  } finally {
    await pool.query("DELETE FROM users WHERE id = $1", [ownerId]);
  }
});
