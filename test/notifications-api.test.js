import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { createUserStore, startServer, jsonRequest } from "./helpers.js";
import { addDaysToKey, localDateTimeParts } from "../src/reminders.js";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "notifications-api-test-secret";
process.env.DATABASE_URL = "postgres://postgres:postgres@127.0.0.1:5432/contribua_test";

const { createNotificationsRouter } = await import("../src/routes/notifications.js");
const { signToken } = await import("../src/auth.js");

const USER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const TABLE_A = "11111111-1111-4111-8111-111111111111";
const TABLE_B = "22222222-2222-4222-8222-222222222222";

function auth(userId) {
  return { Authorization: `Bearer ${signToken(userId)}` };
}

function defaultSettings(tableId) {
  return {
    id: "s1",
    table_id: tableId,
    enabled: false,
    paused: false,
    schedule_mode: "rotation",
    frequency: "daily",
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    fixed_periods: ["manha", "tarde", "noite"],
    morning_time: "09:00:00",
    afternoon_time: "14:00:00",
    evening_time: "19:00:00",
    reminder_days: [7, 5, 3, 2, 1, 0],
    timezone: "America/Sao_Paulo",
    rotation_anchor_date: null,
    last_run_at: null
  };
}

function createFakeNotificationStore() {
  const due = addDaysToKey(localDateTimeParts(new Date(), "America/Sao_Paulo").dateKey, 7);
  const tables = [
    {
      id: TABLE_A,
      user_id: USER_A,
      slug: "evento-a",
      title: "Evento A",
      subtitle: "",
      installment_due: due.split("-").reverse().join("/"),
      installment_cents: 5000,
      total_goal_cents: 15000,
      pix_name: "Maria",
      pix_key: "maria@example.com"
    },
    {
      id: TABLE_B,
      user_id: USER_B,
      slug: "evento-b",
      title: "Evento B",
      subtitle: "",
      installment_due: "",
      installment_cents: 5000,
      total_goal_cents: 0,
      pix_name: "",
      pix_key: ""
    }
  ];
  const settings = new Map(tables.map((table) => [table.id, defaultSettings(table.id)]));
  const participants = {
    [TABLE_A]: [
      { id: "p1", paid: false, participation_status: "active" },
      { id: "p2", paid: false, participation_status: "active" },
      { id: "p3", paid: true, paid_cents: 5000, participation_status: "active" },
      { id: "p4", paid: false, participation_status: "withdrawn" }
    ],
    [TABLE_B]: []
  };

  return {
    settings,
    async loadTableForOwner(tableId, userId) {
      return tables.find((table) => table.id === tableId && table.user_id === userId) || null;
    },
    async ensureSettings(tableId) {
      return { ...settings.get(tableId) };
    },
    async updateSettings(tableId, fields) {
      const next = { ...settings.get(tableId), ...fields };
      next.morning_time = fields.morning_time;
      next.afternoon_time = fields.afternoon_time;
      next.evening_time = fields.evening_time;
      settings.set(tableId, next);
      return { ...next };
    },
    async setStatus(tableId, { enabled, paused, rotationAnchor }) {
      const next = {
        ...settings.get(tableId),
        enabled,
        paused,
        rotation_anchor_date: rotationAnchor || settings.get(tableId).rotation_anchor_date
      };
      settings.set(tableId, next);
      return { ...next };
    },
    async loadParticipants(tableId) {
      return participants[tableId] || [];
    },
    async lastDelivery() {
      return null;
    },
    async listDeliveries() {
      return [];
    }
  };
}

async function makeServer() {
  const users = createUserStore([{ id: USER_A }, { id: USER_B }]);
  const notificationStore = createFakeNotificationStore();
  const app = express();
  app.use(express.json());
  app.use("/api/notifications", createNotificationsRouter({
    query: users.query,
    decrypt: () => "",
    store: notificationStore
  }));
  const server = await startServer(app);
  return { users, notificationStore, server };
}

test("exige autenticação e respeita o dono do evento", async () => {
  const { server } = await makeServer();
  try {
    const anonymous = await jsonRequest(`${server.base}/api/notifications/${TABLE_A}`);
    assert.equal(anonymous.status, 401);

    const crossUser = await jsonRequest(`${server.base}/api/notifications/${TABLE_A}`, {
      headers: auth(USER_B)
    });
    assert.equal(crossUser.status, 404);

    const invalidId = await jsonRequest(`${server.base}/api/notifications/nao-e-uuid`, {
      headers: auth(USER_A)
    });
    assert.equal(invalidId.status, 404);
  } finally {
    await server.close();
  }
});

test("devolve configuração, contagem regressiva, pendentes e CRM", async () => {
  const { server } = await makeServer();
  try {
    const result = await jsonRequest(`${server.base}/api/notifications/${TABLE_A}`, {
      headers: auth(USER_A)
    });
    assert.equal(result.status, 200);
    const notifications = result.data.notifications;
    assert.equal(notifications.settings.enabled, false);
    assert.equal(notifications.settings.status, "disabled");
    assert.equal(notifications.due.valid, true);
    assert.equal(notifications.due.days_until, 7);
    assert.equal(notifications.due.countdown, "Faltam 7 dias");
    assert.equal(notifications.summary.active, 3);
    assert.equal(notifications.summary.withdrawn, 1);
    assert.equal(notifications.summary.pending, 2);
    assert.equal(notifications.crm.status, "disabled");
    assert.equal(notifications.next_run, null);
  } finally {
    await server.close();
  }
});

test("valida e salva a configuração por evento", async () => {
  const { server, notificationStore } = await makeServer();
  try {
    const invalidMode = await jsonRequest(`${server.base}/api/notifications/${TABLE_A}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...auth(USER_A) },
      body: JSON.stringify({ schedule_mode: "aleatorio" })
    });
    assert.equal(invalidMode.status, 400);

    const invalidTime = await jsonRequest(`${server.base}/api/notifications/${TABLE_A}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...auth(USER_A) },
      body: JSON.stringify({ morning_time: "25:00" })
    });
    assert.equal(invalidTime.status, 400);

    const noWeekday = await jsonRequest(`${server.base}/api/notifications/${TABLE_A}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...auth(USER_A) },
      body: JSON.stringify({ frequency: "weekdays", weekdays: [] })
    });
    assert.equal(noWeekday.status, 400);

    const saved = await jsonRequest(`${server.base}/api/notifications/${TABLE_A}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...auth(USER_A) },
      body: JSON.stringify({
        enabled: true,
        schedule_mode: "fixed",
        frequency: "weekdays",
        weekdays: [1, 3, 5],
        fixed_periods: ["manha", "noite"],
        morning_time: "08:30",
        afternoon_time: "14:15",
        evening_time: "20:45"
      })
    });
    assert.equal(saved.status, 200);
    const settings = saved.data.notifications.settings;
    assert.equal(settings.enabled, true);
    assert.equal(settings.status, "active");
    assert.equal(settings.schedule_mode, "fixed");
    assert.deepEqual(settings.weekdays, [1, 3, 5]);
    assert.deepEqual(settings.fixed_periods, ["manha", "noite"]);
    assert.equal(settings.times.manha, "08:30");
    assert.equal(settings.times.noite, "20:45");
    assert.ok(settings.rotation_anchor_date);
    assert.ok(saved.data.notifications.next_run === null || saved.data.notifications.next_run !== undefined);
    assert.equal(notificationStore.settings.get(TABLE_A).enabled, true);
  } finally {
    await server.close();
  }
});

test("gera prévia das mensagens com etapas opcionais e dados reais", async () => {
  const { server } = await makeServer();
  try {
    const preview = await jsonRequest(`${server.base}/api/notifications/${TABLE_A}/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...auth(USER_A) },
      body: JSON.stringify({
        origin: "https://contribua.test",
        schedule_mode: "fixed",
        frequency: "daily",
        fixed_periods: ["manha"],
        reminder_days: [7, 0]
      })
    });
    assert.equal(preview.status, 200);
    assert.equal(preview.data.unavailable_reason, "");
    assert.deepEqual(preview.data.previews.map((item) => item.stage), ["7d", "due", "overdue"]);
    for (const item of preview.data.previews) {
      assert.match(item.message, /💰 PIX: maria@example\.com/);
      assert.match(item.message, /👤 Recebedor: Maria/);
      assert.match(item.message, /https:\/\/contribua\.test\/t\/evento-a/);
      assert.equal(item.message.includes("Pessoa 1"), false);
    }
  } finally {
    await server.close();
  }
});

test("permite desmarcar todas as etapas antes do vencimento", async () => {
  const { server } = await makeServer();
  try {
    const saved = await jsonRequest(`${server.base}/api/notifications/${TABLE_A}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...auth(USER_A) },
      body: JSON.stringify({ enabled: true, reminder_days: [] })
    });
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.data.notifications.settings.reminder_days, []);

    const preview = await jsonRequest(`${server.base}/api/notifications/${TABLE_A}/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...auth(USER_A) },
      body: JSON.stringify({ origin: "https://contribua.test" })
    });
    assert.equal(preview.status, 200);
    assert.deepEqual(preview.data.previews.map((item) => item.stage), ["overdue"]);
  } finally {
    await server.close();
  }
});

test("pausa, retoma e desativa sem apagar o histórico", async () => {
  const { server, notificationStore } = await makeServer();
  try {
    await jsonRequest(`${server.base}/api/notifications/${TABLE_A}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...auth(USER_A) },
      body: JSON.stringify({ enabled: true })
    });

    const paused = await jsonRequest(`${server.base}/api/notifications/${TABLE_A}/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...auth(USER_A) },
      body: JSON.stringify({ action: "pause" })
    });
    assert.equal(paused.status, 200);
    assert.equal(paused.data.notifications.settings.paused, true);
    assert.equal(paused.data.notifications.settings.status, "paused");

    const resumed = await jsonRequest(`${server.base}/api/notifications/${TABLE_A}/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...auth(USER_A) },
      body: JSON.stringify({ action: "resume" })
    });
    assert.equal(resumed.data.notifications.settings.paused, false);
    assert.equal(resumed.data.notifications.settings.status, "active");

    const disabled = await jsonRequest(`${server.base}/api/notifications/${TABLE_A}/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...auth(USER_A) },
      body: JSON.stringify({ action: "disable" })
    });
    assert.equal(disabled.data.notifications.settings.enabled, false);
    assert.equal(disabled.data.notifications.settings.status, "disabled");
    assert.equal(notificationStore.settings.get(TABLE_A).enabled, false);

    const invalid = await jsonRequest(`${server.base}/api/notifications/${TABLE_A}/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...auth(USER_A) },
      body: JSON.stringify({ action: "qualquer" })
    });
    assert.equal(invalid.status, 400);
  } finally {
    await server.close();
  }
});

test("histórico valida filtros e devolve lista vazia", async () => {
  const { server } = await makeServer();
  try {
    const invalid = await jsonRequest(`${server.base}/api/notifications/${TABLE_A}/history?status=xyz`, {
      headers: auth(USER_A)
    });
    assert.equal(invalid.status, 400);

    const invalidDate = await jsonRequest(`${server.base}/api/notifications/${TABLE_A}/history?from=24/12/2026`, {
      headers: auth(USER_A)
    });
    assert.equal(invalidDate.status, 400);

    const empty = await jsonRequest(`${server.base}/api/notifications/${TABLE_A}/history?status=sent`, {
      headers: auth(USER_A)
    });
    assert.equal(empty.status, 200);
    assert.deepEqual(empty.data.deliveries, []);
  } finally {
    await server.close();
  }
});
