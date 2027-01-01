-- Imoveis de fora (nascidos de uma proposta), localizacao para o mapa e vinculo proposta -> imovel.
-- Aplicada em producao em 01/01/2027. So acrescenta colunas.

alter table public.imoveis
  add column if not exists origem text,                  -- 'externo' quando veio de uma proposta; nulo nos demais
  add column if not exists latitude double precision,
  add column if not exists longitude double precision,
  add column if not exists localizacao_origem text;      -- 'prefeitura' (lote pela inscricao) ou 'manual'

alter table public.propostas
  add column if not exists imovel_id uuid references public.imoveis(id) on delete set null;

create index if not exists idx_propostas_imovel on public.propostas (imovel_id);
