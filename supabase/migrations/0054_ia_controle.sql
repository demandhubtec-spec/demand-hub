-- 07/12/2026 (Kelvin): chave geral da IA. Um botão no portal liga e desliga tudo que gasta token ou crédito
-- (OpenAI, Apify, Google Places) no Time Comercial IA e no Time de Marketing IA. Desligada, os relógios
-- (tick, estúdio, coleta e o disparo da prospecção) saem sem rodar nada e as chamadas pagas são barradas.
create table if not exists public.ia_controle (
  id int primary key default 1 check (id = 1),
  ligado boolean not null default true,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid
);
insert into public.ia_controle (id, ligado) values (1, true) on conflict (id) do nothing;

alter table public.ia_controle enable row level security;
drop policy if exists ia_controle_ver on public.ia_controle;
create policy ia_controle_ver on public.ia_controle for select to authenticated using (true);
drop policy if exists ia_controle_dono on public.ia_controle;
create policy ia_controle_dono on public.ia_controle for update to authenticated
  using (public.meu_papel() = 'dono') with check (public.meu_papel() = 'dono');
revoke all on public.ia_controle from anon;
grant select, update (ligado, atualizado_em, atualizado_por) on public.ia_controle to authenticated;
