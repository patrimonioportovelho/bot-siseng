-- Contratos controlados: qual modelo cada processo usa (compra e venda ou locacao sem administracao).
alter table contratos_cv add column if not exists modelo text not null default 'compra_venda';
