-- 12/12/2026 (Kelvin): a chave geral da IA ganha uma janela programada (ex.: rodar só a segunda-feira)
-- e uma lista de exceções (ex.: só a Ana escrevendo as sequências, com o resto desligado).
alter table public.ia_controle add column if not exists janela_inicio timestamptz;
alter table public.ia_controle add column if not exists janela_fim timestamptz;
alter table public.ia_controle add column if not exists excecoes text[] not null default '{}';
grant update (janela_inicio, janela_fim, excecoes) on public.ia_controle to authenticated;
