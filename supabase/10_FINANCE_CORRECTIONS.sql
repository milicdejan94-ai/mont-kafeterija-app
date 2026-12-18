-- MONT 2.1: corrections of the opening balance and cash counts.
-- Run once, AFTER 08_MONT_2_1.sql. Does not reset or update existing records.
begin;
select pg_advisory_xact_lock(20261216);

alter table public.mont_fin_opening
 add column if not exists updated_at timestamptz,
 add column if not exists correction_reason text;

alter table public.mont_fin_cash_counts
 add column if not exists updated_at timestamptz,
 add column if not exists correction_reason text,
 add column if not exists voided_at timestamptz,
 add column if not exists void_reason text;

create or replace function public.mont_fin_correct(action text,data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 oldo public.mont_fin_opening%rowtype;
 newo public.mont_fin_opening%rowtype;
 oldc public.mont_fin_cash_counts%rowtype;
 newc public.mont_fin_cash_counts%rowtype;
 expected timestamptz;
 changed_at timestamptz;
 target uuid;
 d date;
 opening_day date;
 accountval text;
 why text;
 before_row jsonb;
 after_row jsonb;
begin
 perform public.mont_guard(true);
 perform pg_advisory_xact_lock(20261216);
 if jsonb_typeof(data) is distinct from 'object' then
  raise exception 'Neispravan unos.';
 end if;
 if action is null or action not in ('correct_opening','correct_count','correct_void_count') then
  raise exception 'Nepoznata korekcija.';
 end if;
 why:=trim(coalesce(data->>'reason',''));
 if length(why)<3 or length(why)>500 then
  raise exception 'Unesite razlog korekcije (3–500 znakova).';
 end if;
 expected:=(data->>'expected_version')::timestamptz;
 if expected is null then raise exception 'Osvježite podatke prije korekcije.'; end if;

 if action='correct_opening' then
  select * into oldo from public.mont_fin_opening where id=true for update;
  if not found then raise exception 'Početno stanje nije pronađeno.'; end if;
  if coalesce(oldo.updated_at,oldo.created_at) is distinct from expected then
   raise exception 'Zapis je u međuvremenu izmijenjen. Osvježite podatke pa pokušajte ponovo.';
  end if;
  d:=public.mont_fin_day(data->>'day');
  changed_at:=clock_timestamp();
  update public.mont_fin_opening set
   start_day=d,
   bar=public.mont_fin_money(data->'bar'),
   storage=public.mont_fin_money(data->'storage'),
   bank=public.mont_fin_money(data->'bank',true),
   updated_at=changed_at,
   correction_reason=why
  where id=true returning * into newo;
  before_row:=to_jsonb(oldo);
  after_row:=to_jsonb(newo);
 else
  target:=(data->>'target_id')::uuid;
  select * into oldc from public.mont_fin_cash_counts where id=target for update;
  if not found then raise exception 'Kontrola nije pronađena.'; end if;
  if oldc.voided_at is not null then raise exception 'Kontrola je već stornirana.'; end if;
  if coalesce(oldc.updated_at,oldc.created_at) is distinct from expected then
   raise exception 'Zapis je u međuvremenu izmijenjen. Osvježite podatke pa pokušajte ponovo.';
  end if;
  changed_at:=clock_timestamp();
  if action='correct_count' then
   d:=public.mont_fin_day(data->>'day');
   select start_day into opening_day from public.mont_fin_opening where id=true;
   if opening_day is null or d<opening_day then
    raise exception 'Brojanje je moguće od datuma početnog stanja.';
   end if;
   accountval:=public.mont_fin_source(data->>'account',false);
   update public.mont_fin_cash_counts set
    day=d,
    account=accountval,
    actual=public.mont_fin_money(data->'actual',accountval='bank'),
    note=left(coalesce(data->>'note',''),500),
    updated_at=changed_at,
    correction_reason=why
   where id=target returning * into newc;
  else
   update public.mont_fin_cash_counts set
    updated_at=changed_at,voided_at=changed_at,void_reason=why
   where id=target returning * into newc;
  end if;
  before_row:=to_jsonb(oldc);
  after_row:=to_jsonb(newc);
 end if;

 insert into public.mont_audit(actor,action,detail)
 values(auth.uid(),'finance_'||action,jsonb_build_object(
  'before',before_row,'after',after_row,'reason',why));
 return jsonb_build_object('ok',true,'updated_at',changed_at);
end $$;

revoke all on function public.mont_fin_correct(text,jsonb) from public,anon,authenticated;
grant execute on function public.mont_fin_correct(text,jsonb) to authenticated;
-- Existing mont_fin_read() returns full rows and therefore includes the new columns.
-- Existing RLS and table grants remain unchanged.
commit;
