-- Contrato de Compra e Venda: texto editavel dentro do sistema e PDF por versao.
-- texto: todos os paragrafos da versao (para comparar versoes); origem: cadastro | edicao | definitivo;
-- pdf_*: arquivo em PDF da versao (o .docx continua em arquivo_caminho); codigo: codigo de verificacao impresso.
alter table contratos_cv_versoes
  add column if not exists texto jsonb,
  add column if not exists origem text not null default 'cadastro',
  add column if not exists pdf_caminho text,
  add column if not exists pdf_sha256 text,
  add column if not exists codigo text;
