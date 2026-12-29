-- Composição do valor do lançamento (somar / diminuir) e dados do Demonstrativo de Repasse.
-- Já aplicada no Supabase (migração movimentacoes_demonstrativo).
alter table public.movimentacoes add column if not exists demonstrativo jsonb;
