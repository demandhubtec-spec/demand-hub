-- 07/12/2026 (Kelvin): medir exatamente quanto cada rotina do portal gasta na OpenAI, em dólar e em real.
-- O backend (ia-sdr) grava uma linha por chamada à IA. Aparece em Configurações › Custo da IA. Só o dono vê.
create table if not exists public.ia_uso (
  id bigserial primary key,
  criado_em timestamptz not null default now(),
  rotina text not null,                -- ex.: callface_leitura, followup, resposta_whatsapp
  modelo text,
  tokens_entrada int not null default 0,       -- total de entrada (inclui os do cache)
  tokens_cache int not null default 0,         -- parte da entrada que veio do cache (90% mais barata)
  tokens_saida int not null default 0,
  segundos_audio numeric,                      -- transcrições
  imagens int,                                 -- geração de imagem
  custo_usd numeric(12,6),                     -- null = modelo sem preço cadastrado
  cotacao_brl numeric(8,4),                    -- dólar comercial no momento da chamada
  lead_id uuid,
  ok boolean not null default true
);
create index if not exists ia_uso_criado_em on public.ia_uso (criado_em desc);
create index if not exists ia_uso_rotina_dia on public.ia_uso (rotina, criado_em desc);

alter table public.ia_uso enable row level security;
drop policy if exists ia_uso_dono_ver on public.ia_uso;
create policy ia_uso_dono_ver on public.ia_uso for select to authenticated using (public.meu_papel() = 'dono');
revoke all on public.ia_uso from anon;
grant select on public.ia_uso to authenticated;

-- Resumo por dia (Brasília) e rotina, já em reais.
create or replace view public.ia_uso_dia with (security_invoker = true) as
select
  (criado_em at time zone 'America/Sao_Paulo')::date as dia,
  rotina,
  count(*) as chamadas,
  sum(tokens_entrada) as tokens_entrada,
  sum(tokens_cache) as tokens_cache,
  sum(tokens_saida) as tokens_saida,
  round(sum(coalesce(custo_usd, 0)), 4) as custo_usd,
  -- sem cotação na chamada: usa a última gravada
  round(sum(coalesce(custo_usd, 0) * coalesce(cotacao_brl, (select u.cotacao_brl from public.ia_uso u where u.cotacao_brl is not null order by u.id desc limit 1), 0)), 2) as custo_brl,
  count(*) filter (where custo_usd is null) as sem_preco
from public.ia_uso
group by 1, 2;
grant select on public.ia_uso_dia to authenticated;

-- Histórico técnico: guarda 120 dias (o resumo por dia continua dando para ver o mês).
create or replace function public.limpar_ia_uso() returns void language sql security definer set search_path = public as $$
  delete from public.ia_uso where criado_em < now() - interval '120 days';
$$;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'limpar-ia-uso';
    perform cron.schedule('limpar-ia-uso', '15 3 * * *', 'select public.limpar_ia_uso()');
  end if;
end $$;
