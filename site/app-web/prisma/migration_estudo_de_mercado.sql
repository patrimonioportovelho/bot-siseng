-- Estudo de mercado (análise comparativa). Só acrescenta colunas e tabelas.
alter table imoveis
  add column if not exists area_total numeric(12,2),
  add column if not exists area_construida numeric(12,2),
  add column if not exists dormitorios smallint,
  add column if not exists suites smallint,
  add column if not exists banheiros smallint,
  add column if not exists vagas smallint,
  add column if not exists foto_caminho text;

-- banco de amostras, compartilhado entre os estudos
create table if not exists acm_amostras (
  id uuid primary key default gen_random_uuid(),
  tipo_imovel text,
  titulo text,
  anunciado_por text,
  anunciado_em date,
  endereco text not null,
  area_total numeric(12,2),
  area_construida numeric(12,2),
  valor numeric(14,2) not null check (valor > 0),
  valor_tipo text not null default 'anunciado' check (valor_tipo in ('anunciado','vendido')),
  condominio numeric(14,2),
  iptu numeric(14,2),
  ano_construcao smallint,
  dormitorios smallint,
  suites smallint,
  banheiros smallint,
  vagas smallint,
  observacoes text,
  url text,
  foto_caminho text,
  imovel_id uuid references imoveis(id) on delete set null,
  criado_por uuid references parceiros(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists estudos_mercado (
  id uuid primary key default gen_random_uuid(),
  gestao_id uuid not null unique references gestoes(id) on delete cascade,
  base text not null default 'construida' check (base in ('construida','total')),
  pct_otimista numeric(6,2) not null default 15,
  pct_mercado numeric(6,2) not null default -15,
  pct_competitivo numeric(6,2) not null default -30,
  valor_otimista numeric(14,2),
  valor_mercado numeric(14,2),
  valor_competitivo numeric(14,2),
  mostrar_otimista boolean not null default false,
  mostrar_mercado boolean not null default true,
  mostrar_competitivo boolean not null default true,
  apresentar_como text not null default 'corretor' check (apresentar_como in ('corretor','empresa')),
  apresentar_parceiro_id uuid references parceiros(id) on delete set null,
  conclusao text,
  criado_por uuid references parceiros(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists estudos_mercado_amostras (
  estudo_id uuid not null references estudos_mercado(id) on delete cascade,
  amostra_id uuid not null references acm_amostras(id) on delete cascade,
  ordem int not null default 0,
  primary key (estudo_id, amostra_id)
);

create index if not exists idx_estudos_amostras_amostra on estudos_mercado_amostras(amostra_id);

-- acesso só pelo servidor do sistema (a chave pública do navegador não enxerga nada)
alter table acm_amostras enable row level security;
alter table estudos_mercado enable row level security;
alter table estudos_mercado_amostras enable row level security;
