import test from "node:test";
import assert from "node:assert/strict";

import { summarizeParticipants } from "../src/finance.js";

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
