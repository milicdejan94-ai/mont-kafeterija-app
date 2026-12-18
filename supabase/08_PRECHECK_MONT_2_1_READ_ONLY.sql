-- Samo pregled. Izvršiti prije MONT 2.1 migracije; ništa se ne mijenja.
with defs as (
 select pg_get_functiondef('public.mont_fiscal_rows(jsonb)'::regprocedure) f,
        pg_get_functiondef('public.mont_manual_rows(jsonb,text)'::regprocedure) m,
        pg_get_functiondef('public.mont_action(text,jsonb)'::regprocedure) a,
        pg_get_functiondef('public.mont_close(jsonb)'::regprocedure) c,
        pg_get_functiondef('public.mont_read()'::regprocedure) r
)
select
 (select count(*) from public.mont_shifts) as smjene,
 (select count(*) from public.stock_levels) as redovi_lagera,
 (select count(*) from public.mont_payments) as isplate,
 (select count(*) from public.mont_expenses) as troskovi,
 (select count(*) from public.mont_pay) as podesene_plate,
 (length(f)-length(replace(f,'coalesce(p.purchase_price,0)','')))=length('coalesce(p.purchase_price,0)') as fiskalne_veze,
 (length(m)-length(replace(m,'coalesce(p.purchase_price,0)','')))=2*length('coalesce(p.purchase_price,0)') as rucne_veze,
 (length(a)-length(replace(a,'''unit_cost'',oldp.purchase_price','')))=length('''unit_cost'',oldp.purchase_price') as popis_veza,
 strpos(a,'pg_advisory_xact_lock(20261216)')>0 and strpos(c,'pg_advisory_xact_lock(20261216)')>0 as zastita_knjizenja,
 strpos(r,'if adm then')>0 and strpos(r,'return result;')>0 as privatni_admin_podaci
from defs;
