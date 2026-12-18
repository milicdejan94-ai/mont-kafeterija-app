-- Run after 10_FINANCE_CORRECTIONS.sql. Read-only.
select
 (select count(*) from public.mont_fin_opening) as pocetno_stanje,
 (select count(*) from public.mont_fin_cash_counts) as kontrole_novca,
 (select count(*) from public.mont_fin_cash_counts where voided_at is not null) as stornirane_kontrole,
 (to_regprocedure('public.mont_fin_correct(text,jsonb)') is not null) as funkcija_korekcije,
 has_function_privilege('authenticated','public.mont_fin_correct(text,jsonb)','execute') as prijava_potrebna,
 not has_function_privilege('anon','public.mont_fin_correct(text,jsonb)','execute') as anon_blokiran,
 not has_table_privilege('authenticated','public.mont_fin_opening','UPDATE')
 and not has_table_privilege('authenticated','public.mont_fin_cash_counts','UPDATE')
 as direktna_izmjena_blokirana,
 (select position('mont_guard(true)' in prosrc)>0 and prosecdef
  from pg_proc where oid=to_regprocedure('public.mont_fin_correct(text,jsonb)'))
 as provjera_admin_funkcije;
