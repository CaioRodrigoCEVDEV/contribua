/*
 * Regras financeiras das tabelas de contribuição.
 *
 * A tabela guarda apenas um "pago" booleano por participante e um valor de
 * parcela por pessoa (`installment_cents`). O orçamento do evento
 * (`total_goal_cents`) é a meta e nunca é reduzido quando alguém desiste.
 * O saldo restante é dividido somente entre os participantes ativos que ainda
 * não pagaram. A cota individual é fixa e arredondada para cima, para que todos
 * vejam o mesmo valor.
 */

export const PARTICIPATION_ACTIVE = "active";
export const PARTICIPATION_WITHDRAWN = "withdrawn";
export const PARTICIPATION_STATUSES = Object.freeze([
  PARTICIPATION_ACTIVE,
  PARTICIPATION_WITHDRAWN
]);

function toCents(value) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function normalizeParticipationStatus(value, fallback = PARTICIPATION_ACTIVE) {
  const status = typeof value === "string" ? value.trim().toLowerCase() : "";
  return PARTICIPATION_STATUSES.includes(status) ? status : fallback;
}

export function isValidParticipationStatus(value) {
  return typeof value === "string"
    && PARTICIPATION_STATUSES.includes(value.trim().toLowerCase());
}

export function isActiveParticipant(participant) {
  return normalizeParticipationStatus(participant?.participation_status) === PARTICIPATION_ACTIVE;
}

/*
 * Valor efetivamente pago pelo participante. Registros antigos, sem
 * `paid_cents`, continuam valendo o valor da parcela da tabela.
 */
export function participantPaidCents(participant, installmentCents = 0) {
  if (!participant?.paid) return 0;
  if (participant.paid_cents !== null && participant.paid_cents !== undefined && participant.paid_cents !== "") {
    return toCents(participant.paid_cents);
  }
  return toCents(installmentCents);
}

/*
 * Retorna todos os indicadores financeiros da tabela. Cada ativo pendente
 * recebe a mesma cota: `ceil(saldo / quantidade)`. Quando a divisão não é
 * exata, a soma das cotas ultrapassa o saldo em poucos centavos.
 */
export function summarizeParticipants(participants = [], options = {}) {
  const list = Array.isArray(participants) ? participants : [];
  const installmentCents = toCents(options.installmentCents);
  const explicitGoalCents = toCents(options.totalGoalCents);

  let active = 0;
  let withdrawn = 0;
  let paidAll = 0;
  let activePaid = 0;
  let withdrawnPaid = 0;
  let receivedCents = 0;
  const activePendingParticipants = [];

  for (const participant of list) {
    const isPaid = Boolean(participant?.paid);
    if (isPaid) {
      paidAll += 1;
      // Usa o valor congelado no momento do pagamento; registros antigos
      // continuam caindo no valor da parcela da tabela.
      receivedCents += participantPaidCents(participant, installmentCents);
    }

    if (isActiveParticipant(participant)) {
      active += 1;
      if (isPaid) activePaid += 1;
      else activePendingParticipants.push(participant);
    } else {
      withdrawn += 1;
      if (isPaid) withdrawnPaid += 1;
    }
  }

  const activePending = activePendingParticipants.length;
  const withdrawnPending = withdrawn - withdrawnPaid;
  // Eventos antigos podem não ter meta cadastrada; nesse caso o alvo continua
  // sendo o valor original de todos os participantes cadastrados.
  const goalCents = explicitGoalCents > 0 ? explicitGoalCents : list.length * installmentCents;
  const differenceCents = goalCents - receivedCents;
  const pendingCents = Math.max(0, differenceCents);
  const surplusCents = Math.max(0, -differenceCents);

  /*
   * Valor fixo para todos: arredonda a cota para cima. Quando a divisão não é
   * exata, a arrecadação pode ultrapassar o saldo em poucos centavos, mas
   * ninguém fica com um valor diferente dos demais.
   */
  const perParticipantCents = activePending > 0
    ? Math.ceil(pendingCents / activePending)
    : 0;
  const distribution = activePendingParticipants.map((participant) => ({
    id: participant?.id ?? null,
    amount_cents: perParticipantCents
  }));

  return {
    total: list.length,
    active,
    withdrawn,
    // Contadores exibidos na interface: apenas quem continua no evento.
    paid: activePaid,
    pending: activePending,
    paid_all: paidAll,
    active_paid: activePaid,
    active_pending: activePending,
    withdrawn_paid: withdrawnPaid,
    withdrawn_pending: withdrawnPending,
    installment_cents: installmentCents,
    goal_cents: goalCents,
    total_goal_cents: explicitGoalCents,
    received_cents: receivedCents,
    pending_cents: pendingCents,
    surplus_cents: surplusCents,
    has_active_pending: activePending > 0,
    is_complete: list.length > 0 && activePending === 0 && pendingCents === 0,
    share_base_cents: perParticipantCents,
    share_remainder_cents: 0,
    per_participant_cents: perParticipantCents,
    distribution_total_cents: perParticipantCents * activePending,
    rounding_cents: perParticipantCents * activePending - pendingCents,
    distribution
  };
}

export function summarizeTable(table, participants) {
  return summarizeParticipants(participants, {
    installmentCents: table?.installment_cents,
    totalGoalCents: table?.total_goal_cents
  });
}

/*
 * Valor exibido na linha do participante:
 * - ativo pendente: a cota fixa recalculada do saldo;
 * - quem pagou (ativo ou desistente): o valor efetivamente pago;
 * - desistente que não pagou: zero, pois não gera nova cobrança.
 */
export function participantDueCents(participant, summary) {
  const installmentCents = toCents(summary?.installment_cents);
  if (participant?.paid) return participantPaidCents(participant, installmentCents);
  if (!isActiveParticipant(participant)) return 0;
  const entry = (summary?.distribution || []).find((item) => item.id === participant?.id);
  return entry ? entry.amount_cents : 0;
}

export function withParticipantAmounts(participants = [], summary) {
  return (Array.isArray(participants) ? participants : []).map((participant) => ({
    ...participant,
    participation_status: normalizeParticipationStatus(participant?.participation_status),
    due_cents: participantDueCents(participant, summary)
  }));
}
