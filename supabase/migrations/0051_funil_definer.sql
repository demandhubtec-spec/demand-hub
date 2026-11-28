-- 28/11: as tabelas sdr_meetings e sdr_events não são legíveis pelo login do portal; o funil roda como sistema, só para o dono.
create or replace function public.funil_prospeccao(p_dias int default 7, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' and coalesce(public.meu_papel(), '') <> 'dono' and session_user not in ('postgres', 'supabase_admin') then
    raise exception 'sem permissão';
  end if;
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
    'conversaram', (select count(*) from c join sdr_leads l on l.id = c.lid where (l.contexto->>'conversou')::boolean
                     and not exists (select 1 from sdr_events e where e.lead_id = c.lid and e.type = 'resposta_automatica')),
    'dono', (select count(*) from c where responsavel_contato is not null),
    'reunioes', (select count(*) from sdr_meetings, j where created_at >= j.ini and created_at < j.fim),
    'ligacoes', (select count(*) from sdr_events, j where type = 'ligacao_callface' and created_at >= j.ini and created_at < j.fim),
    'reunioes_ligacao', (select count(*) from sdr_events, j where type = 'ligacao_callface' and payload->>'resultado' = 'reuniao_agendada' and created_at >= j.ini and created_at < j.fim)
  ) into r;
  return r;
end $$;
revoke all on function public.funil_prospeccao(int, int) from anon, public;
grant execute on function public.funil_prospeccao(int, int) to authenticated;
select public.funil_prospeccao(7, 0)::text;
