-- O contrato de administracao passa a usar o mesmo controle dos demais (versoes, historico encadeado, editor de texto,
-- assinatura pela Clicksign). O dono do documento passa a poder ser uma administracao.
alter table contratos_cv add column if not exists adm_imovel_id uuid references adm_imoveis(id);
alter table contratos_cv drop constraint if exists contratos_cv_um_dono;
alter table contratos_cv add constraint contratos_cv_um_dono check (num_nonnulls(transacao_id, gestao_id, parceiro_id, adm_imovel_id) = 1);
create unique index if not exists contratos_cv_adm_imovel_id_key on contratos_cv (adm_imovel_id);
