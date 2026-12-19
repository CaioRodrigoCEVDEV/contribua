import "dotenv/config";
import { performance } from "node:perf_hooks";
import pg from "pg";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL não definida. Copie .env.example para .env.");
}

function positiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/*
 * Pool com timeouts explícitos. O timeout de conexão evita requisições
 * penduradas quando o Postgres está longe ou saturado; keepAlive reaproveita
 * conexões TCP em produção.
 */
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: positiveNumber(process.env.DB_POOL_MAX, 10),
  idleTimeoutMillis: positiveNumber(process.env.DB_POOL_IDLE_MS, 30_000),
  connectionTimeoutMillis: positiveNumber(process.env.DB_POOL_CONNECT_TIMEOUT_MS, 5_000),
  keepAlive: true
});

pool.on("error", (error) => {
  console.error("Erro inesperado no pool do Postgres:", error);
});

const slowQueryMs = positiveNumber(process.env.SLOW_QUERY_MS, 1_000);

export async function query(text, params) {
  const startedAt = performance.now();
  try {
    return await pool.query(text, params);
  } finally {
    const duration = performance.now() - startedAt;
    if (duration >= slowQueryMs) {
      const sql = String(text).replace(/\s+/g, " ").trim().slice(0, 200);
      console.warn(`[db] consulta lenta (${Math.round(duration)}ms): ${sql}`);
    }
  }
}
