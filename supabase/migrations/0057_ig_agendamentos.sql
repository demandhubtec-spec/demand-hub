-- 0057 · Agenda de posts do Instagram (publicação pelo portal, sem Meta Business Suite)
-- O gestor agenda no portal (Marketing > Instagram Direct > Agenda): tipo, mídias (URLs públicas
-- JPG/MP4), legenda e data/hora. A função ig-agenda publica pela API oficial da Meta no horário.
-- As mídias enviadas pelo portal ficam no bucket público ig-agenda.
--
-- Para desfazer: select cron.unschedule('ig-agenda-tick'); drop table public.ig_agendamentos;

create table if not exists public.ig_agendamentos (
  id                uuid primary key default gen_random_uuid(),
  titulo            text not null default '' check (length(titulo) <= 120),
  tipo              text not null default 'CAROUSEL' check (tipo in ('IMAGE', 'CAROUSEL', 'REELS')),
  midias            text[] not null check (cardinality(midias) between 1 and 10),
  capa_url          text,
  legenda           text not null default '' check (length(legenda) <= 2200),
  publicar_em       timestamptz not null,
  status            text not null default 'agendado'
                      check (status in ('rascunho', 'agendado', 'processando', 'publicado', 'erro', 'cancelado')),
  palavra_gatilho   text,
  container_id      text,
  processando_desde timestamptz,
  tentativas        integer not null default 0,
  ig_media_id       text,
  permalink         text,
  publicado_em      timestamptz,
  erro              text,
  criado_em         timestamptz not null default now(),
  atualizado_em     timestamptz not null default now(),
  criado_por        uuid default auth.uid()
);

create index if not exists ig_agendamentos_fila_idx on public.ig_agendamentos (status, publicar_em);

drop trigger if exists ig_agendamentos_tocar on public.ig_agendamentos;
create trigger ig_agendamentos_tocar before update on public.ig_agendamentos
  for each row execute function public.ig_gatilhos_tocar();

alter table public.ig_agendamentos enable row level security;
drop policy if exists ig_agendamentos_gestor on public.ig_agendamentos;
create policy ig_agendamentos_gestor on public.ig_agendamentos
  for all to authenticated
  using (not public.sou_colaborador())
  with check (not public.sou_colaborador());
revoke all on public.ig_agendamentos from anon;

-- Bucket público para as mídias (a Meta baixa pela URL pública)
insert into storage.buckets (id, name, public)
values ('ig-agenda', 'ig-agenda', true)
on conflict (id) do update set public = true;

drop policy if exists ig_agenda_upload on storage.objects;
create policy ig_agenda_upload on storage.objects
  for insert to authenticated
  with check (bucket_id = 'ig-agenda' and not public.sou_colaborador());
drop policy if exists ig_agenda_apagar on storage.objects;
create policy ig_agenda_apagar on storage.objects
  for delete to authenticated
  using (bucket_id = 'ig-agenda' and not public.sou_colaborador());

-- Relógio: a cada 5 minutos, com a mesma autenticação (x-cron-secret) do tick do robô
do $$
declare cmd text;
begin
  select command into cmd from cron.job where command like '%bright-respondig-boter%job=tick%' limit 1;
  if cmd is null then
    raise notice 'job do robô não encontrado: agende ig-agenda-tick manualmente';
  elsif not exists (select 1 from cron.job where jobname = 'ig-agenda-tick') then
    perform cron.schedule('ig-agenda-tick', '*/5 * * * *', replace(cmd, 'bright-respondig-boter', 'ig-agenda'));
  end if;
end $$;
