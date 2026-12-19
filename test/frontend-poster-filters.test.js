import test from "node:test";
import assert from "node:assert/strict";

import { summarizeParticipants, summarizeTable, withParticipantAmounts } from "../src/finance.js";

await import("../public/poster-filters.js");
const {
  filterParticipants,
  normalizeFilter
} = globalThis.ContribuaPosterFilters;

/*
 * Cenário do pedido: 17 cadastrados, 15 ativos, 2 desistentes.
 * 4 ativos pagos, 11 ativos pendentes e 1 desistente que já pagou.
 */
function scenario() {
  const participants = Array.from({ length: 17 }, (_, index) => ({
    id: `p${index}`,
    name: `Pessoa ${index + 1}`,
    // Os cinco primeiros pagaram; depois dois deles desistem.
    paid: index < 5,
    paid_cents: index < 5 ? 5000 : null,
    participation_status: "active",
    note: "",
    position: index
  }));

  participants[0].participation_status = "withdrawn"; // desistente pago
  participants[13].participation_status = "withdrawn"; // desistente pendente
  return participants;
}

function count(participants, filter) {
  return filterParticipants(participants, filter).length;
}

test("resumo conta desistentes pagos usando a regra financeira existente", () => {
  const summary = summarizeParticipants(scenario(), {
    installmentCents: 5000,
    totalGoalCents: 85000
  });

  assert.equal(summary.total, 17);
  assert.equal(summary.active, 15);
  assert.equal(summary.withdrawn, 2);
  assert.equal(summary.active_paid, 4);
  assert.equal(summary.active_pending, 11);
  assert.equal(summary.withdrawn_paid, 1);
  assert.equal(summary.withdrawn_pending, 1);
  assert.equal(summary.paid_all, 5);
});

test("cada indicador filtra exatamente o subconjunto esperado", () => {
  const participants = scenario();

  assert.equal(count(participants, "all"), 17);
  assert.equal(count(participants, "active"), 15);
  assert.equal(count(participants, "withdrawn"), 2);
  assert.equal(count(participants, "active_paid"), 4);
  assert.equal(count(participants, "active_pending"), 11);
  assert.equal(count(participants, "withdrawn_paid"), 1);
  assert.equal(count(participants, "paid_all"), 5);
});

test("pagos (ativos + desistentes) reúne os dois grupos de pagantes", () => {
  const paidAll = filterParticipants(scenario(), "paid_all");

  assert.equal(paidAll.length, 5);
  assert.equal(paidAll.every((p) => p.paid), true);
  assert.equal(paidAll.filter((p) => p.participation_status === "active").length, 4);
  assert.equal(paidAll.filter((p) => p.participation_status === "withdrawn").length, 1);
  assert.deepEqual(
    paidAll.map((p) => p.id),
    ["p0", "p1", "p2", "p3", "p4"]
  );
});

test("desistentes inclui pagos e pendentes", () => {
  const withdrawn = filterParticipants(scenario(), "withdrawn");
  assert.equal(withdrawn.length, 2);
  assert.equal(withdrawn.filter((p) => p.paid).length, 1);
  assert.equal(withdrawn.filter((p) => !p.paid).length, 1);
});

test("desistentes pagos não se misturam com ativos pagos", () => {
  const withdrawnPaid = filterParticipants(scenario(), "withdrawn_paid");
  const activePaid = filterParticipants(scenario(), "active_paid");

  assert.deepEqual(withdrawnPaid.map((p) => p.id), ["p0"]);
  assert.equal(withdrawnPaid.every((p) => p.participation_status === "withdrawn"), true);
  assert.equal(activePaid.every((p) => p.participation_status === "active" && p.paid), true);
  assert.equal(activePaid.some((p) => p.id === "p0"), false);
});

test("filtro não altera a lista original nem sua ordem", () => {
  const participants = scenario();
  const snapshot = structuredClone(participants);
  const filtered = filterParticipants(participants, "active_paid");

  assert.notEqual(filtered, participants);
  assert.deepEqual(participants, snapshot);
  assert.deepEqual(
    filtered.map((p) => p.id),
    ["p1", "p2", "p3", "p4"]
  );
});

test("filtro sem correspondentes devolve lista vazia", () => {
  const participants = scenario().map((participant) => ({
    ...participant,
    participation_status: "active"
  }));
  assert.deepEqual(filterParticipants(participants, "withdrawn_paid"), []);
});

test("filtro desconhecido e ausência de lista voltam ao estado completo", () => {
  const participants = scenario();
  assert.equal(normalizeFilter("inexistente"), "all");
  assert.equal(filterParticipants(participants, "inexistente").length, 17);
  assert.deepEqual(filterParticipants(undefined, "active"), []);
});

test("filtros públicos acompanham o restante pago e o resumo do recálculo", () => {
  const participants = [
    { id: "p1", name: "Ativo pago", position: 0, paid: true, paid_cents: 5000, participation_status: "active" },
    { id: "p2", name: "Complemento parcial", position: 1, paid: false, paid_cents: null, extra_paid_cents: 1000, participation_status: "active" },
    { id: "p3", name: "Complemento total", position: 2, paid: false, paid_cents: null, extra_paid_cents: 5000, participation_status: "active" },
    { id: "p4", name: "Pago parcial", position: 3, paid: true, paid_cents: 1000, participation_status: "active" },
    { id: "p5", name: "Desistente pago", position: 4, paid: true, paid_cents: 5000, participation_status: "withdrawn" },
    { id: "p6", name: "Desistente complemento", position: 5, paid: false, paid_cents: null, extra_paid_cents: 1000, participation_status: "withdrawn" },
    { id: "p7", name: "Ativo pendente", position: 6, paid: false, paid_cents: null, participation_status: "active" }
  ];
  const table = { installment_cents: 5000, total_goal_cents: 35000 };
  const recalculation = {
    id: "recalc-filtros",
    original_total_cents: 35000,
    previous_total_cents: 35000,
    new_total_cents: 18000,
    estorno_cents: 0,
    notes: "Cinco ativos"
  };
  const summary = summarizeTable(table, participants, { recalculation });
  const referenceSummary = summarizeTable(table, participants);
  const rows = withParticipantAmounts(participants, summary, { referenceSummary });
  const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
  // 18.000 entre 5 ativos: 3.600 para cada um.
  assert.equal(byId.p1.remaining_cents, 0);
  assert.equal(byId.p2.remaining_cents, 2600);
  assert.equal(byId.p2.remaining_paid, false);
  assert.equal(byId.p3.remaining_cents, 0);
  assert.equal(byId.p3.remaining_paid, true);
  assert.equal(byId.p4.remaining_cents, 2600);
  assert.equal(byId.p7.remaining_cents, 3600);

  assert.equal(summary.is_recalculated, true);
  assert.equal(summary.active_paid, 2);
  assert.equal(summary.active_pending, 3);
  assert.equal(summary.withdrawn_paid, 2);
  assert.equal(summary.paid_all, 6);

  assert.deepEqual(
    filterParticipants(rows, "active_paid").map((p) => p.id),
    ["p1", "p3"]
  );
  assert.deepEqual(
    filterParticipants(rows, "active_pending").map((p) => p.id),
    ["p2", "p4", "p7"]
  );
  assert.deepEqual(
    filterParticipants(rows, "withdrawn_paid").map((p) => p.id),
    ["p5", "p6"]
  );
  // O pagamento complementar conta como pago mesmo sem marcar o pagamento original.
  assert.deepEqual(
    filterParticipants(rows, "paid_all").map((p) => p.id),
    ["p1", "p2", "p3", "p4", "p5", "p6"]
  );
  for (const filter of ["active_paid", "active_pending", "withdrawn_paid", "paid_all"]) {
    assert.equal(
      filterParticipants(rows, filter).length,
      summary[filter],
      `filtro ${filter} deve bater com o contador do resumo`
    );
  }
});
