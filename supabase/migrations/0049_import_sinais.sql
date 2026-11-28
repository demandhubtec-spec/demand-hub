do $$ declare d text; begin
  select pg_get_functiondef(p.oid) into d from pg_proc p where proname = 'outreach_import_leads';
  if position('l -> ''sinais''' in d) > 0 then return; end if;
  d := regexp_replace(d, 'total_busca\s*\)\s*values\s*\(', 'total_busca, sinais ) values (');
  d := regexp_replace(d, '(nullif\(l ->> ''total_busca'', ''''\)::int)\s*\)\s*on conflict do nothing', '\1, case when jsonb_typeof(l -> ''sinais'') = ''object'' then l -> ''sinais'' end ) on conflict do nothing');
  d := regexp_replace(d, '(categoria = coalesce\(nullif\(l ->> ''categoria'', ''''\), o\.categoria\),)', 'sinais = coalesce(case when jsonb_typeof(l -> ''sinais'') = ''object'' then l -> ''sinais'' end, o.sinais), \1');
  execute d;
end $$;
select (length(d) - length(replace(d, 'l -> ''sinais''', ''))) / 13 as vezes from (select pg_get_functiondef(p.oid) d from pg_proc p where proname = 'outreach_import_leads') x;
