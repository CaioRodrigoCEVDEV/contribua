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
