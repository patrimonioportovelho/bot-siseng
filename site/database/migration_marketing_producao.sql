-- Marketing: quadro de Producao (pendencia, marcos de captacao e historico de etapas/aprovacoes).
alter table marketing_producoes
  add column if not exists pendencia text,
  add column if not exists marcos jsonb not null default '{}'::jsonb,
  add column if not exists status_atualizado_em timestamptz;

create table if not exists marketing_producao_eventos (
  id uuid primary key default gen_random_uuid(),
  producao_id uuid not null references marketing_producoes(id) on delete cascade,
  tipo text not null,
  de text,
  para text,
  comentario text,
  link text,
  autor_id uuid,
  autor_nome text,
  criado_em timestamptz not null default now()
);
create index if not exists idx_marketing_producao_eventos_producao on marketing_producao_eventos(producao_id, criado_em);
alter table marketing_producao_eventos enable row level security;
