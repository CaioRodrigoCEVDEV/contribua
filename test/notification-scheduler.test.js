import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET ||= "notification-scheduler-test-secret";
process.env.DATABASE_URL ||= "postgres://postgres:postgres@127.0.0.1:5432/contribua_test";

const { CrmSendError } = await import("../src/crm.js");
const { generateReminderContent } = await import("../src/notification-message.js");
const { runNotificationSweep } = await import("../src/notification-scheduler.js");

function toDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function createFakeStore(events, participantsByTable = {}) {
  const byKey = new Map();
  const byId = new Map();
  let sequence = 0;

  const store = {
    events,
    deliveries: byId,
    async listEnabledEvents() {
      return events.filter((event) => event.enabled && !event.paused);
    },
    async loadParticipants(tableId) {
      return participantsByTable[tableId] || [];
    },
    async recentSentMessages(tableId) {
      return [...byId.values()]
        .filter((delivery) => delivery.table_id === tableId && delivery.status === "sent" && delivery.message)
        .map((delivery) => delivery.message)
        .slice(-5);
    },
    async claimDelivery(record) {
      await Promise.resolve(); // simula uma ida ao banco entre duas instâncias
      if (byKey.has(record.dedupe_key)) {
        return { delivery: { ...byKey.get(record.dedupe_key) }, created: false };
      }
      const row = {
        id: `delivery-${++sequence}`,
        ...record,
        status: "pending",
        message: "",
        message_source: "fallback",
        ai_error: "",
        attempt_count: 0,
        unknown_result: false,
        error: "",
        next_attempt_at: null,
        started_at: null,
        finished_at: null,
        created_at: new Date("2026-12-17T12:00:00Z"),
        crm_idempotency_key: randomUUID()
      };
      byKey.set(record.dedupe_key, row);
      byId.set(row.id, row);
      return { delivery: { ...row }, created: true };
    },
    async markProcessing(id, { now, maxAttempts }) {
      const row = byId.get(id);
      if (!row || row.unknown_result || row.attempt_count >= maxAttempts) return null;
      const next = toDate(row.next_attempt_at);
      const allowed = row.status === "pending"
        || (row.status === "failed" && next && next.getTime() <= now.getTime());
      if (!allowed) return null;
      row.status = "processing";
      row.attempt_count += 1;
      row.started_at = now;
      row.next_attempt_at = null;
      row.finished_at = null;
      return { ...row };
    },
    async markSent(id, { message, messageSource, aiError, execution, now }) {
      const row = byId.get(id);
      Object.assign(row, {
        status: "sent",
        message,
        message_source: messageSource,
        ai_error: aiError || "",
        error: "",
        crm_execution_id: execution?.execution_id || null,
        crm_message_id: execution?.external_message_id || null,
        unknown_result: false,
        next_attempt_at: null,
        finished_at: now
      });
      return { ...row };
    },
    async markCrmProcessing(id, { message, messageSource, aiError, execution }) {
      const row = byId.get(id);
      Object.assign(row, {
        status: "processing",
        message,
        message_source: messageSource,
        ai_error: aiError || "",
        crm_execution_id: execution?.execution_id || null
      });
      return { ...row };
    },
    async markFailed(id, { message, messageSource, aiError, error, unknownResult, nextAttemptAt, now }) {
      const row = byId.get(id);
      Object.assign(row, {
        status: "failed",
        message: message || row.message,
        message_source: messageSource || row.message_source,
        ai_error: aiError || "",
        error,
        unknown_result: Boolean(unknownResult),
        next_attempt_at: nextAttemptAt,
        finished_at: nextAttemptAt ? null : now
      });
      return { ...row };
    },
    async recoverStale(before) {
      let recovered = 0;
      for (const row of byId.values()) {
        if (row.status !== "processing") continue;
        const started = toDate(row.started_at) || toDate(row.created_at);
        if (started && started.getTime() < before.getTime()) {
          row.status = "failed";
          row.unknown_result = true;
          row.error = "Execução interrompida durante o envio.";
          row.next_attempt_at = null;
          recovered += 1;
        }
      }
      return recovered;
    },
    async touchRun() {}
  };
  return store;
}

function participants({ total = 5, paid = 0, withdrawn = 0 } = {}) {
  return Array.from({ length: total }, (_, index) => ({
    id: `p${index}`,
    name: `Pessoa ${index + 1}`,
    paid: index < paid,
    paid_cents: index < paid ? 5000 : null,
    participation_status: index < withdrawn ? "withdrawn" : "active",
    note: "",
    position: index
  }));
}

function makeEvent(overrides = {}) {
  return {
    table_id: "table-1",
    slug: "natal-2026",
    title: "Natal 2026",
    subtitle: "Festa da família",
    installment_due: "24/12/2026",
    installment_cents: 5000,
    total_goal_cents: 25000,
    pix_name: "Maria Recebedora",
    pix_key: "maria@example.com",
    event_status: "active",
    user_id: "user-1",
    enabled: true,
    paused: false,
    schedule_mode: "fixed",
    frequency: "daily",
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    fixed_periods: ["manha", "tarde", "noite"],
    morning_time: "09:00",
    afternoon_time: "14:00",
    evening_time: "19:00",
    reminder_days: [7, 5, 3, 2, 1, 0],
    timezone: "America/Sao_Paulo",
    rotation_anchor_date: "2026-12-17",
    settings_created_at: "2026-12-01T00:00:00Z",
    crm_enabled: true,
    crm_endpoint_url: "https://8.8.8.8/api/integrations/webhooks/11111111-1111-4111-8111-111111111111/execute",
    crm_secret: "encrypted-secret",
    crm_send_image: true,
    openai_key: "",
    openai_model: "",
    openai_base_url: "",
    ...overrides
  };
}

function createCrm(handler) {
  const calls = [];
  async function crmSend(options) {
    calls.push(options);
    return handler(options, calls.length);
  }
  return { calls, crmSend };
}

const successHandler = () => ({ status: "success", execution: { execution_id: "exec-1", external_message_id: "wamid-1" } });
const decrypt = (value) => (value ? "secret" : "");
const baseOptions = {
  decrypt,
  publicBaseUrl: "https://contribua.test",
  graceMinutes: 20,
  maxAttempts: 3,
  retryDelayMinutes: 5,
  logger: { info() {}, warn() {}, error() {} }
};

test("envia pela manhã e não duplica em uma segunda varredura", async () => {
  const event = makeEvent();
  const store = createFakeStore([event], { "table-1": participants() });
  const { calls, crmSend } = createCrm(successHandler);
  const now = new Date("2026-12-17T12:00:00Z"); // 09:00 em São Paulo

  const first = await runNotificationSweep({ ...baseOptions, now, store, crmSend });
  assert.equal(first.sent, 1);
  assert.equal(calls.length, 1);

  const delivery = [...store.deliveries.values()][0];
  assert.equal(delivery.status, "sent");
  assert.equal(delivery.period, "manha");
  assert.equal(delivery.stage, "7d");
  assert.equal(delivery.participants_active, 5);
  assert.equal(delivery.participants_pending, 5);
  assert.equal(delivery.received_cents, 0);
  assert.equal(delivery.pending_cents, 25000);
  assert.match(delivery.message, /Bom dia/);
  assert.match(delivery.message, /💰 PIX: maria@example\.com/);
  assert.match(delivery.message, /https:\/\/contribua\.test\/t\/natal-2026/);
  assert.equal(delivery.message.includes("Pessoa 1"), false);
  assert.match(calls[0].idempotencyKey, /^[0-9a-f-]{36}$/i);

  const second = await runNotificationSweep({ ...baseOptions, now, store, crmSend });
  assert.equal(second.sent, 0);
  assert.equal(calls.length, 1);
  assert.equal(store.deliveries.size, 1);
});

test("envia à tarde e à noite apenas nos horários configurados", async () => {
  const afternoonEvent = makeEvent();
  const afternoonStore = createFakeStore([afternoonEvent], { "table-1": participants() });
  const afternoonCrm = createCrm(successHandler);
  const afternoon = await runNotificationSweep({
    ...baseOptions,
    now: new Date("2026-12-17T17:00:00Z"), // 14:00 em SP
    store: afternoonStore,
    crmSend: afternoonCrm.crmSend
  });
  assert.equal(afternoon.sent, 1);
  assert.equal([...afternoonStore.deliveries.values()][0].period, "tarde");
  assert.match([...afternoonStore.deliveries.values()][0].message, /Boa tarde/);

  const nightEvent = makeEvent({ table_id: "table-2", slug: "natal-noite" });
  const nightStore = createFakeStore([nightEvent], { "table-2": participants() });
  const nightCrm = createCrm(successHandler);
  const night = await runNotificationSweep({
    ...baseOptions,
    now: new Date("2026-12-17T22:00:00Z"), // 19:00 em SP
    store: nightStore,
    crmSend: nightCrm.crmSend
  });
  assert.equal(night.sent, 1);
  assert.equal([...nightStore.deliveries.values()][0].period, "noite");
  assert.match([...nightStore.deliveries.values()][0].message, /Boa noite/);
});

test("respeita o horário configurado pelo usuário, não o horário padrão", async () => {
  const event = makeEvent({
    schedule_mode: "fixed",
    fixed_periods: ["manha"],
    morning_time: "10:30"
  });

  const defaultStore = createFakeStore([event], { "table-1": participants() });
  const defaultCrm = createCrm(successHandler);
  const atDefaultTime = await runNotificationSweep({
    ...baseOptions,
    now: new Date("2026-12-17T12:00:00Z"), // 09:00 em SP (padrão antigo)
    store: defaultStore,
    crmSend: defaultCrm.crmSend
  });
  assert.equal(atDefaultTime.sent, 0);
  assert.equal(defaultCrm.calls.length, 0);
  assert.equal(defaultStore.deliveries.size, 0);

  const customStore = createFakeStore([event], { "table-1": participants() });
  const customCrm = createCrm(successHandler);
  const atCustomTime = await runNotificationSweep({
    ...baseOptions,
    now: new Date("2026-12-17T13:30:00Z"), // 10:30 em SP
    store: customStore,
    crmSend: customCrm.crmSend
  });
  assert.equal(atCustomTime.sent, 1);
  assert.equal(customCrm.calls.length, 1);
  assert.equal([...customStore.deliveries.values()][0].period, "manha");
});

test("rodízio escolhe o período do dia conforme o primeiro dia configurado", async () => {
  const event = makeEvent({ schedule_mode: "rotation", rotation_anchor_date: "2026-12-17" });
  const store = createFakeStore([event], { "table-1": participants() });
  const { crmSend } = createCrm(successHandler);

  const morning = await runNotificationSweep({
    ...baseOptions,
    now: new Date("2026-12-17T12:00:00Z"),
    store,
    crmSend
  });
  assert.equal(morning.sent, 1);
  assert.equal([...store.deliveries.values()][0].period, "manha");

  const afternoonEvent = makeEvent({
    schedule_mode: "rotation",
    rotation_anchor_date: "2026-12-17",
    installment_due: "25/12/2026"
  });
  const afternoonStore = createFakeStore([afternoonEvent], { "table-1": participants() });
  const afternoon = await runNotificationSweep({
    ...baseOptions,
    now: new Date("2026-12-18T17:00:00Z"), // segundo dia do rodízio, 14:00
    store: afternoonStore,
    crmSend: createCrm(successHandler).crmSend
  });
  assert.equal(afternoon.sent, 1);
  assert.equal([...afternoonStore.deliveries.values()][0].period, "tarde");
});

test("não envia em dia da semana não permitido", async () => {
  // 20/12/2026 é domingo e vence em 7 dias (27/12).
  const event = makeEvent({
    installment_due: "27/12/2026",
    frequency: "weekdays",
    weekdays: [1, 2, 3, 4, 5]
  });
  const store = createFakeStore([event], { "table-1": participants() });
  const { calls, crmSend } = createCrm(successHandler);
  const result = await runNotificationSweep({
    ...baseOptions,
    now: new Date("2026-12-20T12:00:00Z"),
    store,
    crmSend
  });
  assert.equal(result.sent, 0);
  assert.equal(result.skipped, 1);
  assert.equal(calls.length, 0);
  assert.equal(store.deliveries.size, 0);

  const allowedEvent = makeEvent({
    installment_due: "27/12/2026",
    frequency: "weekdays",
    weekdays: [0]
  });
  const allowedStore = createFakeStore([allowedEvent], { "table-1": participants() });
  const allowed = await runNotificationSweep({
    ...baseOptions,
    now: new Date("2026-12-20T12:00:00Z"),
    store: allowedStore,
    crmSend: createCrm(successHandler).crmSend
  });
  assert.equal(allowed.sent, 1);
});

test("não envia com agendamento pausado ou desativado", async () => {
  const paused = makeEvent({ paused: true });
  const disabled = makeEvent({ enabled: false });
  const store = createFakeStore([paused, disabled], {
    "table-1": participants()
  });
  const { calls, crmSend } = createCrm(successHandler);
  const result = await runNotificationSweep({
    ...baseOptions,
    now: new Date("2026-12-17T12:00:00Z"),
    store,
    crmSend
  });
  assert.equal(result.sent, 0);
  assert.equal(calls.length, 0);
  assert.equal(store.deliveries.size, 0);
});

test("não envia para evento encerrado ou cancelado", async () => {
  for (const event_status of ["completed", "cancelled"]) {
    const event = makeEvent({ event_status });
    const store = createFakeStore([event], { "table-1": participants() });
    const { calls, crmSend } = createCrm(successHandler);
    const result = await runNotificationSweep({
      ...baseOptions,
      now: new Date("2026-12-17T12:00:00Z"),
      store,
      crmSend
    });
    assert.equal(result.sent, 0, event_status);
    assert.equal(result.skipped, 1, event_status);
    assert.equal(calls.length, 0, event_status);
    assert.equal(store.deliveries.size, 0, event_status);
  }
});

test("interrompe quando todos os ativos já pagaram ou não há ativos pendentes", async () => {
  const paidEvent = makeEvent();
  const paidStore = createFakeStore([paidEvent], { "table-1": participants({ paid: 5 }) });
  const paidCrm = createCrm(successHandler);
  const paid = await runNotificationSweep({
    ...baseOptions,
    now: new Date("2026-12-17T12:00:00Z"),
    store: paidStore,
    crmSend: paidCrm.crmSend
  });
  assert.equal(paid.sent, 0);
  assert.equal(paid.skipped, 1);
  assert.equal(paidCrm.calls.length, 0);

  const withdrawnEvent = makeEvent();
  const withdrawnStore = createFakeStore([withdrawnEvent], {
    "table-1": participants({ total: 5, withdrawn: 5 })
  });
  const withdrawnCrm = createCrm(successHandler);
  const withdrawn = await runNotificationSweep({
    ...baseOptions,
    now: new Date("2026-12-17T12:00:00Z"),
    store: withdrawnStore,
    crmSend: withdrawnCrm.crmSend
  });
  assert.equal(withdrawn.sent, 0);
  assert.equal(withdrawnCrm.calls.length, 0);
});

test("não inicia a contagem sem data de vencimento válida", async () => {
  for (const installment_due of ["", "data inválida", "31/02/2026"]) {
    const event = makeEvent({ installment_due });
    const store = createFakeStore([event], { "table-1": participants() });
    const { calls, crmSend } = createCrm(successHandler);
    const result = await runNotificationSweep({
      ...baseOptions,
      now: new Date("2026-12-17T12:00:00Z"),
      store,
      crmSend
    });
    assert.equal(result.sent, 0, installment_due);
    assert.equal(calls.length, 0, installment_due);
  }
});

test("usa fallback quando a IA está indisponível", async () => {
  const event = makeEvent({ openai_key: "encrypted-ai-key" });
  const store = createFakeStore([event], { "table-1": participants() });
  const { calls, crmSend } = createCrm(successHandler);
  const result = await runNotificationSweep({
    ...baseOptions,
    now: new Date("2026-12-17T12:00:00Z"),
    store,
    crmSend,
    generateContent: (options) => generateReminderContent({
      ...options,
      aiGenerate: async () => { throw new Error("IA fora do ar"); }
    })
  });
  assert.equal(result.sent, 1);
  assert.equal(calls.length, 1);
  const delivery = [...store.deliveries.values()][0];
  assert.equal(delivery.status, "sent");
  assert.equal(delivery.message_source, "fallback");
  assert.match(delivery.ai_error, /fora do ar/);
});

test("falha conhecida é repetida com a mesma chave de idempotência", async () => {
  const event = makeEvent();
  const store = createFakeStore([event], { "table-1": participants() });
  const { calls, crmSend } = createCrm((options, attempt) => {
    if (attempt === 1) {
      throw new CrmSendError("CRM_RATE_LIMITED", "Limite excedido.", 429, {
        keepIdempotencyKey: true,
        idempotencyKey: options.idempotencyKey
      });
    }
    return { status: "success", execution: { execution_id: "exec-retry" } };
  });

  const first = await runNotificationSweep({
    ...baseOptions,
    now: new Date("2026-12-17T12:00:00Z"),
    store,
    crmSend
  });
  assert.equal(first.failed, 1);
  let delivery = [...store.deliveries.values()][0];
  assert.equal(delivery.status, "failed");
  assert.ok(delivery.next_attempt_at);

  const second = await runNotificationSweep({
    ...baseOptions,
    now: new Date("2026-12-17T12:06:00Z"),
    store,
    crmSend
  });
  assert.equal(second.sent, 1);
  delivery = [...store.deliveries.values()][0];
  assert.equal(delivery.status, "sent");
  assert.equal(calls.length, 2);
  assert.equal(calls[0].idempotencyKey, calls[1].idempotencyKey);
});

test("timeout do CRM vira resultado desconhecido e não é reenviado", async () => {
  const event = makeEvent();
  const store = createFakeStore([event], { "table-1": participants() });
  const { calls, crmSend } = createCrm((options) => {
    throw new CrmSendError("CRM_TIMEOUT", "Timeout.", 504, {
      keepIdempotencyKey: true,
      idempotencyKey: options.idempotencyKey,
      unknownResult: true
    });
  });

  const first = await runNotificationSweep({
    ...baseOptions,
    now: new Date("2026-12-17T12:00:00Z"),
    store,
    crmSend
  });
  assert.equal(first.failed, 1);
  const delivery = [...store.deliveries.values()][0];
  assert.equal(delivery.status, "failed");
  assert.equal(delivery.unknown_result, true);
  assert.equal(delivery.next_attempt_at, null);

  const second = await runNotificationSweep({
    ...baseOptions,
    now: new Date("2026-12-17T12:10:00Z"),
    store,
    crmSend
  });
  assert.equal(second.sent, 0);
  assert.equal(second.failed, 0);
  assert.equal(calls.length, 1);
});

test("não chama o CRM quando a integração não está configurada", async () => {
  const event = makeEvent({ crm_enabled: false, crm_endpoint_url: "", crm_secret: "" });
  const store = createFakeStore([event], { "table-1": participants() });
  const { calls, crmSend } = createCrm(successHandler);
  const result = await runNotificationSweep({
    ...baseOptions,
    now: new Date("2026-12-17T12:00:00Z"),
    store,
    crmSend
  });
  assert.equal(result.failed, 1);
  assert.equal(calls.length, 0);
  const delivery = [...store.deliveries.values()][0];
  assert.equal(delivery.status, "failed");
  assert.match(delivery.error, /CRM_NOT_CONFIGURED/);
});

test("não envia cobrança sem PIX ou sem link público", async () => {
  const noPix = makeEvent({ pix_key: "" });
  const pixStore = createFakeStore([noPix], { "table-1": participants() });
  const pixCrm = createCrm(successHandler);
  const pixResult = await runNotificationSweep({
    ...baseOptions,
    now: new Date("2026-12-17T12:00:00Z"),
    store: pixStore,
    crmSend: pixCrm.crmSend
  });
  assert.equal(pixResult.failed, 1);
  assert.equal(pixCrm.calls.length, 0);
  assert.match([...pixStore.deliveries.values()][0].error, /MISSING_PIX_KEY/);

  const linkEvent = makeEvent();
  const linkStore = createFakeStore([linkEvent], { "table-1": participants() });
  const linkCrm = createCrm(successHandler);
  const linkResult = await runNotificationSweep({
    ...baseOptions,
    now: new Date("2026-12-17T12:00:00Z"),
    store: linkStore,
    crmSend: linkCrm.crmSend,
    publicBaseUrl: ""
  });
  assert.equal(linkResult.failed, 1);
  assert.equal(linkCrm.calls.length, 0);
  assert.match([...linkStore.deliveries.values()][0].error, /MISSING_PUBLIC_LINK/);
});

test("duas varreduras simultâneas não duplicam o mesmo envio", async () => {
  const event = makeEvent();
  const store = createFakeStore([event], { "table-1": participants() });
  const { calls, crmSend } = createCrm(successHandler);
  const now = new Date("2026-12-17T12:00:00Z");

  const [first, second] = await Promise.all([
    runNotificationSweep({ ...baseOptions, now, store, crmSend }),
    runNotificationSweep({ ...baseOptions, now, store, crmSend })
  ]);

  assert.equal(first.sent + second.sent, 1);
  assert.equal(calls.length, 1);
  assert.equal(store.deliveries.size, 1);
});

test("recupera execução interrompida sem reenviar às cegas", async () => {
  const event = makeEvent();
  const store = createFakeStore([event], { "table-1": participants() });
  const { calls, crmSend } = createCrm(successHandler);

  await store.claimDelivery({
    table_id: "table-1",
    dedupe_key: "table-1:2026-12-17:manha:7d",
    scheduled_date: "2026-12-17",
    period: "manha",
    stage: "7d",
    participants_active: 5,
    participants_paid: 0,
    participants_pending: 5,
    received_cents: 0,
    pending_cents: 25000
  });
  const stale = [...store.deliveries.values()][0];
  stale.status = "processing";
  stale.started_at = new Date("2026-12-17T11:00:00Z");

  const result = await runNotificationSweep({
    ...baseOptions,
    now: new Date("2026-12-17T12:00:00Z"),
    store,
    crmSend
  });

  assert.equal(result.sent, 0);
  assert.equal(calls.length, 0);
  assert.equal(stale.status, "failed");
  assert.equal(stale.unknown_result, true);
});
