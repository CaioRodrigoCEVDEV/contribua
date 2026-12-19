/*
 * Filtros do resumo público de contribuições.
 *
 * A página recebe todos os participantes de uma vez pela API. Estes filtros
 * apenas escolhem quais linhas exibir, sem alterar a lista original nem
 * recalcular nenhum valor financeiro. As regras financeiras continuam
 * centralizadas em src/finance.js.
 */
(function (root) {
  "use strict";

  const FILTER_ALL = "all";
  const FILTER_ACTIVE = "active";
  const FILTER_WITHDRAWN = "withdrawn";
  const FILTER_ACTIVE_PAID = "active_paid";
  const FILTER_ACTIVE_PENDING = "active_pending";
  const FILTER_WITHDRAWN_PAID = "withdrawn_paid";
  const FILTER_PAID_ALL = "paid_all";

  function participationStatus(participant) {
    return participant && participant.participation_status === "withdrawn"
      ? "withdrawn"
      : "active";
  }

  function isRecalculated(participant) {
    return Boolean(participant && participant.is_recalculated);
  }

  function hasExtraPayment(participant) {
    const extra = Number(participant && participant.extra_paid_cents);
    return Number.isFinite(extra) && extra > 0;
  }

  // "pagou algo": inclui o pagamento original e o complementar do restante.
  function hasPayment(participant) {
    if (!participant) return false;
    if (Boolean(participant.paid)) return true;
    return isRecalculated(participant) && hasExtraPayment(participant);
  }

  // Ativo quitado após o recálculo é quem não tem mais saldo restante.
  function isActiveSettled(participant) {
    if (!isRecalculated(participant)) return Boolean(participant && participant.paid);
    if (participant.remaining_cents === undefined || participant.remaining_cents === null) {
      return Boolean(participant.paid);
    }
    return Number(participant.remaining_cents) <= 0;
  }

  // Compatibilidade com o nome anterior: define quem conta como pago.
  function isPaid(participant) {
    return isActiveSettled(participant);
  }

  const FILTERS = Object.freeze({
    [FILTER_ALL]: () => true,
    [FILTER_ACTIVE]: (participant) => participationStatus(participant) === "active",
    [FILTER_WITHDRAWN]: (participant) => participationStatus(participant) === "withdrawn",
    [FILTER_ACTIVE_PAID]: (participant) => (
      participationStatus(participant) === "active" && isActiveSettled(participant)
    ),
    [FILTER_ACTIVE_PENDING]: (participant) => (
      participationStatus(participant) === "active" && !isActiveSettled(participant)
    ),
    [FILTER_WITHDRAWN_PAID]: (participant) => (
      participationStatus(participant) === "withdrawn" && hasPayment(participant)
    ),
    // Pagamentos realizados, somando ativos e desistentes.
    [FILTER_PAID_ALL]: (participant) => hasPayment(participant)
  });

  function normalizeFilter(filter) {
    return Object.prototype.hasOwnProperty.call(FILTERS, filter) ? filter : FILTER_ALL;
  }

  function filterParticipants(participants, filter) {
    const list = Array.isArray(participants) ? participants : [];
    return list.filter(FILTERS[normalizeFilter(filter)]);
  }

  root.ContribuaPosterFilters = {
    FILTERS,
    FILTER_ALL,
    FILTER_ACTIVE,
    FILTER_WITHDRAWN,
    FILTER_ACTIVE_PAID,
    FILTER_ACTIVE_PENDING,
    FILTER_WITHDRAWN_PAID,
    FILTER_PAID_ALL,
    normalizeFilter,
    filterParticipants
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
