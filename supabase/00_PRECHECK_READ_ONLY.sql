-- Safe to run now. Does not modify anything.
select table_name from information_schema.tables where table_schema='public' order by table_name;
select 'artikli' as stavka,count(*) as broj from public.products
union all select 'lager šank',count(*) from public.stock_levels where location='bar'
union all select 'lager magacin',count(*) from public.stock_levels where location='storage'
union all select 'stare smjene',count(*) from public.consumption_reports
union all select 'aktivni administratori',count(*) from public.profiles where active and role='admin';
