-- Additive migration. No changes to prior amounts, shifts or stock.
begin;
select pg_advisory_xact_lock(20261216);
-- Fail without effects if the previous MONT installation is not in place.
do $check$
begin
 if to_regprocedure('public.mont_partial_count(jsonb)') is null
    or to_regprocedure('public.mont_fin_correct(text,jsonb)') is null
    or to_regclass('public.mont_fin_pay_rates') is null
    or to_regclass('public.mont_fin_payroll_override') is null
    or strpos(pg_get_functiondef('public.mont_action(text,jsonb)'::regprocedure),'pg_advisory_xact_lock(20261216)')=0
    or strpos(pg_get_functiondef('public.mont_close(jsonb)'::regprocedure),'pg_advisory_xact_lock(20261216)')=0
    or strpos(pg_get_functiondef('public.mont_fin_action(text,jsonb)'::regprocedure),'pg_advisory_xact_lock(20261216)')=0 then
  raise exception 'Nedostaje prethodna MONT 2.1 instalacija; nije primijenjena nikakva izmjena.';
 end if;
end $check$;
alter table public.mont_payments
 add column if not exists shift_allocations jsonb check(shift_allocations is null or jsonb_typeof(shift_allocations)='array'),
 add column if not exists updated_at timestamptz,
 add column if not exists voided_at timestamptz,
 add column if not exists void_reason text,
 add column if not exists correction_reason text;
alter table public.mont_counts
 add column if not exists pnl_treatment text check(pnl_treatment in ('initial','control')),
 add column if not exists pnl_reason text,
 add column if not exists pnl_updated_at timestamptz;

-- NULL allocations: existing/monthly period payment. []: unallocated advance.
-- Updating through older admin source-assignment RPC also advances the version.
create or replace function public.mont_payroll_version_trigger()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
  if old.shift_allocations is not null then
   raise exception 'Isplata iz smjene ima raspodjelu avansa. U Radnice i plate prvo je vratite na obračunski mjesec, zatim korigujte smjenu.';
  end if;
  return old;
 end if;
 if old.voided_at is not null then raise exception 'Stornirana isplata se ne mijenja.'; end if;
 new.updated_at:=clock_timestamp();
 return new;
end $$;
drop trigger if exists mont_payroll_version on public.mont_payments;
create trigger mont_payroll_version before update or delete on public.mont_payments
for each row execute function public.mont_payroll_version_trigger();

create or replace function public.mont_payroll_action(action text,data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 p public.mont_payments%rowtype; np public.mont_payments%rowtype;
 c public.mont_counts%rowtype; nc public.mont_counts%rowtype;
 rid uuid; w uuid; assigned uuid; amountval numeric; dayval date; periodval text;
 src text; noteval text; why text; alloc jsonb; x jsonb; ad date; sh text;
 a numeric; cap numeric; paid numeric; totalval numeric:=0; modeval text;
 seen text[]:='{}'; keyval text; expected timestamptz;
 oldrow jsonb; newrow jsonb;
 treatment text; ov public.mont_fin_payroll_override%rowtype; monthval date;
begin
 perform public.mont_guard(true);
 perform pg_advisory_xact_lock(20261216);
 if jsonb_typeof(data) is distinct from 'object' then raise exception 'Neispravan unos.'; end if;
 if action is null or action not in ('create','edit','void','source','classify_count','reset_override') then raise exception 'Nepoznata akcija.'; end if;
 rid:=(data->>'id')::uuid;
 if rid is null then raise exception 'Nedostaje ID.'; end if;
 why:=trim(coalesce(data->>'reason',''));
 if action<>'create' and (length(why)<3 or length(why)>500) then raise exception 'Unesite razlog (3–500 znakova).'; end if;

 if action='reset_override' then
  monthval:=public.mont_fin_day((data->>'month')||'-01');
  select * into ov from public.mont_fin_payroll_override where worker=rid and month=monthval for update;
  if not found then raise exception 'Korekcija obračuna nije pronađena.'; end if;
  expected:=(data->>'expected_version')::timestamptz;
  if ov.updated_at is distinct from expected then raise exception 'Obračun je izmijenjen. Osvježite podatke.'; end if;
  delete from public.mont_fin_payroll_override where worker=rid and month=monthval;
  oldrow:=to_jsonb(ov);newrow:=null;
 elsif action='classify_count' then
  select * into c from public.mont_counts where id=rid for update;
  if not found or c.kind<>'control' then raise exception 'Odaberite kontrolni popis.'; end if;
  expected:=(data->>'expected_version')::timestamptz;
  if coalesce(c.pnl_updated_at,c.applied_at,c.created_at) is distinct from expected then raise exception 'Popis je izmijenjen. Osvježite podatke.'; end if;
  treatment:=data->>'treatment';
  if treatment is null or treatment not in ('initial','control') then raise exception 'Odaberite namjenu popisa.'; end if;
  update public.mont_counts set pnl_treatment=treatment,pnl_reason=why,pnl_updated_at=clock_timestamp()
  where id=rid returning * into nc;
  oldrow:=to_jsonb(c);newrow:=to_jsonb(nc);
 else
  select * into p from public.mont_payments where id=rid for update;
  if action='create' then
   if found then
    -- Safe retry of exactly the same payment after an interrupted response.
    if p.voided_at is not null or p.worker is distinct from (data->>'worker')::uuid
      or p.amount is distinct from public.mont_fin_money(data->'amount')
      or p.day is distinct from public.mont_fin_day(data->>'day')
      or p.period is distinct from data->>'period'
      or p.cash_source is distinct from data->>'source'
      or coalesce(p.note,'') is distinct from left(coalesce(data->>'note',''),500)
      or p.shift_allocations is distinct from nullif(data->'allocations','null'::jsonb) then
      raise exception 'Isplata je već evidentirana. Osvježite istoriju prije novog unosa.';
    end if;
    return jsonb_build_object('ok',true,'id',rid);
   end if;
  else
   if not found or p.voided_at is not null then raise exception 'Isplata ne postoji ili je stornirana.'; end if;
   expected:=(data->>'expected_version')::timestamptz;
   if coalesce(p.updated_at,p.created_at) is distinct from expected then raise exception 'Isplata je izmijenjena. Osvježite podatke.'; end if;
   oldrow:=to_jsonb(p);
  end if;
  if action='void' then
   if p.shift_id is not null then raise exception 'Isplatu iz zaključene smjene korigujte kroz odobrenu korekciju smjene.'; end if;
   update public.mont_payments set voided_at=clock_timestamp(),void_reason=why where id=rid returning * into np;
  elsif action='source' then
   src:=public.mont_fin_source(data->>'source');
   update public.mont_payments set cash_source=src,correction_reason=why where id=rid returning * into np;
  else
   w:=(data->>'worker')::uuid;
   amountval:=public.mont_fin_money(data->'amount');
   dayval:=public.mont_fin_day(data->>'day');
   periodval:=data->>'period';
   noteval:=left(coalesce(data->>'note',''),500);
   src:=data->>'source';
   if action='edit' and p.shift_id is not null and src is null then src:=p.cash_source; end if;
   if src is not null then src:=public.mont_fin_source(src); end if;
   if (src is null and (action='create' or p.shift_id is null)) or amountval<=0 or periodval is null or periodval !~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
    or not exists(select 1 from public.profiles where id=w and role='bartender') then raise exception 'Neispravna isplata, radnica ili period.'; end if;
   if action='edit' and p.shift_id is not null and
      (w is distinct from p.worker or amountval is distinct from p.amount or dayval is distinct from p.day or periodval is distinct from p.period or noteval is distinct from coalesce(p.note,'')) then
    raise exception 'Za iznos, datum ili radnicu iz zaključene smjene koristite odobrenu korekciju smjene.';
   end if;
   alloc:=nullif(data->'allocations','null'::jsonb);
   if alloc is not null then
    if jsonb_typeof(alloc) is distinct from 'array' then raise exception 'Neispravna raspodjela.'; end if;
    if jsonb_array_length(alloc)>370 then raise exception 'Raspodijelite najviše 370 smjena po isplati.'; end if;
    -- Empty advance allowed only for a worker on daily pay today or with daily rate history.
    if not exists(select 1 from public.mont_fin_pay_rates where worker=w and mode='daily') then raise exception 'Raspodjela na smjene je samo za dnevnice.'; end if;
    for x in select value from jsonb_array_elements(alloc) loop
     if jsonb_typeof(x) is distinct from 'object' or coalesce(x->>'day','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Neispravan datum smjene.'; end if;
     ad:=(x->>'day')::date;sh:=x->>'shift';a:=public.mont_fin_money(x->'amount');
     if ad<date '2000-01-01' or ad>(now() at time zone 'Europe/Sarajevo')::date+730 or sh is null or sh not in ('first','second') or a<=0 then raise exception 'Neispravna smjena ili iznos.'; end if;
     keyval:=ad::text||'/'||sh;
     if keyval=any(seen) then raise exception 'Smjena je unesena dva puta.'; end if;
     seen:=array_append(seen,keyval);
     select worker into assigned from public.mont_shifts where day=ad and shift=sh;
     if not found then select worker into assigned from public.mont_schedule where day=ad and shift=sh; end if;
     if assigned is distinct from w then raise exception 'Smjena nije dodijeljena ovoj radnici. Osvježite raspored.'; end if;
     select mode,rate into modeval,cap from public.mont_fin_pay_rates where worker=w and effective_day<=ad order by effective_day desc limit 1;
     if modeval is distinct from 'daily' or cap is null then raise exception 'Za ovu smjenu nije definisana dnevnica.'; end if;
     select coalesce(sum((v->>'amount')::numeric),0) into paid
     from public.mont_payments q cross join lateral jsonb_array_elements(q.shift_allocations) v
     where q.id<>rid and q.worker=w and q.voided_at is null and v->>'day'=ad::text and v->>'shift'=sh;
     if a+paid>cap then raise exception 'Raspodjela prelazi dnevnicu za % %.',ad,sh; end if;
     totalval:=totalval+a;
    end loop;
    if totalval>amountval then raise exception 'Raspodjela prelazi iznos isplate.'; end if;
   end if;
   if action='create' then
    insert into public.mont_payments(id,worker,amount,day,period,note,cash_source,shift_allocations)
    values(rid,w,amountval,dayval,periodval,noteval,src,alloc) returning * into np;
   else
    update public.mont_payments set worker=w,amount=amountval,day=dayval,period=periodval,note=noteval,
     cash_source=src,shift_allocations=alloc,correction_reason=why where id=rid returning * into np;
   end if;
  end if;
  newrow:=to_jsonb(np);
 end if;
 insert into public.mont_audit(actor,action,detail) values(auth.uid(),'payroll_'||action,
  jsonb_build_object('before',oldrow,'after',newrow,'reason',why));
 return jsonb_build_object('ok',true,'id',rid);
end $$;
revoke all on function public.mont_payroll_version_trigger(),public.mont_payroll_action(text,jsonb) from public,anon,authenticated;
grant execute on function public.mont_payroll_action(text,jsonb) to authenticated;

-- mont_read already returns complete records for admins only. All table grants
-- and worker-specific access remain unchanged.
commit;
