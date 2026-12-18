-- Distrato do contrato de associação do corretor: passa pelo mesmo fluxo controlado (contratos_cv, dono = parceiro)
-- e o PDF assinado entra em documentos_gerados com este tipo.
alter table documentos_gerados drop constraint if exists documentos_gerados_tipo_documento_check;
alter table documentos_gerados add constraint documentos_gerados_tipo_documento_check check (tipo_documento = any (array[
  'contrato_locacao','contrato_locacao_sem_administracao','contrato_compra_venda','carta_preferencia','contrato_administracao',
  'contrato_associacao_corretor','contrato_associacao_corretor_estagiario','distrato_associacao_corretor','termo_entrega_chaves',
  'recibo_honorarios','repasse_administracao','repasse_primeira_locacao','contrato_gestao','proposta_compra_venda','ficha_captacao'
]::text[]));
