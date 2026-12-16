-- Assinatura eletronica pela Clicksign: novo status e registro de cada envio (ja aplicada no banco).
alter table contratos_cv drop constraint if exists contratos_cv_status_check;
alter table contratos_cv add constraint contratos_cv_status_check check (status in ('em_edicao','definitivo','em_assinatura','assinado','cancelado'));

create table if not exists contratos_cv_assinaturas (
  id uuid primary key default gen_random_uuid(),
  contrato_id uuid not null references contratos_cv(id) on delete cascade,
  versao_numero int not null,
  status text not null default 'preparando' check (status in ('preparando','enviado','assinado','cancelado','falhou')),
  envelope_id text,
  documento_id text,
  signatarios jsonb not null default '[]'::jsonb,
  aviso text,
  criado_por uuid,
  criado_por_nome text,
  criado_em timestamptz not null default now(),
  finalizado_em timestamptz,
  pdf_assinado_caminho text,
  pdf_assinado_sha256 text,
  updated_at timestamptz not null default now()
);
create index if not exists idx_contratos_cv_assinaturas_contrato on contratos_cv_assinaturas(contrato_id, criado_em desc);
create index if not exists idx_contratos_cv_assinaturas_documento on contratos_cv_assinaturas(documento_id);
alter table contratos_cv_assinaturas enable row level security;
