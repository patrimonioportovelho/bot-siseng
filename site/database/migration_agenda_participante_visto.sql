-- Quando a pessoa marcada numa atividade deu "Ciente" no portal (vazio = aviso ainda aparece).
alter table agenda_participantes add column if not exists visto_em timestamptz;
