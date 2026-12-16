-- Link curto (sisengimob.com.br/c/CODIGO) para ler o PDF do contrato enviado ao cliente ou corretor.
create table if not exists contratos_cv_links (
  codigo text primary key,
  contrato_id uuid not null references contratos_cv(id) on delete cascade,
  versao_numero int not null,
  caminho text not null,
  criado_por uuid,
  criado_em timestamptz not null default now(),
  expira_em timestamptz not null
);
create index if not exists idx_contratos_cv_links_contrato on contratos_cv_links(contrato_id);
alter table contratos_cv_links enable row level security;
