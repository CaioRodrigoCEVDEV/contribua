import test from "node:test";
import assert from "node:assert/strict";
import {
  MESSAGE_TYPES,
  buildDraft,
  buildParticipantsMessage,
  generateWhatsappMessage,
  isContributionComplete
} from "../src/openai.js";

function baseData(overrides = {}) {
  return {
    title: "Espaço Mirante",
    subtitle: "Natal 2026",
    installmentLabel: "2ª PARCELA",
    installmentDue: "20/10/2026",
    installmentCents: 5313,
    totalGoalCents: 85000,
    pixName: "Júlia",
    pixKey: "084.165.811-00",
    totalParticipants: 16,
    paidParticipants: 14,
    pendingParticipants: 2,
    receivedCents: 14 * 5313,
    pendingCents: 2 * 5313,
    link: "https://contribua.example.com/t/espaco-mirante",
    ...overrides
  };
}

test("detecta quando a contribuição está 100% concluída", () => {
  assert.equal(isContributionComplete(baseData()), false);
  assert.equal(
    isContributionComplete(
      baseData({
        paidParticipants: 16,
        pendingParticipants: 0,
        receivedCents: 16 * 5313,
        pendingCents: 0
      })
    ),
    true
  );
  assert.equal(
    isContributionComplete(baseData({ totalParticipants: 0, paidParticipants: 0, pendingParticipants: 0 })),
    false
  );
});

test("gera versões diferentes para a mensagem de atualização", () => {
  const data = baseData();
  const classic = buildDraft(data, "classica");
  const animated = buildDraft(data, "animada");
  const direct = buildDraft(data, "direta");

  assert.notEqual(classic, animated);
  assert.notEqual(animated, direct);
  assert.notEqual(classic, direct);

  for (const message of [classic, animated, direct]) {
    assert.match(message, /Falta arrecadar/);
    assert.match(message, /PIX — Júlia/);
    assert.match(message, /084\.165\.811-00/);
    assert.match(message, /https:\/\/contribua\.example\.com\/t\/espaco-mirante/);
  }
});

test("envia o contexto do usuário no prompt da IA", async () => {
  const originalFetch = globalThis.fetch;
  let requestBody = null;
  globalThis.fetch = async (url, options) => {
    requestBody = JSON.parse(options.body);
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: "Linha um\n\nLinha dois\n\nLinha três\n\nLinha quatro\n\nLinha cinco\n\nLinha seis"
            }
          }
        ]
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };

  try {
    await generateWhatsappMessage({
      apiKey: "test-key",
      baseUrl: "https://8.8.8.8/v1",
      model: "test-model",
      data: baseData(),
      variant: "classica",
      context: "Lembrar que o prazo é sexta-feira."
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.match(requestBody.messages[1].content, /Contexto adicional fornecido pelo usuário/);
  assert.match(requestBody.messages[1].content, /prazo é sexta-feira/);
  assert.match(requestBody.messages[0].content, /Estilo desejado/);
});

test("aplica a saudação do período e a versão curta", () => {
  const data = baseData();
  const morning = buildDraft(data, "classica", { period: "manha" });
  assert.match(morning, /Bom dia/);

  const short = buildDraft(data, "classica", { type: "curta" });
  assert.match(short, /Falta arrecadar/);
  assert.match(short, /PIX — Júlia/);
  assert.match(short, /084\.165\.811-00/);
  assert.match(short, /https:\/\/contribua\.example\.com\/t\/espaco-mirante/);
  assert.ok(short.split("\n").length < morning.split("\n").length);
});

test("envia as instruções de período e tipo no prompt da IA", async () => {
  const originalFetch = globalThis.fetch;
  let requestBody = null;
  globalThis.fetch = async (url, options) => {
    requestBody = JSON.parse(options.body);
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: "Boa noite!\n\nFalta arrecadar\n\nPIX\n\nLink"
            }
          }
        ]
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };

  try {
    await generateWhatsappMessage({
      apiKey: "test-key",
      baseUrl: "https://8.8.8.8/v1",
      model: "test-model",
      data: baseData(),
      variant: "classica",
      period: "noite",
      type: "aviso"
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.match(requestBody.messages[0].content, /saudação de boa noite/);
  assert.match(requestBody.messages[0].content, /aviso\/lembrete/);
});

test("gera mensagem de finalização quando todos já pagaram", () => {
  const data = baseData({
    paidParticipants: 16,
    pendingParticipants: 0,
    receivedCents: 16 * 5313,
    pendingCents: 0
  });

  const festive = buildDraft(data, "festiva");
  const warm = buildDraft(data, "calorosa");
  const direct = buildDraft(data, "direta");

  assert.notEqual(festive, warm);
  assert.notEqual(warm, direct);

  for (const message of [festive, warm, direct]) {
    assert.match(message, /100%/);
    assert.match(message, /Pendentes: 0/);
    assert.match(message, /obrigado/i);
    assert.match(message, /https:\/\/contribua\.example\.com\/t\/espaco-mirante/);
    assert.doesNotMatch(message, /Falta arrecadar/);
    assert.doesNotMatch(message, /Quem ainda não pagou/);
    assert.doesNotMatch(message, /PIX —/);
  }
});

test("inclui o tipo Participantes sem remover os tipos existentes", () => {
  assert.deepEqual(MESSAGE_TYPES, ["padrao", "aviso", "atualizacao", "curta", "participantes"]);
});

test("monta a mensagem Participantes com PIX, recebedor e link reais", () => {
  const message = buildParticipantsMessage(
    baseData(),
    "Pessoal, duas pessoas desistiram e atualizamos a divisão dos valores."
  );

  assert.match(message, /^Pessoal, duas pessoas desistiram e atualizamos a divisão dos valores\./);
  assert.match(message, /\n\n🤑 PIX — Júlia\n🔑 084\.165\.811-00\n💵 R\$\s53,13\n\n/);
  assert.match(message, /Acompanhe as atualizações:\nhttps:\/\/contribua\.example\.com\/t\/espaco-mirante/);
  assert.doesNotMatch(message, /Falta arrecadar|Valor total|por pessoa/);

  const generic = buildDraft(baseData(), "classica", { type: "participantes" });
  assert.match(generic, /^Pessoal, tivemos algumas atualizações na lista de participantes\./);
});

test("não inventa PIX, recebedor ou link ausentes na mensagem Participantes", () => {
  const message = buildParticipantsMessage(
    baseData({ pixKey: "", pixName: "", link: "" }),
    "Pessoal, a lista de participantes foi atualizada."
  );

  assert.match(message, /🤑 PIX — -/);
  assert.match(message, /🔑 -/);
  assert.match(message, /💵 R\$\s53,13/);
  assert.doesNotMatch(message, /https?:\/\//i);
});

test("gera frase de Participantes pela IA e adiciona os dados do sistema", async () => {
  const originalFetch = globalThis.fetch;
  let requestBody = null;
  globalThis.fetch = async (url, options) => {
    requestBody = JSON.parse(options.body);
    return new Response(
      JSON.stringify({
        choices: [
          { message: { content: "Pessoal, temos três novos participantes na lista do evento!" } }
        ]
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };

  let message;
  try {
    message = await generateWhatsappMessage({
      apiKey: "test-key",
      baseUrl: "https://8.8.8.8/v1",
      model: "test-model",
      data: baseData(),
      variant: "classica",
      period: "noite",
      type: "participantes",
      context: "Entraram três novos participantes."
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(
    message,
    [
      "Pessoal, temos três novos participantes na lista do evento!",
      "",
      "🤑 PIX — Júlia",
      "🔑 084.165.811-00",
      "💵 R$\u00a053,13",
      "",
      "Acompanhe as atualizações:",
      "https://contribua.example.com/t/espaco-mirante"
    ].join("\n")
  );
  assert.match(requestBody.messages[0].content, /lista de participantes/);
  assert.doesNotMatch(requestBody.messages[0].content, /saudação de boa noite/);
  assert.match(requestBody.messages[1].content, /Entraram três novos participantes/);
  assert.doesNotMatch(message, /Boa noite/);
});

test("usa frase genérica quando a IA não responde ou tenta incluir PIX", async () => {
  const originalFetch = globalThis.fetch;
  const responses = ["", "Pessoal, segue o PIX: 12345"];
  const requestBodies = [];
  let index = 0;
  globalThis.fetch = async (url, options) => {
    requestBodies.push(JSON.parse(options.body));
    return new Response(
      JSON.stringify({ choices: [{ message: { content: responses[index++] } }] }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };

  let withoutResponse;
  let withInventedPix;
  try {
    withoutResponse = await generateWhatsappMessage({
      apiKey: "test-key",
      baseUrl: "https://8.8.8.8/v1",
      data: baseData(),
      type: "participantes"
    });
    withInventedPix = await generateWhatsappMessage({
      apiKey: "test-key",
      baseUrl: "https://8.8.8.8/v1",
      data: baseData(),
      type: "participantes"
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  const generic = /^Pessoal, tivemos algumas atualizações na lista de participantes\./;
  assert.match(withoutResponse, generic);
  assert.match(withInventedPix, generic);
  assert.match(withInventedPix, /🤑 PIX — Júlia\n🔑 084\.165\.811-00/);
  assert.doesNotMatch(withInventedPix, /12345/);
  assert.match(requestBodies[0].messages[1].content, /não informou um contexto adicional/);
});
