-- PIN de 4 dígitos do administrativo e fluxo controlado do Contrato de Compra e Venda — 01/12/2026.
--   parceiros.pin_*: PIN que cada pessoa do administrativo usa para autorizar passos do contrato (guardado só como hash).
--   pin_redefinicoes: pedidos de redefinição por e-mail (token guardado só como hash, validade curta, uso único).
--   contratos_cv: um processo por transação (em_edicao -> definitivo -> assinado, ou cancelado).
--   contratos_cv_versoes: cada minuta/contrato gerado, com a foto dos dados no momento (imutável).
--   contratos_cv_eventos: linha do tempo encadeada por hash (cada evento carrega o hash do anterior; imutável).
-- Para desfazer: DROP TABLE contratos_cv_eventos, contratos_cv_versoes, contratos_cv, pin_redefinicoes;
--                ALTER TABLE parceiros DROP COLUMN pin_hash, DROP COLUMN pin_definido_em, DROP COLUMN pin_falhas, DROP COLUMN pin_bloqueado_ate;

ALTER TABLE parceiros
  ADD COLUMN IF NOT EXISTS pin_hash TEXT,
  ADD COLUMN IF NOT EXISTS pin_definido_em TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS pin_falhas INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pin_bloqueado_ate TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS pin_redefinicoes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parceiro_id UUID NOT NULL REFERENCES parceiros(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL,
  expira_em   TIMESTAMPTZ NOT NULL,
  usado_em    TIMESTAMPTZ,
  criado_em   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pin_redefinicoes_parceiro_idx ON pin_redefinicoes (parceiro_id, criado_em DESC);

CREATE TABLE IF NOT EXISTS contratos_cv (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transacao_id     UUID NOT NULL UNIQUE REFERENCES transacoes(id),
  status           TEXT NOT NULL DEFAULT 'em_edicao' CHECK (status IN ('em_edicao', 'definitivo', 'assinado', 'cancelado')),
  ajustes          JSONB NOT NULL DEFAULT '{"clausulas": []}',
  versao_atual     INTEGER NOT NULL DEFAULT 0,
  aberto_por       UUID,
  aberto_em        TIMESTAMPTZ NOT NULL DEFAULT now(),
  definitivo_em    TIMESTAMPTZ,
  definitivo_por   UUID,
  assinado_em      DATE,
  assinado_por     UUID,
  assinado_obs     TEXT,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS contratos_cv_versoes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contrato_id     UUID NOT NULL REFERENCES contratos_cv(id),
  numero          INTEGER NOT NULL,
  tipo            TEXT NOT NULL CHECK (tipo IN ('minuta', 'definitivo')),
  criado_por      UUID,
  criado_por_nome TEXT,
  criado_em       TIMESTAMPTZ NOT NULL DEFAULT now(),
  dados           JSONB NOT NULL,
  ajustes         JSONB NOT NULL,
  hash_dados      TEXT NOT NULL,
  arquivo_caminho TEXT NOT NULL,
  arquivo_sha256  TEXT NOT NULL,
  extensao        TEXT NOT NULL DEFAULT 'docx',
  UNIQUE (contrato_id, numero)
);

CREATE TABLE IF NOT EXISTS contratos_cv_eventos (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contrato_id   UUID NOT NULL REFERENCES contratos_cv(id),
  seq           INTEGER NOT NULL,
  tipo          TEXT NOT NULL,
  ator_id       UUID,
  ator_nome     TEXT,
  ts            TEXT NOT NULL,
  detalhe       JSONB NOT NULL DEFAULT '{}',
  hash_anterior TEXT NOT NULL,
  hash          TEXT NOT NULL,
  UNIQUE (contrato_id, seq)
);

-- Versões e eventos nunca mudam nem são apagados (nem por engano).
CREATE OR REPLACE FUNCTION contratos_cv_bloquear_alteracao() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Registro do contrato é imutável (% em %).', TG_OP, TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_contratos_cv_eventos_imutavel ON contratos_cv_eventos;
CREATE TRIGGER trg_contratos_cv_eventos_imutavel BEFORE UPDATE OR DELETE ON contratos_cv_eventos FOR EACH ROW EXECUTE FUNCTION contratos_cv_bloquear_alteracao();
DROP TRIGGER IF EXISTS trg_contratos_cv_versoes_imutavel ON contratos_cv_versoes;
CREATE TRIGGER trg_contratos_cv_versoes_imutavel BEFORE UPDATE OR DELETE ON contratos_cv_versoes FOR EACH ROW EXECUTE FUNCTION contratos_cv_bloquear_alteracao();

ALTER TABLE pin_redefinicoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE contratos_cv ENABLE ROW LEVEL SECURITY;
ALTER TABLE contratos_cv_versoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE contratos_cv_eventos ENABLE ROW LEVEL SECURITY;
