import { runNotificationSweep } from "./notification-scheduler.js";

/**
 * Serviço de notificações embutido no processo principal do Contribua.
 *
 * O loop é iniciado pelo server.js e compartilha o pool do Postgres e a
 * configuração da aplicação. A idempotência no banco continua garantindo que
 * reinícios ou duas instâncias do servidor não dupliquem mensagens.
 */
export function startNotificationService({
  intervalMs = Number(process.env.NOTIFICATION_INTERVAL_MS) || 60_000,
  logger = console,
  sweep = runNotificationSweep
} = {}) {
  let running = false;
  let stopped = false;
  let timer = null;

  async function tick() {
    if (running || stopped) return null;
    running = true;
    try {
      const result = await sweep();
      if (result && (result.sent || result.failed)) {
        const log = typeof logger.info === "function" ? logger.info : logger.log;
        if (typeof log === "function") {
          log(`[notificações] varredura: ${result.sent} enviada(s), ${result.failed} falha(s), ${result.events} evento(s).`);
        }
      }
      return result;
    } catch (error) {
      const log = typeof logger.error === "function" ? logger.error : logger.log;
      if (typeof log === "function") log(`[notificações] erro na varredura: ${error?.message || error}`);
      return null;
    } finally {
      running = false;
    }
  }

  timer = setInterval(tick, Math.max(10_000, intervalMs));
  if (typeof timer.unref === "function") timer.unref();
  tick();

  return {
    runOnce: tick,
    stop() {
      stopped = true;
      if (timer) clearInterval(timer);
      timer = null;
    },
    get running() {
      return running;
    }
  };
}
