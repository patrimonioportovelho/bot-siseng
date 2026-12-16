-- Ficha de captacao e contrato de gestao passam a usar o mesmo controle dos contratos (versoes, historico, assinaturas).
alter table contratos_cv alter column transacao_id drop not null;
alter table contratos_cv add column if not exists gestao_id uuid unique;
alter table contratos_cv add constraint contratos_cv_um_dono check (num_nonnulls(transacao_id, gestao_id) = 1);
