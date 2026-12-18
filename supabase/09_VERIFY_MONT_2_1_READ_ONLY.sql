-- Read-only, SQL Editor: provjera nakon migracije, bez dodavanja lažnih podataka.
select
 (select count(*) from public.mont_coffee_lots) as nabavke_kafe,
 (select count(*) from public.mont_coffee_batches) as mjesavine,
 (select count(*) from public.mont_coffee_costs) as aktivni_prosjeci,
 (select count(*) from public.mont_shifts) as postojece_smjene,
 (select count(*) from public.stock_levels) as redovi_lagera,
 not has_table_privilege('authenticated','public.mont_coffee_lots','SELECT') as privatne_nabavke,
 not has_table_privilege('authenticated','public.mont_coffee_batches','SELECT') as privatne_mjesavine,
 not has_table_privilege('authenticated','public.mont_coffee_costs','SELECT') as privatne_cijene,
 not has_function_privilege('anon','public.mont_coffee_read()','EXECUTE') as bez_anonimnog_pristupa,
 has_function_privilege('authenticated','public.mont_coffee_read()','EXECUTE') as rpc_dostupan,
 strpos(pg_get_functiondef('public.mont_fiscal_rows(jsonb)'::regprocedure),'public.mont_coffee_unit_cost(')>0 as obracun_sanka,
 strpos(pg_get_functiondef('public.mont_manual_rows(jsonb,text)'::regprocedure),'public.mont_coffee_unit_cost(')>0 as obracun_magacina;

select
 (select count(*) from public.mont_fin_opening) as pocetno_novca,
 (select count(*) from public.mont_fin_cash_entries) as novcana_kretanja,
 (select count(*) from public.mont_fin_vendor_payments) as isplate_dobavljaca,
 (select count(*) from public.mont_fin_pay_rates) as istorija_stopa,
 (select count(*) from public.mont_payments) as postojece_isplate,
 (select count(*) from public.mont_expenses) as postojeci_troskovi,
 not has_table_privilege('authenticated','public.mont_fin_cash_entries','SELECT') as privatna_kretanja,
 not has_table_privilege('authenticated','public.mont_fin_vendor_payments','SELECT') as privatne_isplate,
 not has_function_privilege('anon','public.mont_fin_read()','EXECUTE') as bez_anonimnog_pristupa,
 has_function_privilege('authenticated','public.mont_fin_read()','EXECUTE') as rpc_dostupan,
 strpos(pg_get_functiondef('public.mont_fin_read()'::regprocedure),'mont_guard(true)')>0 as rpc_samo_admin;
