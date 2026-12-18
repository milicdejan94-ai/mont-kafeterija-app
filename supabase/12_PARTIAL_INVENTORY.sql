-- Add one admin-only partial control count workflow. No existing balances changed.
begin;
select pg_advisory_xact_lock(20261216);
-- The existing approval already loops over stored count rows and verifies that
-- each expected quantity is unchanged. Keep that function and its lock intact.
do $check$
declare src text;
begin
 src:=pg_get_functiondef('public.mont_action(text,jsonb)'::regprocedure);
 if strpos(src,'pg_advisory_xact_lock(20261216)')=0
   or strpos(src,'when ''apply_count''')=0
   or strpos(src,'jsonb_array_elements(rr.rows)')=0
   or strpos(src,'coalesce(expected,0)<>(x->>''expected'')::numeric')=0 then
  raise exception 'MONT: postojeće odobrenje popisa nije kompatibilno. Instalacija je poništena.';
 end if;
end $check$;

alter table public.mont_counts
 add column if not exists count_scope text not null default 'full'
 check(count_scope in ('full','partial'));

create or replace function public.mont_partial_count(data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 loc text; rid uuid; x jsonb; pid uuid; p public.products%rowtype;
 q numeric; expected numeric; checked_expected numeric; rows jsonb:='[]';
 seen uuid[]:='{}'; existing public.mont_counts%rowtype;
begin
 perform public.mont_guard(true);
 perform pg_advisory_xact_lock(20261216);
 if jsonb_typeof(data) is distinct from 'object' then raise exception 'Neispravan popis.'; end if;
 loc:=data->>'location'; rid:=(data->>'id')::uuid;
 if rid is null or loc is null or loc not in ('bar','storage') then raise exception 'Odaberite lager.'; end if;
 if not coalesce((select ready from public.mont_config where id),false) then
  raise exception 'Prvo završite početne popise. Djelimični popis je samo kontrolni.';
 end if;
 if jsonb_typeof(data->'items') is distinct from 'array' then raise exception 'Odaberite artikle za popis.'; end if;
 if jsonb_array_length(data->'items')<1 or jsonb_array_length(data->'items')>
   (select count(*) from public.products where active) then raise exception 'Odaberite najmanje jedan aktivan artikal.'; end if;
 select * into existing from public.mont_counts where id=rid;
 if found then
  if existing.actor is distinct from auth.uid() or existing.location is distinct from loc or existing.count_scope<>'partial' then
   raise exception 'ID popisa je već zauzet.';
  end if;
  -- A retry after a lost response must not create a second draft.
  if jsonb_array_length(existing.rows)<>jsonb_array_length(data->'items') or exists(
   select 1 from jsonb_array_elements(data->'items') i
   where not exists(select 1 from jsonb_array_elements(existing.rows) r
    where r->>'product_id'=i->>'product_id' and (r->>'actual')::numeric=(i->>'qty')::numeric
      and (r->>'expected')::numeric=(i->>'expected')::numeric)) then
    raise exception 'Popis je već sačuvan. Osvježite i pregledajte arhivu.';
  end if;
  return jsonb_build_object('ok',true,'id',rid);
 end if;
 for x in select value from jsonb_array_elements(data->'items') loop
  if jsonb_typeof(x) is distinct from 'object' then raise exception 'Neispravna stavka.'; end if;
  pid:=(x->>'product_id')::uuid;
  if pid is null or pid=any(seen) then raise exception 'Artikal je unesen dvaput ili nije odabran.'; end if;
  seen:=array_append(seen,pid);
  select * into p from public.products where id=pid and active;
  if not found then raise exception 'Artikal više nije aktivan. Osvježite listu.'; end if;
  if coalesce(x->>'qty','') !~ '^[0-9]+([.][0-9]+)?$' then raise exception 'Stvarna količina mora biti nula ili pozitivan broj.'; end if;
  q:=(x->>'qty')::numeric;
  if q>10000000 or q<>round(q,3) then raise exception 'Količina mora imati najviše tri decimalna mjesta.'; end if;
  if coalesce(x->>'expected','') !~ '^-?[0-9]+([.][0-9]+)?$' then raise exception 'Osvježite stanje lagera.'; end if;
  checked_expected:=(x->>'expected')::numeric;
  select quantity into expected from public.stock_levels where product_id=pid and location=loc;
  expected:=coalesce(expected,0);
  if expected is distinct from checked_expected then
   raise exception 'Lager za % se promijenio. Osvježite i ponovo provjerite stvarnu količinu.',p.name;
  end if;
  rows:=rows||jsonb_build_array(jsonb_build_object('product_id',pid,'name',p.name,'unit',p.unit,
    'expected',expected,'actual',q,'difference',q-expected,
    'unit_cost',public.mont_coffee_unit_cost(pid,loc,p.purchase_price)));
 end loop;
 insert into public.mont_counts(id,location,kind,count_scope,rows,actor)
 values(rid,loc,'control','partial',rows,auth.uid());
 insert into public.mont_audit(actor,action,detail)
 values(auth.uid(),'partial_count',jsonb_build_object('id',rid,'location',loc,'items',rows));
 return jsonb_build_object('ok',true,'id',rid);
end $$;
revoke all on function public.mont_partial_count(jsonb) from public,anon,authenticated;
grant execute on function public.mont_partial_count(jsonb) to authenticated;
commit;
