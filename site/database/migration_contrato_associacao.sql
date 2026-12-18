-- Contrato de associacao do corretor e do corretor estagiario passam a usar o mesmo controle dos contratos
-- (versoes, historico encadeado, editor de texto, assinatura pela Clicksign). O dono do documento passa a poder ser um parceiro.
alter table contratos_cv add column if not exists parceiro_id uuid references parceiros(id);
alter table contratos_cv drop constraint if exists contratos_cv_um_dono;
alter table contratos_cv add constraint contratos_cv_um_dono check (num_nonnulls(transacao_id, gestao_id, parceiro_id) = 1);
-- um contrato de cada modelo por parceiro (quem era estagiario e vira corretor ganha um segundo, de outro modelo)
create unique index if not exists contratos_cv_parceiro_modelo_uniq on contratos_cv (parceiro_id, modelo);
