-- Agenda: duração/tamanho no pedido ao marketing, bloqueio de dias (assinado com PIN) e atividades/lembretes personalizados.
alter table solicitacoes_agenda add column if not exists duracao_min integer;
alter table solicitacoes_agenda add column if not exists tamanho_imovel text;
alter table marketing_atividades add column if not exists duracao_min integer;

create table if not exists agenda_bloqueios (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('data','semanal')),
  data_inicio date not null,
  data_fim date,
  dia_semana smallint check (dia_semana between 0 and 6),
  motivo text not null,
  criado_por uuid not null references parceiros(id),
  criado_em timestamptz not null default now(),
  removido_por uuid references parceiros(id),
  removido_em timestamptz,
  check ((tipo = 'semanal') = (dia_semana is not null)),
  check (data_fim is null or data_fim >= data_inicio)
);

create table if not exists agenda_atividades (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('atividade','lembrete')),
  titulo text not null,
  descricao text,
  local text,
  data date not null,
  hora text,
  duracao_min integer,
  publico text not null check (publico in ('todos','alguns','so_eu')),
  criado_por uuid not null references parceiros(id),
  criado_em timestamptz not null default now(),
  email_enviado_em timestamptz,
  excluido boolean not null default false
);
create index if not exists idx_agenda_atividades_data on agenda_atividades (data);

create table if not exists agenda_participantes (
  atividade_id uuid not null references agenda_atividades(id) on delete cascade,
  parceiro_id uuid not null references parceiros(id),
  primary key (atividade_id, parceiro_id)
);
create index if not exists idx_agenda_participantes_parceiro on agenda_participantes (parceiro_id);

-- só o sistema (conexão do servidor) acessa; nada pela API pública do Supabase
alter table agenda_bloqueios enable row level security;
alter table agenda_atividades enable row level security;
alter table agenda_participantes enable row level security;
revoke all on agenda_bloqueios, agenda_atividades, agenda_participantes from anon, authenticated;
