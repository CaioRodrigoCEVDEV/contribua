import "dotenv/config";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { basename, dirname, extname, join } from "node:path";
import express from "express";
import cookieParser from "cookie-parser";

import authRoutes from "./routes/auth.js";
import tableRoutes from "./routes/tables.js";
import publicRoutes from "./routes/public.js";
import settingsRoutes from "./routes/settings.js";
import integrationRoutes from "./routes/integrations.js";
import collaboratorRoutes from "./routes/collaborators.js";
import notificationRoutes from "./routes/notifications.js";
import devRoutes from "./routes/dev.js";
import { pool } from "./db.js";
import { compression } from "./compression.js";
import { startNotificationService } from "./notification-service.js";

process.on("unhandledRejection", (error) => console.error("Unhandled rejection:", error));
process.on("uncaughtException", (error) => console.error("Uncaught exception:", error));

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, "..", "public");

const app = express();
app.set("trust proxy", true);
app.use(compression());
app.use(express.json({ limit: "3mb" }));
app.use(cookieParser());

const templateCache = new Map();
function readTemplate(name) {
  if (!templateCache.has(name)) {
    const pending = readFile(join(publicDir, name), "utf8").catch((error) => {
      templateCache.delete(name);
      throw error;
    });
    templateCache.set(name, pending);
  }
  return templateCache.get(name);
}

app.get("/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});

app.use("/api/auth", authRoutes);
app.use("/api/tables", tableRoutes);
app.use("/api/public", publicRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/integrations", integrationRoutes);
app.use("/api/collaborators", collaboratorRoutes);
app.use("/api/notifications", notificationRoutes);

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

app.get("/dashboard", (req, res) => {
  res.set("Cache-Control", "no-cache");
  res.sendFile(join(publicDir, "dashboard.html"));
});

app.get("/buffet-admin", (req, res) => {
  res.set("Cache-Control", "no-cache");
  res.sendFile(join(publicDir, "buffet-admin.html"));
});

app.get("/t/:slug/og-image", async (req, res, next) => {
  try {
    const { rows } = await pool.query("SELECT header_image FROM payment_tables WHERE slug = $1", [req.params.slug]);
    const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(rows[0]?.header_image || "");
    if (match) {
      res.set("Cache-Control", "public, max-age=86400");
      return res.type(match[1]).send(Buffer.from(match[2], "base64"));
    }
    res.set("Cache-Control", "public, max-age=86400");
    res.sendFile(join(publicDir, "og-default.png"));
  } catch (error) {
    next(error);
  }
});

app.get("/t/:slug", async (req, res, next) => {
  try {
    const html = await readTemplate("poster.html");
    const { rows } = await pool.query(
      "SELECT title, subtitle FROM payment_tables WHERE slug = $1",
      [req.params.slug]
    );
    const table = rows[0];
    res.set("Cache-Control", "public, max-age=60");
    if (!table) return res.type("html").send(html);

    const base = `${req.protocol}://${req.get("host")}`;
    const slug = encodeURIComponent(req.params.slug);
    const url = `${base}/t/${slug}`;
    const image = `${base}/t/${slug}/og-image`;
    const title = [table.title, table.subtitle].filter(Boolean).join(" — ") || "Contribua";
    const description = "Acompanhe as contribuições e veja quem já pagou.";
    const tags = [
      `<meta property="og:type" content="website">`,
      `<meta property="og:title" content="${escapeHtml(title)}">`,
      `<meta property="og:description" content="${escapeHtml(description)}">`,
      `<meta property="og:url" content="${url}">`,
      `<meta property="og:image" content="${image}">`,
      `<meta property="og:image:alt" content="${escapeHtml(title)}">`,
      `<meta name="twitter:card" content="summary_large_image">`,
      `<meta name="twitter:title" content="${escapeHtml(title)}">`,
      `<meta name="twitter:description" content="${escapeHtml(description)}">`,
      `<meta name="twitter:image" content="${image}">`
    ].join("\n    ");

    const out = html
      .replace(/<title>.*?<\/title>/i, `<title>${escapeHtml(title)}</title>`)
      .replace("</head>", `    ${tags}\n  </head>`);
    res.type("html").send(out);
  } catch (error) {
    next(error);
  }
});

app.get("/t/:slug/buffet", async (req, res, next) => {
  try {
    const html = await readTemplate("buffet-page.html");
    const { rows } = await pool.query(
      "SELECT title FROM payment_tables WHERE slug = $1",
      [req.params.slug]
    );
    const table = rows[0];
    res.set("Cache-Control", "public, max-age=60");
    if (!table) return res.type("html").send(html);
    const title = `${table.title || "Buffet"} — Buffet`;
    const out = html.replace(/<title>.*?<\/title>/i, `<title>${escapeHtml(title)}</title>`);
    res.type("html").send(out);
  } catch (error) {
    next(error);
  }
});

/*
 * Arquivos estáticos: JS/CSS revalidam por ETag depois de 5 minutos; imagens e
 * fontes ficam em cache por uma semana; HTML e service worker sempre revalidam
 * para que um deploy novo chegue sem depender de limpar o cache do navegador.
 */
app.use(express.static(publicDir, {
  etag: true,
  lastModified: true,
  setHeaders(res, filePath) {
    const name = basename(filePath);
    const ext = extname(filePath).toLowerCase();
    if (name === "sw.js" || ext === ".html") {
      res.setHeader("Cache-Control", "no-cache");
    } else if (/\.(?:png|jpe?g|webp|gif|svg|ico|woff2?|ttf|otf)$/i.test(filePath)) {
      res.setHeader("Cache-Control", "public, max-age=604800");
    } else {
      res.setHeader("Cache-Control", "public, max-age=300");
    }
  }
}));

// Harness de pior caso (break-ui): existe só fora de produção.
if (process.env.NODE_ENV !== "production") {
  app.use("/dev", devRoutes);
  app.use("/dev", express.static(join(here, "..", "dev")));
}

app.use("/api", (req, res) => res.status(404).json({ error: "Rota não encontrada." }));

app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) return next(error);
  res.status(500).json({ error: "Erro interno do servidor." });
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => {
  console.log(`Contribua rodando em http://localhost:${port}`);
});

/*
 * Aviso de schema desatualizado. Se o deploy atualizou o código mas a migração
 * não rodou (ou falhou), o painel responde 500 em colunas novas como
 * `payment_tables.event_status`. Sem este aviso, o erro só aparece no meio de
 * uma requisição, sem dizer o que fazer.
 */
async function warnIfSchemaOutdated() {
  try {
    await pool.query("SELECT event_status FROM payment_tables LIMIT 0");
    await pool.query("SELECT 1 FROM event_notification_settings LIMIT 0");
    await pool.query("SELECT 1 FROM event_notification_deliveries LIMIT 0");
  } catch (error) {
    if (error?.code === "42703" || error?.code === "42P01") {
      console.error(
        "[startup] Schema do banco desatualizado. Rode `npm run migrate` e reinicie o processo. Detalhe:",
        error.message
      );
    }
  }
}

warnIfSchemaOutdated();

/*
 * Serviço de notificações embutido no processo principal.
 * Roda por padrão em todos os ambientes; NOTIFICATIONS_INLINE=false desliga.
 */
const inlineSetting = process.env.NOTIFICATIONS_INLINE;
const inlineEnabled = inlineSetting === undefined
  ? true
  : inlineSetting === "true";
const notificationService = inlineEnabled
  ? startNotificationService()
  : null;

function shutdown(signal) {
  if (notificationService) notificationService.stop();
  pool.end().finally(() => {
    console.log(`Contribua encerrado (${signal}).`);
    process.exit(0);
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
