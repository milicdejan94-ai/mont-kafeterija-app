select
 (select count(*) from public.mont_shifts) as smjene,
 (select count(*) from public.stock_levels) as redovi_lagera,
 (select count(*) from public.mont_payments) as isplate,
 (select count(*) from public.mont_counts) as popisi,
 (select count(*) from public.mont_payments where shift_allocations is not null) as raspodijeljene_isplate,
 (select count(*) from public.mont_counts where pnl_treatment='initial') as pocetna_uskladjivanja,
 to_regprocedure('public.mont_payroll_action(text,jsonb)') is not null as funkcija,
 has_function_privilege('authenticated','public.mont_payroll_action(text,jsonb)','execute') as prijava_potrebna,
 not has_function_privilege('anon','public.mont_payroll_action(text,jsonb)','execute') as anon_blokiran,
 not has_table_privilege('authenticated','public.mont_payments','UPDATE') and not has_table_privilege('authenticated','public.mont_counts','UPDATE') as direktna_izmjena_blokirana,
 (select position('mont_guard(true)' in prosrc)>0 and prosecdef from pg_proc where oid=to_regprocedure('public.mont_payroll_action(text,jsonb)')) as admin_provjera,
 to_regprocedure('public.mont_partial_count(jsonb)') is not null as djelimicni_popis_zadrzan,
 exists(select 1 from pg_trigger where tgrelid='public.mont_payments'::regclass and tgname='mont_payroll_version' and tgenabled<>'D') as zastita_verzija;
