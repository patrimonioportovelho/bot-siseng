-- Clientes: etiquetas marcadas a mao ("quer comprar", "quer alugar"). As demais etiquetas do Kanban sao calculadas.
alter table clientes add column if not exists interesses text[] not null default '{}';
