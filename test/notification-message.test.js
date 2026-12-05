import test from "node:test";
import assert from "node:assert/strict";
import {
  ReminderContentError,
  buildFallbackIntro,
  composeReminderMessage,
  generateReminderContent,
  sanitizeReminderIntro
} from "../src/notification-message.js";

const data = {
  eventName: "Natal 2026",
  stage: "3d",
  daysUntil: 3,
  active: 10,
  paid: 4,
  pending: 6,
  receivedCents: 20000,
  pendingCents: 30000,
  period: "manha"
};

const payment = {
  pixKey: "chave-real@example.com",
  pixName: "Maria Recebedora",
  link: "https://contribua.example.com/t/natal-2026"
};

test("monta a mensagem com PIX, recebedor e link reais do evento", () => {
  const message = composeReminderMessage({
    intro: "Bom dia, pessoal! Faltam 3 dias.",
    ...payment
  });
  assert.match(message, /Bom dia, pessoal! Faltam 3 dias\./);
  assert.match(message, /💰 PIX: chave-real@example\.com/);
  assert.match(message, /👤 Recebedor: Maria Recebedora/);
  assert.match(message, /🔗 Acompanhe o evento:\nhttps:\/\/contribua\.example\.com\/t\/natal-2026/);
  assert.equal(message.includes("\r"), false);
});

test("recusa enviar sem os dados obrigatórios do evento", () => {
  assert.throws(
    () => composeReminderMessage({ intro: "Olá", ...payment, pixKey: "" }),
    (error) => error instanceof ReminderContentError && error.code === "MISSING_PIX_KEY"
  );
  assert.throws(
    () => composeReminderMessage({ intro: "Olá", ...payment, pixName: "" }),
    (error) => error instanceof ReminderContentError && error.code === "MISSING_PIX_NAME"
  );
  assert.throws(
    () => composeReminderMessage({ intro: "Olá", ...payment, link: "" }),
    (error) => error instanceof ReminderContentError && error.code === "MISSING_PUBLIC_LINK"
  );
});

test("remove da IA links, PIX, markdown e conteúdo indevido", () => {
  const sanitized = sanitizeReminderIntro(
    "**Bom dia!**\nhttps://golpe.example.com\n💰 PIX: 123\nRecebedor: Fulano\nVamos acertar a contribuição!"
  );
  assert.equal(sanitized, "Bom dia!\nVamos acertar a contribuição!");
});

test("usa fallback quando a IA está indisponível", async () => {
  const result = await generateReminderContent({
    data,
    ...payment,
    aiConfig: { apiKey: "sk-test" },
    aiGenerate: async () => {
      throw new Error("provedor fora do ar");
    }
  });
  assert.equal(result.source, "fallback");
  assert.match(result.ai_error, /fora do ar/);
  assert.match(result.message, /Bom dia, pessoal!/);
  assert.match(result.message, /chave-real@example\.com/);
});

test("não deixa a IA alterar ou inventar PIX, recebedor ou link", async () => {
  const result = await generateReminderContent({
    data,
    ...payment,
    aiConfig: { apiKey: "sk-test" },
    aiGenerate: async () => (
      "Bom dia! Tudo certo por aqui. PIX: 0000\nhttps://site-falso.example\n💰 Recebedor: Outro"
    )
  });
  assert.equal(result.source, "ai");
  assert.equal(result.message.includes("site-falso"), false);
  assert.equal(result.message.includes("0000"), false);
  assert.equal(result.message.includes("Outro"), false);
  assert.match(result.message, /💰 PIX: chave-real@example\.com/);
  assert.match(result.message, /👤 Recebedor: Maria Recebedora/);
  assert.match(result.message, /contribua\.example\.com/);
});

test("fallback varia o texto e evita repetir o envio anterior", async () => {
  const first = await generateReminderContent({ data, ...payment, variant: 0 });
  const second = await generateReminderContent({
    data,
    ...payment,
    variant: 0,
    previousMessages: [first.message]
  });
  assert.notEqual(second.message, first.message);
  assert.match(second.message, /Faltam 3 dias|3 dias/);
});

test("fallback por etapa e período usa a saudação correta", () => {
  assert.match(buildFallbackIntro({ ...data, period: "manha" }, 0), /Bom dia/);
  assert.match(buildFallbackIntro({ ...data, period: "tarde" }, 0), /Boa tarde/);
  assert.match(buildFallbackIntro({ ...data, period: "noite" }, 0), /Boa noite/);
  assert.match(buildFallbackIntro({ ...data, stage: "due", daysUntil: 0 }, 0), /Hoje é o prazo final|Dia do vencimento|Hoje é o dia/i);
  assert.match(buildFallbackIntro({ ...data, stage: "overdue", daysUntil: -2 }, 0), /prazo|venceu/i);
  assert.notEqual(buildFallbackIntro(data, 0), buildFallbackIntro(data, 1));
});
