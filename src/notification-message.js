import { requestChatCompletion } from "./openai.js";
import {
  PERIOD_LABELS,
  normalizeTime,
  stageLabel
} from "./reminders.js";

/*
 * Geração do texto das notificações automáticas.
 *
 * A IA escreve SOMENTE a introdução descontraída. PIX, recebedor e link são
 * sempre montados aqui com os dados reais do evento — a IA nunca decide nem
 * altera essas informações.
 */

export class ReminderContentError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ReminderContentError";
    this.code = code;
  }
}

const GREETINGS = Object.freeze({
  manha: "🌞 Bom dia, pessoal!",
  tarde: "☀️ Boa tarde, pessoal!",
  noite: "🌙 Boa noite, pessoal!"
});

const STAGE_BODIES = Object.freeze({
  "7d": [
    "Nossa data está chegando! Faltam 7 dias para o vencimento das contribuições. Quem ainda não acertou já pode se organizar! 😁",
    "Contagem regressiva ligada: faltam 7 dias para o prazo das contribuições. Bora deixar tudo certinho com antecedência! 🚀",
    "Uma semana para o vencimento! Ainda dá tempo de organizar a contribuição sem correria. 🙌"
  ],
  "5d": [
    "Faltam 5 dias para o vencimento das contribuições. O prazo está se aproximando e quem ainda não acertou pode se organizar por aqui! 😉",
    "Já estamos na reta final: são 5 dias até o prazo. Quem estiver pendente, aproveita para deixar tudo em dia! ✅",
    "Cinco dias para o vencimento! Nada de deixar para a última hora, combinado? 😄"
  ],
  "3d": [
    "⏰ Atenção, pessoal: faltam só 3 dias para o prazo das contribuições. Não deixem para a última hora!",
    "Faltam 3 dias! Se a contribuição ainda está pendente, esse é um ótimo momento para acertar. 💚",
    "Contagem regressiva: 3 dias para o vencimento. Vamos evitar a correria do último dia? 😅"
  ],
  "2d": [
    "Faltam apenas 2 dias para o vencimento. Quem ainda não contribuiu, aproveita esse tempinho para organizar! ⏳",
    "Dois dias para o prazo! Se a sua contribuição está pendente, já pode deixar tudo certinho por aqui. 🙂",
    "Retinha final: faltam 2 dias. Vamos fechar essa etapa sem pendências? 💪"
  ],
  "1d": [
    "🚨 Último lembrete, pessoal! Amanhã é o prazo final das contribuições. Vamos deixar tudo organizado!",
    "É amanhã! Último dia para quem ainda não acertou a contribuição. Bora resolver hoje para ficar tranquilo? 😉",
    "Falta só 1 dia para o vencimento. Se ainda estiver pendente, essa é a hora de acertar! ⏰"
  ],
  due: [
    "📢 Chegou o dia, pessoal! Hoje é o prazo final das contribuições. Quem ainda está pendente, não esquece!",
    "É hoje! Dia do vencimento das contribuições. Quem ainda não acertou, dá aquela última organizada e resolve! ✅",
    "Hoje é o dia! Vamos fechar as contribuições e deixar tudo pronto para o nosso evento? 💚"
  ],
  overdue: [
    "Pessoal, o prazo das contribuições já terminou. Quem ainda não conseguiu acertar, pedimos que regularize assim que possível! 🙏",
    "Nosso prazo de contribuição venceu, mas quem ainda está pendente pode resolver por aqui. Contamos com a ajuda de vocês! 💚",
    "Passando para lembrar: o prazo já venceu e ainda temos contribuições pendentes. Quem puder acertar agora, agradecemos demais! 🙂"
  ]
});

const DEFAULT_BODIES = [
  "Passando para lembrar das contribuições do nosso evento. Quem ainda estiver pendente pode se organizar por aqui! 😉",
  "Atualização rapidinha: ainda temos contribuições pendentes. Se puder acertar, ajuda demais o nosso evento! 💚",
  "Lembrete amigável sobre as contribuições do evento. Quem ainda não acertou, aproveita para deixar tudo em dia! 🙂"
];

function brl(cents) {
  return (Number(cents) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function pick(list, variant) {
  if (!list.length) return "";
  const index = Math.abs(Math.trunc(Number(variant) || 0)) % list.length;
  return list[index];
}

function fallbackBodies(stage) {
  return STAGE_BODIES[stage] || DEFAULT_BODIES;
}

function stageContext(data) {
  const days = Number(data.daysUntil);
  if (data.stage === "overdue") {
    const late = Math.abs(days);
    return late === 1 ? "O prazo venceu há 1 dia." : `O prazo venceu há ${late} dias.`;
  }
  if (data.stage === "due") return "O vencimento é hoje.";
  if (days > 0) return `Faltam ${days} dias para o vencimento.`;
  return "A data de vencimento está se aproximando.";
}

export function buildFallbackIntro(data = {}, variant = 0) {
  const period = PERIOD_LABELS[data.period] ? data.period : "manha";
  const greeting = GREETINGS[period];
  const body = pick(fallbackBodies(data.stage), variant);
  return `${greeting}\n\n${body}`.trim();
}

/**
 * Remove qualquer tentativa da IA de incluir link, PIX, recebedor ou markdown.
 * O bloco financeiro é sempre o montado pelo backend.
 */
export function sanitizeReminderIntro(value) {
  let text = String(value || "")
    .trim()
    .replace(/^```[a-z]*\n?/i, "")
    .replace(/```$/, "")
    .trim();
  if (!text) return "";

  // Remove URLs e, em seguida, o restante da linha a partir de PIX/chave/
  // recebedor. Assim uma frase útil antes do dado sensível é preservada.
  text = text
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\bwww\.\S+/gi, "")
    .replace(/\b(PIX|chave(?:\s+pix)?|recebedor)\b[^\n]*/gi, "");

  const lines = text
    .split(/\r?\n/)
    .map((line) => line
      .replace(/\*\*/g, "")
      .replace(/^#+\s*/, "")
      .replace(/^[💰🔑👤🔗]+\s*/u, "")
      .replace(/^["“”']+|["“”']+$/g, "")
      .trim())
    .filter(Boolean)
    .filter((line) => !/^[\s\-–—:.!?]+$/u.test(line));

  text = lines.slice(0, 6).join("\n").trim();
  if (!text) return "";
  if (text.length > 700) text = `${text.slice(0, 697).trimEnd()}...`;
  return text;
}

export function composeReminderMessage({ intro, pixKey, pixName, link }) {
  const key = String(pixKey || "").trim();
  const name = String(pixName || "").trim();
  const publicLink = String(link || "").trim();
  const text = sanitizeReminderIntro(intro);

  if (!key) {
    throw new ReminderContentError("MISSING_PIX_KEY", "O evento não tem chave PIX cadastrada.");
  }
  if (!name) {
    throw new ReminderContentError("MISSING_PIX_NAME", "O evento não tem o nome do recebedor cadastrado.");
  }
  if (!publicLink) {
    throw new ReminderContentError("MISSING_PUBLIC_LINK", "A URL pública do evento não está configurada.");
  }
  if (!text) {
    throw new ReminderContentError("MISSING_TEXT", "Não foi possível gerar o texto da notificação.");
  }

  return [
    text,
    "",
    `💰 PIX: ${key}`,
    `👤 Recebedor: ${name}`,
    "",
    "🔗 Acompanhe o evento:",
    publicLink
  ].join("\n");
}

function buildSystemPrompt(data) {
  return [
    "Você escreve mensagens curtas de lembrete de contribuição para grupos de WhatsApp, em português do Brasil.",
    "O tom deve ser descontraído, amigável e natural, como uma conversa entre amigos.",
    "",
    "Regras obrigatórias:",
    "- Escreva de 2 a 4 frases curtas, em no máximo 4 linhas.",
    "- Não use markdown, listas, títulos ou aspas.",
    "- Não invente informações, valores, nomes, pagamentos ou datas.",
    "- Não mencione nomes de participantes.",
    "- Não inclua PIX, chave, recebedor, link ou telefone: o sistema adiciona isso depois.",
    "- Não faça cobrança agressiva nem use tom de urgência exagerado.",
    "- Use no máximo um ou dois emojis.",
    "- Varie a linguagem; não repita bordões.",
    `- Comece com uma saudação de ${PERIOD_LABELS[data.period] || "bom dia"}.`
  ].join("\n");
}

function buildUserPrompt(data) {
  const lines = [
    `Evento: ${data.eventName || "nosso evento"}.`,
    `Etapa: ${stageLabel(data.stage)}.`,
    stageContext(data),
    `Período do dia: ${PERIOD_LABELS[data.period] || data.period}.`,
    `Participantes ativos: ${data.active}.`,
    `Pagamentos confirmados: ${data.paid}.`,
    `Pagamentos pendentes: ${data.pending}.`,
    `Total recebido: ${brl(data.receivedCents)}.`,
    `Valor pendente: ${brl(data.pendingCents)}.`
  ];
  if (Array.isArray(data.previousMessages) && data.previousMessages.length) {
    lines.push(
      "",
      "Mensagens recentes já enviadas (não repita o mesmo texto):",
      ...data.previousMessages.slice(0, 3).map((message) => `- ${String(message).split("\n")[0].slice(0, 160)}`)
    );
  }
  lines.push("", "Escreva apenas a introdução da nova mensagem.");
  return lines.join("\n");
}

export async function generateReminderIntro({
  apiKey,
  baseUrl,
  model,
  data,
  fetchImpl,
  timeoutMs = 30_000
} = {}) {
  if (!apiKey) throw new Error("API key de IA não configurada.");
  const json = await requestChatCompletion({
    apiKey,
    baseUrl,
    model,
    fetchImpl,
    timeoutMs,
    messages: [
      { role: "system", content: buildSystemPrompt(data) },
      { role: "user", content: buildUserPrompt(data) }
    ]
  });
  return sanitizeReminderIntro(json?.choices?.[0]?.message?.content);
}

function isDuplicate(message, previousMessages) {
  return (Array.isArray(previousMessages) ? previousMessages : []).some(
    (previous) => String(previous).trim() === String(message).trim()
  );
}

/**
 * Gera a mensagem final. A IA é opcional: se falhar ou não estiver configurada,
 * o fallback local garante que o agendador continue funcionando.
 */
export async function generateReminderContent({
  data,
  pixKey,
  pixName,
  link,
  variant = 0,
  previousMessages = [],
  aiConfig = {},
  aiGenerate = generateReminderIntro
} = {}) {
  let intro = "";
  let source = "fallback";
  let aiError = "";

  if (aiConfig?.apiKey) {
    try {
      intro = sanitizeReminderIntro(await aiGenerate({ ...aiConfig, data }));
      if (intro) source = "ai";
    } catch (error) {
      aiError = String(error?.message || error || "Falha ao gerar com IA.").slice(0, 500);
      console.error(`[notificações] IA indisponível, usando fallback: ${aiError}`);
      intro = "";
      source = "fallback";
    }
  }

  if (!intro) {
    intro = buildFallbackIntro(data, variant);
    source = "fallback";
  }

  let message = composeReminderMessage({ intro, pixKey, pixName, link });
  if (isDuplicate(message, previousMessages)) {
    for (let attempt = 1; attempt <= 6; attempt += 1) {
      const candidate = composeReminderMessage({
        intro: buildFallbackIntro(data, Number(variant) + attempt),
        pixKey,
        pixName,
        link
      });
      if (!isDuplicate(candidate, previousMessages)) {
        message = candidate;
        source = "fallback";
        break;
      }
    }
  }

  return { message, source, ai_error: aiError };
}

/**
 * Base do rodízio: um dia manhã, no seguinte tarde, depois noite.
 * Exportada para uso em testes e na interface.
 */
export function rotationPeriodLabel(index) {
  return PERIOD_LABELS[["manha", "tarde", "noite"][Math.abs(Number(index) || 0) % 3]];
}

export function scheduleTimeLabel(config, period) {
  return normalizeTime(config?.[`${period}_time`], "09:00");
}

export { GREETINGS, STAGE_BODIES };
