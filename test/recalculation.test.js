import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";

import {
  distributeCents,
  calculateRecalculation,
  summarizeParticipants,
  summarizeTable,
  participantDueCents,
  withParticipantAmounts
} from "../src/finance.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

function practicalExampleParticipants() {
  const withdrawn = [
    { id: "w1", name: "Anne", position: 0, participation_status: "withdrawn", paid: true, paid_cents: 5000 },
    { id: "w2", name: "Edilson", position: 1, participation_status: "withdrawn", paid: true, paid_cents: 5000 },
    { id: "w3", name: "David", position: 2, participation_status: "withdrawn", paid: true, paid_cents: 5000 }
  ];
  const actives = Array.from({ length: 14 }, (_, index) => ({
    id: `a${index + 1}`,
    name: `Ativo ${String(index + 1).padStart(2, "0")}`,
    position: index + 3,
    participation_status: "active",
    paid: true,
    paid_cents: 5000
  }));
  // 54,17 + doze parcelas de 50,00 + 45,83 = 700,00 pagos pelos ativos.
  actives[0].paid_cents = 5417;
  actives[13].paid_cents = 4583;
  return [...withdrawn, ...actives];
}

const sum = (values) => values.reduce((total, value) => total + value, 0);

test("divide centavos de forma exata e determinística", () => {
  assert.deepEqual(distributeCents(100000, 14), [
    ...Array.from({ length: 12 }, () => 7143),
    7142,
    7142
  ]);
  assert.equal(sum(distributeCents(100000, 14)), 100000);
  assert.deepEqual(distributeCents(1, 3), [1, 0, 0]);
  assert.deepEqual(distributeCents(0, 3), [0, 0, 0]);
  assert.deepEqual(distributeCents(100, 0), []);
  assert.deepEqual(distributeCents(-50, 3), [0, 0, 0]);
  for (let total = 0; total <= 250; total += 1) {
    for (let people = 1; people <= 9; people += 1) {
      const shares = distributeCents(total, people);
      assert.equal(shares.length, people);
      assert.equal(sum(shares), total);
      assert.equal(shares.every((share) => Number.isInteger(share) && share >= 0), true);
      const max = Math.max(...shares);
      const min = Math.min(...shares);
      assert.equal(max - min <= 1, true);
    }
  }
});

test("exemplo prático: 14 ativos, 3 desistentes, R$ 1.000 e R$ 200 de estornos", () => {
  const participants = practicalExampleParticipants();
  const plan = calculateRecalculation(participants, {
    installmentCents: 5000,
    originalTotalCents: 170000,
    previousTotalCents: 85000,
    newTotalCents: 100000,
    estornoCents: 20000,
    notes: "Segunda parcela com desistências e estornos."
  });

  assert.equal(plan.active_count, 14);
  assert.equal(plan.withdrawn_count, 3);
  assert.equal(plan.withdrawn_paid_cents, 15000);
  assert.equal(plan.distribution.length, 14);
  assert.equal(plan.distribution.some((entry) => entry.id.startsWith("w")), false);
  assert.equal(plan.quota_base_cents, 7142);
  assert.equal(plan.quota_remainder_cents, 12);
  assert.equal(plan.per_participant_cents, 7143);
  assert.equal(plan.distribution_total_cents, 100000);
  assert.equal(sum(plan.distribution.map((entry) => entry.quota_cents)), 100000);
  assert.equal(plan.distribution.filter((entry) => entry.quota_cents === 7143).length, 12);
  assert.equal(plan.distribution.filter((entry) => entry.quota_cents === 7142).length, 2);

  // Estornos ficam registrados à parte e não são pagamento dos ativos.
  assert.equal(plan.paid_total_cents, 70000);
  assert.equal(plan.applied_paid_total_cents, 70000);
  assert.equal(plan.remaining_total_cents, 30000);
  assert.equal(plan.estorno_cents, 20000);
  assert.equal(plan.distribution_total_cents, 100000);
  assert.equal(plan.distribution.find((entry) => entry.id === "a1").due_cents, 1726);
  assert.equal(plan.distribution.find((entry) => entry.id === "a2").due_cents, 2143);
  assert.equal(plan.distribution.find((entry) => entry.id === "a13").due_cents, 2142);
  assert.equal(plan.distribution.find((entry) => entry.id === "a14").due_cents, 2559);

  const reordered = [...participants].reverse();
  const reorderedPlan = calculateRecalculation(reordered, {
    installmentCents: 5000,
    newTotalCents: 100000,
    estornoCents: 20000
  });
  assert.deepEqual(
    reorderedPlan.distribution.map((entry) => [entry.id, entry.quota_cents, entry.due_cents]),
    plan.distribution.map((entry) => [entry.id, entry.quota_cents, entry.due_cents])
  );
});

test("estornos não abatem nem viram pagamento; desistentes não recebem cobrança", () => {
  const participants = [
    { id: "w1", name: "Desistente", position: 0, participation_status: "withdrawn", paid: false },
    { id: "a1", name: "Ativo 1", position: 1, participation_status: "active", paid: false },
    { id: "a2", name: "Ativo 2", position: 2, participation_status: "active", paid: false },
    { id: "a3", name: "Ativo 3", position: 3, participation_status: "active", paid: false }
  ];
  const plan = calculateRecalculation(participants, {
    newTotalCents: 30000,
    estornoCents: 20000,
    installmentCents: 5000
  });
  assert.equal(plan.active_count, 3);
  assert.equal(plan.withdrawn_count, 1);
  assert.equal(plan.paid_total_cents, 0);
  assert.equal(plan.remaining_total_cents, 30000);
  assert.equal(plan.estorno_cents, 20000);
  assert.deepEqual(plan.distribution.map((entry) => entry.quota_cents), [10000, 10000, 10000]);
  assert.deepEqual(plan.distribution.map((entry) => entry.due_cents), [10000, 10000, 10000]);
  assert.equal(plan.distribution.some((entry) => entry.id === "w1"), false);
});

test("quem pagou mais do que a nova cota fica com saldo zero e gera excedente", () => {
  const participants = [
    { id: "a1", name: "Adiantado", position: 0, participation_status: "active", paid: true, paid_cents: 8000 },
    { id: "a2", name: "Pendente", position: 1, participation_status: "active", paid: false, paid_cents: null }
  ];
  const plan = calculateRecalculation(participants, {
    newTotalCents: 10000,
    estornoCents: 0,
    installmentCents: 5000
  });
  assert.deepEqual(plan.distribution.map((entry) => entry.quota_cents), [5000, 5000]);
  assert.deepEqual(plan.distribution.map((entry) => entry.due_cents), [0, 5000]);
  assert.equal(plan.paid_total_cents, 8000);
  assert.equal(plan.applied_paid_total_cents, 5000);
  assert.equal(plan.remaining_total_cents, 5000);
  assert.equal(plan.surplus_cents, 3000);

  const summary = summarizeTable(
    { installment_cents: 5000, total_goal_cents: 10000 },
    participants,
    { recalculation: { id: "r1", new_total_cents: 10000, estorno_cents: 0 } }
  );
  assert.equal(summary.paid, 1);
  assert.equal(summary.active_pending, 1);
  assert.equal(summary.received_cents, 5000);
  assert.equal(summary.pending_cents, 5000);
  assert.equal(summary.surplus_cents, 3000);
  assert.equal(participantDueCents(participants[0], summary), 0);
  assert.equal(participantDueCents(participants[1], summary), 5000);
});

test("resumo e lista de participantes usam a cota recalculada sem apagar o pago histórico", () => {
  const participants = practicalExampleParticipants();
  const recalc = {
    id: "recalc-1",
    created_at: "2026-12-19T12:00:00.000Z",
    original_total_cents: 170000,
    previous_total_cents: 85000,
    new_total_cents: 100000,
    estorno_cents: 20000,
    notes: "Ajuste do segundo lote"
  };
  const summary = summarizeTable(
    { installment_cents: 5000, total_goal_cents: 170000 },
    participants,
    { recalculation: recalc }
  );

  assert.equal(summary.is_recalculated, true);
  assert.equal(summary.recalculation_id, "recalc-1");
  assert.equal(summary.total, 17);
  assert.equal(summary.active, 14);
  assert.equal(summary.withdrawn, 3);
  assert.equal(summary.withdrawn_paid, 3);
  assert.equal(summary.paid_all, 17);
  assert.equal(summary.active_paid, 0);
  assert.equal(summary.active_pending, 14);
  assert.equal(summary.pending, 14);
  assert.equal(summary.goal_cents, 100000);
  assert.equal(summary.new_total_cents, 100000);
  assert.equal(summary.total_goal_cents, 100000);
  assert.equal(summary.original_goal_cents, 170000);
  assert.equal(summary.estorno_cents, 20000);
  assert.equal(summary.received_cents, 70000);
  assert.equal(summary.applied_paid_total_cents, 70000);
  assert.equal(summary.paid_total_cents, 70000);
  assert.equal(summary.pending_cents, 30000);
  assert.equal(summary.remaining_total_cents, 30000);
  assert.equal(summary.per_participant_cents, 7143);
  assert.equal(summary.share_base_cents, 7142);
  assert.equal(summary.share_remainder_cents, 12);
  assert.equal(summary.distribution_total_cents, 100000);
  assert.equal(summary.rounding_cents, 0);
  assert.equal(summary.has_active_pending, true);
  assert.equal(summary.is_complete, false);
  assert.equal(summary.recalculation.id, "recalc-1");
  assert.equal(summary.recalculation.estorno_cents, 20000);
  assert.equal(summary.recalculation.notes, "Ajuste do segundo lote");

  // Mesmo marcado como pago, o ativo que pagou menos que a nova cota ainda deve a diferença.
  const dueByParticipant = Object.fromEntries(
    summary.distribution.map((entry) => [entry.id, entry.amount_cents])
  );
  assert.equal(dueByParticipant.a1, 1726);
  assert.equal(dueByParticipant.a2, 2143);
  assert.equal(dueByParticipant.a13, 2142);
  assert.equal(dueByParticipant.a14, 2559);
  assert.equal(sum(Object.values(dueByParticipant)), 30000);

  const rows = withParticipantAmounts(participants, summary);
  const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
  assert.equal(byId.a1.paid_cents, 5417);
  assert.equal(byId.a1.due_cents, 1726);
  assert.equal(byId.a2.due_cents, 2143);
  assert.equal(byId.a14.due_cents, 2559);
  assert.equal(byId.w1.participation_status, "withdrawn");
  assert.equal(byId.w1.paid_cents, 5000);
  // Desistente pago preserva o valor histórico; não recebe nova cobrança.
  assert.equal(byId.w1.due_cents, 5000);
  // O histórico original não foi alterado pelo cálculo.
  assert.equal(participants.every((participant) => participant.paid === true), true);
  assert.equal(participants[0].participation_status, "withdrawn");
});

test("coluna de referência preserva o valor pago e a nova coluna mostra o saldo", () => {
  const participants = [
    { id: "p1", name: "Pago", position: 0, participation_status: "active", paid: true, paid_cents: 5000 },
    { id: "p2", name: "Pendente", position: 1, participation_status: "active", paid: false, paid_cents: null },
    { id: "p3", name: "Desistente pago", position: 2, participation_status: "withdrawn", paid: true, paid_cents: 5000 },
    { id: "p4", name: "Desistente pendente", position: 3, participation_status: "withdrawn", paid: false, paid_cents: null }
  ];
  const table = { installment_cents: 5000, total_goal_cents: 20000 };
  const recalculation = {
    id: "recalc-ref",
    original_total_cents: 20000,
    previous_total_cents: 20000,
    new_total_cents: 12000,
    estorno_cents: 3000,
    notes: "Referência"
  };
  const summary = summarizeTable(table, participants, { recalculation });
  const referenceSummary = summarizeTable(table, participants);
  const rows = withParticipantAmounts(participants, summary, { referenceSummary });
  const byId = Object.fromEntries(rows.map((row) => [row.id, row]));

  // A coluna original continua exibindo o valor de referência anterior ao recálculo.
  assert.equal(byId.p1.reference_cents, 5000);
  assert.equal(byId.p2.reference_cents, 10000);
  assert.equal(byId.p3.reference_cents, 5000);
  assert.equal(byId.p4.reference_cents, 0);
  // O valor efetivamente pago fica exposto separadamente.
  assert.equal(byId.p1.paid_amount_cents, 5000);
  assert.equal(byId.p2.paid_amount_cents, 0);
  assert.equal(byId.p3.paid_amount_cents, 5000);
  assert.equal(byId.p4.paid_amount_cents, 0);
  // A nova coluna mostra apenas o que ainda falta pagar após o recálculo.
  assert.equal(byId.p1.due_cents, 1000);
  assert.equal(byId.p1.remaining_cents, 1000);
  assert.equal(byId.p2.due_cents, 6000);
  assert.equal(byId.p2.remaining_cents, 6000);
  // Desistente não recebe cobrança nova, embora o histórico pago seja preservado.
  assert.equal(byId.p3.due_cents, 5000);
  assert.equal(byId.p3.remaining_cents, 0);
  assert.equal(byId.p4.remaining_cents, 0);
  // Sem recálculo, o saldo pendente continua igual à regra original.
  const legacyRows = withParticipantAmounts(participants, referenceSummary);
  const legacyById = Object.fromEntries(legacyRows.map((row) => [row.id, row]));
  assert.equal(legacyById.p1.reference_cents, 5000);
  assert.equal(legacyById.p1.remaining_cents, 0);
  assert.equal(legacyById.p2.reference_cents, 10000);
  assert.equal(legacyById.p2.remaining_cents, 10000);
  assert.equal(legacyById.p3.remaining_cents, 0);
});

test("recálculos sucessivos preservam pagamentos e não duplicam estornos", () => {
  const participants = practicalExampleParticipants();
  const first = calculateRecalculation(participants, {
    installmentCents: 5000,
    originalTotalCents: 170000,
    previousTotalCents: 85000,
    newTotalCents: 100000,
    estornoCents: 20000,
    notes: "Primeiro recálculo"
  });
  const second = calculateRecalculation(participants, {
    installmentCents: 5000,
    originalTotalCents: 170000,
    previousTotalCents: first.new_total_cents,
    newTotalCents: 120000,
    estornoCents: 10000,
    notes: "Segundo recálculo"
  });

  assert.equal(second.previous_total_cents, 100000);
  assert.equal(second.estorno_cents, 10000);
  assert.equal(second.paid_total_cents, 70000);
  assert.equal(second.remaining_total_cents, 50000);
  assert.equal(second.distribution_total_cents, 120000);
  assert.equal(sum(second.distribution.map((entry) => entry.quota_cents)), 120000);
  assert.equal(second.quota_base_cents, 8571);
  assert.equal(second.quota_remainder_cents, 6);
  // O primeiro plano continua intacto (o histórico não é recalculado).
  assert.equal(first.estorno_cents, 20000);
  assert.equal(first.remaining_total_cents, 30000);
  assert.equal(first.distribution_total_cents, 100000);
  assert.equal(first.distribution.find((entry) => entry.id === "a1").due_cents, 1726);

  // Um novo plano sem novos estornos não carrega os R$ 200 anteriores.
  const third = calculateRecalculation(participants, {
    installmentCents: 5000,
    originalTotalCents: 170000,
    previousTotalCents: second.new_total_cents,
    newTotalCents: 90000,
    estornoCents: 0
  });
  assert.equal(third.estorno_cents, 0);
  assert.equal(third.paid_total_cents, 70000);
  assert.equal(third.remaining_total_cents, 20000);
});

test("sem participantes ativos não há divisão por zero", () => {
  const participants = [
    { id: "w1", name: "Único", position: 0, participation_status: "withdrawn", paid: true, paid_cents: 5000 }
  ];
  const plan = calculateRecalculation(participants, { newTotalCents: 50000, estornoCents: 5000 });
  assert.equal(plan.active_count, 0);
  assert.equal(plan.withdrawn_count, 1);
  assert.equal(plan.per_participant_cents, 0);
  assert.equal(plan.quota_base_cents, 0);
  assert.equal(plan.quota_remainder_cents, 0);
  assert.deepEqual(plan.distribution, []);
  assert.equal(plan.distribution_total_cents, 0);
  assert.equal(plan.remaining_total_cents, 0);
  assert.equal(Number.isFinite(plan.paid_total_cents), true);
});

test("sem recálculo, as regras financeiras originais continuam iguais", () => {
  const participants = Array.from({ length: 17 }, (_, index) => ({
    id: `p${index}`,
    name: `Pessoa ${index + 1}`,
    position: index,
    participation_status: index === 13 ? "withdrawn" : "active",
    paid: index < 4,
    paid_cents: index < 4 ? 5000 : null
  }));

  const summary = summarizeParticipants(participants, { installmentCents: 5000, totalGoalCents: 85000 });
  assert.equal(summary.is_recalculated, undefined);
  assert.equal(summary.active, 16);
  assert.equal(summary.withdrawn, 1);
  assert.equal(summary.received_cents, 20000);
  assert.equal(summary.pending_cents, 65000);
  assert.equal(summary.per_participant_cents, 5417);
  assert.equal(summary.rounding_cents, 4);
  assert.equal(summary.distribution_total_cents, 65004);
});

test("restante pago entra como valor complementar sem alterar o pagamento original", () => {
  const participants = [
    { id: "a1", name: "Original cobre", position: 0, participation_status: "active", paid: true, paid_cents: 5000 },
    { id: "a2", name: "Complemento parcial", position: 1, participation_status: "active", paid: false, paid_cents: null, extra_paid_cents: 1000 },
    { id: "a3", name: "Complemento total", position: 2, participation_status: "active", paid: false, paid_cents: null, extra_paid_cents: 6000 },
    { id: "a4", name: "Original + complemento", position: 3, participation_status: "active", paid: true, paid_cents: 4000, extra_paid_cents: 1000 },
    { id: "w1", name: "Desistente", position: 4, participation_status: "withdrawn", paid: false, paid_cents: null, extra_paid_cents: 2000 }
  ];
  const snapshot = structuredClone(participants);
  const table = { installment_cents: 5000, total_goal_cents: 24000 };
  const recalculation = {
    id: "recalc-restante",
    original_total_cents: 24000,
    previous_total_cents: 24000,
    new_total_cents: 12000,
    estorno_cents: 0,
    notes: "Com restante pago"
  };

  const plan = calculateRecalculation(participants, {
    installmentCents: 5000,
    newTotalCents: 12000,
    estornoCents: 0,
    originalTotalCents: 24000
  });
  // 12.000 entre 4 ativos: 3.000 para cada um.
  assert.deepEqual(plan.distribution.map((entry) => entry.quota_cents), [3000, 3000, 3000, 3000]);
  const planById = Object.fromEntries(plan.distribution.map((entry) => [entry.id, entry]));
  assert.equal(planById.a1.original_paid_cents, 5000);
  assert.equal(planById.a1.extra_paid_cents, 0);
  assert.equal(planById.a1.paid_cents, 5000);
  assert.equal(planById.a1.applied_paid_cents, 3000);
  assert.equal(planById.a1.due_cents, 0);
  assert.equal(planById.a2.original_paid_cents, 0);
  assert.equal(planById.a2.extra_paid_cents, 1000);
  assert.equal(planById.a2.paid_cents, 1000);
  assert.equal(planById.a2.applied_paid_cents, 1000);
  assert.equal(planById.a2.due_cents, 2000);
  assert.equal(planById.a3.paid_cents, 6000);
  assert.equal(planById.a3.applied_paid_cents, 3000);
  assert.equal(planById.a3.due_cents, 0);
  assert.equal(planById.a4.paid_cents, 5000);
  assert.equal(planById.a4.due_cents, 0);
  assert.equal(planById.w1, undefined);
  assert.equal(plan.paid_total_cents, 17000);
  assert.equal(plan.applied_paid_total_cents, 10000);
  assert.equal(plan.remaining_total_cents, 2000);
  assert.equal(plan.pending_total_cents, 2000);
  assert.equal(plan.surplus_cents, 7000);
  assert.equal(plan.distribution_total_cents, 12000);
  // O cálculo não altera os pagamentos originais nem os objetos recebidos.
  assert.deepEqual(participants, snapshot);

  const summary = summarizeTable(table, participants, { recalculation });
  assert.equal(summary.is_recalculated, true);
  assert.equal(summary.recalculation_id, "recalc-restante");
  assert.equal(summary.active, 4);
  assert.equal(summary.withdrawn, 1);
  assert.equal(summary.paid_all, 5);
  assert.equal(summary.active_paid, 3);
  assert.equal(summary.active_pending, 1);
  assert.equal(summary.withdrawn_paid, 1);
  assert.equal(summary.received_cents, 10000);
  assert.equal(summary.applied_paid_total_cents, 10000);
  assert.equal(summary.paid_total_cents, 17000);
  assert.equal(summary.pending_cents, 2000);
  assert.equal(summary.remaining_total_cents, 2000);
  assert.equal(summary.surplus_cents, 7000);
  assert.equal(summary.goal_cents, 12000);
  const summaryEntry = summary.distribution.find((entry) => entry.id === "a2");
  assert.equal(summaryEntry.original_paid_cents, 0);
  assert.equal(summaryEntry.extra_paid_cents, 1000);
  assert.equal(summaryEntry.paid_cents, 1000);
  assert.equal(summaryEntry.applied_paid_cents, 1000);
  assert.equal(summaryEntry.due_cents, 2000);
  assert.equal(summaryEntry.amount_cents, 2000);

  const rows = withParticipantAmounts(participants, summary);
  const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
  assert.equal(byId.a1.is_recalculated, true);
  assert.equal(byId.a1.paid, true);
  assert.equal(byId.a1.paid_cents, 5000);
  assert.equal(byId.a1.paid_amount_cents, 5000);
  assert.equal(byId.a1.extra_paid_cents, 0);
  assert.equal(byId.a1.total_paid_cents, 5000);
  assert.equal(byId.a1.remaining_cents, 0);
  assert.equal(byId.a1.remaining_paid, false);
  assert.equal(byId.a1.can_mark_remaining, false);
  assert.equal(byId.a1.can_unmark_remaining, false);
  assert.equal(byId.a2.paid, false);
  assert.equal(byId.a2.paid_amount_cents, 0);
  assert.equal(byId.a2.extra_paid_cents, 1000);
  assert.equal(byId.a2.total_paid_cents, 1000);
  assert.equal(byId.a2.remaining_cents, 2000);
  assert.equal(byId.a2.remaining_paid, false);
  assert.equal(byId.a2.can_mark_remaining, true);
  assert.equal(byId.a2.can_unmark_remaining, false);
  assert.equal(byId.a3.paid, false);
  assert.equal(byId.a3.paid_cents, null);
  assert.equal(byId.a3.extra_paid_cents, 6000);
  assert.equal(byId.a3.total_paid_cents, 6000);
  assert.equal(byId.a3.remaining_cents, 0);
  assert.equal(byId.a3.remaining_paid, true);
  assert.equal(byId.a3.can_mark_remaining, false);
  assert.equal(byId.a3.can_unmark_remaining, true);
  assert.equal(byId.a4.paid, true);
  assert.equal(byId.a4.paid_cents, 4000);
  assert.equal(byId.a4.paid_amount_cents, 4000);
  assert.equal(byId.a4.extra_paid_cents, 1000);
  assert.equal(byId.a4.total_paid_cents, 5000);
  assert.equal(byId.a4.remaining_cents, 0);
  assert.equal(byId.a4.remaining_paid, true);
  assert.equal(byId.a4.can_mark_remaining, false);
  assert.equal(byId.a4.can_unmark_remaining, false);
  assert.equal(byId.w1.extra_paid_cents, 2000);
  assert.equal(byId.w1.total_paid_cents, 2000);
  assert.equal(byId.w1.remaining_cents, 0);
  assert.equal(byId.w1.remaining_paid, false);
  assert.equal(byId.w1.can_mark_remaining, false);
  assert.equal(byId.w1.can_unmark_remaining, false);
  assert.deepEqual(participants, snapshot);
});

test("sem recálculo o controle de restante não aparece nem altera as regras do legado", () => {
  const participants = [
    { id: "p1", name: "Pago", position: 0, participation_status: "active", paid: true, paid_cents: 5000 },
    { id: "p2", name: "Pendente com extra", position: 1, participation_status: "active", paid: false, paid_cents: null, extra_paid_cents: 1000 },
    { id: "p3", name: "Desistente", position: 2, participation_status: "withdrawn", paid: false, paid_cents: null, extra_paid_cents: 1000 }
  ];
  const summary = summarizeTable(
    { installment_cents: 5000, total_goal_cents: 15000 },
    participants
  );
  const rows = withParticipantAmounts(participants, summary);
  const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
  assert.equal(summary.is_recalculated, undefined);
  assert.equal(byId.p1.is_recalculated, false);
  assert.equal(byId.p1.remaining_cents, 0);
  assert.equal(byId.p1.can_mark_remaining, false);
  assert.equal(byId.p2.is_recalculated, false);
  assert.equal(byId.p2.paid_amount_cents, 0);
  assert.equal(byId.p2.extra_paid_cents, 1000);
  assert.equal(byId.p2.total_paid_cents, 1000);
  assert.equal(byId.p2.remaining_cents, 10000);
  assert.equal(byId.p2.remaining_paid, false);
  assert.equal(byId.p2.can_mark_remaining, false);
  assert.equal(byId.p2.can_unmark_remaining, false);
  assert.equal(byId.p3.remaining_cents, 0);
  assert.equal(byId.p3.can_mark_remaining, false);
  assert.equal(byId.p3.can_unmark_remaining, false);
});

test("backend do restante pago separa o registro e usa rotas transacionais validadas", async () => {
  const schema = await readFile(join(root, "src", "schema.sql"), "utf8");
  assert.match(schema, /CREATE TABLE IF NOT EXISTS participant_remainder_payments/);
  assert.match(schema, /participant_id\s+uuid NOT NULL REFERENCES participants\(id\) ON DELETE CASCADE/);
  assert.match(schema, /table_id\s+uuid NOT NULL REFERENCES payment_tables\(id\) ON DELETE CASCADE/);
  assert.match(schema, /recalculation_id\s+uuid NOT NULL REFERENCES table_recalculations\(id\) ON DELETE CASCADE/);
  assert.match(schema, /amount_cents\s+integer NOT NULL DEFAULT 0 CHECK \(amount_cents >= 0\)/);
  assert.match(schema, /reverted_at\s+timestamptz/);
  assert.match(schema, /UNIQUE \(participant_id, recalculation_id\)/);
  assert.match(schema, /participant_remainder_payments_active_idx[\s\S]*?WHERE reverted_at IS NULL/);

  const helper = await readFile(join(root, "src", "remainder.js"), "utf8");
  assert.match(helper, /export async function setRemainderPayment\(runner, \{ table, participant, summary, paid \}\)/);
  assert.match(helper, /typeof paid !== "boolean"/);
  assert.match(helper, /!summary\?\.is_recalculated \|\| !summary\.recalculation_id/);
  assert.match(helper, /!isActiveParticipant\(participant\)/);
  assert.match(helper, /INSERT INTO participant_remainder_payments/);
  assert.match(helper, /ON CONFLICT \(participant_id, recalculation_id\)/);
  assert.match(helper, /reverted_at = NULL/);
  assert.match(helper, /UPDATE participant_remainder_payments/);
  assert.match(helper, /SET reverted_at = now\(\), updated_at = now\(\)/);
  assert.match(helper, /WHERE participant_id = \$1 AND table_id = \$2 AND reverted_at IS NULL/);
  assert.match(helper, /Não há saldo restante para marcar como pago/);
  assert.match(helper, /Não há pagamento do restante para desmarcar/);
  // O pagamento original em participants nunca é reescrito pelo controle novo.
  assert.doesNotMatch(helper, /UPDATE\s+participants/i);
  assert.doesNotMatch(helper, /INSERT INTO\s+participants/i);
  assert.doesNotMatch(helper, /DELETE\s+FROM/i);

  const tablesRoute = await readFile(join(root, "src", "routes", "tables.js"), "utf8");
  assert.match(tablesRoute, /router\.post\("\/:id\/participants\/:pid\/remaining", requireOwner/);
  assert.match(tablesRoute, /SELECT \* FROM payment_tables WHERE id = \$1 AND user_id = \$2 FOR UPDATE/);
  assert.match(tablesRoute, /setRemainderPayment\(client, \{[\s\S]*?paid: req\.body\.paid/);
  assert.match(tablesRoute, /FROM participant_remainder_payments remainder/);
  assert.ok(
    tablesRoute.indexOf('router.post("/:id/participants/:pid/remaining"') >
      tablesRoute.indexOf('router.post("/:id/images"'),
    "rota do restante deve ficar fora do bloco estático do recálculo"
  );
  const remainderRoute = tablesRoute.slice(tablesRoute.indexOf('router.post("/:id/participants/:pid/remaining"'));
  assert.match(remainderRoute, /BEGIN/);
  assert.match(remainderRoute, /ROLLBACK/);
  assert.match(remainderRoute, /COMMIT/);

  const publicRoute = await readFile(join(root, "src", "routes", "public.js"), "utf8");
  assert.match(publicRoute, /router\.post\("\/:slug\/remaining"/);
  assert.match(publicRoute, /!table\.allow_public_edit/);
  assert.match(publicRoute, /setRemainderPayment\(client, \{[\s\S]*?paid: req\.body\.paid/);
  for (const field of [
    "extra_paid_cents", "total_paid_cents", "quota_cents", "is_recalculated",
    "remaining_paid", "can_mark_remaining", "can_unmark_remaining"
  ]) {
    assert.match(publicRoute, new RegExp(`${field}: p\\.${field}`), field);
  }
});

test("interface pública e painel oferecem o toggle de restante pago com re-render", async () => {
  const html = await readFile(join(root, "public", "poster.html"), "utf8");
  assert.match(html, /id="remaining-th"/);

  const poster = await readFile(join(root, "public", "poster.js"), "utf8");
  assert.match(poster, /const canToggleRemaining = Boolean\(/);
  assert.match(poster, /recalculated && !withdrawn &&/);
  assert.match(poster, /const remainingInteractive = canToggleRemaining && Boolean\(table\.allow_public_edit\)/);
  assert.match(poster, /\$\{remainingInteractive \? "" : "disabled"\}/);
  assert.match(poster, /const remainingSettled = Boolean\(/);
  assert.match(poster, /p\.can_unmark_remaining \|\| p\.can_mark_remaining/);
  assert.match(poster, /class="remaining-toggle \$\{remainingSettled \? "paid" : "pending"\}/);
  assert.match(poster, /aria-pressed="\$\{remainingSettled\}"/);
  assert.match(poster, /const remainingLabel = remainingSettled \? "Pago" : "Não pago"/);
  assert.match(poster, /class="remaining-toggle remaining-tag \$\{remainingSettled \? "paid" : "pending"\}"/);
  assert.match(poster, /aria-label="\$\{remainingSettled \? "Desmarcar pagamento do restante" : "Marcar pagamento do restante"\}"/);
  assert.match(poster, /querySelector\("button\.remaining-toggle"\)/);
  assert.match(poster, /toggleRemaining\(p\.id, !remainingPaid\)/);
  assert.match(poster, /async function toggleRemaining\(participantId, paid\)/);
  assert.match(poster, /\/api\/public\/\$\{slug\}\/remaining/);
  assert.match(poster, /body: \{ participantId, paid \}/);
  assert.match(poster, /getElementById\("subtotal-paid-th"\)/);
  assert.match(poster, /total_paid_cents/);
  assert.match(poster, /participant-subtotal/);
  assert.match(poster, /Subtotal pago/);
  assert.match(poster, /const remainingPaid = Boolean\(p\.remaining_paid\)/);
  assert.match(poster, /const extraPaidValue = Math\.max\(0, Number\(p\.extra_paid_cents\) \|\| 0\)/);
  assert.match(poster, /const shownRemainingValue = remainingPaid/);
  assert.match(poster, /class="amount-cell"/);
  assert.match(poster, /class="amount-value">\$\{amount\}/);
  assert.ok(
    poster.indexOf('class="amount-cell"') < poster.indexOf('class="status-toggle'),
    "status de pago deve ficar dentro da coluna do valor"
  );
  assert.ok(
    poster.indexOf('class="status-toggle') < poster.indexOf('class="participant-status"'),
    "o status-toggle não deve mais aparecer na coluna Status"
  );
  assert.ok(
    /class="participant-status"[\s\S]{0,220}participation-badge/.test(poster),
    "coluna Status deve manter apenas a tag de participação"
  );

  const posterCss = await readFile(join(root, "public", "poster.css"), "utf8");
  assert.match(posterCss, /\.remaining-cell\s*\{[^}]*min-width:\s*0[^}]*max-width:\s*100%/);
  assert.match(posterCss, /\.remaining-toggle\s*\{[^}]*max-width:\s*100%[^}]*min-height:\s*30px/);
  assert.match(posterCss, /\.remaining-toggle\s*\{[^}]*white-space:\s*normal/);
  assert.match(posterCss, /\.remaining-toggle\.pending\s*\{/);
  assert.match(posterCss, /\.remaining-toggle\.paid\s*\{/);
  assert.match(posterCss, /\.remaining-toggle:disabled,\s*\.remaining-tag\s*\{[^}]*cursor:\s*default/);
  assert.match(posterCss, /\.remaining-toggle\.pending::before\s*\{[^}]*border-radius:\s*50%/);
  assert.match(posterCss, /\.remaining-toggle\.paid::before\s*\{[^}]*content:\s*"✓"[^}]*border-radius:\s*50%/);
  assert.match(posterCss, /\.amount-cell\s*\{[^}]*flex-direction:\s*column[^}]*align-items:\s*center/);
  assert.match(posterCss, /\.amount-value\s*\{[^}]*white-space:\s*nowrap/);
  const posterMobile = posterCss.slice(posterCss.indexOf("@media (max-width: 820px)"));
  assert.match(posterMobile, /tbody td:nth-child\(3\) \.amount-cell\s*\{[^}]*align-items:\s*flex-end/);
  assert.match(posterMobile, /tbody td:nth-child\(4\) \.remaining-cell\s*\{[^}]*align-items:\s*flex-end[^}]*max-width:\s*100%/);

  const dashHtml = await readFile(join(root, "public", "dashboard.html"), "utf8");
  assert.match(dashHtml, /id="remaining-head" hidden>Restante pago<\/span>/);
  assert.match(dashHtml, /id="subtotal-head" hidden>Subtotal pago<\/span>/);

  const dash = await readFile(join(root, "public", "dashboard.js"), "utf8");
  assert.match(dash, /function applyParticipantsRecalcLayout\(\)/);
  assert.match(dash, /participantsBox\.classList\.toggle\("has-recalc", recalculated\)/);
  assert.match(dash, /remainingHead\.hidden = !recalculated/);
  assert.match(dash, /subtotalHead\.hidden = !recalculated/);
  assert.match(dash, /const subtotalHead = document\.getElementById\("subtotal-head"\)/);
  assert.match(dash, /function remainingCellHtml\(p, withdrawn\)/);
  assert.match(dash, /function subtotalCellHtml\(p, withdrawn\)/);
  assert.match(dash, /subtotalPaidValue/);
  assert.match(dash, /class="subtotal-cell\$\{subtotalPaidValue > 0 \? " is-paid" : ""\}"/);
  assert.match(dash, /data-role="remaining"/);
  assert.match(dash, /class="remaining-toggle \$\{paid \? "paid" : "pending"\}"/);
  assert.match(dash, /const extraPaidCents = Math\.max\(0, Number\(p\.extra_paid_cents\) \|\| 0\)/);
  assert.match(dash, /const shownCents = paid \? Math\.max\(remainingCents, extraPaidCents\) : remainingCents/);
  assert.match(dash, /class="remaining-cell\$\{paid \? " is-paid" : ""\}"/);
  assert.match(dash, /class="remaining-amount">\$\{App\.money\(shownCents\)\}/);
  assert.match(dash, /\/api\/tables\/\$\{current\.id\}\/participants\/\$\{row\.dataset\.id\}\/remaining/);
  assert.match(dash, /method: "POST",\s*body: \{ paid \}/);
  assert.match(dash, /Restante marcado como pago\./);
  assert.match(dash, /Pagamento do restante desmarcado\./);
  assert.ok(
    /renderParticipants\(current\.participants \|\| \[\]\)[\s\S]{0,400}Recálculo desfeito\. A tabela voltou ao estado anterior\./.test(dash),
    "rollback deve re-renderizar os participantes para atualizar o toggle"
  );
  assert.ok(
    /renderParticipants\(current\.participants \|\| \[\]\)[\s\S]{0,700}Recálculo registrado\. Os pagamentos anteriores/.test(dash),
    "confirmação do recálculo deve re-renderizar os participantes"
  );

  const platformCss = await readFile(join(root, "public", "platform.css"), "utf8");
  assert.match(platformCss, /\.participants\.has-recalc \.participants-head,\s*\.participants\.has-recalc \.participant-row\s*\{[^}]*grid-template-columns:\s*28px minmax\(0, 1\.2fr\) minmax\(0, 1\.1fr\) 60px 92px 78px 96px 30px/);
  assert.match(platformCss, /\.remaining-toggle\s*\{[^}]*min-width:\s*0[^}]*max-width:\s*100%/);
  assert.match(platformCss, /\.subtotal-cell\.is-paid\s*\{[^}]*color:\s*var\(--pill-ok-text\)/);
  assert.match(platformCss, /\.remaining-cell\s*\{[^}]*flex-direction:\s*column[^}]*gap:\s*4px/);
  assert.match(platformCss, /\.remaining-cell\.is-paid \.remaining-amount\s*\{[^}]*color:\s*var\(--pill-ok-text\)/);
  const platformMobile = platformCss.slice(platformCss.indexOf("@media (max-width: 560px)"));
  assert.match(platformMobile, /\.participants\.has-recalc \.participant-row\s*\{[^}]*grid-template-areas:\s*"idx name paid del" "idx note note note" "idx remaining remaining remaining" "idx subtotal subtotal subtotal" "idx participation participation participation"/);
  assert.match(platformMobile, /\.participant-row \.remaining-toggle\s*\{[^}]*grid-area:\s*remaining/);
  assert.match(platformMobile, /\.participant-row \.subtotal-cell\s*\{[^}]*grid-area:\s*subtotal/);
});

test("backend registra recálculo em transação, com isolamento e sem alterar pagamentos", async () => {
  const schema = await readFile(join(root, "src", "schema.sql"), "utf8");
  assert.match(schema, /CREATE TABLE IF NOT EXISTS table_recalculations/);
  assert.match(schema, /table_id\s+uuid NOT NULL REFERENCES payment_tables\(id\) ON DELETE CASCADE/);
  assert.match(schema, /user_id\s+uuid NOT NULL REFERENCES users\(id\) ON DELETE CASCADE/);
  assert.match(schema, /distribution\s+jsonb NOT NULL DEFAULT '\[\]'::jsonb/);
  assert.match(schema, /table_recalculations_table_created_idx/);
  assert.match(schema, /ALTER TABLE table_recalculations ADD COLUMN IF NOT EXISTS reverted_at timestamptz/);
  for (const column of [
    "original_total_cents", "previous_total_cents", "new_total_cents", "estorno_cents",
    "active_count", "quota_base_cents", "quota_remainder_cents", "per_participant_cents",
    "paid_total_cents", "remaining_total_cents", "notes", "created_at", "reverted_at"
  ]) {
    assert.match(schema, new RegExp(`\\b${column}\\b`), column);
  }

  const tablesRoute = await readFile(join(root, "src", "routes", "tables.js"), "utf8");
  assert.match(tablesRoute, /\/:id\/recalculations\/preview/);
  assert.match(tablesRoute, /router\.post\("\/:id\/recalculations", requireOwner/);
  assert.match(tablesRoute, /router\.get\("\/:id\/recalculations", requireOwner/);
  assert.match(tablesRoute, /router\.post\("\/:id\/recalculations\/:recalculationId\/rollback", requireOwner/);
  assert.match(tablesRoute, /UPDATE table_recalculations\s+SET reverted_at = now\(\)/);
  assert.match(tablesRoute, /Só é possível desfazer o recálculo mais recente/);
  assert.match(tablesRoute, /SELECT \* FROM payment_tables WHERE id = \$1 AND user_id = \$2 FOR UPDATE/);
  assert.match(tablesRoute, /BEGIN/);
  assert.match(tablesRoute, /ROLLBACK/);
  assert.match(tablesRoute, /COMMIT/);
  assert.match(tablesRoute, /INSERT INTO table_recalculations/);
  assert.match(tablesRoute, /calculateRecalculation/);
  assert.match(tablesRoute, /loadLatestRecalculation/);
  assert.match(tablesRoute, /Não há participantes ativos para recalcular/);
  assert.match(tablesRoute, /Informe um novo valor total maior que zero/);

  const recalcStart = tablesRoute.indexOf("Recálculo de contribuições");
  const imagesStart = tablesRoute.indexOf('router.post("/:id/images"', recalcStart);
  assert.ok(recalcStart > 0 && imagesStart > recalcStart);
  const recalcBlock = tablesRoute.slice(recalcStart, imagesStart);
  assert.match(recalcBlock, /FOR UPDATE/);
  assert.match(recalcBlock, /INSERT INTO table_recalculations/);
  assert.doesNotMatch(recalcBlock, /UPDATE\s+participants/i);
  assert.doesNotMatch(recalcBlock, /DELETE\s+FROM\s+participants/i);
  assert.doesNotMatch(recalcBlock, /DELETE\s+FROM\s+table_recalculations/i);
  assert.doesNotMatch(recalcBlock, /UPDATE\s+payment_tables/i);
  assert.doesNotMatch(recalcBlock, /INSERT INTO\s+(?!table_recalculations)\w+/i);
  // O recálculo vigente ignora registros desfeitos, mas o histórico os mantém.
  assert.match(recalcBlock, /WHERE table_id = \$1 AND reverted_at IS NULL/);

  const publicRoute = await readFile(join(root, "src", "routes", "public.js"), "utf8");
  assert.match(publicRoute, /loadLatestRecalculation/);
  assert.match(publicRoute, /WHERE table_id = \$1 AND reverted_at IS NULL/);
  assert.match(publicRoute, /summarizeTable\(table, participants, \{\s*recalculation: latestRecalculation\s*\}\)/);
});

test("tabela pública adiciona coluna de saldo sem sobrescrever o valor pago", async () => {
  const html = await readFile(join(root, "public", "poster.html"), "utf8");
  assert.match(html, /id="remaining-th" hidden>Falta pagar/);
  assert.match(html, /<small>Saldo após recálculo<\/small>/);
  assert.match(html, /id="subtotal-paid-th" hidden>Subtotal pago/);
  assert.match(html, /<small>Pago original \+ restante<\/small>/);
  assert.match(html, /id="per-person-hint"/);

  const js = await readFile(join(root, "public", "poster.js"), "utf8");
  assert.match(js, /const remainingHeader = document\.getElementById\("remaining-th"\)/);
  assert.match(js, /remainingHeader\.hidden = !recalculated/);
  assert.match(js, /const subtotalHeader = document\.getElementById\("subtotal-paid-th"\)/);
  assert.match(js, /subtotalHeader\.hidden = !recalculated/);
  assert.match(js, /const hideOriginalAmount = !p\.paid && \(recalculated \|\| withdrawn\);/);
  assert.match(js, /p\.reference_cents \?\? p\.due_cents \?\? cents/);
  assert.match(js, /p\.remaining_cents \?\? \(withdrawn \? 0 : p\.due_cents \?\? 0\)/);
  assert.match(js, /p\.total_paid_cents/);
  assert.match(js, /p\.paid_amount_cents[\s\S]{0,120}p\.extra_paid_cents/);
  assert.match(js, /class="participant-remaining/);
  assert.match(js, /data-label="Falta pagar"/);
  assert.match(js, /class="participant-subtotal\$\{subtotalClass\}"/);
  assert.match(js, /data-label="Subtotal pago"/);
  assert.match(js, /Cota individual calculada após o recálculo/);

  const css = await readFile(join(root, "public", "poster.css"), "utf8");
  assert.match(css, /\.recalc-remaining-col\s*\{\s*min-width:\s*140px/);
  assert.match(css, /\.recalc-subtotal-col\s*\{\s*min-width:\s*140px/);
  assert.match(css, /td:nth-child\(4\)\s*\{[^}]*font-weight:\s*800/);
  assert.match(css, /td:nth-child\(5\)\s*\{[^}]*font-weight:\s*800/);
  assert.match(css, /td:nth-child\(6\)\s*\{[^}]*min-width:\s*125px/);
  assert.match(css, /\.table-wrap\s*\{[^}]*overflow-x:\s*auto/);
  // No cartão móvel, as novas colunas viram linhas e a observação continua por último.
  const mobile = css.slice(css.indexOf("@media (max-width: 820px)"));
  assert.match(mobile, /tbody td:nth-child\(4\)\s*\{[^}]*min-width:\s*0/);
  assert.match(mobile, /tbody td:nth-child\(5\)\s*\{[^}]*min-width:\s*0/);
  assert.match(mobile, /tbody td:nth-child\(7\)\s*\{[^}]*align-items:\s*flex-start/);
});

test("interface oferece recálculo, prévia, resultado e histórico no modal padrão", async () => {
  const html = await readFile(join(root, "public", "dashboard.html"), "utf8");
  assert.match(html, /Recalcular contribuições/);
  assert.match(html, /id="open-recalc"/);
  assert.match(html, /id="recalc-status"/);

  const js = await readFile(join(root, "public", "dashboard.js"), "utf8");
  assert.match(js, /function openRecalcModal/);
  assert.match(js, /buildModal\(/);
  assert.match(js, /recalculations\/preview/);
  assert.match(js, /method: "POST",\s*body: parsed\.body/);
  assert.match(js, /Valor original da contribuição/);
  assert.match(js, /Novo valor total que precisa ser arrecadado/);
  assert.match(js, /Quantidade de participantes ativos/);
  assert.match(js, /Valores adicionais de estorno ou despesas/);
  assert.match(js, /Observações sobre o motivo do recálculo/);
  assert.match(js, /Já pagou/);
  assert.match(js, /Falta pagar/);
  assert.match(js, /Participante/);
  assert.match(js, /Novo total a arrecadar/);
  assert.match(js, /Nova cota individual/);
  assert.match(js, /Total já recebido/);
  assert.match(js, /Total restante a receber/);
  assert.match(js, /Recálculos anteriores/);
  assert.match(js, /Ver distribuição individual/);
  assert.match(js, /formatDateTime/);
  assert.match(js, /Estornos de .* ficam registrados à parte/);
  assert.doesNotMatch(js, /classList\.add\("recalc-overlay/);
  // Rollback fica disponível apenas para o recálculo vigente e preserva o histórico.
  assert.match(js, /function latestActiveRecalculation/);
  assert.match(js, /items\.find\(\(item\) => !item\.reverted_at\)/);
  assert.match(js, /data-role="rollback"[^>]*>Desfazer recálculo</);
  assert.match(js, /recalculations\/\$\{id\}\/rollback/);
  assert.match(js, /const canRollback = !reverted && item\.id === latestActiveId/);
  assert.match(js, /Desfeito em \$\{App\.escape\(formatDateTime\(item\.reverted_at\)\)\}/);
  assert.match(js, /Recálculo desfeito\. A tabela voltou ao estado anterior\./);

  const css = await readFile(join(root, "public", "platform.css"), "utf8");
  assert.match(css, /\.recalc-entry-copy\s*\{[^}]*min-width:\s*0/);
  assert.match(css, /\.recalc-entry-copy small\s*\{[^}]*overflow-wrap:\s*anywhere/);
  assert.match(css, /\.recalc-table\s*\{[^}]*table-layout:\s*fixed/);
  assert.match(css, /\.recalc-table th, \.recalc-table td\s*\{[^}]*min-width:\s*0/);
  assert.match(css, /\.recalc-table th, \.recalc-table td\s*\{[^}]*overflow-wrap:\s*anywhere/);
  assert.match(css, /\.recalc-table-wrap\s*\{[^}]*max-width:\s*100%/);
  assert.match(css, /\.recalc-table-wrap\s*\{[^}]*overflow-x:\s*auto/);
  assert.match(css, /\.recalc-history-metrics\s*\{[^}]*repeat\(3, minmax\(0, 1fr\)\)/);
  assert.match(css, /\.recalc-history-tags\s*\{[^}]*flex-wrap:\s*wrap/);
  assert.match(css, /\.recalc-history-tags\s*\{[^}]*min-width:\s*0/);
  assert.match(css, /\.recalc-rollback-btn\s*\{[^}]*min-height:\s*36px/);
  assert.match(css, /\.recalc-history-item\.is-reverted\s*\{[^}]*border-style:\s*dashed/);
  const mobile = css.slice(css.indexOf("@media (max-width: 520px)"));
  assert.match(mobile, /\.recalc-actions\s*\{[^}]*flex-direction:\s*column/);
  assert.match(mobile, /\.recalc-actions \.btn\s*\{[^}]*width:\s*100%/);
});

/* ---------------------------------------------------------------------------
 * Integração opcional com Postgres de teste (TEST_DATABASE_URL).
 * ------------------------------------------------------------------------- */

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
let sharedPool = null;
let testServer = null;

after(async () => {
  if (testServer) await testServer.close();
  if (sharedPool) await sharedPool.end();
});

test("rotas reais: prévia, confirmação, histórico, segundo recálculo e isolamento", { skip: !testDatabaseUrl }, async () => {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.JWT_SECRET = "recalculation-test-secret";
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
  const otherOwnerId = randomUUID();
  await pool.query(
    "INSERT INTO users (id, name, email, password_hash) VALUES ($1, $2, $3, $4), ($5, $6, $7, $8)",
    [
      ownerId, "Dono do recálculo", `recalc-${ownerId}@example.com`, "hash",
      otherOwnerId, "Outro dono", `recalc-outro-${otherOwnerId}@example.com`, "hash"
    ]
  );

  const app = express();
  app.use(express.json());
  app.use("/api/tables", tablesRouter);
  app.use("/api/public", publicRouter);
  if (testServer) await testServer.close();
  testServer = await startServer(app);

  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${signToken(ownerId)}`
  };
  const otherHeaders = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${signToken(otherOwnerId)}`
  };

  try {
    const created = await jsonRequest(`${testServer.base}/api/tables`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        title: "Evento recálculo",
        installment_cents: 5000,
        // Sem meta explícita, marcar como pago congela a cota legacy de 5000
        // por pessoa (5 participantes); o valor original de 170000 é informado
        // explicitamente no recálculo abaixo.
        total_goal_cents: 0,
        allow_public_edit: true,
        participants: ["Pessoa 1", "Pessoa 2", "Pessoa 3", "Pessoa 4", "Pessoa 5"]
      })
    });
    assert.equal(created.status, 201);
    const table = created.data.table;
    const byName = Object.fromEntries(table.participants.map((participant) => [participant.name, participant]));

    for (const name of ["Pessoa 1", "Pessoa 2"]) {
      const paid = await jsonRequest(`${testServer.base}/api/tables/${table.id}/participants/${byName[name].id}`, {
        method: "PUT", headers, body: JSON.stringify({ paid: true })
      });
      assert.equal(paid.status, 200);
    }
    const withdraw3 = await jsonRequest(`${testServer.base}/api/tables/${table.id}/participants/${byName["Pessoa 3"].id}`, {
      method: "PUT", headers, body: JSON.stringify({ participation_status: "withdrawn" })
    });
    assert.equal(withdraw3.status, 200);
    const withdraw4 = await jsonRequest(`${testServer.base}/api/tables/${table.id}/participants/${byName["Pessoa 4"].id}`, {
      method: "PUT", headers, body: JSON.stringify({ participation_status: "withdrawn" })
    });
    assert.equal(withdraw4.status, 200);
    const pay4 = await jsonRequest(`${testServer.base}/api/tables/${table.id}/participants/${byName["Pessoa 4"].id}`, {
      method: "PUT", headers, body: JSON.stringify({ paid: true })
    });
    assert.equal(pay4.status, 200);

    const beforeDetail = await jsonRequest(`${testServer.base}/api/tables/${table.id}`, { headers });
    assert.equal(beforeDetail.status, 200);
    const beforeParticipants = beforeDetail.data.table.participants.map((participant) => ({
      id: participant.id,
      paid: participant.paid,
      paid_cents: participant.paid_cents,
      participation_status: participant.participation_status
    }));

    const recalcBody = {
      original_total_cents: 170000,
      new_total_cents: 100000,
      estorno_cents: 20000,
      notes: "Segunda parcela com 2 desistentes"
    };
    const preview = await jsonRequest(`${testServer.base}/api/tables/${table.id}/recalculations/preview`, {
      method: "POST", headers, body: JSON.stringify(recalcBody)
    });
    assert.equal(preview.status, 200);
    assert.equal(preview.data.preview.active_count, 3);
    assert.equal(preview.data.preview.withdrawn_count, 2);
    assert.equal(preview.data.preview.withdrawn_paid_cents, 5000);
    assert.equal(preview.data.preview.new_total_cents, 100000);
    assert.equal(preview.data.preview.estorno_cents, 20000);
    assert.equal(preview.data.preview.paid_total_cents, 10000);
    assert.equal(preview.data.preview.remaining_total_cents, 90000);
    assert.equal(preview.data.preview.per_participant_cents, 33334);
    assert.equal(preview.data.preview.quota_base_cents, 33333);
    assert.equal(preview.data.preview.quota_remainder_cents, 1);
    assert.equal(preview.data.preview.distribution_total_cents, 100000);
    assert.equal(preview.data.preview.distribution.some((entry) => entry.id === byName["Pessoa 3"].id), false);
    const previewByP1 = preview.data.preview.distribution.find((entry) => entry.id === byName["Pessoa 1"].id);
    assert.equal(previewByP1.due_cents, 28334);
    const historyBefore = await pool.query("SELECT count(*)::int AS total FROM table_recalculations WHERE table_id = $1", [table.id]);
    assert.equal(historyBefore.rows[0].total, 0);

    const confirmed = await jsonRequest(`${testServer.base}/api/tables/${table.id}/recalculations`, {
      method: "POST", headers, body: JSON.stringify(recalcBody)
    });
    assert.equal(confirmed.status, 201);
    assert.equal(confirmed.data.recalculation.new_total_cents, 100000);
    assert.equal(confirmed.data.recalculation.estorno_cents, 20000);
    assert.equal(confirmed.data.recalculation.active_count, 3);
    assert.equal(confirmed.data.recalculation.notes, "Segunda parcela com 2 desistentes");
    assert.equal(Array.isArray(confirmed.data.recalculation.distribution), true);
    assert.equal(confirmed.data.table.summary.is_recalculated, true);
    assert.equal(confirmed.data.table.summary.goal_cents, 100000);
    assert.equal(confirmed.data.table.summary.received_cents, 10000);
    assert.equal(confirmed.data.table.summary.pending_cents, 90000);
    assert.equal(confirmed.data.table.summary.estorno_cents, 20000);

    const afterDetail = await jsonRequest(`${testServer.base}/api/tables/${table.id}`, { headers });
    assert.equal(afterDetail.status, 200);
    assert.deepEqual(
      afterDetail.data.table.participants.map((participant) => ({
        id: participant.id,
        paid: participant.paid,
        paid_cents: participant.paid_cents,
        participation_status: participant.participation_status
      })),
      beforeParticipants
    );
    assert.equal(afterDetail.data.table.recalculations.length, 1);
    assert.equal(afterDetail.data.table.recalculations[0].new_total_cents, 100000);

    const publicPage = await jsonRequest(`${testServer.base}/api/public/${table.slug}`);
    assert.equal(publicPage.status, 200);
    assert.equal(publicPage.data.table.summary.is_recalculated, true);
    assert.equal(publicPage.data.table.summary.goal_cents, 100000);
    assert.equal(publicPage.data.table.summary.estorno_cents, 20000);
    const publicP1 = publicPage.data.table.participants.find((participant) => participant.id === byName["Pessoa 1"].id);
    assert.equal(publicP1.due_cents, 28334);
    assert.equal(publicP1.reference_cents, 5000);
    assert.equal(publicP1.paid_amount_cents, 5000);
    assert.equal(publicP1.remaining_cents, 28334);
    const publicP2 = publicPage.data.table.participants.find((participant) => participant.id === byName["Pessoa 2"].id);
    assert.equal(publicP2.reference_cents, 5000);
    assert.equal(publicP2.remaining_cents, 28333);
    const publicP3 = publicPage.data.table.participants.find((participant) => participant.id === byName["Pessoa 3"].id);
    assert.equal(publicP3.participation_status, "withdrawn");
    assert.equal(publicP3.due_cents, 0);
    assert.equal(publicP3.reference_cents, 0);
    assert.equal(publicP3.remaining_cents, 0);
    const publicP4 = publicPage.data.table.participants.find((participant) => participant.id === byName["Pessoa 4"].id);
    assert.equal(publicP4.participation_status, "withdrawn");
    assert.equal(publicP4.paid, true);
    assert.equal(publicP4.reference_cents, 5000);
    assert.equal(publicP4.paid_amount_cents, 5000);
    assert.equal(publicP4.remaining_cents, 0);
    const publicP5 = publicPage.data.table.participants.find((participant) => participant.id === byName["Pessoa 5"].id);
    assert.equal(publicP5.paid, false);
    assert.equal(publicP5.paid_amount_cents, 0);
    assert.equal(publicP5.remaining_cents, 33333);

    const crossHistory = await jsonRequest(`${testServer.base}/api/tables/${table.id}/recalculations`, { headers: otherHeaders });
    assert.equal(crossHistory.status, 404);
    const crossPreview = await jsonRequest(`${testServer.base}/api/tables/${table.id}/recalculations/preview`, {
      method: "POST", headers: otherHeaders, body: JSON.stringify(recalcBody)
    });
    assert.equal(crossPreview.status, 404);
    const crossConfirm = await jsonRequest(`${testServer.base}/api/tables/${table.id}/recalculations`, {
      method: "POST", headers: otherHeaders, body: JSON.stringify(recalcBody)
    });
    assert.equal(crossConfirm.status, 404);

    const invalid = await jsonRequest(`${testServer.base}/api/tables/${table.id}/recalculations/preview`, {
      method: "POST", headers, body: JSON.stringify({ new_total_cents: 0 })
    });
    assert.equal(invalid.status, 400);

    const second = await jsonRequest(`${testServer.base}/api/tables/${table.id}/recalculations`, {
      method: "POST", headers,
      body: JSON.stringify({ new_total_cents: 90000, estorno_cents: 0, original_total_cents: 170000, notes: "Terceiro lote" })
    });
    assert.equal(second.status, 201);
    assert.equal(second.data.recalculation.previous_total_cents, 100000);
    assert.equal(second.data.recalculation.new_total_cents, 90000);
    assert.equal(second.data.recalculation.estorno_cents, 0);
    assert.equal(second.data.recalculation.paid_total_cents, 10000);
    assert.equal(second.data.recalculation.remaining_total_cents, 80000);
    assert.equal(second.data.recalculation.per_participant_cents, 30000);

    const history = await jsonRequest(`${testServer.base}/api/tables/${table.id}/recalculations`, { headers });
    assert.equal(history.status, 200);
    assert.equal(history.data.recalculations.length, 2);
    assert.equal(history.data.recalculations[0].notes, "Terceiro lote");
    assert.equal(history.data.recalculations[1].notes, "Segunda parcela com 2 desistentes");
    assert.equal(history.data.recalculations[1].estorno_cents, 20000);
    assert.equal(history.data.recalculations[1].new_total_cents, 100000);

    const toggle = await jsonRequest(`${testServer.base}/api/public/${table.slug}/toggle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ participantId: byName["Pessoa 5"].id })
    });
    assert.equal(toggle.status, 200);
    const toggled = toggle.data.table.participants.find((participant) => participant.id === byName["Pessoa 5"].id);
    assert.equal(toggled.paid, true);
    assert.equal(toggled.due_cents, 0);
    const toggledRow = await pool.query("SELECT paid_cents FROM participants WHERE id = $1", [byName["Pessoa 5"].id]);
    assert.equal(toggledRow.rows[0].paid_cents, 30000);
    assert.equal(toggle.data.table.summary.received_cents, 40000);
    assert.equal(toggle.data.table.summary.pending_cents, 50000);

    const firstRecalcId = history.data.recalculations[1].id;
    const secondRecalcId = history.data.recalculations[0].id;
    const beforeRollbackRows = await pool.query(
      `SELECT id, paid, paid_cents, participation_status
         FROM participants
        WHERE table_id = $1
        ORDER BY position, id`,
      [table.id]
    );

    // Só o recálculo mais recente pode ser desfeito; o histórico não é apagado.
    const rollbackOld = await jsonRequest(`${testServer.base}/api/tables/${table.id}/recalculations/${firstRecalcId}/rollback`, {
      method: "POST", headers
    });
    assert.equal(rollbackOld.status, 409);
    const rollbackCross = await jsonRequest(`${testServer.base}/api/tables/${table.id}/recalculations/${secondRecalcId}/rollback`, {
      method: "POST", headers: otherHeaders
    });
    assert.equal(rollbackCross.status, 404);
    const rollbackMalformed = await jsonRequest(`${testServer.base}/api/tables/${table.id}/recalculations/nao-e-uuid/rollback`, {
      method: "POST", headers
    });
    assert.equal(rollbackMalformed.status, 404);
    assert.equal(rollbackMalformed.data.error, "Recálculo não encontrado.");

    const rollbackSecond = await jsonRequest(`${testServer.base}/api/tables/${table.id}/recalculations/${secondRecalcId}/rollback`, {
      method: "POST", headers
    });
    assert.equal(rollbackSecond.status, 200);
    assert.equal(Boolean(rollbackSecond.data.recalculation.reverted_at), true);
    assert.equal(rollbackSecond.data.recalculations.length, 2);
    assert.equal(rollbackSecond.data.recalculations[0].id, secondRecalcId);
    assert.equal(Boolean(rollbackSecond.data.recalculations[0].reverted_at), true);
    assert.equal(rollbackSecond.data.recalculations[1].reverted_at, null);
    // Volta para o recálculo anterior (100000), sem alterar pagamentos.
    assert.equal(rollbackSecond.data.table.summary.is_recalculated, true);
    assert.equal(rollbackSecond.data.table.summary.goal_cents, 100000);
    assert.equal(rollbackSecond.data.table.summary.estorno_cents, 20000);
    assert.equal(rollbackSecond.data.table.summary.recalculation_id, firstRecalcId);

    const publicAfterFirstUndo = await jsonRequest(`${testServer.base}/api/public/${table.slug}`);
    assert.equal(publicAfterFirstUndo.data.table.summary.goal_cents, 100000);
    assert.equal(publicAfterFirstUndo.data.table.summary.is_recalculated, true);

    const rollbackAgain = await jsonRequest(`${testServer.base}/api/tables/${table.id}/recalculations/${secondRecalcId}/rollback`, {
      method: "POST", headers
    });
    assert.equal(rollbackAgain.status, 409);

    const rollbackFirst = await jsonRequest(`${testServer.base}/api/tables/${table.id}/recalculations/${firstRecalcId}/rollback`, {
      method: "POST", headers
    });
    assert.equal(rollbackFirst.status, 200);
    assert.equal(Boolean(rollbackFirst.data.recalculation.reverted_at), true);
    assert.equal(rollbackFirst.data.recalculations.length, 2);
    assert.equal(rollbackFirst.data.recalculations.every((item) => Boolean(item.reverted_at)), true);
    // Sem recálculo vigente, volta exatamente à configuração original.
    assert.equal(Boolean(rollbackFirst.data.table.summary.is_recalculated), false);
    assert.equal(rollbackFirst.data.table.summary.goal_cents, 25000);
    assert.equal(rollbackFirst.data.table.summary.total_goal_cents, 0);

    const publicAfterAllUndo = await jsonRequest(`${testServer.base}/api/public/${table.slug}`);
    assert.equal(Boolean(publicAfterAllUndo.data.table.summary.is_recalculated), false);
    assert.equal(publicAfterAllUndo.data.table.summary.goal_cents, 25000);

    const afterRollbackRows = await pool.query(
      `SELECT id, paid, paid_cents, participation_status
         FROM participants
        WHERE table_id = $1
        ORDER BY position, id`,
      [table.id]
    );
    assert.deepEqual(afterRollbackRows.rows, beforeRollbackRows.rows);
    const storedHistory = await pool.query(
      "SELECT count(*)::int AS total FROM table_recalculations WHERE table_id = $1",
      [table.id]
    );
    assert.equal(storedHistory.rows[0].total, 2);

    // Um novo recálculo depois do rollback parte do estado original restaurado.
    const afterUndo = await jsonRequest(`${testServer.base}/api/tables/${table.id}/recalculations`, {
      method: "POST", headers,
      body: JSON.stringify({ new_total_cents: 70000, estorno_cents: 1000, notes: "Após desfazer" })
    });
    assert.equal(afterUndo.status, 201);
    assert.equal(afterUndo.data.recalculation.original_total_cents, 25000);
    assert.equal(afterUndo.data.recalculation.previous_total_cents, 25000);
    assert.equal(afterUndo.data.recalculation.new_total_cents, 70000);
    assert.equal(afterUndo.data.recalculation.reverted_at, null);
    assert.equal(afterUndo.data.table.summary.is_recalculated, true);
    assert.equal(afterUndo.data.table.summary.goal_cents, 70000);
    const finalHistory = await jsonRequest(`${testServer.base}/api/tables/${table.id}/recalculations`, { headers });
    assert.equal(finalHistory.data.recalculations.length, 3);
    assert.equal(finalHistory.data.recalculations[0].notes, "Após desfazer");
    assert.equal(finalHistory.data.recalculations[0].reverted_at, null);
    assert.equal(Boolean(finalHistory.data.recalculations[1].reverted_at), true);
    assert.equal(Boolean(finalHistory.data.recalculations[2].reverted_at), true);
  } finally {
    await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [[ownerId, otherOwnerId]]);
  }
});


test("rotas reais: marcar e desmarcar o restante preserva o pago, abate recálculos futuros e sobrevive ao rollback", { skip: !testDatabaseUrl }, async () => {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.JWT_SECRET = "recalculation-test-secret";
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
  const otherOwnerId = randomUUID();
  await pool.query(
    "INSERT INTO users (id, name, email, password_hash) VALUES ($1, $2, $3, $4), ($5, $6, $7, $8)",
    [
      ownerId, "Dono do restante", `remainder-${ownerId}@example.com`, "hash",
      otherOwnerId, "Outro dono do restante", `remainder-outro-${otherOwnerId}@example.com`, "hash"
    ]
  );

  const app = express();
  app.use(express.json());
  app.use("/api/tables", tablesRouter);
  app.use("/api/public", publicRouter);
  if (testServer) await testServer.close();
  testServer = await startServer(app);

  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${signToken(ownerId)}`
  };
  const otherHeaders = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${signToken(otherOwnerId)}`
  };
  const anonHeaders = { "Content-Type": "application/json" };

  try {
    const created = await jsonRequest(`${testServer.base}/api/tables`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        title: "Evento restante",
        installment_cents: 5000,
        total_goal_cents: 0,
        allow_public_edit: true,
        participants: ["Ana", "Bruno", "Carla", "Davi"]
      })
    });
    assert.equal(created.status, 201);
    const table = created.data.table;
    const byName = Object.fromEntries(table.participants.map((participant) => [participant.name, participant]));

    const payAna = await jsonRequest(`${testServer.base}/api/tables/${table.id}/participants/${byName.Ana.id}`, {
      method: "PUT", headers, body: JSON.stringify({ paid: true })
    });
    assert.equal(payAna.status, 200);
    assert.equal(payAna.data.participant.paid, true);
    assert.equal(payAna.data.participant.paid_cents, 5000);
    const withdrawDavi = await jsonRequest(`${testServer.base}/api/tables/${table.id}/participants/${byName.Davi.id}`, {
      method: "PUT", headers, body: JSON.stringify({ participation_status: "withdrawn" })
    });
    assert.equal(withdrawDavi.status, 200);
    const originalPayments = (await pool.query(
      `SELECT id, paid, paid_cents, participation_status
         FROM participants
        WHERE table_id = $1
        ORDER BY id`,
      [table.id]
    )).rows;

    const remainingUrl = (participantId) =>
      `${testServer.base}/api/tables/${table.id}/participants/${participantId}/remaining`;
    const publicRemaining = (participantId, paid) => jsonRequest(`${testServer.base}/api/public/${table.slug}/remaining`, {
      method: "POST",
      headers: anonHeaders,
      body: JSON.stringify({ participantId, paid })
    });

    // Sem recálculo ativo não existe saldo complementar para controlar.
    const noRecalc = await jsonRequest(remainingUrl(byName.Bruno.id), {
      method: "POST", headers, body: JSON.stringify({ paid: true })
    });
    assert.equal(noRecalc.status, 409);
    assert.equal(noRecalc.data.error, "Não há recálculo ativo para alterar o restante.");

    const firstRecalcBody = {
      original_total_cents: 20000,
      new_total_cents: 10000,
      estorno_cents: 1000,
      notes: "Restante - primeira"
    };
    const firstRecalc = await jsonRequest(`${testServer.base}/api/tables/${table.id}/recalculations`, {
      method: "POST", headers, body: JSON.stringify(firstRecalcBody)
    });
    assert.equal(firstRecalc.status, 201);
    const firstRecalcId = firstRecalc.data.recalculation.id;
    assert.equal(firstRecalc.data.table.summary.received_cents, 3334);
    assert.equal(firstRecalc.data.table.summary.pending_cents, 6666);
    assert.equal(firstRecalc.data.table.summary.active_paid, 1);
    assert.equal(firstRecalc.data.table.summary.active_pending, 2);
    const firstPage = await jsonRequest(`${testServer.base}/api/public/${table.slug}`);
    assert.equal(firstPage.status, 200);
    assert.equal(firstPage.data.table.summary.is_recalculated, true);
    const firstBruno = firstPage.data.table.participants.find((participant) => participant.id === byName.Bruno.id);
    assert.equal(firstBruno.is_recalculated, true);
    assert.equal(firstBruno.remaining_cents, 3333);
    assert.equal(firstBruno.can_mark_remaining, true);
    assert.equal(firstBruno.can_unmark_remaining, false);

    const invalidBody = await jsonRequest(remainingUrl(byName.Bruno.id), {
      method: "POST", headers, body: JSON.stringify({ paid: "sim" })
    });
    assert.equal(invalidBody.status, 400);
    assert.equal(invalidBody.data.error, "Informe se o restante foi pago.");
    const malformedPid = await jsonRequest(remainingUrl("nao-e-uuid"), {
      method: "POST", headers, body: JSON.stringify({ paid: true })
    });
    assert.equal(malformedPid.status, 404);
    const otherOwner = await jsonRequest(remainingUrl(byName.Bruno.id), {
      method: "POST", headers: otherHeaders, body: JSON.stringify({ paid: true })
    });
    assert.equal(otherOwner.status, 404);
    assert.equal(otherOwner.data.error, "Tabela não encontrada.");
    const anaAlreadyCovered = await jsonRequest(remainingUrl(byName.Ana.id), {
      method: "POST", headers, body: JSON.stringify({ paid: true })
    });
    assert.equal(anaAlreadyCovered.status, 409);
    assert.equal(anaAlreadyCovered.data.error, "Não há saldo restante para marcar como pago.");
    const withdrawn = await jsonRequest(remainingUrl(byName.Davi.id), {
      method: "POST", headers, body: JSON.stringify({ paid: true })
    });
    assert.equal(withdrawn.status, 409);
    assert.equal(withdrawn.data.error, "Somente participantes ativos podem ter o restante marcado.");

    const marked = await jsonRequest(remainingUrl(byName.Bruno.id), {
      method: "POST", headers, body: JSON.stringify({ paid: true })
    });
    assert.equal(marked.status, 200);
    assert.equal(marked.data.changed, true);
    assert.equal(marked.data.summary.received_cents, 6667);
    assert.equal(marked.data.summary.pending_cents, 3333);
    assert.equal(marked.data.summary.remaining_total_cents, 3333);
    assert.equal(marked.data.summary.paid_total_cents, 8333);
    assert.equal(marked.data.summary.active_paid, 2);
    assert.equal(marked.data.summary.active_pending, 1);
    assert.equal(marked.data.summary.paid_all, 2);
    assert.equal(marked.data.participant.paid, false);
    assert.equal(marked.data.participant.paid_cents, null);
    assert.equal(marked.data.participant.extra_paid_cents, 3333);
    assert.equal(marked.data.participant.total_paid_cents, 3333);
    assert.equal(marked.data.participant.remaining_cents, 0);
    assert.equal(marked.data.participant.remaining_paid, true);
    assert.equal(marked.data.participant.can_mark_remaining, false);
    assert.equal(marked.data.participant.can_unmark_remaining, true);

    const storedAfterMark = (await pool.query(
      `SELECT id, table_id, recalculation_id, amount_cents, reverted_at
         FROM participant_remainder_payments
        WHERE participant_id = $1`,
      [byName.Bruno.id]
    )).rows;
    assert.equal(storedAfterMark.length, 1);
    assert.equal(storedAfterMark[0].table_id, table.id);
    assert.equal(storedAfterMark[0].recalculation_id, firstRecalcId);
    assert.equal(storedAfterMark[0].amount_cents, 3333);
    assert.equal(storedAfterMark[0].reverted_at, null);
    const remainderRowId = storedAfterMark[0].id;

    // Clique repetido não duplica nem soma o complemento duas vezes.
    const markedAgain = await jsonRequest(remainingUrl(byName.Bruno.id), {
      method: "POST", headers, body: JSON.stringify({ paid: true })
    });
    assert.equal(markedAgain.status, 200);
    assert.equal(markedAgain.data.changed, false);
    assert.equal(markedAgain.data.participant.extra_paid_cents, 3333);
    const storedAgain = (await pool.query(
      "SELECT count(*)::int AS total FROM participant_remainder_payments WHERE participant_id = $1",
      [byName.Bruno.id]
    )).rows[0];
    assert.equal(storedAgain.total, 1);

    const unmarked = await jsonRequest(remainingUrl(byName.Bruno.id), {
      method: "POST", headers, body: JSON.stringify({ paid: false })
    });
    assert.equal(unmarked.status, 200);
    assert.equal(unmarked.data.changed, true);
    assert.equal(unmarked.data.summary.received_cents, 3334);
    assert.equal(unmarked.data.summary.pending_cents, 6666);
    assert.equal(unmarked.data.summary.active_paid, 1);
    assert.equal(unmarked.data.summary.active_pending, 2);
    assert.equal(unmarked.data.participant.extra_paid_cents, 0);
    assert.equal(unmarked.data.participant.remaining_cents, 3333);
    assert.equal(unmarked.data.participant.remaining_paid, false);
    assert.equal(unmarked.data.participant.can_mark_remaining, true);
    assert.equal(unmarked.data.participant.can_unmark_remaining, false);
    const storedAfterUnmark = (await pool.query(
      "SELECT id, amount_cents, reverted_at FROM participant_remainder_payments WHERE participant_id = $1",
      [byName.Bruno.id]
    )).rows;
    assert.equal(storedAfterUnmark.length, 1);
    assert.equal(storedAfterUnmark[0].id, remainderRowId);
    assert.equal(storedAfterUnmark[0].amount_cents, 3333);
    assert.notEqual(storedAfterUnmark[0].reverted_at, null);
    const unmarkTwice = await jsonRequest(remainingUrl(byName.Bruno.id), {
      method: "POST", headers, body: JSON.stringify({ paid: false })
    });
    assert.equal(unmarkTwice.status, 409);
    assert.equal(unmarkTwice.data.error, "Não há pagamento do restante para desmarcar.");

    const remarked = await jsonRequest(remainingUrl(byName.Bruno.id), {
      method: "POST", headers, body: JSON.stringify({ paid: true })
    });
    assert.equal(remarked.status, 200);
    assert.equal(remarked.data.changed, true);
    assert.equal(remarked.data.participant.extra_paid_cents, 3333);
    const storedAfterRemark = (await pool.query(
      "SELECT id, amount_cents, reverted_at FROM participant_remainder_payments WHERE participant_id = $1",
      [byName.Bruno.id]
    )).rows;
    assert.equal(storedAfterRemark.length, 1);
    assert.equal(storedAfterRemark[0].id, remainderRowId);
    assert.equal(storedAfterRemark[0].amount_cents, 3333);
    assert.equal(storedAfterRemark[0].reverted_at, null);

    // Pelo link público: validações, marcação, desmarcação e bloqueio de edição.
    const publicInvalid = await jsonRequest(`${testServer.base}/api/public/${table.slug}/remaining`, {
      method: "POST", headers: anonHeaders, body: JSON.stringify({ participantId: byName.Carla.id, paid: 1 })
    });
    assert.equal(publicInvalid.status, 400);
    const publicUnknown = await publicRemaining(randomUUID(), true);
    assert.equal(publicUnknown.status, 404);
    assert.equal(publicUnknown.data.error, "Participante não encontrado.");

    const publicMarked = await publicRemaining(byName.Carla.id, true);
    assert.equal(publicMarked.status, 200);
    assert.equal(publicMarked.data.table.summary.received_cents, 10000);
    assert.equal(publicMarked.data.table.summary.pending_cents, 0);
    assert.equal(publicMarked.data.table.summary.remaining_total_cents, 0);
    assert.equal(publicMarked.data.table.summary.paid_total_cents, 11666);
    assert.equal(publicMarked.data.table.summary.active_paid, 3);
    assert.equal(publicMarked.data.table.summary.active_pending, 0);
    assert.equal(publicMarked.data.table.summary.paid_all, 3);
    const publicCarla = publicMarked.data.table.participants.find((participant) => participant.id === byName.Carla.id);
    assert.equal(publicCarla.paid, false);
    assert.equal(publicCarla.paid_amount_cents, 0);
    assert.equal(publicCarla.extra_paid_cents, 3333);
    assert.equal(publicCarla.total_paid_cents, 3333);
    assert.equal(publicCarla.remaining_cents, 0);
    assert.equal(publicCarla.remaining_paid, true);
    assert.equal(publicCarla.can_unmark_remaining, true);
    const publicBruno = publicMarked.data.table.participants.find((participant) => participant.id === byName.Bruno.id);
    assert.equal(publicBruno.paid, false);
    assert.equal(publicBruno.paid_cents, undefined);
    assert.equal(publicBruno.extra_paid_cents, 3333);
    assert.equal(publicBruno.remaining_paid, true);

    const storedCarla = (await pool.query(
      "SELECT id, amount_cents, reverted_at FROM participant_remainder_payments WHERE participant_id = $1",
      [byName.Carla.id]
    )).rows;
    assert.equal(storedCarla.length, 1);
    assert.equal(storedCarla[0].amount_cents, 3333);
    assert.equal(storedCarla[0].reverted_at, null);
    const carlaRemainderRowId = storedCarla[0].id;

    const publicUnmarked = await publicRemaining(byName.Carla.id, false);
    assert.equal(publicUnmarked.status, 200);
    assert.equal(publicUnmarked.data.table.summary.received_cents, 6667);
    assert.equal(publicUnmarked.data.table.summary.pending_cents, 3333);
    assert.equal(publicUnmarked.data.table.summary.active_pending, 1);
    const publicCarlaUnmarked = publicUnmarked.data.table.participants.find((participant) => participant.id === byName.Carla.id);
    assert.equal(publicCarlaUnmarked.extra_paid_cents, 0);
    assert.equal(publicCarlaUnmarked.remaining_cents, 3333);
    assert.equal(publicCarlaUnmarked.can_mark_remaining, true);

    const publicRemarked = await publicRemaining(byName.Carla.id, true);
    assert.equal(publicRemarked.status, 200);
    assert.equal(publicRemarked.data.table.summary.pending_cents, 0);
    const storedCarlaAgain = (await pool.query(
      "SELECT id, reverted_at FROM participant_remainder_payments WHERE participant_id = $1",
      [byName.Carla.id]
    )).rows;
    assert.equal(storedCarlaAgain.length, 1);
    assert.equal(storedCarlaAgain[0].id, carlaRemainderRowId);
    assert.equal(storedCarlaAgain[0].reverted_at, null);

    await pool.query("UPDATE payment_tables SET allow_public_edit = false WHERE id = $1", [table.id]);
    const publicDenied = await publicRemaining(byName.Carla.id, false);
    assert.equal(publicDenied.status, 403);
    assert.equal(publicDenied.data.error, "Esta tabela não permite edição pelo link.");
    await pool.query("UPDATE payment_tables SET allow_public_edit = true WHERE id = $1", [table.id]);

    // Um novo recálculo abate os complementos já pagos e preserva o pago original.
    const secondRecalc = await jsonRequest(`${testServer.base}/api/tables/${table.id}/recalculations`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        original_total_cents: 20000,
        new_total_cents: 12000,
        estorno_cents: 0,
        notes: "Restante - segunda"
      })
    });
    assert.equal(secondRecalc.status, 201);
    const secondRecalcId = secondRecalc.data.recalculation.id;
    assert.equal(secondRecalc.data.table.summary.is_recalculated, true);
    assert.equal(secondRecalc.data.table.summary.received_cents, 10666);
    assert.equal(secondRecalc.data.table.summary.pending_cents, 1334);
    assert.equal(secondRecalc.data.table.summary.remaining_total_cents, 1334);
    assert.equal(secondRecalc.data.table.summary.paid_total_cents, 11666);
    assert.equal(secondRecalc.data.table.summary.surplus_cents, 1000);
    assert.equal(secondRecalc.data.table.summary.active_paid, 1);
    assert.equal(secondRecalc.data.table.summary.active_pending, 2);
    const secondParticipants = Object.fromEntries(
      secondRecalc.data.table.participants.map((participant) => [participant.id, participant])
    );
    assert.equal(secondParticipants[byName.Ana.id].paid_amount_cents, 5000);
    assert.equal(secondParticipants[byName.Ana.id].extra_paid_cents, 0);
    assert.equal(secondParticipants[byName.Bruno.id].paid_amount_cents, 0);
    assert.equal(secondParticipants[byName.Bruno.id].extra_paid_cents, 3333);
    assert.equal(secondParticipants[byName.Bruno.id].total_paid_cents, 3333);
    assert.equal(secondParticipants[byName.Bruno.id].remaining_cents, 667);
    assert.equal(secondParticipants[byName.Bruno.id].remaining_paid, false);
    assert.equal(secondParticipants[byName.Bruno.id].can_mark_remaining, true);
    assert.equal(secondParticipants[byName.Carla.id].remaining_cents, 667);

    const rollbackSecond = await jsonRequest(
      `${testServer.base}/api/tables/${table.id}/recalculations/${secondRecalcId}/rollback`,
      { method: "POST", headers }
    );
    assert.equal(rollbackSecond.status, 200);
    // Volta ao primeiro recálculo com os complementos ainda preservados.
    assert.equal(rollbackSecond.data.table.summary.is_recalculated, true);
    assert.equal(rollbackSecond.data.table.summary.recalculation_id, firstRecalcId);
    assert.equal(rollbackSecond.data.table.summary.received_cents, 10000);
    assert.equal(rollbackSecond.data.table.summary.pending_cents, 0);
    assert.equal(rollbackSecond.data.table.summary.active_paid, 3);
    const activeRemainders = (await pool.query(
      `SELECT participant_id, recalculation_id, amount_cents
         FROM participant_remainder_payments
        WHERE table_id = $1 AND reverted_at IS NULL
        ORDER BY participant_id`,
      [table.id]
    )).rows;
    assert.equal(activeRemainders.length, 2);
    assert.equal(activeRemainders.every((row) => row.recalculation_id === firstRecalcId && row.amount_cents === 3333), true);

    const rollbackFirst = await jsonRequest(
      `${testServer.base}/api/tables/${table.id}/recalculations/${firstRecalcId}/rollback`,
      { method: "POST", headers }
    );
    assert.equal(rollbackFirst.status, 200);
    assert.equal(Boolean(rollbackFirst.data.table.summary.is_recalculated), false);
    assert.equal(rollbackFirst.data.table.summary.goal_cents, 20000);
    assert.equal(rollbackFirst.data.table.summary.received_cents, 5000);
    assert.equal(rollbackFirst.data.table.summary.active_paid, 1);
    assert.equal(rollbackFirst.data.table.summary.paid_all, 1);
    const legacyBruno = rollbackFirst.data.table.participants.find((participant) => participant.id === byName.Bruno.id);
    assert.equal(legacyBruno.paid, false);
    assert.equal(legacyBruno.is_recalculated, false);
    assert.equal(legacyBruno.can_mark_remaining, false);
    assert.equal(legacyBruno.remaining_cents, 7500);

    const afterAllRollback = await jsonRequest(remainingUrl(byName.Bruno.id), {
      method: "POST", headers, body: JSON.stringify({ paid: true })
    });
    assert.equal(afterAllRollback.status, 409);
    assert.equal(afterAllRollback.data.error, "Não há recálculo ativo para alterar o restante.");

    // Os complementos continuam registrados e são abatidos pelo próximo recálculo.
    const thirdRecalc = await jsonRequest(`${testServer.base}/api/tables/${table.id}/recalculations`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        original_total_cents: 20000,
        new_total_cents: 9000,
        estorno_cents: 0,
        notes: "Restante - após rollback"
      })
    });
    assert.equal(thirdRecalc.status, 201);
    assert.equal(thirdRecalc.data.table.summary.is_recalculated, true);
    assert.equal(thirdRecalc.data.table.summary.received_cents, 9000);
    assert.equal(thirdRecalc.data.table.summary.pending_cents, 0);
    assert.equal(thirdRecalc.data.table.summary.paid_total_cents, 11666);
    assert.equal(thirdRecalc.data.table.summary.surplus_cents, 2666);
    assert.equal(thirdRecalc.data.table.summary.active_paid, 3);
    assert.equal(thirdRecalc.data.table.summary.active_pending, 0);
    assert.equal(thirdRecalc.data.table.summary.paid_all, 3);
    assert.equal(thirdRecalc.data.table.summary.is_complete, true);
    const thirdParticipants = Object.fromEntries(
      thirdRecalc.data.table.participants.map((participant) => [participant.id, participant])
    );
    assert.equal(thirdParticipants[byName.Bruno.id].extra_paid_cents, 3333);
    assert.equal(thirdParticipants[byName.Bruno.id].remaining_cents, 0);
    assert.equal(thirdParticipants[byName.Bruno.id].remaining_paid, true);
    assert.equal(thirdParticipants[byName.Bruno.id].can_unmark_remaining, true);

    const finalPayments = (await pool.query(
      `SELECT id, paid, paid_cents, participation_status
         FROM participants
        WHERE table_id = $1
        ORDER BY id`,
      [table.id]
    )).rows;
    assert.deepEqual(finalPayments, originalPayments);
    const finalHistory = await jsonRequest(`${testServer.base}/api/tables/${table.id}/recalculations`, { headers });
    assert.equal(finalHistory.status, 200);
    assert.equal(finalHistory.data.recalculations.length, 3);
    assert.equal(Boolean(finalHistory.data.recalculations[0].reverted_at), false);
    assert.equal(Boolean(finalHistory.data.recalculations[1].reverted_at), true);
    assert.equal(Boolean(finalHistory.data.recalculations[2].reverted_at), true);
  } finally {
    await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [[ownerId, otherOwnerId]]);
  }
});
