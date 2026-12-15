-- 14/12/2026 (Kelvin): ligações automáticas da Gabi no Callface, sem computador ligado.
-- Todo dia útil, no horário escolhido, o relógio do ia-sdr manda os mornos/quentes para o webhook de entrada
-- do Callface (POST /webhooks/events/create-contact). O agente de prospecção (Gabi 2) liga sozinho.
create table if not exists public.ligacoes_auto_config (
  id int primary key default 1 check (id = 1),
  ligado boolean not null default false,
  hora text not null default '08:30',
  dias int[] not null default '{1,2,3,4,5}',
  max_dia int not null default 20,
  token text,
  ultimo_dia date,
  atualizado_em timestamptz not null default now()
);
insert into public.ligacoes_auto_config (id) values (1) on conflict (id) do nothing;

create table if not exists public.ligacoes_auto_fila (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid,
  phone text not null,
  nome text,
  metadata jsonb not null default '{}'::jsonb,
  ligar_em timestamptz not null default now(),
  status text not null default 'agendado', -- agendado | enviado | erro | cancelado
  enviado_em timestamptz,
  erro text,
  origem text default 'auto',
  created_at timestamptz not null default now()
);
create index if not exists ligacoes_auto_fila_status on public.ligacoes_auto_fila (status, ligar_em);

alter table public.ligacoes_auto_config enable row level security;
alter table public.ligacoes_auto_fila enable row level security;
drop policy if exists lac_dono on public.ligacoes_auto_config;
create policy lac_dono on public.ligacoes_auto_config for all to authenticated
  using (public.meu_papel() = 'dono') with check (public.meu_papel() = 'dono');
drop policy if exists laf_dono on public.ligacoes_auto_fila;
create policy laf_dono on public.ligacoes_auto_fila for all to authenticated
  using (public.meu_papel() = 'dono') with check (public.meu_papel() = 'dono');
revoke all on public.ligacoes_auto_config from anon;
revoke all on public.ligacoes_auto_fila from anon;
grant select, insert, update on public.ligacoes_auto_config to authenticated;
grant select, insert, update on public.ligacoes_auto_fila to authenticated;
