-- Pedido de distrato de compra e venda feito pelo corretor no portal e decidido pelo administrativo.
-- Guarda o status/andamento da venda de antes do pedido para voltar a eles se o pedido for recusado ou cancelado.
create table if not exists transacoes_distratos (
  id uuid primary key default gen_random_uuid(),
  transacao_id uuid not null references transacoes(id) on delete cascade,
  solicitado_por uuid not null references parceiros(id),
  condicoes text not null,
  status text not null default 'pendente' check (status in ('pendente', 'aceito', 'recusado', 'cancelado')),
  status_anterior text,
  andamento_anterior text,
  solicitado_em timestamptz not null default now(),
  decidido_por uuid references parceiros(id),
  decidido_em timestamptz,
  resposta text
);
-- no máximo um pedido aberto por venda
create unique index if not exists uq_transacoes_distratos_pendente on transacoes_distratos(transacao_id) where status = 'pendente';
create index if not exists idx_transacoes_distratos_transacao on transacoes_distratos(transacao_id);
create index if not exists idx_transacoes_distratos_status on transacoes_distratos(status);
alter table transacoes_distratos enable row level security;
