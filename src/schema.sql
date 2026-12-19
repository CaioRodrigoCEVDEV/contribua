-- Schema da plataforma Contribua
-- Cada usuário (tenant) é dono de várias "tabelas" de contribuição.
-- Os participantes pertencem a uma tabela.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text NOT NULL,
  email           text NOT NULL UNIQUE,
  password_hash   text NOT NULL,
  openai_key      text NOT NULL DEFAULT '',
  openai_model    text NOT NULL DEFAULT '',
  openai_base_url text NOT NULL DEFAULT '',
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- Acesso de colaborador: usuários com role 'buffet' pertencem a um organizador
-- (owner_id) e só podem gerenciar itens do buffet das tabelas liberadas.
ALTER TABLE users ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'owner';
ALTER TABLE users ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES users(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS users_owner_idx ON users (owner_id) WHERE owner_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS payment_tables (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slug               text NOT NULL UNIQUE,
  title              text NOT NULL,
  subtitle           text NOT NULL DEFAULT '',
  installment_label  text NOT NULL DEFAULT '1ª PARCELA',
  installment_due    text NOT NULL DEFAULT '',
  installment_cents  integer NOT NULL DEFAULT 5000,
  total_goal_cents   integer NOT NULL DEFAULT 0,
  pix_name           text NOT NULL DEFAULT '',
  pix_key            text NOT NULL DEFAULT '',
  header_image       text NOT NULL DEFAULT '',
  allow_public_edit  boolean NOT NULL DEFAULT true,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS participants (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_id             uuid NOT NULL REFERENCES payment_tables(id) ON DELETE CASCADE,
  name                 text NOT NULL,
  paid                 boolean NOT NULL DEFAULT false,
  paid_cents           integer,
  participation_status text NOT NULL DEFAULT 'active',
  note                 text NOT NULL DEFAULT '',
  position             integer NOT NULL DEFAULT 0,
  updated_at           timestamptz NOT NULL DEFAULT now()
);

-- Participação independente do pagamento: quem desiste continua no histórico
-- e mantém o pagamento já registrado, mas deixa de gerar nova cobrança.
ALTER TABLE participants
  ADD COLUMN IF NOT EXISTS participation_status text NOT NULL DEFAULT 'active';

-- Valor efetivo do pagamento. Congela a cota recalculada quando o participante
-- é marcado como pago, para que uma nova divisão não o devolva à parcela
-- original. Registros antigos pagos são migrados com o valor da parcela atual,
-- preservando exatamente o total recebido que o sistema já mostrava.
ALTER TABLE participants
  ADD COLUMN IF NOT EXISTS paid_cents integer;

UPDATE participants p
   SET paid_cents = t.installment_cents
  FROM payment_tables t
 WHERE p.table_id = t.id
   AND p.paid
   AND p.paid_cents IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'participants_participation_status_check'
       AND conrelid = 'participants'::regclass
  ) THEN
    ALTER TABLE participants
      ADD CONSTRAINT participants_participation_status_check
      CHECK (participation_status IN ('active', 'withdrawn'));
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'participants_paid_cents_check'
       AND conrelid = 'participants'::regclass
  ) THEN
    ALTER TABLE participants
      ADD CONSTRAINT participants_paid_cents_check
      CHECK (paid_cents IS NULL OR paid_cents >= 0);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS participants_table_idx ON participants (table_id, position);
CREATE INDEX IF NOT EXISTS payment_tables_user_idx ON payment_tables (user_id, created_at DESC);

-- Tabelas cujo buffet um colaborador pode gerenciar (ver users.role).
CREATE TABLE IF NOT EXISTS buffet_editors (
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  table_id   uuid NOT NULL REFERENCES payment_tables(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, table_id)
);

CREATE INDEX IF NOT EXISTS buffet_editors_table_idx ON buffet_editors (table_id);

-- Garante a coluna updated_at em bancos criados antes desta versão.
ALTER TABLE payment_tables ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Imagem exibida no cabeçalho público (data URL). Bancos antigos ganham a coluna.
ALTER TABLE payment_tables ADD COLUMN IF NOT EXISTS header_image text NOT NULL DEFAULT '';

-- Configuração de IA por tenant (chave criptografada em repouso).
ALTER TABLE users ADD COLUMN IF NOT EXISTS openai_key text NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS openai_model text NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS openai_base_url text NOT NULL DEFAULT '';

-- Integração com o CRM (endpoint completo do webhook + segredo criptografado em repouso).
ALTER TABLE users ADD COLUMN IF NOT EXISTS crm_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS crm_endpoint_url text NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS crm_secret text NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS crm_send_image boolean NOT NULL DEFAULT true;

-- Local do evento (endereço + link do Google Maps) e galeria de fotos do local.
ALTER TABLE payment_tables ADD COLUMN IF NOT EXISTS location_address text NOT NULL DEFAULT '';
ALTER TABLE payment_tables ADD COLUMN IF NOT EXISTS location_url text NOT NULL DEFAULT '';

-- Contador de visitas da página pública.
ALTER TABLE payment_tables ADD COLUMN IF NOT EXISTS visits integer NOT NULL DEFAULT 0;

-- Situação do evento. Eventos antigos continuam ativos; as notificações só são
-- enviadas enquanto o evento estiver "active" e houver pendentes.
ALTER TABLE payment_tables ADD COLUMN IF NOT EXISTS event_status text NOT NULL DEFAULT 'active';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'payment_tables_event_status_check'
       AND conrelid = 'payment_tables'::regclass
  ) THEN
    ALTER TABLE payment_tables
      ADD CONSTRAINT payment_tables_event_status_check
      CHECK (event_status IN ('active', 'completed', 'cancelled'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS table_images (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_id   uuid NOT NULL REFERENCES payment_tables(id) ON DELETE CASCADE,
  image      text NOT NULL,
  position   integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS table_images_idx ON table_images (table_id, position);

-- Buffet: itens que os convidados podem levar e as reservas feitas no link público.
-- A quantidade deixou de existir: o item é apenas algo que alguém se dispõe a
-- levar, e várias pessoas podem se vincular ao mesmo item. Bancos antigos podem
-- manter a coluna `quantity`, que não é mais lida nem escrita pela aplicação.
CREATE TABLE IF NOT EXISTS buffet_items (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_id    uuid NOT NULL REFERENCES payment_tables(id) ON DELETE CASCADE,
  name        text NOT NULL,
  description text NOT NULL DEFAULT '',
  -- data URL de upload ou caminho de uma foto automática em /buffet.
  image       text NOT NULL DEFAULT '',
  category    text NOT NULL DEFAULT '',
  position    integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE buffet_items ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS buffet_items_table_idx ON buffet_items (table_id, position);

CREATE TABLE IF NOT EXISTS buffet_claims (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id        uuid NOT NULL REFERENCES buffet_items(id) ON DELETE CASCADE,
  participant_id uuid REFERENCES participants(id) ON DELETE SET NULL,
  name           text NOT NULL,
  token          text NOT NULL DEFAULT '',
  created_at     timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE buffet_claims ADD COLUMN IF NOT EXISTS token text NOT NULL DEFAULT '';

-- Reserva vinculada a um participante cadastrado. Várias pessoas podem se
-- vincular ao mesmo item, mas cada participante entra uma única vez.
ALTER TABLE buffet_claims
  ADD COLUMN IF NOT EXISTS participant_id uuid REFERENCES participants(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS buffet_claims_item_idx ON buffet_claims (item_id, created_at);

CREATE UNIQUE INDEX IF NOT EXISTS buffet_claims_participant_item_idx
  ON buffet_claims (item_id, participant_id)
  WHERE participant_id IS NOT NULL;

-- Renomeia a coluna antiga (bancos já criados antes do rebrand para "Contribua").
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'payment_tables' AND column_name = 'rental_total_cents'
  ) THEN
    ALTER TABLE payment_tables RENAME COLUMN rental_total_cents TO total_goal_cents;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Notificações automáticas por evento
--
-- A configuração é individual por evento e nasce desativada. Eventos antigos
-- continuam exatamente como estavam: o agendador só enxerga linhas com
-- `enabled = true`.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS event_notification_settings (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_id            uuid NOT NULL UNIQUE REFERENCES payment_tables(id) ON DELETE CASCADE,
  enabled             boolean NOT NULL DEFAULT false,
  paused              boolean NOT NULL DEFAULT false,
  -- rotation = um envio por dia alternando manhã/tarde/noite
  -- fixed    = envia nos períodos marcados, nos horários configurados
  schedule_mode       text NOT NULL DEFAULT 'rotation',
  -- daily = todos os dias; weekdays = somente os dias marcados
  frequency           text NOT NULL DEFAULT 'daily',
  weekdays            integer[] NOT NULL DEFAULT ARRAY[0,1,2,3,4,5,6]::integer[],
  fixed_periods       text[] NOT NULL DEFAULT ARRAY['manha','tarde','noite']::text[],
  morning_time        time NOT NULL DEFAULT '09:00',
  afternoon_time      time NOT NULL DEFAULT '14:00',
  evening_time        time NOT NULL DEFAULT '19:00',
  -- Etapas da contagem regressiva (dias antes). 0 = dia do vencimento.
  -- Após o vencimento o envio é diário enquanto houver pendentes.
  reminder_days       integer[] NOT NULL DEFAULT ARRAY[7,5,3,2,1,0]::integer[],
  timezone            text NOT NULL DEFAULT 'America/Sao_Paulo',
  -- Primeiro dia do rodízio (manhã). Definido ao ativar as notificações.
  rotation_anchor_date date,
  last_run_at         timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'event_notification_settings_mode_check'
       AND conrelid = 'event_notification_settings'::regclass
  ) THEN
    ALTER TABLE event_notification_settings
      ADD CONSTRAINT event_notification_settings_mode_check
      CHECK (schedule_mode IN ('rotation', 'fixed'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'event_notification_settings_frequency_check'
       AND conrelid = 'event_notification_settings'::regclass
  ) THEN
    ALTER TABLE event_notification_settings
      ADD CONSTRAINT event_notification_settings_frequency_check
      CHECK (frequency IN ('daily', 'weekdays'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS event_notification_settings_enabled_idx
  ON event_notification_settings (enabled, paused)
  WHERE enabled = true AND paused = false;

-- Histórico persistente de tentativas. A chave lógica `dedupe_key` garante
-- idempotência mesmo com duas instâncias do agendador rodando ao mesmo tempo.
CREATE TABLE IF NOT EXISTS event_notification_deliveries (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_id             uuid NOT NULL REFERENCES payment_tables(id) ON DELETE CASCADE,
  dedupe_key           text NOT NULL UNIQUE,
  scheduled_date       date NOT NULL,
  period               text NOT NULL,
  stage                text NOT NULL,
  status               text NOT NULL DEFAULT 'pending',
  message              text NOT NULL DEFAULT '',
  message_source       text NOT NULL DEFAULT 'fallback',
  ai_error             text NOT NULL DEFAULT '',
  participants_active  integer NOT NULL DEFAULT 0,
  participants_paid    integer NOT NULL DEFAULT 0,
  participants_pending integer NOT NULL DEFAULT 0,
  received_cents       integer NOT NULL DEFAULT 0,
  pending_cents        integer NOT NULL DEFAULT 0,
  attempt_count        integer NOT NULL DEFAULT 0,
  crm_idempotency_key  uuid NOT NULL DEFAULT gen_random_uuid(),
  crm_execution_id     text,
  crm_message_id       text,
  unknown_result       boolean NOT NULL DEFAULT false,
  error                text NOT NULL DEFAULT '',
  next_attempt_at      timestamptz,
  started_at           timestamptz,
  finished_at          timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'event_notification_deliveries_status_check'
       AND conrelid = 'event_notification_deliveries'::regclass
  ) THEN
    ALTER TABLE event_notification_deliveries
      ADD CONSTRAINT event_notification_deliveries_status_check
      CHECK (status IN ('pending', 'processing', 'sent', 'failed', 'cancelled'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'event_notification_deliveries_period_check'
       AND conrelid = 'event_notification_deliveries'::regclass
  ) THEN
    ALTER TABLE event_notification_deliveries
      ADD CONSTRAINT event_notification_deliveries_period_check
      CHECK (period IN ('manha', 'tarde', 'noite'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS event_notification_deliveries_table_idx
  ON event_notification_deliveries (table_id, created_at DESC);
CREATE INDEX IF NOT EXISTS event_notification_deliveries_status_idx
  ON event_notification_deliveries (status, scheduled_date);
CREATE INDEX IF NOT EXISTS event_notification_deliveries_retry_idx
  ON event_notification_deliveries (status, next_attempt_at)
  WHERE status = 'failed' AND next_attempt_at IS NOT NULL;

-- Histórico imutável de recálculos de contribuições. Cada linha guarda um
-- retrato do cálculo no momento em que foi confirmado (incluindo a
-- distribuição individual em centavos). Os pagamentos em `participants`
-- nunca são alterados por um recálculo; o recálculo mais recente orienta a
-- leitura financeira da tabela e o histórico permanece consultável.
CREATE TABLE IF NOT EXISTS table_recalculations (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_id                uuid NOT NULL REFERENCES payment_tables(id) ON DELETE CASCADE,
  user_id                 uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  original_total_cents    integer NOT NULL DEFAULT 0 CHECK (original_total_cents >= 0),
  previous_total_cents    integer NOT NULL DEFAULT 0 CHECK (previous_total_cents >= 0),
  new_total_cents         integer NOT NULL DEFAULT 0 CHECK (new_total_cents >= 0),
  estorno_cents           integer NOT NULL DEFAULT 0 CHECK (estorno_cents >= 0),
  active_count            integer NOT NULL DEFAULT 0 CHECK (active_count >= 0),
  withdrawn_count         integer NOT NULL DEFAULT 0 CHECK (withdrawn_count >= 0),
  quota_base_cents        integer NOT NULL DEFAULT 0 CHECK (quota_base_cents >= 0),
  quota_remainder_cents   integer NOT NULL DEFAULT 0 CHECK (quota_remainder_cents >= 0),
  per_participant_cents   integer NOT NULL DEFAULT 0 CHECK (per_participant_cents >= 0),
  paid_total_cents        integer NOT NULL DEFAULT 0 CHECK (paid_total_cents >= 0),
  remaining_total_cents   integer NOT NULL DEFAULT 0 CHECK (remaining_total_cents >= 0),
  surplus_cents           integer NOT NULL DEFAULT 0 CHECK (surplus_cents >= 0),
  withdrawn_paid_cents    integer NOT NULL DEFAULT 0 CHECK (withdrawn_paid_cents >= 0),
  notes                   text NOT NULL DEFAULT '',
  distribution            jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at              timestamptz NOT NULL DEFAULT now(),
  reverted_at             timestamptz
);

-- Rollback lógico: preserva o registro no histórico e apenas o marca como desfeito.
ALTER TABLE table_recalculations ADD COLUMN IF NOT EXISTS reverted_at timestamptz;

CREATE INDEX IF NOT EXISTS table_recalculations_table_created_idx
  ON table_recalculations (table_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS table_recalculations_user_idx
  ON table_recalculations (user_id);


-- Pagamentos complementares do saldo ("restante") após um recálculo.
-- São registros separados dos pagamentos originais em `participants`, para
-- preservar o histórico do que já foi pago e permitir marcar/desmarcar apenas
-- o restante recalculado. Desmarcar faz rollback lógico via `reverted_at`.
CREATE TABLE IF NOT EXISTS participant_remainder_payments (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_id   uuid NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  table_id         uuid NOT NULL REFERENCES payment_tables(id) ON DELETE CASCADE,
  recalculation_id uuid NOT NULL REFERENCES table_recalculations(id) ON DELETE CASCADE,
  amount_cents     integer NOT NULL DEFAULT 0 CHECK (amount_cents >= 0),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  reverted_at      timestamptz,
  UNIQUE (participant_id, recalculation_id)
);

CREATE INDEX IF NOT EXISTS participant_remainder_payments_active_idx
  ON participant_remainder_payments (participant_id, table_id)
  WHERE reverted_at IS NULL;
CREATE INDEX IF NOT EXISTS participant_remainder_payments_recalc_idx
  ON participant_remainder_payments (recalculation_id);
CREATE INDEX IF NOT EXISTS participant_remainder_payments_table_idx
  ON participant_remainder_payments (table_id);
