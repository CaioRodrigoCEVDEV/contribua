import test from "node:test";
import assert from "node:assert/strict";

import {
  calculateRecalculation,
  participantRemovalCents,
  summarizeTable
} from "../src/finance.js";

function participant(id, overrides = {}) {
  return {
    id,
    name: id,
    position: Number(id.replace(/\D/g, "")) || 0,
    participation_status: "active",
    paid: false,
    paid_cents: null,
    ...overrides
  };
}

test("remover pendente não recalcula os valores dos demais pendentes", () => {
  const table = { installment_cents: 5000, total_goal_cents: 30000 };
  const participants = [
    participant("p1", { paid: true, paid_cents: 5000 }),
    participant("p2", { paid: true, paid_cents: 5000 }),
    participant("p3"),
    participant("p4"),
    participant("p5"),
    participant("p6")
  ];
  const before = summarizeTable(table, participants);
  assert.equal(before.pending_cents, 20000);
  assert.equal(before.per_participant_cents, 5000);
  assert.equal(participantRemovalCents(participants[2], before), 5000);

  const newGoal = before.goal_cents - participantRemovalCents(participants[2], before);
  const after = summarizeTable(
    { ...table, total_goal_cents: newGoal },
    participants.filter((item) => item.id !== "p3")
  );
  assert.equal(after.goal_cents, 25000);
  assert.equal(after.received_cents, 10000);
  assert.equal(after.pending_cents, 15000);
  assert.equal(after.per_participant_cents, 5000);
  assert.equal(after.active_pending, 3);
});

test("remover participante pago também preserva a cota dos pendentes", () => {
  const table = { installment_cents: 5000, total_goal_cents: 30000 };
  const participants = [
    participant("p1", { paid: true, paid_cents: 5000 }),
    participant("p2"),
    participant("p3"),
    participant("p4"),
    participant("p5")
  ];
  const before = summarizeTable(table, participants);
  assert.equal(before.per_participant_cents, 6250);
  const removal = participantRemovalCents(participants[0], before);
  assert.equal(removal, 5000);
  const after = summarizeTable(
    { ...table, total_goal_cents: before.goal_cents - removal },
    participants.slice(1)
  );
  assert.equal(after.pending_cents, before.pending_cents);
  assert.equal(after.per_participant_cents, before.per_participant_cents);
});

test("tabela sem meta explícita mantém a cota ao remover desistente sem pagamento", () => {
  const table = { installment_cents: 5000, total_goal_cents: 0 };
  const participants = [
    participant("p1", { paid: true, paid_cents: 5000 }),
    participant("p2"),
    participant("p3", { participation_status: "withdrawn" })
  ];
  const before = summarizeTable(table, participants);
  assert.equal(before.goal_cents, 15000);
  assert.equal(before.per_participant_cents, 10000);
  const removed = participants[2];
  assert.equal(participantRemovalCents(removed, before), 0);

  const newGoal = before.goal_cents - participantRemovalCents(removed, before);
  const after = summarizeTable(
    { ...table, total_goal_cents: newGoal },
    participants.filter((item) => item.id !== removed.id)
  );
  assert.equal(after.goal_cents, 15000);
  assert.equal(after.pending_cents, 10000);
  assert.equal(after.per_participant_cents, 10000);
});

test("recálculo: remover ativo reduz o novo total pela cota dele sem mudar as cotas restantes", () => {
  const table = { installment_cents: 5000, total_goal_cents: 15000 };
  const participants = [participant("p1"), participant("p2"), participant("p3")];
  const recalculation = {
    id: "r1",
    new_total_cents: 10000,
    estorno_cents: 0,
    original_total_cents: 15000,
    previous_total_cents: 15000
  };
  const before = summarizeTable(table, participants, { recalculation });
  const quotasBefore = new Map(before.distribution.map((item) => [item.id, item.quota_cents]));
  assert.deepEqual([...quotasBefore.values()], [3334, 3333, 3333]);

  const removed = participants[0];
  const removal = participantRemovalCents(removed, before);
  assert.equal(removal, 3334);
  const remaining = participants.slice(1);
  const plan = calculateRecalculation(remaining, {
    installmentCents: table.installment_cents,
    newTotalCents: recalculation.new_total_cents - removal,
    estornoCents: recalculation.estorno_cents,
    originalTotalCents: recalculation.original_total_cents,
    previousTotalCents: recalculation.previous_total_cents
  });
  assert.equal(plan.new_total_cents, 6666);
  for (const entry of plan.distribution) {
    assert.equal(entry.quota_cents, quotasBefore.get(entry.id));
  }
});

test("recálculo: desistente não representa cota e vale zero na remoção", () => {
  const table = { installment_cents: 5000, total_goal_cents: 10000 };
  const participants = [
    participant("p1"),
    participant("p2"),
    participant("p3", { participation_status: "withdrawn", paid: true, paid_cents: 5000 })
  ];
  const recalculation = {
    id: "r1",
    new_total_cents: 10000,
    estorno_cents: 0,
    original_total_cents: 10000,
    previous_total_cents: 10000
  };
  const summary = summarizeTable(table, participants, { recalculation });
  assert.equal(participantRemovalCents(participants[2], summary), 0);
});

test("clique no ícone X do botão de excluir sempre abre a confirmação", async () => {
  const { readFile } = await import("node:fs/promises");
  const dashboard = await readFile(new URL("../public/dashboard.js", import.meta.url), "utf8");
  const css = await readFile(new URL("../public/platform.css", import.meta.url), "utf8");
  assert.match(dashboard, /event\.target\.closest\('\[data-role="del"\]'\)/);
  assert.match(dashboard, /deleteButton\.dataset\.confirming === "true"/);
  assert.match(css, /\.participant-row \.del svg \{[^}]*pointer-events:\s*none/);
});
