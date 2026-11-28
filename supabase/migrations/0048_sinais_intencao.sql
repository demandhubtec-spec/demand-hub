-- 28/11/2026 (Kelvin): sinais de intenção no score (avaliação reclamando de atendimento, empresa nova) e abertura do CNPJ.
alter table public.outreach_leads
  add column if not exists sinais jsonb,
  add column if not exists cnpj_abertura text;

-- Lista de ligação sugerida: faixa A/B, quem decide identificado primeiro, ainda não ligados.
create or replace view public.ligacao_sugerida as
select o.place_id, o.empresa, o.nicho, o.cidade, o.whatsapp, o.decisor, o.score, o.score_faixa, o.score_dor, o.sinais,
       (o.decisor is not null or o.socios is not null) as dono_identificado
from public.outreach_leads o
where o.score_faixa in ('A','B') and o.whatsapp is not null
  and o.wa_status in ('pendente','enviado','respondeu')
  and not exists (select 1 from public.sdr_events e join public.sdr_leads l on l.id = e.lead_id
                  where e.type = 'ligacao_callface' and right(l.phone, 8) = right(regexp_replace(o.whatsapp, '\D', '', 'g'), 8))
order by (o.decisor is not null or o.socios is not null) desc, o.score desc nulls last;
