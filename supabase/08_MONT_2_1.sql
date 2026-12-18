-- MONT: buduće nabavke i proizvodnja mješavina. Ne mijenja postojeće količine,
-- artikle, prodajne cijene ni zaključene smjene pri instalaciji.
begin;
select pg_advisory_xact_lock(20261216);

create table if not exists public.mont_coffee_lots (
 id uuid primary key,
 day date not null,
 name text not null check(length(trim(name)) between 1 and 120),
 supplier text not null check(length(trim(supplier)) between 1 and 160),
 document text,
 paid_kg numeric not null check(paid_kg>=0),
 free_kg numeric not null check(free_kg>=0),
 total_kg numeric generated always as (paid_kg+free_kg) stored,
 total_cost numeric not null check(total_cost>=0),
 remaining_kg numeric not null check(remaining_kg>=0 and remaining_kg<=paid_kg+free_kg),
 note text,
 actor uuid not null references public.profiles(id),
 created_at timestamptz not null default now(),
 check(paid_kg+free_kg>0)
);
create table if not exists public.mont_coffee_batches (
 id uuid primary key,
 product_id uuid not null references public.products(id),
 day date not null,
 total_kg numeric not null check(total_kg>0),
 total_cost numeric not null check(total_cost>=0),
 bar_kg numeric not null check(bar_kg>=0),
 storage_kg numeric not null check(storage_kg>=0),
 ingredients jsonb not null,
 allocations jsonb not null,
 note text,
 actor uuid not null references public.profiles(id),
 created_at timestamptz not null default now(),
 check(bar_kg+storage_kg=total_kg)
);
create table if not exists public.mont_coffee_costs (
 product_id uuid not null references public.products(id),
 location text not null check(location in ('bar','storage')),
 unit_cost numeric not null check(unit_cost>=0),
 updated_at timestamptz not null default now(),
 primary key(product_id,location)
);
alter table public.mont_coffee_lots enable row level security;
alter table public.mont_coffee_batches enable row level security;
alter table public.mont_coffee_costs enable row level security;
revoke all on public.mont_coffee_lots,public.mont_coffee_batches,public.mont_coffee_costs from public,anon,authenticated;

create or replace function public.mont_coffee_num(v jsonb, decimals integer, maximum numeric)
returns numeric language plpgsql immutable set search_path='' as $$
declare n numeric;
begin
 if v is null or jsonb_typeof(v) not in ('number','string') or (v #>> '{}') !~ '^[0-9]+([.][0-9]+)?$' then
  raise exception 'Unesite ispravan pozitivan broj ili nulu.';
 end if;
 n:=(v #>> '{}')::numeric;
 if n<0 or n>maximum or n<>round(n,decimals) then raise exception 'Iznos ili količina izvan granica; kg najviše 3 decimale, KM najviše 2.'; end if;
 return n;
end $$;

create or replace function public.mont_coffee_unit_cost(pid uuid, loc text, fallback numeric)
returns numeric language sql stable security definer set search_path='' as $$
 select coalesce((select c.unit_cost from public.mont_coffee_costs c where c.product_id=pid and c.location=loc),fallback,0)
$$;

-- Redovni prijem gotove kafe i nakon aktivacije prosjeka vrednuje se po nabavnoj
-- cijeni tog prijema. Nema izmjene cijene drugih artikala ni već sačuvanih smjena.
create or replace function public.mont_coffee_receipt_cost()
returns trigger language plpgsql security definer set search_path='' as $$
declare before_qty numeric; prior_cost numeric; after_qty numeric;
begin
 if new.kind<>'receipt' or new.delta<=0 or new.unit_cost is null then return new; end if;
 select c.unit_cost into prior_cost from public.mont_coffee_costs c
 where c.product_id=new.product_id and c.location=new.location for update;
 if not found then return new; end if;
 if new.unit_cost::text in ('NaN','Infinity','-Infinity') or new.unit_cost<0 then raise exception 'Neispravna nabavna cijena kafe.'; end if;
 select quantity into after_qty from public.stock_levels where product_id=new.product_id and location=new.location;
 before_qty:=coalesce(after_qty,0)-new.delta;
 update public.mont_coffee_costs set
 unit_cost=case when before_qty<=0 then new.unit_cost else (before_qty*prior_cost+new.delta*new.unit_cost)/(before_qty+new.delta) end,
 updated_at=now() where product_id=new.product_id and location=new.location;
 return new;
end $$;
drop trigger if exists mont_coffee_receipt_cost_trigger on public.mont_moves;
create trigger mont_coffee_receipt_cost_trigger after insert on public.mont_moves
for each row execute function public.mont_coffee_receipt_cost();

create or replace function public.mont_coffee_read()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform public.mont_guard(true);
 return jsonb_build_object(
  'lots',(select coalesce(jsonb_agg(to_jsonb(l) order by day desc,created_at desc),'[]') from public.mont_coffee_lots l),
  'batches',(select coalesce(jsonb_agg(to_jsonb(b) order by created_at desc),'[]') from public.mont_coffee_batches b),
  'costs',(select coalesce(jsonb_agg(to_jsonb(c)),'[]') from public.mont_coffee_costs c)
 );
end $$;

create or replace function public.mont_coffee_action(action text,data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 rid uuid; d date; paid numeric; free numeric; bill numeric; pid uuid;
 p public.products; l public.mont_coffee_lots; x jsonb; q numeric;
 kg numeric:=0; cost numeric:=0; unitcost numeric; barq numeric; storageq numeric;
 items jsonb:='[]'; alloc jsonb:='[]'; loc text; output_qty numeric;
 before_qty numeric; before_cost numeric; avg_cost numeric; ids uuid[]:='{}';
 today date:=(now() at time zone 'Europe/Sarajevo')::date;
begin
 perform public.mont_guard(true);
 perform pg_advisory_xact_lock(20261216);
 if jsonb_typeof(data)<>'object' then raise exception 'Neispravan unos.'; end if;
 rid:=(data->>'id')::uuid;
 if rid is null then raise exception 'Nedostaje identifikator unosa.'; end if;
 if action='purchase' then
  if exists(select 1 from public.mont_coffee_lots where id=rid) then return jsonb_build_object('id',rid,'ok',true); end if;
  d:=(data->>'day')::date;
  if d is null or d>today or coalesce(length(trim(data->>'name')),0) not between 1 and 120 or coalesce(length(trim(data->>'supplier')),0) not between 1 and 160 then raise exception 'Unesite datum, naziv kafe i dobavljača.'; end if;
  paid:=public.mont_coffee_num(data->'paid_kg',3,100000);
  free:=public.mont_coffee_num(data->'free_kg',3,100000);
  bill:=public.mont_coffee_num(data->'total_cost',2,10000000);
  if paid+free<=0 then raise exception 'Ukupna količina mora biti veća od nule.'; end if;
  if paid=0 and bill>0 then raise exception 'Gratis nabavka ne može imati nabavni trošak bez plaćene količine.'; end if;
  insert into public.mont_coffee_lots(id,day,name,supplier,document,paid_kg,free_kg,total_cost,remaining_kg,note,actor)
   values(rid,d,trim(data->>'name'),trim(data->>'supplier'),left(data->>'document',160),paid,free,bill,paid+free,left(data->>'note',500),auth.uid());
 elsif action='blend' then
  if exists(select 1 from public.mont_coffee_batches where id=rid) then return jsonb_build_object('id',rid,'ok',true); end if;
  if not coalesce((select ready from public.mont_config where id),false) then raise exception 'Prvo završite početni popis.'; end if;
  pid:=(data->>'product_id')::uuid;
  select * into p from public.products where id=pid and active and lower(trim(unit))='kg' and coffee_per_kg>0;
  if not found then raise exception 'Odaberite aktivan artikal kafe u kg s normativom porcija/kg.'; end if;
  barq:=public.mont_coffee_num(data->'bar_kg',3,100000);
  storageq:=public.mont_coffee_num(data->'storage_kg',3,100000);
  if jsonb_typeof(data->'ingredients') is distinct from 'array' or jsonb_array_length(data->'ingredients') not between 1 and 100 then raise exception 'Dodajte sastojke mješavine.'; end if;
  for x in select value from jsonb_array_elements(data->'ingredients') loop
   if (x->>'lot_id')::uuid is null or (x->>'lot_id')::uuid=any(ids) then raise exception 'Odaberite svaki lot samo jednom.'; end if;
   select * into l from public.mont_coffee_lots where id=(x->>'lot_id')::uuid for update;
   if not found then raise exception 'Nabavka nije pronađena.'; end if;
   ids:=array_append(ids,l.id);
   q:=public.mont_coffee_num(x->'kg',3,100000);
   if q<=0 or q>l.remaining_kg then raise exception 'Nedovoljna količina za % (preostalo % kg).',l.name,l.remaining_kg; end if;
   unitcost:=l.total_cost/l.total_kg;
   kg:=kg+q; cost:=cost+q*unitcost;
   items:=items||jsonb_build_array(jsonb_build_object('lot_id',l.id,'name',l.name,'supplier',l.supplier,'purchase_day',l.day,'kg',q,'unit_cost',unitcost,'cost',q*unitcost));
   update public.mont_coffee_lots set remaining_kg=remaining_kg-q where id=l.id;
  end loop;
  if kg<=0 or barq+storageq<>kg then raise exception 'Raspodjela šank + magacin mora biti jednaka količini mješavine (% kg).',kg; end if;
  unitcost:=cost/kg;
  foreach loc in array array['bar','storage'] loop
   output_qty:=case when loc='bar' then barq else storageq end;
   if output_qty=0 then continue; end if;
   select quantity into before_qty from public.stock_levels where product_id=pid and location=loc for update;
   before_qty:=coalesce(before_qty,0);
   if before_qty<0 then raise exception 'Lager kafe (%) je negativan. Prvo odobrite kontrolni popis.',loc; end if;
   before_cost:=public.mont_coffee_unit_cost(pid,loc,p.purchase_price);
   if before_qty>0 and before_cost<=0 then raise exception 'Postavite stvarnu početnu nabavnu cijenu kafe u Artikli i šifre prije miješanja.'; end if;
   avg_cost:=(before_qty*before_cost+output_qty*unitcost)/(before_qty+output_qty);
   perform public.mont_move(pid,loc,output_qty,'coffee_blend',rid,unitcost);
   insert into public.mont_coffee_costs(product_id,location,unit_cost) values(pid,loc,avg_cost)
    on conflict(product_id,location) do update set unit_cost=excluded.unit_cost,updated_at=now();
   alloc:=alloc||jsonb_build_array(jsonb_build_object('location',loc,'kg',output_qty,'before_kg',before_qty,'before_cost',before_cost,'avg_cost',avg_cost));
  end loop;
  insert into public.mont_coffee_batches(id,product_id,day,total_kg,total_cost,bar_kg,storage_kg,ingredients,allocations,note,actor)
   values(rid,pid,today,kg,cost,barq,storageq,items,alloc,left(data->>'note',500),auth.uid());
 else raise exception 'Nepoznata akcija za kafu.';
 end if;
 insert into public.mont_audit(actor,action,detail) values(auth.uid(),'coffee_'||action,jsonb_build_object('id',rid));
 return jsonb_build_object('id',rid,'ok',true);
end $$;

-- Nadogradi samo mjesto izbora nabavne cijene u postojećim RPC-ovima.
-- Ako definicije nisu kompatibilne, cijela migracija se poništava.
do $migrate$
declare src text; old text:='coalesce(p.purchase_price,0)'; fragment text; n integer;
begin
 if strpos(pg_get_functiondef('public.mont_close(jsonb)'::regprocedure),'pg_advisory_xact_lock(20261216)')=0 or
    strpos(pg_get_functiondef('public.mont_action(text,jsonb)'::regprocedure),'pg_advisory_xact_lock(20261216)')=0 then
  raise exception 'MONT provjera: nedostaje postojeće zaključavanje lagera; ništa nije primijenjeno.';
 end if;
 src:=pg_get_functiondef('public.mont_fiscal_rows(jsonb)'::regprocedure);
 if strpos(src,'public.mont_coffee_unit_cost(')=0 then
  n:=(length(src)-length(replace(src,old,'')))/length(old);
  if n<>1 then raise exception 'MONT provjera: neočekivana definicija mont_fiscal_rows; ništa nije primijenjeno.'; end if;
  execute replace(src,old,'public.mont_coffee_unit_cost(p.id,''bar'',coalesce(p.purchase_price,0))');
 end if;
 src:=pg_get_functiondef('public.mont_manual_rows(jsonb,text)'::regprocedure);
 if strpos(src,'public.mont_coffee_unit_cost(')=0 then
  n:=(length(src)-length(replace(src,old,'')))/length(old);
  if n<>2 then raise exception 'MONT provjera: neočekivana definicija mont_manual_rows; ništa nije primijenjeno.'; end if;
  execute replace(src,old,'public.mont_coffee_unit_cost(p.id,case when kind=''warehouse'' then ''storage'' else ''bar'' end,coalesce(p.purchase_price,0))');
 end if;
 src:=pg_get_functiondef('public.mont_action(text,jsonb)'::regprocedure);
 if strpos(src,'public.mont_coffee_unit_cost(')=0 then
  fragment:='''unit_cost'',oldp.purchase_price';
  n:=(length(src)-length(replace(src,fragment,'')))/length(fragment);
  if n<>1 then raise exception 'MONT provjera: neočekivana definicija mont_action; ništa nije primijenjeno.'; end if;
  execute replace(src,fragment,'''unit_cost'',public.mont_coffee_unit_cost(oldp.id,loc,oldp.purchase_price)');
 end if;
 src:=pg_get_functiondef('public.mont_read()'::regprocedure);
 if strpos(src,'''coffee_costs''')=0 then
  fragment:='return result;';
  n:=(length(src)-length(replace(src,fragment,'')))/length(fragment);
  if n<>1 or strpos(src,'if adm then')=0 then raise exception 'MONT provjera: neočekivana definicija mont_read; ništa nije primijenjeno.'; end if;
  execute replace(src,fragment,'if adm then result:=result||jsonb_build_object(''coffee_costs'',(select coalesce(jsonb_agg(to_jsonb(c)),''[]'') from public.mont_coffee_costs c)); end if; return result;');
 end if;
end $migrate$;

revoke all on function public.mont_coffee_num(jsonb,integer,numeric),public.mont_coffee_unit_cost(uuid,text,numeric),public.mont_coffee_receipt_cost(),public.mont_coffee_read(),public.mont_coffee_action(text,jsonb) from public,anon,authenticated;
grant execute on function public.mont_coffee_read(),public.mont_coffee_action(text,jsonb) to authenticated;
-- MONT 2.1: privatna finansijska evidencija (gotovinski promet)
alter table public.mont_payments add column if not exists cash_source text check(cash_source in ('bar','storage','bank','owner'));
alter table public.mont_expenses add column if not exists cash_source text check(cash_source in ('bar','storage','bank','owner'));
alter table public.mont_expenses add column if not exists paid_day date;
alter table public.mont_expenses add column if not exists payment_status text not null default 'unclassified' check(payment_status in ('unclassified','unpaid','paid'));

create table if not exists public.mont_fin_opening (
 id boolean primary key default true check(id),
 start_day date not null,
 bar numeric not null check(bar>=0),
 storage numeric not null check(storage>=0),
 bank numeric not null,
 actor uuid not null references public.profiles(id),
 created_at timestamptz not null default now()
);
create table if not exists public.mont_fin_cash_entries (
 id uuid primary key, day date not null,
 kind text not null check(kind in ('deposit','transfer','owner_in','owner_out','cash_over','cash_short')),
 source text check(source in ('bar','storage','bank')),
 destination text check(destination in ('bar','storage','bank')),
 amount numeric not null check(amount>0),
 period_from date, period_to date,
 reference text, note text not null default '',
 actor uuid not null references public.profiles(id), created_at timestamptz not null default now(),
 voided_at timestamptz, void_reason text,
 check(source is distinct from destination),
 check((kind='deposit' and source in ('bar','storage') and destination='bank' and period_from is not null and period_to is not null and period_from<=period_to and period_to<=day)
    or (kind='transfer' and source is not null and destination is not null and period_from is null and period_to is null)
    or (kind in ('owner_in','cash_over') and source is null and destination is not null and period_from is null and period_to is null)
    or (kind in ('owner_out','cash_short') and source is not null and destination is null and period_from is null and period_to is null))
);
create table if not exists public.mont_fin_vendor_payments (
 id uuid primary key, day date not null,
 receipt_id uuid references public.stock_receipts(id),
 coffee_lot_id uuid references public.mont_coffee_lots(id),
 source text not null check(source in ('bar','storage','bank','owner')),
 amount numeric not null check(amount>0), note text,
 actor uuid not null references public.profiles(id), created_at timestamptz not null default now(),
 voided_at timestamptz, void_reason text,
 check((receipt_id is not null and coffee_lot_id is null) or (receipt_id is null and coffee_lot_id is not null))
);
create table if not exists public.mont_fin_cash_counts (
 id uuid primary key, day date not null,
 account text not null check(account in ('bar','storage','bank')),
 actual numeric not null, note text,
 actor uuid not null references public.profiles(id), created_at timestamptz not null default now(),
 check(account='bank' or actual>=0)
);
create table if not exists public.mont_fin_pay_rates (
 worker uuid not null references public.profiles(id),
 effective_day date not null, mode text not null check(mode in ('monthly','daily')),
 rate numeric not null check(rate>=0), primary key(worker,effective_day)
);
-- Initial values are estimates for historical months, not a rewrite of old payouts.
insert into public.mont_fin_pay_rates(worker,effective_day,mode,rate)
select p.worker,date '1900-01-01',p.mode,p.rate from public.mont_pay p
where not exists(select 1 from public.mont_fin_pay_rates r where r.worker=p.worker)
on conflict do nothing;
create table if not exists public.mont_fin_payroll_override (
 worker uuid not null references public.profiles(id),
 month date not null check(extract(day from month)=1),
 amount numeric not null check(amount>=0), note text not null,
 actor uuid not null references public.profiles(id), updated_at timestamptz not null default now(),
 primary key(worker,month)
);
create or replace function public.mont_fin_rate_history()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' then
  if new.rate is not distinct from old.rate and new.mode is not distinct from old.mode then return new; end if;
 end if;
 insert into public.mont_fin_pay_rates(worker,effective_day,mode,rate)
 values(new.worker,(now() at time zone 'Europe/Sarajevo')::date,new.mode,new.rate)
 on conflict(worker,effective_day) do update set mode=excluded.mode,rate=excluded.rate;
 return new;
end $$;
drop trigger if exists mont_fin_rate_history_trigger on public.mont_pay;
create trigger mont_fin_rate_history_trigger after insert or update on public.mont_pay
for each row execute function public.mont_fin_rate_history();

do $$ declare t text; begin
 foreach t in array array['mont_fin_opening','mont_fin_cash_entries','mont_fin_vendor_payments','mont_fin_cash_counts','mont_fin_pay_rates','mont_fin_payroll_override'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on table public.%I from public,anon,authenticated',t);
 end loop;
end $$;

create or replace function public.mont_fin_money(v jsonb, allow_negative boolean default false)
returns numeric language plpgsql immutable set search_path='' as $$
declare n numeric; s text;
begin
 s:=v#>>'{}';
 if v is null or jsonb_typeof(v) not in ('number','string') or s is null or s !~ '^-?[0-9]+([.][0-9]+)?$' then raise exception 'Neispravan novčani iznos.'; end if;
 n:=s::numeric;
 if abs(n)>100000000 or n<>round(n,2) or (not allow_negative and n<0) then raise exception 'Iznos mora imati najviše dva decimalna mjesta.'; end if;
 return n;
end $$;
create or replace function public.mont_fin_day(v text)
returns date language plpgsql stable set search_path='' as $$
declare d date;
begin
 if v is null or v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Neispravan datum.'; end if;
 d:=v::date;
 if d<date '2000-01-01' or d>(now() at time zone 'Europe/Sarajevo')::date then raise exception 'Datum mora biti najkasnije danas.'; end if;
 return d;
end $$;
create or replace function public.mont_fin_source(v text, owner_allowed boolean default true)
returns text language plpgsql immutable set search_path='' as $$
begin
 if v is null or v not in ('bar','storage','bank','owner') or (v='owner' and not owner_allowed) then raise exception 'Odaberite ispravan izvor novca.'; end if;
 return v;
end $$;

create or replace function public.mont_fin_read()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform public.mont_guard(true);
 return jsonb_build_object(
  'opening',(select to_jsonb(o) from public.mont_fin_opening o where id),
  'entries',(select coalesce(jsonb_agg(to_jsonb(e) order by day desc,created_at desc),'[]') from public.mont_fin_cash_entries e),
  'vendor_payments',(select coalesce(jsonb_agg(to_jsonb(p) order by day desc,created_at desc),'[]') from public.mont_fin_vendor_payments p),
  'counts',(select coalesce(jsonb_agg(to_jsonb(c) order by day desc,created_at desc),'[]') from public.mont_fin_cash_counts c),
  'rates',(select coalesce(jsonb_agg(to_jsonb(r) order by effective_day desc),'[]') from public.mont_fin_pay_rates r),
  'payroll_overrides',(select coalesce(jsonb_agg(to_jsonb(o)),'[]') from public.mont_fin_payroll_override o),
  'coffee_lots',(select coalesce(jsonb_agg(to_jsonb(l) order by day desc),'[]') from public.mont_coffee_lots l));
end $$;

create or replace function public.mont_fin_action(action text,data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; target uuid; d date; m date; pfrom date; pto date;
 sourceval text; destval text; kindval text; statusval text; locval text;
 a numeric; invoice numeric; paid numeric; recid uuid; lotid uuid;
 workerid uuid; source_open date; noteval text:=left(coalesce(data->>'note',''),500);
begin
 perform public.mont_guard(true);
 perform pg_advisory_xact_lock(20261216);
 if jsonb_typeof(data) is distinct from 'object' then raise exception 'Neispravan unos.'; end if;
 rid:=(data->>'id')::uuid;
 if rid is null then raise exception 'Nedostaje ID unosa.'; end if;
 select start_day into source_open from public.mont_fin_opening where id;
 if action='opening' then
  if source_open is not null then raise exception 'Početno stanje je već postavljeno; korekcije evidentirajte kao dokumentovanu razliku.'; end if;
  d:=public.mont_fin_day(data->>'day');
  insert into public.mont_fin_opening(id,start_day,bar,storage,bank,actor)
   values(true,d,public.mont_fin_money(data->'bar'),public.mont_fin_money(data->'storage'),public.mont_fin_money(data->'bank',true),auth.uid());
 elsif action='entry' then
  if exists(select 1 from public.mont_fin_cash_entries where id=rid) then return jsonb_build_object('ok',true,'id',rid); end if;
  if source_open is null then raise exception 'Prvo postavite početno stanje novca.'; end if;
  d:=public.mont_fin_day(data->>'day');
  if d<source_open then raise exception 'Knjiženje prije početnog stanja nije dozvoljeno.'; end if;
  kindval:=data->>'kind'; a:=public.mont_fin_money(data->'amount');
  if a<=0 then raise exception 'Iznos mora biti veći od nule.'; end if;
  if kindval='deposit' then
   sourceval:=public.mont_fin_source(data->>'source',false);destval:='bank';
   if sourceval='bank' then raise exception 'Za polaganje odaberite šank ili magacin.'; end if;
   pfrom:=public.mont_fin_day(data->>'period_from');pto:=public.mont_fin_day(data->>'period_to');
   if pfrom>pto or pto>d then raise exception 'Neispravan period pazara.'; end if;
  elsif kindval='transfer' then
   sourceval:=public.mont_fin_source(data->>'source',false);destval:=public.mont_fin_source(data->>'destination',false);
   if sourceval=destval then raise exception 'Izvor i odredište moraju biti različiti.'; end if;
   if sourceval in ('bar','storage') and destval='bank' then raise exception 'Za uplatu pazara koristite Polaganje pazara.'; end if;
  elsif kindval in ('owner_in','cash_over') then
   destval:=public.mont_fin_source(data->>'destination',false);
   if length(trim(noteval))<3 then raise exception 'Unesite razlog uplate/viška.'; end if;
  elsif kindval in ('owner_out','cash_short') then
   sourceval:=public.mont_fin_source(data->>'source',false);
   if length(trim(noteval))<3 then raise exception 'Unesite razlog povlačenja/manjka.'; end if;
  else raise exception 'Nepoznata vrsta novčanog toka.'; end if;
  insert into public.mont_fin_cash_entries(id,day,kind,source,destination,amount,period_from,period_to,reference,note,actor)
   values(rid,d,kindval,sourceval,destval,a,pfrom,pto,left(data->>'reference',150),noteval,auth.uid());
 elsif action='payment' then
  if exists(select 1 from public.mont_payments where id=rid) then return jsonb_build_object('ok',true,'id',rid); end if;
  d:=public.mont_fin_day(data->>'day');a:=public.mont_fin_money(data->'amount');
  sourceval:=public.mont_fin_source(data->>'source');workerid:=(data->>'worker')::uuid;
  if data->>'period' is null or data->>'period' !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' or a<=0 or not exists(select 1 from public.profiles where id=workerid and role='bartender') then raise exception 'Neispravna radnica, obračunski mjesec ili isplata.'; end if;
  insert into public.mont_payments(id,worker,amount,day,period,note,cash_source) values(rid,workerid,a,d,data->>'period',noteval,sourceval);
 elsif action='payment_source' then
  target:=(data->>'target_id')::uuid;sourceval:=public.mont_fin_source(data->>'source');
  update public.mont_payments set cash_source=sourceval where id=target;
  if not found then raise exception 'Isplata je izmijenjena ili više ne postoji; osvježite.'; end if;
 elsif action='expense' then
  if exists(select 1 from public.mont_expenses where id=rid) then return jsonb_build_object('ok',true,'id',rid); end if;
  d:=public.mont_fin_day(data->>'day');a:=public.mont_fin_money(data->'amount');statusval:=data->>'status';locval:=data->>'location';
  if a<=0 or locval is null or locval not in ('bar','storage','shared') or coalesce(length(trim(data->>'category')),0)<2 or statusval is null or statusval not in ('paid','unpaid') then raise exception 'Neispravan trošak.'; end if;
  if statusval='paid' then sourceval:=public.mont_fin_source(data->>'source');pto:=public.mont_fin_day(data->>'paid_day'); end if;
  insert into public.mont_expenses(id,day,category,amount,note,location,actor,cash_source,paid_day,payment_status)
   values(rid,d,left(trim(data->>'category'),100),a,noteval,locval,auth.uid(),sourceval,pto,statusval);
 elsif action='expense_source' then
  target:=(data->>'target_id')::uuid;statusval:=data->>'status';
  if statusval is null or statusval not in ('paid','unpaid') then raise exception 'Neispravan status troška.'; end if;
  if statusval='paid' then sourceval:=public.mont_fin_source(data->>'source');pto:=public.mont_fin_day(data->>'paid_day');end if;
  -- Trošak iz smjene je stvarna gotovinska isplata, pa ne može postati neplaćen.
  if exists(select 1 from public.mont_expenses where id=target and shift_id is not null and (statusval<>'paid' or pto is distinct from day)) then raise exception 'Trošak smjene je plaćen na datum smjene.'; end if;
  update public.mont_expenses set cash_source=sourceval,paid_day=pto,payment_status=statusval where id=target;
  if not found then raise exception 'Trošak je izmijenjen ili više ne postoji; osvježite.'; end if;
 elsif action='vendor_payment' then
  if exists(select 1 from public.mont_fin_vendor_payments where id=rid) then return jsonb_build_object('ok',true,'id',rid); end if;
  d:=public.mont_fin_day(data->>'day');a:=public.mont_fin_money(data->'amount');sourceval:=public.mont_fin_source(data->>'source');
  if a<=0 then raise exception 'Iznos mora biti veći od nule.'; end if;
  target:=(data->>'target_id')::uuid;
  if data->>'invoice_kind'='receipt' then
   recid:=target;
   select round(total_purchase,2) into invoice from public.stock_receipts where id=recid;
   select coalesce(sum(amount),0) into paid from public.mont_fin_vendor_payments where receipt_id=recid and voided_at is null;
  elsif data->>'invoice_kind'='coffee' then
   lotid:=target;
   select total_cost into invoice from public.mont_coffee_lots where id=lotid;
   select coalesce(sum(amount),0) into paid from public.mont_fin_vendor_payments where coffee_lot_id=lotid and voided_at is null;
  else raise exception 'Neispravna vrsta nabavke.';end if;
  if invoice is null or invoice<0 or a>invoice-paid then raise exception 'Račun nije pronađen ili iznos prelazi neplaćeni dio.';end if;
  insert into public.mont_fin_vendor_payments(id,day,receipt_id,coffee_lot_id,source,amount,note,actor) values(rid,d,recid,lotid,sourceval,a,noteval,auth.uid());
 elsif action='count' then
  if exists(select 1 from public.mont_fin_cash_counts where id=rid) then return jsonb_build_object('ok',true,'id',rid); end if;
  d:=public.mont_fin_day(data->>'day');sourceval:=public.mont_fin_source(data->>'account',false);
  if source_open is null or d<source_open then raise exception 'Brojanje je moguće od datuma početnog stanja.';end if;
  a:=public.mont_fin_money(data->'actual',sourceval='bank');
  insert into public.mont_fin_cash_counts(id,day,account,actual,note,actor) values(rid,d,sourceval,a,noteval,auth.uid());
 elsif action='payroll_override' then
  workerid:=(data->>'worker')::uuid;
  m:=public.mont_fin_day((data->>'month')||'-01');a:=public.mont_fin_money(data->'amount');
  if length(trim(noteval))<3 or not exists(select 1 from public.profiles where id=workerid and role='bartender') then raise exception 'Odaberite radnicu i razlog korekcije obračuna.';end if;
  insert into public.mont_fin_payroll_override(worker,month,amount,note,actor) values(workerid,m,a,noteval,auth.uid())
   on conflict(worker,month) do update set amount=excluded.amount,note=excluded.note,actor=excluded.actor,updated_at=now();
 elsif action='void_entry' or action='void_vendor' then
  target:=(data->>'target_id')::uuid;
  if length(trim(noteval))<3 then raise exception 'Unesite razlog storniranja.';end if;
  if action='void_entry' then update public.mont_fin_cash_entries set voided_at=now(),void_reason=noteval where id=target and voided_at is null;
  else update public.mont_fin_vendor_payments set voided_at=now(),void_reason=noteval where id=target and voided_at is null;
  end if;
  if not found then raise exception 'Stavka ne postoji ili je već stornirana.'; end if;
 else raise exception 'Nepoznata finansijska akcija.';
 end if;
 insert into public.mont_audit(actor,action,detail) values(auth.uid(),'finance_'||action,data);
 return jsonb_build_object('ok',true,'id',rid);
end $$;
revoke all on function public.mont_fin_rate_history(),public.mont_fin_money(jsonb,boolean),public.mont_fin_day(text),public.mont_fin_source(text,boolean),public.mont_fin_read(),public.mont_fin_action(text,jsonb) from public,anon,authenticated;
grant execute on function public.mont_fin_read(),public.mont_fin_action(text,jsonb) to authenticated;

commit;
