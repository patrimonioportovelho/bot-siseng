-- Enderecos do IBGE (CNEFE, Censo 2022) de Porto Velho e Jaru, para localizar imoveis no mapa e sugerir endereco.
-- Fonte: IBGE, Cadastro Nacional de Enderecos para Fins Estatisticos.
create table if not exists public.enderecos_ibge (
  id bigint generated always as identity primary key,
  cidade text not null,          -- "porto velho" ou "jaru"
  rua_chave text not null,       -- nome da rua normalizado, para comparar
  numero integer not null,
  logradouro text not null,      -- nome como no IBGE, para mostrar
  cep text,
  bairro text,
  latitude double precision not null,
  longitude double precision not null,
  nivel smallint not null        -- NV_GEO_COORD: 1 a 3 no endereco, 4 a 6 aproximado
);
create index if not exists idx_enderecos_ibge_rua on public.enderecos_ibge (cidade, rua_chave, numero);
create index if not exists idx_enderecos_ibge_ponto on public.enderecos_ibge (latitude, longitude);
-- so o servidor (Prisma) le; nada pela API publica do Supabase
alter table public.enderecos_ibge enable row level security;

-- contrato do anuncio no iList ("Com Representação" / "Sem Representação") e validade
alter table public.imoveis add column if not exists anuncio_contrato text;
alter table public.imoveis add column if not exists anuncio_validade date;
