import { isActiveParticipant } from "./finance.js";

/*
 * Marca ou desmarca o pagamento do saldo restante de um participante ativo
 * após o recálculo vigente. O pagamento original (`participants.paid` e
 * `paid_cents`) nunca é alterado aqui: o valor complementar fica registrado
 * à parte em `participant_remainder_payments` e entra no cálculo do próximo
 * recálculo como valor já recebido.
 */
export async function setRemainderPayment(runner, { table, participant, summary, paid }) {
  if (typeof paid !== "boolean") {
    return { error: "Informe se o restante foi pago.", status: 400 };
  }
  if (!summary?.is_recalculated || !summary.recalculation_id) {
    return { error: "Não há recálculo ativo para alterar o restante.", status: 409 };
  }
  if (!participant) {
    return { error: "Participante não encontrado.", status: 404 };
  }
  if (!isActiveParticipant(participant)) {
    return { error: "Somente participantes ativos podem ter o restante marcado.", status: 409 };
  }

  const entry = (summary.distribution || []).find((item) => item.id === participant.id);
  if (!entry) {
    return { error: "Participante não faz parte do recálculo atual.", status: 409 };
  }

  const dueCents = Math.max(0, Number(entry.due_cents) || 0);
  const quotaCents = Math.max(0, Number(entry.quota_cents) || 0);
  const extraPaidCents = Math.max(0, Number(entry.extra_paid_cents) || 0);
  const originalPaidCents = entry.original_paid_cents !== undefined
    ? Math.max(0, Number(entry.original_paid_cents) || 0)
    : Math.max(0, (Number(entry.paid_cents) || 0) - extraPaidCents);

  if (paid) {
    if (dueCents <= 0) {
      if (extraPaidCents > 0) return { ok: true, changed: false };
      return { error: "Não há saldo restante para marcar como pago.", status: 409 };
    }
    await runner.query(
      `INSERT INTO participant_remainder_payments
         (participant_id, table_id, recalculation_id, amount_cents)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (participant_id, recalculation_id)
       DO UPDATE SET
         amount_cents = CASE
           WHEN participant_remainder_payments.reverted_at IS NULL
             THEN participant_remainder_payments.amount_cents + EXCLUDED.amount_cents
           ELSE EXCLUDED.amount_cents
         END,
         reverted_at = NULL,
         updated_at = now()
       RETURNING *`,
      [participant.id, table.id, summary.recalculation_id, dueCents]
    );
    return { ok: true, changed: true };
  }

  if (extraPaidCents <= 0) {
    return { error: "Não há pagamento do restante para desmarcar.", status: 409 };
  }
  if (dueCents > 0) {
    return { error: "O restante já está pendente.", status: 409 };
  }
  if (originalPaidCents >= quotaCents) {
    return {
      error: "O valor já pago cobre a cota atual; o restante não pode ser desmarcado.",
      status: 409
    };
  }
  await runner.query(
    `UPDATE participant_remainder_payments
        SET reverted_at = now(), updated_at = now()
      WHERE participant_id = $1 AND table_id = $2 AND reverted_at IS NULL`,
    [participant.id, table.id]
  );
  return { ok: true, changed: true };
}
