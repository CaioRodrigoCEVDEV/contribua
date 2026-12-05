// Configuração do PM2 para o Contribua.
// Uso: pm2 startOrReload ecosystem.config.cjs --env production
//
// As notificações automáticas rodam embutidas no próprio servidor (serviço
// interno). Não há processo separado de agendador.
module.exports = {
  apps: [
    {
      name: "contribua",
      script: "src/server.js",
      cwd: __dirname,
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      max_memory_restart: "300M",
      env: {
        NODE_ENV: "production",
        NOTIFICATIONS_INLINE: "true"
      },
      time: true
    }
  ]
};
