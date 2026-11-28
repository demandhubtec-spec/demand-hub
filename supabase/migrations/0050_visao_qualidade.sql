-- 28/11/2026 (Kelvin): visão no portal da qualidade da lista, do funil por período, da lista de ligação e do relatório semanal.

-- Lista de ligação sugerida (com e-mail e sócios para a planilha do Callface). Respeita o RLS de quem consulta.
drop view if exists public.ligacao_sugerida;
create view public.ligacao_sugerida with (security_invoker = true) as
select o.place_id, o.empresa, o.nicho, o.cidade, o.whatsapp, o.decisor, o.cargo_decisor, o.socios, o.email, o.cnpj_email,
       o.score, o.score_faixa, o.score_dor, o.sinais, o.wa_status,
       (o.decisor is not null or o.socios is not null) as dono_identificado
from public.outreach_leads o
where o.score_faixa in ('A','B') and o.whatsapp is not null
  and o.wa_status in ('pendente','enviado','respondeu')
  and not exists (select 1 from public.sdr_events e join public.sdr_leads l on l.id = e.lead_id
                  where e.type = 'ligacao_callface' and right(l.phone, 8) = right(regexp_replace(o.whatsapp, '\D', '', 'g'), 8))
order by (o.decisor is not null or o.socios is not null) desc, o.score desc nulls last;
revoke all on public.ligacao_sugerida from anon;
grant select on public.ligacao_sugerida to authenticated;

-- Funil da prospecção num período (p_dias até p_offset dias atrás): contato → pessoa → conversa → dono → reunião.
create or replace function public.funil_prospeccao(p_dias int default 7, p_offset int default 0)
returns jsonb language sql stable security invoker set search_path = public as $$
  with j as (select now() - make_interval(days => p_dias + p_offset) as ini, now() - make_interval(days => p_offset) as fim),
  c as (
    select o.place_id, o.responsavel_contato,
           (select l.id from sdr_leads l where right(l.phone, 8) = right(regexp_replace(o.whatsapp, '\D', '', 'g'), 8) limit 1) as lid
    from outreach_leads o, j where o.wa_sent_at >= j.ini and o.wa_sent_at < j.fim
  )
  select jsonb_build_object(
    'contatados', (select count(*) from c),
    'responderam', (select count(*) from c where lid is not null
                     and exists (select 1 from sdr_messages m where m.lead_id = c.lid and m.direction = 'in')
                     and not exists (select 1 from sdr_events e where e.lead_id = c.lid and e.type = 'resposta_automatica')),
    'conversaram', (select count(*) from c join sdr_leads l on l.id = c.lid where (l.contexto->>'conversou')::boolean),
    'dono', (select count(*) from c where responsavel_contato is not null),
    'reunioes', (select count(*) from sdr_meetings, j where created_at >= j.ini and created_at < j.fim),
    'ligacoes', (select count(*) from sdr_events, j where type = 'ligacao_callface' and created_at >= j.ini and created_at < j.fim),
    'reunioes_ligacao', (select count(*) from sdr_events, j where type = 'ligacao_callface' and payload->>'resultado' = 'reuniao_agendada' and created_at >= j.ini and created_at < j.fim)
  );
$$;
revoke all on function public.funil_prospeccao(int, int) from anon, public;
grant execute on function public.funil_prospeccao(int, int) to authenticated;

-- Relatório semanal de aprendizado (escrito pela tarefa agendada de segunda; o portal mostra o último).
create table if not exists public.relatorios_prospeccao (
  id bigserial primary key,
  semana date not null,
  texto text not null,
  dados jsonb,
  criado_em timestamptz not null default now()
);
alter table public.relatorios_prospeccao enable row level security;
drop policy if exists relatorios_prospeccao_dono on public.relatorios_prospeccao;
create policy relatorios_prospeccao_dono on public.relatorios_prospeccao for select to authenticated using (public.meu_papel() = 'dono');
revoke all on public.relatorios_prospeccao from anon;
grant select on public.relatorios_prospeccao to authenticated;
