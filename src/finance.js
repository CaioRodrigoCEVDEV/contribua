/*
 * Regras financeiras das tabelas de contribuição.
 *
 * A tabela guarda apenas um "pago" booleano por participante e um valor de
 * parcela por pessoa (`installment_cents`). O orçamento do evento
 * (`total_goal_cents`) é a meta e nunca é reduzido quando alguém desiste.
 * O saldo restante é dividido somente entre os participantes ativos que ainda
 * não pagaram, em centavos inteiros e sem perder nenhum centavo no arredondamento.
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
 * Retorna todos os indicadores financeiros da tabela. A soma das cotas de
 * `distribution` é exatamente `pending_cents`: a sobra da divisão inteira é
 * distribuída de um centavo entre os primeiros participantes ativos pendentes.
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
  const activePendingParticipants = [];

  for (const participant of list) {
    const isPaid = Boolean(participant?.paid);
    if (isPaid) paidAll += 1;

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
  const receivedCents = paidAll * installmentCents;
  // Eventos antigos podem não ter meta cadastrada; nesse caso o alvo continua
  // sendo o valor original de todos os participantes cadastrados.
  const goalCents = explicitGoalCents > 0 ? explicitGoalCents : list.length * installmentCents;
  const differenceCents = goalCents - receivedCents;
  const pendingCents = Math.max(0, differenceCents);
  const surplusCents = Math.max(0, -differenceCents);

  const baseShareCents = activePending > 0 ? Math.floor(pendingCents / activePending) : 0;
  const remainderCents = activePending > 0 ? pendingCents % activePending : 0;
  const distribution = activePendingParticipants.map((participant, index) => ({
    id: participant?.id ?? null,
    amount_cents: baseShareCents + (index < remainderCents ? 1 : 0)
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
    share_base_cents: baseShareCents,
    share_remainder_cents: remainderCents,
    per_participant_cents: activePending > 0 ? baseShareCents + (remainderCents > 0 ? 1 : 0) : 0,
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
 * - ativo pendente: a cota recalculada do saldo;
 * - quem pagou (ativo ou desistente): o valor histórico da parcela;
 * - desistente que não pagou: zero, pois não gera nova cobrança.
 */
export function participantDueCents(participant, summary) {
  const installmentCents = toCents(summary?.installment_cents);
  if (participant?.paid) return installmentCents;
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
