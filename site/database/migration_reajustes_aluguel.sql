-- Histórico dos reajustes de aluguel: o valor antigo continua valendo nos meses anteriores (DIMOB e informe).
-- Já aplicada no Supabase (migração reajustes_aluguel).
create table if not exists public.reajustes_aluguel (
  id uuid primary key default gen_random_uuid(),
  transacao_id uuid not null references public.transacoes(id),
  aniversario date not null,
  indice text not null,
  percentual numeric(8,6) not null default 0,
  aluguel_anterior numeric(14,2) not null,
  aluguel_novo numeric(14,2) not null,
  observacao text,
  valores_antes jsonb, -- o que havia na transação e nos lançamentos, para desfazer
  aplicado_por_parceiro_id uuid references public.parceiros(id),
  created_at timestamptz not null default now(),
  unique (transacao_id, aniversario)
);
alter table public.reajustes_aluguel enable row level security;
