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

function toNonNegativeCents(value) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function compareText(a, b) {
  const sa = String(a ?? "");
  const sb = String(b ?? "");
  if (sa < sb) return -1;
  if (sa > sb) return 1;
  return 0;
}

function compareRecalcParticipants(a, b) {
  const posA = Number(a?.position);
  const posB = Number(b?.position);
  const safePosA = Number.isFinite(posA) ? posA : 0;
  const safePosB = Number.isFinite(posB) ? posB : 0;
  if (safePosA !== safePosB) return safePosA - safePosB;
  const byName = compareText(a?.name, b?.name);
  if (byName !== 0) return byName;
  return compareText(a?.id, b?.id);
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
 * Divide um total em centavos inteiros entre `count` pessoas sem perder
 * nenhum centavo. Os `resto` primeiros recebem um centavo a mais; a ordem
 * recebida (já determinística) define quem recebe. A soma é sempre exata.
 */
export function distributeCents(totalCents, count) {
  const total = toNonNegativeCents(totalCents);
  const n = Math.trunc(Number(count));
  if (!Number.isFinite(n) || n <= 0) return [];
  const base = Math.floor(total / n);
  const remainder = total - base * n;
  return Array.from({ length: n }, (_, index) => base + (index < remainder ? 1 : 0));
}

/*
 * Plano de recálculo de contribuições.
 *
 * - Somente participantes ativos entram na divisão; desistentes são ignorados
 *   (nem recebem nova cobrança, nem entram no total já recebido do novo alvo).
 * - O novo total é dividido em centavos inteiros entre os ativos, de forma
 *   determinística e com soma exata.
 * - O que cada pessoa já pagou é abatido da própria cota. O saldo a pagar é
 *   `max(0, cota - pago)`; quem pagou mais que a cota fica com saldo zero.
 * - Estornos/despesas adicionais são apenas registrados (não são pagamento de
 *   ninguém e não entram no total recebido dos ativos).
 */
export function calculateRecalculation(participants = [], options = {}) {
  const list = Array.isArray(participants) ? participants : [];
  const installmentCents = toCents(options.installmentCents);
  const newTotalCents = toNonNegativeCents(options.newTotalCents);
  const estornoCents = toNonNegativeCents(options.estornoCents);
  const originalTotalCents = toNonNegativeCents(options.originalTotalCents);
  const previousTotalCents = toNonNegativeCents(options.previousTotalCents);

  const activeParticipants = list
    .filter((participant) => isActiveParticipant(participant))
    .map((participant, index) => ({ participant, index }))
    .sort((a, b) => compareRecalcParticipants(a.participant, b.participant) || a.index - b.index)
    .map((item) => item.participant);
  const withdrawnParticipants = list.filter((participant) => !isActiveParticipant(participant));

  const activeCount = activeParticipants.length;
  const quotas = distributeCents(newTotalCents, activeCount);
  const quotaBaseCents = activeCount > 0 ? Math.floor(newTotalCents / activeCount) : 0;
  const quotaRemainderCents = activeCount > 0 ? newTotalCents - quotaBaseCents * activeCount : 0;
  const perParticipantCents = activeCount > 0 ? Math.ceil(newTotalCents / activeCount) : 0;

  let paidTotalCents = 0;
  let appliedPaidTotalCents = 0;
  let remainingTotalCents = 0;
  const distribution = activeParticipants.map((participant, index) => {
    const quotaCents = quotas[index] || 0;
    const originalPaidCents = participantPaidCents(participant, installmentCents);
    // O pagamento complementar do restante (de recálculos anteriores) também
    // é dinheiro recebido e abate a cota, sem alterar o pago original.
    const extraPaidCents = toNonNegativeCents(participant?.extra_paid_cents);
    const paidCents = originalPaidCents + extraPaidCents;
    const appliedPaidCents = Math.min(paidCents, quotaCents);
    const dueCents = Math.max(0, quotaCents - paidCents);
    paidTotalCents += paidCents;
    appliedPaidTotalCents += appliedPaidCents;
    remainingTotalCents += dueCents;
    return {
      id: participant?.id ?? null,
      name: String(participant?.name ?? ""),
      participation_status: PARTICIPATION_ACTIVE,
      paid: Boolean(participant?.paid),
      quota_cents: quotaCents,
      original_paid_cents: originalPaidCents,
      extra_paid_cents: extraPaidCents,
      paid_cents: paidCents,
      applied_paid_cents: appliedPaidCents,
      due_cents: dueCents
    };
  });

  let withdrawnPaidCents = 0;
  for (const participant of withdrawnParticipants) {
    if (participant?.paid) withdrawnPaidCents += participantPaidCents(participant, installmentCents);
  }

  return {
    original_total_cents: originalTotalCents,
    previous_total_cents: previousTotalCents,
    new_total_cents: newTotalCents,
    estorno_cents: estornoCents,
    active_count: activeCount,
    withdrawn_count: withdrawnParticipants.length,
    withdrawn_paid_cents: withdrawnPaidCents,
    quota_base_cents: quotaBaseCents,
    quota_remainder_cents: quotaRemainderCents,
    per_participant_cents: perParticipantCents,
    paid_total_cents: paidTotalCents,
    applied_paid_total_cents: appliedPaidTotalCents,
    remaining_total_cents: remainingTotalCents,
    surplus_cents: Math.max(0, paidTotalCents - appliedPaidTotalCents),
    distribution_total_cents: distribution.reduce((sum, entry) => sum + entry.quota_cents, 0),
    pending_total_cents: remainingTotalCents,
    notes: String(options.notes ?? ""),
    distribution
  };
}

export function summarizeParticipants(participants = [], options = {}) {
  if (options.recalculation) return summarizeWithRecalculation(participants, options);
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

function summarizeWithRecalculation(participants = [], options = {}) {
  const list = Array.isArray(participants) ? participants : [];
  const recalc = options.recalculation || {};
  const installmentCents = toCents(options.installmentCents);
  const explicitGoalCents = toCents(options.totalGoalCents);

  const plan = calculateRecalculation(list, {
    installmentCents,
    newTotalCents: recalc.new_total_cents ?? recalc.newTotalCents,
    estornoCents: recalc.estorno_cents ?? recalc.estornoCents,
    originalTotalCents: recalc.original_total_cents ?? recalc.originalTotalCents ?? explicitGoalCents,
    previousTotalCents: recalc.previous_total_cents ?? recalc.previousTotalCents,
    notes: recalc.notes
  });

  const entryById = new Map(plan.distribution.map((entry) => [entry.id, entry]));
  let active = 0;
  let withdrawn = 0;
  let paidAll = 0;
  let withdrawnPaid = 0;
  let activePending = 0;
  let activePaid = 0;

  for (const participant of list) {
    const extraPaidCents = toNonNegativeCents(participant?.extra_paid_cents);
    const hasPayment = Boolean(participant?.paid) || extraPaidCents > 0;
    if (hasPayment) paidAll += 1;
    if (isActiveParticipant(participant)) {
      active += 1;
      const entry = entryById.get(participant?.id);
      if ((entry?.due_cents ?? 0) > 0) activePending += 1;
      else activePaid += 1;
    } else {
      withdrawn += 1;
      if (hasPayment) withdrawnPaid += 1;
    }
  }

  const goalCents = plan.new_total_cents;
  const receivedCents = plan.applied_paid_total_cents;
  const pendingCents = plan.remaining_total_cents;
  const distribution = plan.distribution.map((entry) => ({
    id: entry.id,
    amount_cents: entry.due_cents,
    quota_cents: entry.quota_cents,
    original_paid_cents: entry.original_paid_cents,
    extra_paid_cents: entry.extra_paid_cents,
    applied_paid_cents: entry.applied_paid_cents,
    paid_cents: entry.paid_cents,
    due_cents: entry.due_cents
  }));

  return {
    total: list.length,
    active,
    withdrawn,
    paid: activePaid,
    pending: activePending,
    paid_all: paidAll,
    active_paid: activePaid,
    active_pending: activePending,
    withdrawn_paid: withdrawnPaid,
    withdrawn_pending: withdrawn - withdrawnPaid,
    installment_cents: installmentCents,
    goal_cents: goalCents,
    total_goal_cents: goalCents,
    original_goal_cents: explicitGoalCents,
    new_total_cents: goalCents,
    estorno_cents: plan.estorno_cents,
    received_cents: receivedCents,
    pending_cents: pendingCents,
    remaining_total_cents: pendingCents,
    paid_total_cents: plan.paid_total_cents,
    applied_paid_total_cents: receivedCents,
    surplus_cents: plan.surplus_cents,
    has_active_pending: activePending > 0,
    is_complete: active > 0 && activePending === 0 && pendingCents === 0,
    share_base_cents: plan.quota_base_cents,
    share_remainder_cents: plan.quota_remainder_cents,
    per_participant_cents: plan.per_participant_cents,
    distribution_total_cents: plan.distribution_total_cents,
    rounding_cents: 0,
    distribution,
    is_recalculated: true,
    recalculation_id: recalc.id ?? null,
    recalculation: {
      id: recalc.id ?? null,
      created_at: recalc.created_at ?? null,
      original_total_cents: recalc.original_total_cents ?? plan.original_total_cents,
      previous_total_cents: recalc.previous_total_cents ?? plan.previous_total_cents,
      new_total_cents: goalCents,
      estorno_cents: plan.estorno_cents,
      active_count: plan.active_count,
      quota_base_cents: plan.quota_base_cents,
      quota_remainder_cents: plan.quota_remainder_cents,
      per_participant_cents: plan.per_participant_cents,
      paid_total_cents: plan.paid_total_cents,
      remaining_total_cents: plan.remaining_total_cents,
      notes: String(recalc.notes ?? "")
    }
  };
}

export function summarizeTable(table, participants, options = {}) {
  return summarizeParticipants(participants, {
    installmentCents: table?.installment_cents,
    totalGoalCents: table?.total_goal_cents,
    recalculation: options.recalculation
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
  if (summary?.is_recalculated) {
    // Desistente não gera nova cobrança; se já pagou, mantém o valor histórico.
    if (!isActiveParticipant(participant)) {
      return participant?.paid ? participantPaidCents(participant, installmentCents) : 0;
    }
    // No recálculo, mesmo quem já pagou algo pode continuar devendo a diferença
    // entre a nova cota e o valor efetivamente pago.
    const entry = (summary?.distribution || []).find((item) => item.id === participant?.id);
    if (!entry) return 0;
    return entry.due_cents ?? entry.amount_cents ?? 0;
  }
  if (participant?.paid) return participantPaidCents(participant, installmentCents);
  if (!isActiveParticipant(participant)) return 0;
  const entry = (summary?.distribution || []).find((item) => item.id === participant?.id);
  return entry ? entry.amount_cents : 0;
}

/*
 * Quanto um participante representa no total da tabela no momento da
 * exclusão. Remover esse valor da meta preserva a cota dos demais pendentes:
 * ninguém precisa pagar mais porque alguém foi cadastrado por engano.
 * Desistente sem pagamento não compõe o total e, portanto, vale zero.
 */
export function participantRemovalCents(participant, summary) {
  if (!participant || !summary) return 0;
  const installmentCents = toCents(summary.installment_cents);
  if (summary.is_recalculated) {
    if (!isActiveParticipant(participant)) return 0;
    const entry = (summary.distribution || []).find((item) => item.id === participant.id);
    if (!entry) return 0;
    if (entry.quota_cents !== undefined && entry.quota_cents !== null) {
      return toNonNegativeCents(entry.quota_cents);
    }
    return toNonNegativeCents(entry.due_cents ?? entry.amount_cents);
  }
  if (participant.paid) return participantPaidCents(participant, installmentCents);
  if (!isActiveParticipant(participant)) return 0;
  const entry = (summary.distribution || []).find((item) => item.id === participant.id);
  return toNonNegativeCents(entry?.amount_cents ?? 0);
}

export function withParticipantAmounts(participants = [], summary, options = {}) {
  const referenceSummary = options.referenceSummary || null;
  return (Array.isArray(participants) ? participants : []).map((participant) => {
    const dueCents = participantDueCents(participant, summary);
    const paidAmountCents = participant?.paid
      ? participantPaidCents(participant, summary?.installment_cents)
      : 0;
    const extraPaidCents = toNonNegativeCents(participant?.extra_paid_cents);
    const totalPaidCents = paidAmountCents + extraPaidCents;
    const active = isActiveParticipant(participant);
    let referenceCents = dueCents;
    if (referenceSummary) {
      referenceCents = participantDueCents(participant, referenceSummary);
    } else if (summary?.is_recalculated) {
      // Sem o resumo original, preserva ao menos o valor pago como referência.
      referenceCents = participant?.paid ? paidAmountCents : dueCents;
    }
    let remainingCents;
    if (summary?.is_recalculated) {
      // Desistente não recebe nova cobrança; ativo deve a diferença da cota.
      remainingCents = active ? dueCents : 0;
    } else {
      remainingCents = participant?.paid || !active ? 0 : dueCents;
    }
    const entry = summary?.is_recalculated
      ? (summary.distribution || []).find((item) => item.id === participant?.id)
      : null;
    const recalculatedActive = Boolean(summary?.is_recalculated && active);
    const quotaCents = recalculatedActive
      ? Math.max(0, Number(entry?.quota_cents) || 0)
      : 0;
    const remainingPaid = Boolean(
      recalculatedActive && remainingCents === 0 && extraPaidCents > 0
    );
    const canMarkRemaining = Boolean(recalculatedActive && remainingCents > 0);
    const canUnmarkRemaining = Boolean(
      remainingPaid && paidAmountCents < quotaCents
    );
    return {
      ...participant,
      participation_status: normalizeParticipationStatus(participant?.participation_status),
      due_cents: dueCents,
      paid_amount_cents: paidAmountCents,
      extra_paid_cents: extraPaidCents,
      total_paid_cents: totalPaidCents,
      quota_cents: quotaCents,
      is_recalculated: Boolean(summary?.is_recalculated),
      reference_cents: referenceCents,
      remaining_cents: remainingCents,
      remaining_paid: remainingPaid,
      can_mark_remaining: canMarkRemaining,
      can_unmark_remaining: canUnmarkRemaining
    };
  });
}
