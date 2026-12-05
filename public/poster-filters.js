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

  function isPaid(participant) {
    return Boolean(participant && participant.paid);
  }

  const FILTERS = Object.freeze({
    [FILTER_ALL]: () => true,
    [FILTER_ACTIVE]: (participant) => participationStatus(participant) === "active",
    [FILTER_WITHDRAWN]: (participant) => participationStatus(participant) === "withdrawn",
    [FILTER_ACTIVE_PAID]: (participant) => (
      participationStatus(participant) === "active" && isPaid(participant)
    ),
    [FILTER_ACTIVE_PENDING]: (participant) => (
      participationStatus(participant) === "active" && !isPaid(participant)
    ),
    [FILTER_WITHDRAWN_PAID]: (participant) => (
      participationStatus(participant) === "withdrawn" && isPaid(participant)
    ),
    // Pagamentos realizados, somando ativos e desistentes.
    [FILTER_PAID_ALL]: (participant) => isPaid(participant)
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
