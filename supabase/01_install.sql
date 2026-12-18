-- MONT 2.0. Run after backup; this migration does not delete historical rows.
begin;
create table if not exists public.mont_config (id boolean primary key default true check(id), ready boolean not null default false, reset_done boolean not null default false);
insert into public.mont_config(id) values(true) on conflict do nothing;
create table if not exists public.mont_codes (code text primary key check(code ~ '^[0-9]{1,8}$'), name text not null, product_id uuid references public.products(id), factor numeric not null default 1 check(factor>0), confirmed boolean not null default false);
alter table public.mont_codes add column if not exists suggested_exact boolean not null default false;
create table if not exists public.mont_shifts (id uuid primary key default gen_random_uuid(), day date not null, shift text not null check(shift in ('first','second')), worker uuid not null references public.profiles(id), status text not null default 'closed' check(status in ('closed','approved')), fiscal jsonb not null, total numeric not null, extras jsonb not null default '[]', warehouse jsonb not null default '[]', payouts jsonb not null default '[]', cash_expenses jsonb not null default '[]', photo text, cash numeric, opening_cash numeric not null default 0, card_sales numeric not null default 0, note text, lines jsonb not null default '[]', revenue numeric not null default 0, warehouse_revenue numeric not null default 0, cost numeric not null default 0, before_stock jsonb not null default '[]', after_stock jsonb not null default '[]', closed_at timestamptz not null default now(), unique(day,shift));
alter table public.mont_shifts add column if not exists cash_expenses jsonb not null default '[]';
create table if not exists public.mont_revisions (id uuid primary key default gen_random_uuid(), shift_id uuid not null references public.mont_shifts(id) on delete cascade, actor uuid references public.profiles(id), reason text not null, snapshot jsonb not null, created_at timestamptz not null default now());
create table if not exists public.mont_requests (id uuid primary key default gen_random_uuid(), shift_id uuid not null references public.mont_shifts(id) on delete cascade, worker uuid not null references public.profiles(id), reason text not null, status text not null default 'pending' check(status in ('pending','approved','rejected','resolved')), created_at timestamptz not null default now());
create unique index if not exists mont_one_request on public.mont_requests(shift_id) where status='pending';
create table if not exists public.mont_schedule (day date not null, shift text not null check(shift in ('first','second')), worker uuid not null references public.profiles(id), start_time time not null, end_time time not null, updated_at timestamptz not null default now(), primary key(day,shift));
create table if not exists public.mont_pay (worker uuid primary key references public.profiles(id), mode text not null check(mode in ('monthly','daily')), rate numeric not null default 0 check(rate>=0));
create table if not exists public.mont_payments (id uuid primary key default gen_random_uuid(), worker uuid not null references public.profiles(id), amount numeric not null check(amount>0), day date not null, period text not null, note text, shift_id uuid references public.mont_shifts(id) on delete cascade, created_at timestamptz not null default now());
create table if not exists public.mont_counts (id uuid primary key default gen_random_uuid(), location text not null check(location in ('bar','storage')), kind text not null check(kind in ('opening','control')), rows jsonb not null, status text not null default 'review' check(status in ('review','applied')), actor uuid not null references public.profiles(id), created_at timestamptz not null default now(), applied_at timestamptz);
create table if not exists public.mont_moves (id uuid primary key default gen_random_uuid(), product_id uuid not null references public.products(id), location text not null check(location in ('bar','storage')), delta numeric not null, kind text not null, reference_id uuid, unit_cost numeric, actor uuid references public.profiles(id), created_at timestamptz not null default now());
create table if not exists public.mont_price_history (id uuid primary key default gen_random_uuid(), product_id uuid not null references public.products(id), old_data jsonb, new_data jsonb not null, created_at timestamptz not null default now());
create table if not exists public.mont_expenses (id uuid primary key default gen_random_uuid(), day date not null, category text not null, amount numeric not null check(amount>0), note text, location text check(location in ('bar','storage','shared')), actor uuid references public.profiles(id), shift_id uuid references public.mont_shifts(id) on delete cascade);
alter table public.mont_expenses add column if not exists shift_id uuid references public.mont_shifts(id) on delete cascade;
create table if not exists public.mont_audit (id uuid primary key default gen_random_uuid(), actor uuid, action text not null, detail jsonb, created_at timestamptz not null default now());
-- Remove legacy access paths (including insecure SECURITY DEFINER RPCs).
do $$ declare r record; cols text; begin
 for r in select tablename from pg_tables where schemaname='public' and (tablename like 'mont_%' or tablename=any(array['consumption_items','consumption_reports','historical_revenue','operating_expenses','products','profiles','stock_adjustments','stock_levels','stock_receipt_items','stock_receipts','suppliers'])) loop
  execute format('alter table public.%I enable row level security',r.tablename);
  execute format('revoke all on table public.%I from anon, authenticated, public',r.tablename);
  select string_agg(quote_ident(column_name),',') into cols from information_schema.columns where table_schema='public' and table_name=r.tablename;
  if cols is not null then execute format('revoke all (%s) on table public.%I from anon, authenticated, public',cols,r.tablename); end if;
 end loop;
 for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' and p.proname=any(array['add_admin_consumption_item','adjust_stock','cancel_consumption_report','cancel_stock_receipt','cancel_stock_receipt_item','create_stock_rows_for_product','get_bartender_reentry_tasks','get_bartender_shift_status','is_admin','receive_stock','submit_admin_consumption','submit_consumption']) loop
  execute format('revoke execute on function %s from public, anon, authenticated',r.sig);
 end loop;
end $$;
create or replace function public.mont_role() returns text language sql stable security definer set search_path='' as $$ select role from public.profiles where id=auth.uid() and active $$;
revoke all on function public.mont_role() from public,anon,authenticated;
grant execute on function public.mont_role() to authenticated;
-- Keep only own profile readable; login can detect inactive accounts without exposing other workers.
do $$ declare r record; begin for r in select policyname from pg_policies where schemaname='public' and tablename='profiles' loop execute format('drop policy %I on public.profiles',r.policyname); end loop; end $$;
create policy mont_own_profile on public.profiles for select to authenticated using (id=auth.uid());
grant select(id,full_name,role,active) on public.profiles to authenticated;
create or replace function public.mont_guard(admin_only boolean default false) returns void language plpgsql security definer set search_path='' as $$ begin if public.mont_role() is null or (admin_only and public.mont_role()<>'admin') then raise exception 'Pristup nije dozvoljen.'; end if; end $$;
create or replace function public.mont_snapshot() returns jsonb language sql stable security definer set search_path='' as $$ select coalesce(jsonb_agg(jsonb_build_object('product_id',s.product_id,'name',p.name,'unit',p.unit,'location',s.location,'quantity',s.quantity) order by p.name,s.location),'[]') from public.stock_levels s join public.products p on p.id=s.product_id $$;
create or replace function public.mont_move(pid uuid, loc text, qty numeric, reason text, ref uuid, price numeric default null) returns void language plpgsql security definer set search_path='' as $$ begin
 if loc not in ('bar','storage') or qty is null or abs(qty)>10000000 then raise exception 'Neispravna količina/lokacija'; end if;
 if qty=0 then return; end if;
 insert into public.stock_levels(product_id,location,quantity) values(pid,loc,qty) on conflict(product_id,location) do update set quantity=public.stock_levels.quantity+excluded.quantity,updated_at=now();
 insert into public.mont_moves(product_id,location,delta,kind,reference_id,unit_cost,actor) values(pid,loc,qty,reason,ref,price,auth.uid());
end $$;
-- Fiscal rows are cumulative. Code must be confirmed by admin before use.
create or replace function public.mont_fiscal_rows(input jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$ declare x jsonb; c public.mont_codes; p public.products; q numeric; a numeric; outp jsonb:='[]'; seen text[]:='{}'; begin
 if jsonb_typeof(input)<>'array' or jsonb_array_length(input)>1000 then raise exception 'Neispravan fiskalni izvještaj'; end if;
 for x in select value from jsonb_array_elements(input) loop
  select * into c from public.mont_codes where code=coalesce(nullif(ltrim(x->>'code','0'),''),'0');
  if not found or not c.confirmed or c.product_id is null then raise exception 'Nepovezana fiskalna šifra: %',x->>'code'; end if;
  if c.code=any(seen) then raise exception 'Duplikat šifre: %',c.code; end if; seen:=array_append(seen,c.code);
  select * into p from public.products where id=c.product_id;
  q:=(x->>'qty')::numeric; a:=(x->>'amount')::numeric;
  if q is null or a is null or q::text in ('NaN','Infinity','-Infinity') or a::text in ('NaN','Infinity','-Infinity') or q<0 or a<0 or q>1000000 or a>10000000 or (q=0 and a<>0) then raise exception 'Neispravna fiskalna stavka'; end if;
  outp:=outp||jsonb_build_array(jsonb_build_object('code',c.code,'name',c.name,'product_id',c.product_id,'qty',q,'amount',a,'factor',c.factor,'unit_cost',coalesce(p.purchase_price,0),'sale_price',p.sale_price));
 end loop; return outp; end $$;
create or replace function public.mont_manual_rows(input jsonb, kind text) returns jsonb language plpgsql stable security definer set search_path='' as $$ declare x jsonb; p public.products; q numeric; a numeric; f numeric; outp jsonb:='[]'; begin
 if jsonb_typeof(input)<>'array' or jsonb_array_length(input)>1000 then raise exception 'Neispravne stavke'; end if;
 for x in select value from jsonb_array_elements(input) loop
  select * into p from public.products where id=(x->>'product_id')::uuid and active;
  if not found then raise exception 'Nepoznat artikal'; end if;
  q:=(x->>'qty')::numeric; if q is null or q<=0 or q>1000000 then raise exception 'Neispravna količina'; end if;
  f:=case when coalesce(p.coffee_per_kg,0)>0 then 1/p.coffee_per_kg else 1 end;
  a:=case when kind='warehouse' then coalesce((x->>'amount')::numeric,q*coalesce(p.sale_price,0)) else q*coalesce(p.sale_price,0) end;
  if a<0 or a>10000000 then raise exception 'Neispravan iznos'; end if;
  outp:=outp||jsonb_build_array(jsonb_build_object('product_id',p.id,'name',p.name,'qty',q,'stock_qty',q*f,'amount',a,'unit_cost',coalesce(p.purchase_price,0),'cost',q*f*coalesce(p.purchase_price,0),'location',case when kind='warehouse' then 'storage' else 'bar' end,'kind',kind,'reason',left(coalesce(x->>'reason','Ostalo'),200)));
 end loop; return outp; end $$;
create or replace function public.mont_lines(fiscal jsonb, prev jsonb, extras jsonb, wh jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$ declare x jsonb; y jsonb; q numeric; a numeric; f numeric; result jsonb:=extras||wh; begin
 for y in select value from jsonb_array_elements(prev) loop if not exists(select 1 from jsonb_array_elements(fiscal) z where z->>'code'=y->>'code') and (y->>'qty')::numeric>0 then raise exception 'Dnevni izvještaj ne sadrži šifru prve smjene: %',y->>'code'; end if; end loop;
 for x in select value from jsonb_array_elements(fiscal) loop
  select value into y from jsonb_array_elements(prev) where value->>'code'=x->>'code';
  q:=(x->>'qty')::numeric-coalesce((y->>'qty')::numeric,0); a:=(x->>'amount')::numeric-coalesce((y->>'amount')::numeric,0); f:=(x->>'factor')::numeric;
  if q<0 or a<0 or (q=0 and a<>0) then raise exception 'Dnevni izvještaj manji od prve smjene za šifru %',x->>'code'; end if;
  if q>0 then result:=result||jsonb_build_array(jsonb_build_object('code',x->>'code','product_id',x->>'product_id','name',x->>'name','qty',q,'stock_qty',q*f,'amount',a,'unit_cost',(x->>'unit_cost')::numeric,'cost',q*f*(x->>'unit_cost')::numeric,'location','bar','kind','fiscal')); end if;
 end loop; return result; end $$;
create or replace function public.mont_stock_delta(oldlines jsonb,newlines jsonb, ref uuid) returns void language plpgsql security definer set search_path='' as $$ declare x record; begin
 for x in select (v->>'product_id')::uuid pid,v->>'location' loc,sum((v->>'stock_qty')::numeric*sign) qty from (select value v,1 sign from jsonb_array_elements(oldlines) union all select value,-1 from jsonb_array_elements(newlines)) z group by 1,2 order by 1,2 loop perform public.mont_move(x.pid,x.loc,x.qty,'shift',ref); end loop; end $$;
create or replace function public.mont_snapshot_delta(snap jsonb,oldlines jsonb,newlines jsonb) returns jsonb language sql stable security definer set search_path='' as $$ select coalesce(jsonb_agg(v||jsonb_build_object('quantity',(v->>'quantity')::numeric+coalesce((select sum((z->>'stock_qty')::numeric*sgn) from (select value z,1 sgn from jsonb_array_elements(oldlines) union all select value,-1 from jsonb_array_elements(newlines)) a where z->>'product_id'=v->>'product_id' and z->>'location'=v->>'location'),0))),'[]') from jsonb_array_elements(snap) v $$;
create or replace function public.mont_safe_shift(s public.mont_shifts) returns jsonb language sql stable security definer set search_path='' as $$ select to_jsonb(s)-'cost'-'lines'-'fiscal'-'extras'-'warehouse'-'payouts' || jsonb_build_object('lines',coalesce((select jsonb_agg(v-'unit_cost'-'cost'-'factor') from jsonb_array_elements(s.lines) v),'[]'),'fiscal',coalesce((select jsonb_agg(v-'unit_cost'-'cost'-'factor'-'sale_price') from jsonb_array_elements(s.fiscal) v),'[]'),'extras',coalesce((select jsonb_agg(v-'unit_cost'-'cost') from jsonb_array_elements(s.extras) v),'[]'),'warehouse',coalesce((select jsonb_agg(v-'unit_cost'-'cost') from jsonb_array_elements(s.warehouse) v),'[]'),'payouts',coalesce((select jsonb_agg(v) from jsonb_array_elements(s.payouts) v),'[]')) $$;
create or replace function public.mont_close(data jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare d date:=(data->>'day')::date; sh text:=data->>'shift'; who uuid:=auth.uid(); s public.mont_shifts; first_s public.mont_shifts; second_s public.mont_shifts; f jsonb; ex jsonb; wh jsonb; ln jsonb; ln2 jsonb; prev jsonb:='[]'; oldln jsonb:='[]'; before_s jsonb; after_s jsonb; total numeric; rid uuid; pay jsonb; cash_exp jsonb; p jsonb; cashval numeric; is_edit boolean:=false; img text:=nullif(data->>'photo','');
begin
 perform public.mont_guard(); perform pg_advisory_xact_lock(20261216);
 if not coalesce((select ready from public.mont_config where id),false) then raise exception 'Prvo završite početnu inventuru oba lagera.'; end if;
 if sh is null or sh not in ('first','second') or d is null or d>(now() at time zone 'Europe/Sarajevo')::date then raise exception 'Neispravan datum/smjena'; end if;
 if public.mont_role()='admin' and data ? 'worker' then who:=(data->>'worker')::uuid; end if;
 select * into s from public.mont_shifts where day=d and shift=sh for update;
 if found then
  if s.status<>'approved' or (s.worker<>who and public.mont_role()<>'admin') then raise exception 'Smjena je zaključana.'; end if;
  who:=s.worker; is_edit:=true; oldln:=s.lines;
 else
  if public.mont_role()<>'admin' and not exists(select 1 from public.mont_schedule where day=d and shift=sh and worker=who) then raise exception 'Niste raspoređeni za ovu smjenu.'; end if;
 end if;
 if not exists(select 1 from public.profiles where id=who and active and role='bartender') then raise exception 'Radnica nije aktivna'; end if;
 if not is_edit and d < (select (max(applied_at) at time zone 'Europe/Sarajevo')::date from public.mont_counts where kind='opening' and status='applied') then raise exception 'Datum prije početnog popisa.'; end if;
 if sh='second' then select * into first_s from public.mont_shifts where day=d and shift='first'; if not found or first_s.status<>'closed' then raise exception 'Prva smjena mora biti zaključena.'; end if; prev:=first_s.fiscal; end if;
 if img is not null and (split_part(img,'/',1)<>auth.uid()::text or not exists(select 1 from storage.objects where bucket_id='mont-reports' and name=img)) and (not is_edit or img is distinct from s.photo) then raise exception 'Fotografija nije pronađena'; end if;
 f:=public.mont_fiscal_rows(coalesce(data->'fiscal','[]'));
 if is_edit then
  select coalesce(jsonb_agg(case when prevrow is null then v else prevrow || jsonb_build_object('qty',v->'qty','amount',v->'amount') end),'[]') into f from (select v,(select x from jsonb_array_elements(s.fiscal) x where x->>'code'=v->>'code') prevrow from jsonb_array_elements(f) v) z;
 end if;
 ex:=public.mont_manual_rows(coalesce(data->'extras','[]'),'extra'); wh:=public.mont_manual_rows(coalesce(data->'warehouse','[]'),'warehouse');
 -- No double deduction: warehouse sales included in a fiscal receipt must not be submitted as independent sales.
 if data->>'warehouse_separate' is distinct from 'true' and jsonb_array_length(wh)>0 then raise exception 'Potvrdite da prodaja magacina nije u fiskalnom izvještaju šanka.'; end if;
 total:=(data->>'total')::numeric; if total is null or total::text in ('NaN','Infinity','-Infinity') or total<0 or abs(total-coalesce((select sum((v->>'amount')::numeric) from jsonb_array_elements(f) v),0))>0.01 then raise exception 'Zbir artikala se ne poklapa sa fiskalnim prometom.'; end if;
 ln:=public.mont_lines(f,prev,ex,wh);
 pay:=coalesce(data->'payouts','[]'); if jsonb_typeof(pay)<>'array' then raise exception 'Neispravne isplate'; end if;
 for p in select value from jsonb_array_elements(pay) loop
  if (p->>'amount')::numeric is null or (p->>'amount')::numeric<=0 or (p->>'amount')::numeric>100000 or not exists(select 1 from public.profiles where id=(p->>'worker')::uuid and active and role='bartender') or false then raise exception 'Neispravna isplata'; end if;
 end loop;
 cash_exp:=coalesce(data->'cash_expenses','[]'); if jsonb_typeof(cash_exp)<>'array' then raise exception 'Neispravni troškovi kase'; end if;
 for p in select value from jsonb_array_elements(cash_exp) loop if (p->>'amount')::numeric is null or (p->>'amount')::numeric<=0 or (p->>'amount')::numeric>100000 or length(trim(coalesce(p->>'category','')))<2 then raise exception 'Neispravan trošak kase'; end if; end loop;
 cashval:=nullif(data->>'cash','')::numeric;
 if cashval<0 or coalesce((data->>'opening_cash')::numeric,0)<0 or coalesce((data->>'card_sales')::numeric,0)<0 then raise exception 'Neispravan iznos gotovine'; end if;
 if is_edit then
  rid:=s.id; before_s:=s.before_stock; after_s:=public.mont_snapshot_delta(s.after_stock,oldln,ln);
  insert into public.mont_revisions(shift_id,actor,reason,snapshot) values(rid,auth.uid(),'Odobrena korekcija',to_jsonb(s));
 else
  before_s:=public.mont_snapshot(); rid:=gen_random_uuid(); after_s:=null;
 end if;
 if sh='first' then
  select * into second_s from public.mont_shifts where day=d and shift='second' for update;
  if found then
   if second_s.status<>'closed' then raise exception 'Prvo završite otvorenu korekciju druge smjene.'; end if;
   ln2:=public.mont_lines(second_s.fiscal,f,second_s.extras,second_s.warehouse);
   insert into public.mont_revisions(shift_id,actor,reason,snapshot) values(second_s.id,auth.uid(),'Automatski preračun zbog prve smjene',to_jsonb(second_s));
   perform public.mont_stock_delta(second_s.lines,ln2,second_s.id);
   update public.mont_shifts set lines=ln2,revenue=second_s.total-total,cost=coalesce((select sum((v->>'cost')::numeric) from jsonb_array_elements(ln2) v),0),before_stock=public.mont_snapshot_delta(second_s.before_stock,oldln,ln),after_stock=public.mont_snapshot_delta(public.mont_snapshot_delta(second_s.after_stock,oldln,ln),second_s.lines,ln2) where id=second_s.id;
  end if;
 end if;
 perform public.mont_stock_delta(oldln,ln,rid);
 if after_s is null then after_s:=public.mont_snapshot(); end if;
 insert into public.mont_shifts(id,day,shift,worker,status,fiscal,total,extras,warehouse,payouts,cash_expenses,photo,cash,opening_cash,card_sales,note,lines,revenue,warehouse_revenue,cost,before_stock,after_stock)
 values(rid,d,sh,who,'closed',f,total,ex,wh,pay,cash_exp,img,cashval,coalesce((data->>'opening_cash')::numeric,0),coalesce((data->>'card_sales')::numeric,0),left(data->>'note',2000),ln,total-coalesce(first_s.total,0),coalesce((select sum((v->>'amount')::numeric) from jsonb_array_elements(wh) v),0),coalesce((select sum((v->>'cost')::numeric) from jsonb_array_elements(ln) v),0),before_s,after_s)
 on conflict(id) do update set status='closed',fiscal=excluded.fiscal,total=excluded.total,extras=excluded.extras,warehouse=excluded.warehouse,payouts=excluded.payouts,cash_expenses=excluded.cash_expenses,photo=excluded.photo,cash=excluded.cash,opening_cash=excluded.opening_cash,card_sales=excluded.card_sales,note=excluded.note,lines=excluded.lines,revenue=excluded.revenue,warehouse_revenue=excluded.warehouse_revenue,cost=excluded.cost,after_stock=excluded.after_stock,closed_at=now();
 delete from public.mont_payments where shift_id=rid;
 for p in select value from jsonb_array_elements(pay) loop insert into public.mont_payments(worker,amount,day,period,note,shift_id) values((p->>'worker')::uuid,(p->>'amount')::numeric,d,coalesce(nullif(p->>'period',''),to_char(d,'YYYY-MM')),left(p->>'note',500),rid); end loop;
 delete from public.mont_expenses where shift_id=rid;
 for p in select value from jsonb_array_elements(cash_exp) loop insert into public.mont_expenses(day,category,amount,note,location,actor,shift_id) values(d,left(p->>'category',100),(p->>'amount')::numeric,left(p->>'note',500),'shared',auth.uid(),rid); end loop;
 update public.mont_requests set status='resolved' where shift_id=rid and status='approved';
 insert into public.mont_audit(actor,action,detail) values(auth.uid(),case when is_edit then 'shift_correction' else 'shift_close' end,jsonb_build_object('id',rid)); return rid;
end $$;
create or replace function public.mont_read() returns jsonb language plpgsql stable security definer set search_path='' as $$ declare adm boolean; result jsonb; begin
 perform public.mont_guard(); adm:=public.mont_role()='admin';
 result:=jsonb_build_object('role',public.mont_role(),'me',auth.uid(),'config',(select to_jsonb(c) from public.mont_config c where id),'stock',public.mont_snapshot(),
 'products',(select coalesce(jsonb_agg(case when adm then to_jsonb(p) else jsonb_build_object('id',p.id,'name',p.name,'category',p.category,'unit',p.unit,'sale_price',p.sale_price,'active',p.active) end order by p.name),'[]') from public.products p where adm or p.active),
 'codes',(select coalesce(jsonb_agg(case when adm then to_jsonb(c) else jsonb_build_object('code',c.code,'name',c.name,'confirmed',c.confirmed,'product_id',c.product_id) end order by c.code::int),'[]') from public.mont_codes c),
 'shifts',(select coalesce(jsonb_agg(case when adm then to_jsonb(s) else public.mont_safe_shift(s) end order by day desc,shift desc),'[]') from public.mont_shifts s where adm or worker=auth.uid()),
 'schedule',(select coalesce(jsonb_agg(to_jsonb(s) order by day,shift),'[]') from public.mont_schedule s where adm or worker=auth.uid()),
 'workers',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'full_name',p.full_name,'role',p.role,'active',p.active) order by p.full_name),'[]') from public.profiles p where adm or id=auth.uid() or (p.active and p.role='bartender')),
 'requests',(select coalesce(jsonb_agg(to_jsonb(r) order by created_at desc),'[]') from public.mont_requests r where adm or worker=auth.uid()));
 if adm then result:=result||jsonb_build_object('counts',(select coalesce(jsonb_agg(to_jsonb(c) order by created_at desc),'[]') from public.mont_counts c),'moves',(select coalesce(jsonb_agg(to_jsonb(m) order by created_at desc),'[]') from public.mont_moves m),'pay',(select coalesce(jsonb_agg(to_jsonb(p)),'[]') from public.mont_pay p),'payments',(select coalesce(jsonb_agg(to_jsonb(p) order by day desc),'[]') from public.mont_payments p),'expenses',(select coalesce(jsonb_agg(to_jsonb(e) order by day desc),'[]') from public.mont_expenses e),'receipts',(select coalesce(jsonb_agg(to_jsonb(r)||jsonb_build_object('items',(select coalesce(jsonb_agg(to_jsonb(i)),'[]') from public.stock_receipt_items i where i.receipt_id=r.id)) order by date desc),'[]') from public.stock_receipts r),'suppliers',(select coalesce(jsonb_agg(to_jsonb(s) order by name),'[]') from public.suppliers s),'price_history',(select coalesce(jsonb_agg(to_jsonb(p) order by created_at desc),'[]') from public.mont_price_history p),'revisions',(select coalesce(jsonb_agg(to_jsonb(r) order by created_at desc),'[]') from public.mont_revisions r),'audit',(select coalesce(jsonb_agg(to_jsonb(a) order by created_at desc),'[]') from public.mont_audit a)); end if;
 return result;
end $$;
create or replace function public.mont_day_status(d date) returns jsonb language plpgsql stable security definer set search_path='' as $$ begin perform public.mont_guard(); return jsonb_build_object('first',(select status from public.mont_shifts where day=d and shift='first'),'second',(select status from public.mont_shifts where day=d and shift='second')); end $$;
create or replace function public.mont_action(action text,data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare x jsonb; oldp public.products; newp public.products; pid uuid; loc text; q numeric; expected numeric; rr public.mont_counts; s public.mont_shifts; r public.mont_requests; rid uuid; rows jsonb:='[]'; a numeric; total numeric:=0; dayval date; sh text; w uuid; cnt int; begin
 perform public.mont_guard(action<>'request'); perform pg_advisory_xact_lock(20261216);
 case action
 when 'request' then
  select * into s from public.mont_shifts where id=(data->>'id')::uuid and worker=auth.uid() and status='closed'; if not found or length(trim(coalesce(data->>'reason','')))<3 then raise exception 'Neispravan zahtjev'; end if;
  insert into public.mont_requests(shift_id,worker,reason) values(s.id,auth.uid(),left(data->>'reason',1000));
 when 'approve' then
  select * into r from public.mont_requests where id=(data->>'id')::uuid and status='pending'; if not found then raise exception 'Zahtjev nije na čekanju'; end if;
  update public.mont_requests set status=case when data->>'decision'='approve' then 'approved' else 'rejected' end where id=r.id;
  if data->>'decision'='approve' then update public.mont_shifts set status='approved' where id=r.shift_id; end if;
 when 'unlock' then
  if length(trim(coalesce(data->>'reason','')))<3 then raise exception 'Unesite razlog'; end if;
  update public.mont_shifts set status='approved' where id=(data->>'id')::uuid and status='closed'; if not found then raise exception 'Smjena nije zaključena'; end if;
 when 'confirm_exact' then
  update public.mont_codes c set confirmed=true where c.suggested_exact and c.product_id is not null and exists(select 1 from public.products p where p.id=c.product_id and p.active);
 when 'code' then
  pid:=nullif(data->>'product_id','')::uuid; q:=coalesce((data->>'factor')::numeric,1); if q<=0 or q>1000 or (pid is null and data->>'confirmed'='true') then raise exception 'Neispravna veza'; end if;
  insert into public.mont_codes(code,name,product_id,factor,confirmed) values(coalesce(nullif(ltrim(data->>'code','0'),''),'0'),trim(data->>'name'),pid,q,coalesce((data->>'confirmed')::boolean,false)) on conflict(code) do update set name=excluded.name,product_id=excluded.product_id,factor=excluded.factor,confirmed=excluded.confirmed,suggested_exact=false;
 when 'product' then
  pid:=nullif(data->>'id','')::uuid; select * into oldp from public.products where id=pid;
  if trim(coalesce(data->>'name',''))='' or coalesce((data->>'purchase_price')::numeric,0)<0 or coalesce((data->>'sale_price')::numeric,0)<0 then raise exception 'Neispravan artikal'; end if;
  insert into public.products(id,name,category,unit,package_size,serving_size,purchase_price,sale_price,vat_rate,coffee_per_kg,min_bar_stock,min_storage_stock,active) values(coalesce(pid,gen_random_uuid()),trim(data->>'name'),data->>'category',coalesce(data->>'unit','kom'),data->>'package_size',nullif(data->>'serving_size','')::numeric,coalesce((data->>'purchase_price')::numeric,0),coalesce((data->>'sale_price')::numeric,0),coalesce((data->>'vat_rate')::numeric,17),nullif(data->>'coffee_per_kg','')::numeric,coalesce((data->>'min_bar_stock')::numeric,0),coalesce((data->>'min_storage_stock')::numeric,0),coalesce((data->>'active')::boolean,true)) on conflict(id) do update set name=excluded.name,category=excluded.category,unit=excluded.unit,package_size=excluded.package_size,serving_size=excluded.serving_size,purchase_price=excluded.purchase_price,sale_price=excluded.sale_price,vat_rate=excluded.vat_rate,coffee_per_kg=excluded.coffee_per_kg,min_bar_stock=excluded.min_bar_stock,min_storage_stock=excluded.min_storage_stock,active=excluded.active returning * into newp;
  insert into public.mont_price_history(product_id,old_data,new_data) values(newp.id,to_jsonb(oldp),to_jsonb(newp));
 when 'receipt' then
  loc:=data->>'location'; if loc not in ('bar','storage') or jsonb_array_length(data->'items')=0 then raise exception 'Neispravan prijem'; end if;
  insert into public.stock_receipts(location,supplier,document_number,note,user_id,date) values(loc,data->>'supplier',data->>'document_number',data->>'note',auth.uid(),coalesce((data->>'day')::date,(now() at time zone 'Europe/Sarajevo')::date)) returning id into rid;
  for x in select value from jsonb_array_elements(data->'items') loop
   pid:=(x->>'product_id')::uuid; q:=(x->>'qty')::numeric; a:=(x->>'unit_cost')::numeric; if q is null or q<=0 or a is null or a<0 then raise exception 'Neispravna stavka prijema'; end if;
   insert into public.stock_receipt_items(receipt_id,product_id,quantity,purchase_price_at_time) values(rid,pid,q,a); perform public.mont_move(pid,loc,q,'receipt',rid,a); total:=total+q*a;
  end loop; update public.stock_receipts set total_purchase=total where id=rid;
 when 'count' then
  loc:=data->>'location'; if loc not in ('bar','storage') or data->>'kind' not in ('opening','control') then raise exception 'Neispravan popis'; end if;
  if data->>'kind'='opening' and (not (select reset_done from public.mont_config where id) or exists(select 1 from public.mont_shifts) or exists(select 1 from public.mont_counts where location=loc and kind='opening' and status='applied')) then raise exception 'Početni popis nije dozvoljen'; end if;
  if (select count(*) from jsonb_array_elements(data->'items'))<>(select count(*) from public.products where active) or (select count(distinct v->>'product_id') from jsonb_array_elements(data->'items') v)<>(select count(*) from public.products where active) then raise exception 'Popišite svaki aktivan artikal, uključujući nule'; end if;
  for x in select value from jsonb_array_elements(data->'items') loop
   pid:=(x->>'product_id')::uuid; q:=(x->>'qty')::numeric; select * into oldp from public.products where id=pid and active; if not found or q is null or q<0 then raise exception 'Neispravna količina popisa'; end if;
   select quantity into expected from public.stock_levels where product_id=pid and location=loc; expected:=coalesce(expected,0);
   rows:=rows||jsonb_build_array(jsonb_build_object('product_id',pid,'name',oldp.name,'unit',oldp.unit,'expected',expected,'actual',q,'difference',q-expected,'unit_cost',oldp.purchase_price));
  end loop;
  insert into public.mont_counts(location,kind,rows,actor) values(loc,data->>'kind',rows,auth.uid()) returning id into rid;
 when 'apply_count' then
  select * into rr from public.mont_counts where id=(data->>'id')::uuid and status='review'; if not found then raise exception 'Popis već primijenjen'; end if;
  if rr.kind='opening' and exists(select 1 from public.mont_counts where location=rr.location and kind='opening' and status='applied') then raise exception 'Početni popis već postoji'; end if;
  for x in select value from jsonb_array_elements(rr.rows) loop
   pid:=(x->>'product_id')::uuid; select quantity into expected from public.stock_levels where product_id=pid and location=rr.location;
   if coalesce(expected,0)<>(x->>'expected')::numeric then raise exception 'Lager se promijenio nakon popisa. Napravite novi popis.'; end if;
   perform public.mont_move(pid,rr.location,(x->>'difference')::numeric,'inventory',rr.id,(x->>'unit_cost')::numeric);
  end loop; update public.mont_counts set status='applied',applied_at=now() where id=rr.id;
  if (select count(distinct location) from public.mont_counts where kind='opening' and status='applied')=2 then update public.mont_config set ready=true where id; end if;
 when 'schedule' then
  dayval:=(data->>'day')::date; sh:=data->>'shift'; w:=nullif(data->>'worker','')::uuid;
  if exists(select 1 from public.mont_shifts where day=dayval and shift=sh) then raise exception 'Odrađena smjena se ne može mijenjati'; end if;
  if w is null then delete from public.mont_schedule where day=dayval and shift=sh;
  else
   if not exists(select 1 from public.profiles where id=w and active and role='bartender') then raise exception 'Neaktivna radnica'; end if;
   if exists(select 1 from public.mont_schedule where day=dayval and shift<>sh and worker=w) then raise exception 'Radnica je već raspoređena taj dan'; end if;
   insert into public.mont_schedule(day,shift,worker,start_time,end_time) values(dayval,sh,w,(data->>'start_time')::time,(data->>'end_time')::time) on conflict(day,shift) do update set worker=excluded.worker,start_time=excluded.start_time,end_time=excluded.end_time,updated_at=now();
  end if;
 when 'pay' then
  insert into public.mont_pay(worker,mode,rate) values((data->>'worker')::uuid,data->>'mode',(data->>'rate')::numeric) on conflict(worker) do update set mode=excluded.mode,rate=excluded.rate;
 when 'payment' then
  insert into public.mont_payments(worker,amount,day,period,note) values((data->>'worker')::uuid,(data->>'amount')::numeric,(data->>'day')::date,data->>'period',data->>'note');
 when 'expense' then
  insert into public.mont_expenses(day,category,amount,note,location,actor) values((data->>'day')::date,data->>'category',(data->>'amount')::numeric,data->>'note',data->>'location',auth.uid());
 when 'profile' then
  w:=(data->>'id')::uuid; if w=auth.uid() then raise exception 'Ne možete deaktivirati vlastiti nalog'; end if;
  insert into public.profiles(id,full_name,role,active) values(w,data->>'full_name','bartender',coalesce((data->>'active')::boolean,true)) on conflict(id) do update set full_name=excluded.full_name,active=excluded.active where profiles.role='bartender';
 when 'supplier' then
  insert into public.suppliers(name,phone,email,note) values(trim(data->>'name'),data->>'phone',data->>'email',data->>'note') on conflict(name) do update set phone=excluded.phone,email=excluded.email,note=excluded.note;
 else raise exception 'Nepoznata akcija'; end case;
 insert into public.mont_audit(actor,action,detail) values(auth.uid(),action,data); return jsonb_build_object('id',rid,'ok',true);
end $$;
create or replace function public.mont_can_read_photo(path text) returns boolean language sql stable security definer set search_path='' as $$ select public.mont_role() is not null and (public.mont_role()='admin' or split_part(path,'/',1)=auth.uid()::text or exists(select 1 from public.mont_shifts s where s.worker=auth.uid() and s.photo=path)) $$;
-- Private photos; path first component must match uploader. Only owner or admin can read.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('mont-reports','mont-reports',false,8388608,array['image/jpeg','image/png','image/webp']) on conflict(id) do nothing;
drop policy if exists mont_photo_read on storage.objects;
drop policy if exists mont_photo_insert on storage.objects;
create policy mont_photo_read on storage.objects for select to authenticated using(bucket_id='mont-reports' and public.mont_can_read_photo(name));
create policy mont_photo_insert on storage.objects for insert to authenticated with check(bucket_id='mont-reports' and public.mont_role() is not null and (storage.foldername(name))[1]=auth.uid()::text);
-- Revoke default execute on every new helper, explicitly expose only entrypoints.
do $$ declare r record; begin for r in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'mont_%' loop execute format('revoke all on function %s from public,anon,authenticated',r.sig); end loop; end $$;
grant execute on function public.mont_role(),public.mont_read(),public.mont_day_status(date),public.mont_close(jsonb),public.mont_action(text,jsonb),public.mont_can_read_photo(text) to authenticated;
commit;
