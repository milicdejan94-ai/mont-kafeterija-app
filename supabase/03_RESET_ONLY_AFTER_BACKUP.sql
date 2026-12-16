-- DESTRUCTIVE: ONLY after verified backup, downtime, and successful migration/preview.
-- Preserves existing active admin profile and product catalog. Removes all old operational data.
begin;
select pg_advisory_xact_lock(20261216);
do $$ begin
 if (select reset_done from public.mont_config where id) then raise exception 'Reset je već izvršen'; end if;
 if (select count(*) from public.profiles where role='admin' and active)<>1 then raise exception 'Potreban tačno jedan provjeren aktivni administrator'; end if;
 if exists(select 1 from public.mont_shifts) then raise exception 'Nova aplikacija već ima promet'; end if;
end $$;
delete from public.consumption_items;
delete from public.consumption_reports;
delete from public.stock_receipt_items;
delete from public.stock_receipts;
delete from public.stock_adjustments;
delete from public.operating_expenses;
delete from public.historical_revenue;
delete from public.suppliers;
delete from public.mont_requests;
delete from public.mont_revisions;
delete from public.mont_payments;
delete from public.mont_schedule;
delete from public.mont_pay;
delete from public.mont_counts;
delete from public.mont_moves;
delete from public.mont_expenses;
delete from public.mont_audit;
delete from public.mont_price_history;
delete from public.profiles where role<>'admin';
-- Auth accounts are removed separately in Authentication > Users, NOT by SQL.
update public.stock_levels set quantity=0,updated_at=now();
insert into public.stock_levels(product_id,location,quantity) select p.id,l.loc,0 from public.products p cross join (values('bar'),('storage')) l(loc) on conflict(product_id,location) do nothing;
update public.mont_config set ready=false,reset_done=true where id;
commit;
