-- Localização das amostras do estudo de mercado, para a camada de anúncios no mapa de avaliação.
alter table public.acm_amostras
  add column if not exists latitude double precision,
  add column if not exists longitude double precision,
  add column if not exists localizacao_origem text;
