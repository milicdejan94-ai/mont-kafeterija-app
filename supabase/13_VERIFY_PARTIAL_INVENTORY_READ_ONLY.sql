select
 (select count(*) from public.stock_levels) as lager_redovi,
 (select count(*) from public.mont_shifts) as smjene,
 (select count(*) from public.mont_counts) as popisi,
 (select count(*) from public.mont_counts where count_scope='partial') as djelimicni_popisi,
 to_regprocedure('public.mont_partial_count(jsonb)') is not null as funkcija_popisa,
 not has_function_privilege('anon','public.mont_partial_count(jsonb)','execute') as anon_blokiran,
 not has_table_privilege('authenticated','public.mont_counts','INSERT')
 and not has_table_privilege('authenticated','public.stock_levels','UPDATE') as direktna_izmjena_blokirana,
 (select position('mont_guard(true)' in prosrc)>0 and prosecdef
  from pg_proc where oid=to_regprocedure('public.mont_partial_count(jsonb)')) as admin_provjera;
