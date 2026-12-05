# Deploy do Contribua

Guia para colocar a aplicação em produção usando **PM2**, com o **PostgreSQL fora do
docker-compose** (servidor/instância própria). O `docker-compose.yml` fica apenas como
**base de testes** local.

Arquivos envolvidos:

| Arquivo | Papel |
|---------|-------|
| `deploy.sh` | Script de deploy executado no servidor (git pull, dependências, migração, PM2). |
| `ecosystem.config.cjs` | Configuração do processo no PM2. |
| `.github/workflows/deploy.yml` | Workflow do GitHub Actions que chama o `deploy.sh` por SSH. |
| `docker-compose.yml` | Só para desenvolvimento/testes. **Não** é usado em produção. |

---

## 1. Pré-requisitos no servidor

- **Node.js 20+** (recomendado via [nvm](https://github.com/nvm-sh/nvm)).
- **PM2** global: `npm install -g pm2`
- **PostgreSQL** acessível (local ou gerenciado). O banco **não** é criado pelo docker-compose.
- **Git** e acesso de leitura ao repositório.
- (Opcional) **Nginx** como proxy reverso e HTTPS.
- Usuário SSH com acesso ao diretório da aplicação.

## 2. Banco de dados (fora do docker)

Crie o banco e um usuário no seu Postgres:

```sql
CREATE USER contribua WITH PASSWORD 'uma-senha-forte';
CREATE DATABASE contribua OWNER contribua;
```

A `DATABASE_URL` ficará assim (exemplo):

```
postgres://contribua:uma-senha-forte@127.0.0.1:5432/contribua
```

> O schema (tabelas) é criado pelo próprio deploy com `npm run migrate`.
>
> **pgcrypto:** o schema usa `gen_random_uuid()`. No PostgreSQL 13+ a extensão
> `pgcrypto` é *trusted* e o próprio dono do banco consegue criá-la. Em versões
> anteriores (ex.: PostgreSQL 10–12), rode uma vez como superusuário:
>
> ```sql
> \c contribua
> CREATE EXTENSION IF NOT EXISTS pgcrypto;
> ```
>
> Se a migração falhar, o deploy é interrompido e o PM2 continua na versão
> anterior. Corrija o acesso, rode `npm run migrate` e depois
> `pm2 restart contribua`.

## 3. Primeira instalação (manual)

```bash
# 1. Clonar o projeto
git clone <URL_DO_REPOSITORIO> contribua
cd contribua

# 2. Criar o .env de produção (NÃO versionar)
cp .env.example .env
nano .env
```

Conteúdo do `.env` em produção:

```env
PORT=3000
DATABASE_URL=postgres://contribua:uma-senha-forte@127.0.0.1:5432/contribua
JWT_SECRET=um-segredo-bem-grande-e-aleatorio
NODE_ENV=production
# URL pública real, usada nos links das notificações automáticas
PUBLIC_BASE_URL=https://seu-dominio.com
# Agendador embutido no próprio servidor (não há processo separado)
NOTIFICATIONS_INLINE=true
NOTIFICATION_INTERVAL_MS=60000
NOTIFICATION_SLOT_GRACE_MINUTES=20
NOTIFICATION_TIME_ZONE=America/Sao_Paulo
```

> `PUBLIC_BASE_URL` é obrigatória para os envios automáticos. Sem ela, o serviço
> registra a falha e **não envia** a mensagem (evita links quebrados).
> As notificações rodam embutidas no processo `contribua`; não existe segundo
> processo PM2 de agendador.

```bash
# 3. Dependências + schema
npm ci --omit=dev
npm run migrate

# 4. Subir com PM2
pm2 startOrReload ecosystem.config.cjs --env production
pm2 save

# 5. Iniciar o PM2 junto com o servidor
pm2 startup            # siga a instrução exibida
pm2 save
```

A aplicação sobe em `http://localhost:3000`.

> ⚠️ **Importante:** com `NODE_ENV=production` o cookie de sessão é `secure`, ou seja,
> **só funciona via HTTPS**. Para testes rápidos sem TLS, use `NODE_ENV=development`
> ou publique por trás de um proxy HTTPS (recomendado).

## 4. Nginx (opcional, recomendado) + HTTPS

```nginx
server {
    listen 80;
    server_name seu-dominio.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Depois gere o certificado com o Certbot:

```bash
sudo certbot --nginx -d seu-dominio.com
```

## 5. Deploy automático (GitHub Actions)

O workflow `.github/workflows/deploy.yml` roda a cada `push` na branch `main`
(e também pelo botão **Run workflow**). Ele entra por SSH no servidor e executa o
`deploy.sh`.

Cadastre os **secrets** em *GitHub → Settings → Secrets and variables → Actions*:

| Secret | Descrição | Exemplo |
|--------|-----------|---------|
| `SSH_HOST` | IP/host do servidor | `203.0.113.10` |
| `SSH_USER` | Usuário SSH | `deploy` |
| `SSH_KEY` | Chave privada SSH (conteúdo completo) | `-----BEGIN OPENSSH PRIVATE KEY-----...` |
| `SSH_PORT` | Porta SSH (opcional, padrão 22) | `22` |
| `APP_DIR` | Caminho da aplicação no servidor | `/home/deploy/contribua` |

Para a chave: gere um par dedicado (`ssh-keygen -t ed25519`) e adicione a chave
**pública** ao `~/.ssh/authorized_keys` do usuário no servidor.

> ⚠️ O `APP_DIR` precisa apontar para o diretório que contém o `deploy.sh`
> (ex.: `/home/contribua`). Se estiver vazio, o workflow usa `/home/contribua` como
> padrão. Se o erro for `bash: deploy.sh: No such file or directory`, o log do Actions
> mostra o diretório acessado (`APP_DIR=...` / `Diretório atual: ...`) para você corrigir
> o secret. `APP_DIR` deve ser cadastrado como **Secret** (não como *Variable*).

### O que o `deploy.sh` faz

1. `git fetch` + `git reset --hard origin/main` (publica exatamente o que está no repositório).
2. `npm ci --omit=dev` (instala dependências de produção).
3. `npm run migrate` (aplica o schema no Postgres externo).
4. `pm2 startOrReload ecosystem.config.cjs --env production` + `pm2 save`.

## 6. docker-compose (apenas testes)

Para testar localmente sem instalar Postgres:

```bash
POSTGRES_PORT=5433 docker compose up -d      # sobe um Postgres de teste
# no .env: DATABASE_URL=postgres://postgres:postgres@localhost:5433/contribua
npm install
npm run migrate
npm run dev
```

Para derrubar: `docker compose down` (os dados ficam no volume `espaco_mirante_pgdata`).

> Em produção **não** use este compose: aponte a `DATABASE_URL` para o seu Postgres real.

## 7. Comandos úteis (PM2)

```bash
pm2 status                 # lista os processos
pm2 logs contribua         # logs do servidor e das notificações em tempo real
pm2 restart contribua      # reinicia o servidor (e o serviço embutido)
pm2 reload contribua       # recarga sem downtime do servidor
pm2 stop contribua         # para o servidor e o agendador embutido
pm2 delete contribua       # remove o processo do PM2
pm2 monit                  # monitor de CPU/memória
```

O agendador compartilha o log do processo `contribua`; os envios aparecem com
o prefixo `[notificações]`.

## 8. Variáveis de ambiente

| Variável | Descrição |
|----------|-----------|
| `PORT` | Porta do servidor Express (padrão 3000). |
| `DATABASE_URL` | String de conexão do PostgreSQL. |
| `JWT_SECRET` | Segredo para assinar os tokens de sessão (troque!). |
| `NODE_ENV` | `production` em produção (cookie `secure`, exige HTTPS). |
| `PUBLIC_BASE_URL` | URL pública real (ex.: `https://seu-dominio.com`) usada nos links das notificações. |
| `NOTIFICATIONS_INLINE` | `true` (padrão) mantém o agendador embutido no servidor. Use `false` somente para desligá-lo. |
| `NOTIFICATION_INTERVAL_MS` | Intervalo entre varreduras do agendador (padrão 60000). |
| `NOTIFICATION_SLOT_GRACE_MINUTES` | Janela de tolerância para recuperar um horário após reinício (padrão 20). |
| `NOTIFICATION_MAX_ATTEMPTS` | Tentativas para falhas consideradas seguras de repetir (padrão 3). |
| `NOTIFICATION_RETRY_DELAY_MINUTES` | Atraso entre tentativas seguras (padrão 5). |
| `NOTIFICATION_RECOVER_AFTER_MINUTES` | Tempo para marcar execução travada como resultado desconhecido (padrão 10). |
| `NOTIFICATION_TIME_ZONE` | Fuso das datas civis (padrão `America/Sao_Paulo`). |
| `POSTGRES_PORT` | Só usada pelo docker-compose de testes. |

## 9. Deploy manual (sem GitHub Actions)

```bash
cd /caminho/da/app
./deploy.sh
```

Certifique-se de que o `deploy.sh` tem permissão de execução:

```bash
chmod +x deploy.sh
```

## 10. Problemas comuns

### A aplicação abre, mas criar/editar evento retorna "Erro interno do servidor"

Sintoma clássico de **schema não aplicado**. O código novo consulta colunas que a
migração cria (por exemplo `payment_tables.event_status` e as tabelas
`event_notification_*`). Se `npm run migrate` não rodou ou falhou, o Postgres
responde `column ... does not exist` e o painel mostra erro 500.

Confira nos logs:

```bash
pm2 logs contribua --lines 100
```

E rode a migração manualmente:

```bash
npm run migrate
pm2 restart contribua
```

### A migração falha com "permission denied" ou "must be owner of"

- O usuário da `DATABASE_URL` precisa ser **dono** das tabelas (ou ter privilégio
  para criá-las e alterá-las).
- Em PostgreSQL anterior à versão 13, `CREATE EXTENSION pgcrypto` exige
  superusuário. Rode uma vez:
  `CREATE EXTENSION IF NOT EXISTS pgcrypto;`
- Se as tabelas foram criadas por outro usuário, ajuste o dono:
  `ALTER TABLE payment_tables OWNER TO contribua;` (repita para as demais).

### Notificações salvas, mas o horário exibido/executado é outro

Confirme que o servidor foi reiniciado após o deploy (`pm2 restart contribua`).
O horário configurado é lido das colunas `morning_time`, `afternoon_time` e
`evening_time`; a interface mostra o próximo envio com base nelas.
