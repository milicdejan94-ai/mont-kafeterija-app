"use client";
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {supabase} from '@/lib/supabaseClient';
import {accounts,accountName,activePayments,array,cents,paymentCoverage,payroll,rateAt,revisionVersion,shiftKey,type Row} from '@/lib/finance';
import {PayBtn,PayField,PayGrid,PayMetric,PayPanel,PayrollOverview,payCents,payDate,payMoney,payShift,payToday,type PayAct} from './payroll-shared';

const monthNow=()=>payToday().slice(0,7);
const validMonth=(m:string)=>/^\d{4}-(0[1-9]|1[0-2])$/.test(m);
function moneyInput(c:number){return String(c/100);}
function csv(rows:Row[]){
 const cells=(v:unknown)=>'"'+String(v??'').replace(/^[=+@\-]/,"'$&").replace(/"/g,'""')+'"';
 const output='\ufeff'+[['Datum','Radnica','Iznos KM','Izvor','Period','Raspodjela','Status','Napomena','Razlog korekcije'],...rows.map(r=>[r.day,r.name,r.amount,accountName(r.cash_source),r.period,Array.isArray(r.shift_allocations)?r.shift_allocations.map((a:Row)=>a.day+' '+payShift(a.shift)+': '+a.amount).join(' | '):'Mjesečni obračun',r.voided_at?'Stornirano':'Aktivno',r.note,r.void_reason||r.correction_reason||''])].map(r=>r.map(cells).join(';')).join('\n');
 const url=URL.createObjectURL(new Blob([output],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='MONT-isplate.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export default function StaffPayroll({data,action,name,busy}:{data:Row;action:PayAct;name:(id:string)=>string;busy:boolean}){
 const [fin,setFin]=useState<Row|null>(null),[loadError,setLoadError]=useState(''),[month,setMonth]=useState(monthNow()),[worker,setWorker]=useState(''),[editId,setEditId]=useState(''),[formKey,setFormKey]=useState(0);
 const [historyAll,setHistoryAll]=useState(false),[shiftMonth,setShiftMonth]=useState(monthNow());
 const workers=array(data.workers).filter(w=>w.role==='bartender');
 const reload=useCallback(async()=>{const {data:r,error}=await supabase.rpc('mont_fin_read');if(error||!r){setLoadError(error?.message||'Finansijski podaci nisu dostupni.');return false;}setFin(r);setLoadError('');return true;},[]);
 useEffect(()=>{void reload();},[reload]);
 const act:PayAct=async(a,p)=>{const ok=await action(a,p);if(ok)await reload();return ok;};
 const payments=array(data.payments),edit=payments.find(p=>p.id===editId&&!p.voided_at);
 const chosen=workers.find(w=>w.id===worker);
 const visiblePayments=payments.filter(p=>(!worker||p.worker===worker)&&(historyAll||String(p.day).startsWith(month)||p.period===month||(Array.isArray(p.shift_allocations)&&p.shift_allocations.some((a:Row)=>String(a.day).startsWith(month)))||(Array.isArray(p.shift_allocations)&&!p.voided_at&&fin&&(paymentCoverage(data,fin,p.worker).byPayment[p.id]?.free??0)>0)));
 const finish=()=>{setEditId('');setFormKey(k=>k+1);};
 const beginEdit=(p:Row)=>{setWorker(String(p.worker));setEditId(String(p.id));setFormKey(k=>k+1);setTimeout(()=>document.getElementById('payroll-payment-form')?.scrollIntoView({behavior:'smooth',block:'start'}),0);};
 if(!fin)return <PayPanel title="Plate i dnevnice"><p className={loadError?'danger':'muted'}>{loadError||'Učitavanje finansijskog obračuna…'}</p><PayBtn secondary onClick={()=>void reload()}>Osvježi</PayBtn></PayPanel>;
 const coverage=worker?paymentCoverage(data,fin,worker):null;
 const payRow=payroll(data,fin,month).find(w=>w.id===worker);
 const shiftLegacy=activePayments(data).filter(p=>p.worker===worker&&p.period===shiftMonth&&!Array.isArray(p.shift_allocations)).reduce((sum,p)=>sum+cents(p.amount),0);
 const shiftRows=coverage?.slots.filter(s=>s.day.startsWith(shiftMonth))||[];
 const safeBusy=busy||!!loadError;
 return <>
  {loadError&&<div className="alert error" role="alert">{loadError} · Osvježite prije unosa.</div>}
  <PayPanel title="Pregled plata">
   <div className="toolbar">
    <PayField label="Mjesec obračuna"><input type="month" max={monthNow()} value={month} onChange={e=>{if(e.target.value)setMonth(e.target.value);}}/></PayField>
    <PayField label="Pregled radnice"><select value={worker} disabled={!!editId} onChange={e=>{setWorker(e.target.value);finish();}}><option value="">Sve radnice</option>{workers.map(w=><option key={w.id} value={w.id}>{w.full_name}</option>)}</select></PayField>
    <PayBtn secondary disabled={busy} onClick={()=>void reload()}>Osvježi obračun</PayBtn>
   </div>
   {chosen&&payRow&&<div className="metrics">
    <PayMetric label="Obračunato za mjesec" value={payMoney(payRow.earned)}/>
    <PayMetric label="Isplaćeno tog mjeseca (datum isplate)" value={payMoney(payRow.paidCash)}/>
    <PayMetric label="Za isplatu prije slobodnog avansa" value={payMoney(Math.max(0,payRow.due))}/>
    <PayMetric label="Rezervisano za smjene (svi mjeseci)" value={payMoney(payRow.reserved)}/>
    <PayMetric label="Neraspoređeni avans (svi mjeseci)" value={payMoney(payRow.unallocated)}/>
   </div>}
   {payRow&&payRow.unallocated>0&&payRow.due>0&&<p className="alert">Postoji slobodan avans. U istoriji izaberi Rasporedi i pokrij odgovarajuće odrađene smjene prije nove isplate.</p>}
  </PayPanel>
  <PayrollOverview key={month} data={data} fin={fin} month={month} act={act} busy={safeBusy}/>
  {chosen&&<PayPanel title={'Dnevnice po smjenama · '+chosen.full_name} subtitle="Samo konkretno raspoređene isplate označavaju smjenu plaćenom. Ranije mjesečne isplate nisu automatski pripisane pojedinačnim smjenama.">
   <div className="toolbar"><PayField label="Mjesec smjena"><input type="month" value={shiftMonth} onChange={e=>{if(e.target.value)setShiftMonth(e.target.value);}}/></PayField></div>
   <PayGrid headers={['Datum','Smjena','Raspored','Dnevnica','Pokriveno','Status']}>{shiftRows.map(s=><tr key={s.key}><td>{payDate(s.day)}</td><td>{payShift(s.shift)}</td><td>{s.worked?'Odrađena':'Planirana'}</td><td>{payMoney(s.rate)}</td><td>{payMoney(s.allocated)}</td><td className={s.allocated>=s.rate?'positive':s.allocated>0?'':'muted'}>{s.rate===0?'Bez naknade':s.allocated>=s.rate?(s.worked?'Isplaćeno':'Plaćeno unaprijed'):s.allocated>0?'Djelimično pokriveno':'Nije raspoređeno'}</td></tr>)}</PayGrid>
   {!shiftRows.length&&<p className="empty">Nema odrađenih ili planiranih smjena na dnevnicu za ovaj mjesec.</p>}
   {shiftLegacy>0&&<p className="muted">Isplate za cijeli mjesec, bez oznake smjena: {payMoney(shiftLegacy)}. Ako želiš prikaz po smjenama, uredi raspodjelu u istoriji, nemoj unositi novac drugi put.</p>}
  </PayPanel>}
  <div id="payroll-payment-form">
   {editId&&!edit?<PayPanel title="Isplata više nije dostupna"><PayBtn secondary onClick={finish}>Zatvori</PayBtn></PayPanel>:<PaymentForm key={formKey+'-'+(edit?.id||'new')} data={data} fin={fin} workers={workers} month={month} defaultWorker={worker} edit={edit} busy={safeBusy} act={act} onFinish={finish}/>}
  </div>
  <PayPanel title="Istorija isplata" subtitle="Izmjena ili raspodjela postojećeg iznosa ne kreira novu isplatu. Stornirane admin isplate ostaju vidljive, ali se više ne računaju.">
   <div className="toolbar"><label className="field"><span>Prikaži sve mjesece</span><input type="checkbox" checked={historyAll} onChange={e=>setHistoryAll(e.target.checked)}/></label><PayBtn secondary disabled={!visiblePayments.length} onClick={()=>csv(visiblePayments.map(p=>({...p,name:name(p.worker)})))}>Excel CSV</PayBtn></div>
   <PayGrid headers={['Datum','Radnica','Iznos','Izvor','Obračun / raspodjela','Status','Akcije']}>
    {[...visiblePayments].sort((a,b)=>String(b.day).localeCompare(String(a.day))||String(b.created_at).localeCompare(String(a.created_at))).map(p=>{
     const info=Array.isArray(p.shift_allocations)&&!p.voided_at?paymentCoverage(data,fin,p.worker).byPayment[p.id]:null;
     return <tr key={p.id}><td>{payDate(p.day)}</td><td>{name(p.worker)}</td><td>{payMoney(cents(p.amount))}</td><td>{accountName(p.cash_source||'unknown')}</td>
      <td>{Array.isArray(p.shift_allocations)?<><span>Po smjenama · {p.shift_allocations.length} stavki</span>{info&&<small className="block muted">Odradila: {payMoney(info.applied)} · Rezervisano: {payMoney(info.reserved)} · Slobodno: {payMoney(info.free)}</small>}{p.shift_allocations.length>0&&<details><summary>Detalji smjena</summary>{p.shift_allocations.map((a:Row)=><div key={shiftKey(a.day,a.shift)}>{payDate(a.day)} · {payShift(a.shift)} · {payMoney(cents(a.amount))}</div>)}</details>}</>:<>Za {p.period}<small className="block muted">Bez pojedinačnih smjena</small></>}</td>
      <td>{p.voided_at?<span className="danger">Stornirano: {p.void_reason}</span>:p.shift_id?'Iz zaključene smjene':'Aktivno'}{p.note&&<small className="block muted">{p.note}</small>}{p.correction_reason&&!p.voided_at&&<small className="block muted">Korekcija: {p.correction_reason}</small>}{info&&info.invalid>0&&<small className="block danger">Raspored ili stopa su promijenjeni.</small>}</td>
      <td>{!p.voided_at&&<div className="toolbar"><PayBtn secondary disabled={safeBusy} onClick={()=>beginEdit(p)}>{p.shift_id?'Rasporedi / izvor':'Uredi / rasporedi'}</PayBtn>{!p.shift_id&&<PayBtn secondary disabled={safeBusy} onClick={async()=>{const reason=prompt('Razlog storniranja (najmanje 3 znaka):');if(!reason||reason.trim().length<3||reason.trim().length>500)return;if(confirm('Stornirati pogrešno evidentiranu isplatu? Uklanja se iz obračuna i cash flow-a, a original ostaje u istoriji.'))await act('payroll_void',{id:p.id,expected_version:revisionVersion(p),reason:reason.trim()});}}>Storniraj</PayBtn>}</div>}</td>
     </tr>;
    })}
   </PayGrid>
   {!visiblePayments.length&&<p className="empty">Nema isplata za izabrani pregled.</p>}
   <p className="muted">Iznos ili radnicu na isplati iz zaključene smjene ispravi kroz odobrenu korekciju te smjene. Ovdje možeš rasporediti taj iznos ili potvrditi izvor novca.</p>
  </PayPanel>
  <Settings workers={workers} data={data} act={act} busy={safeBusy}/>
 </>;
}

function PaymentForm({data,fin,workers,month,defaultWorker,edit,busy,act,onFinish}:{data:Row;fin:Row;workers:Row[];month:string;defaultWorker:string;edit?:Row;busy:boolean;act:PayAct;onFinish:()=>void}){
 const initialWorker=String(edit?.worker||defaultWorker||'');
 const initialMode=edit?(Array.isArray(edit.shift_allocations)?'shifts':'period'):(rateAt(fin,initialWorker,payToday())?.mode==='daily'?'shifts':'period');
 const [worker,setWorker]=useState(initialWorker),[mode,setMode]=useState<string>(initialMode),[day,setDay]=useState(String(edit?.day||payToday())),[period,setPeriod]=useState(String(edit?.period||month)),[amount,setAmount]=useState(edit?String(edit.amount):''),[src,setSrc]=useState(String(edit?.cash_source||'')),[note,setNote]=useState(String(edit?.note||'')),[reason,setReason]=useState('');
 const [allocMonth,setAllocMonth]=useState(month),[selected,setSelected]=useState<Record<string,string>>(()=>Object.fromEntries(array(edit?.shift_allocations).map(a=>[shiftKey(a.day,a.shift),String(a.amount)])));
 const rid=useRef<string|null>(null),originalVersion=useRef(edit?revisionVersion(edit):null),linked=!!edit?.shift_id;
 const stale=!!edit&&originalVersion.current!==revisionVersion(edit);
 const coverage=paymentCoverage(data,fin,worker,edit?.id),daily=array(fin.rates).some(r=>r.worker===worker&&r.mode==='daily');
 const slots=coverage.slots.filter(s=>s.day.startsWith(allocMonth));
 const n=payCents(amount);
 const selections=Object.entries(selected).map(([key,value])=>{const [day,shift]=key.split('/');const slot=coverage.slots.find(s=>s.key===key);const max=slot?Math.max(0,slot.rate-slot.allocated):0;const amount=payCents(value);return {key,value,day,shift,slot,max,amount,valid:amount!==null&&amount>0&&amount<=max};});
 const total=selections.reduce((sum,s)=>sum+(s.amount||0),0);
 const valid=!stale&&!!worker&&workers.some(w=>w.id===worker)&&day>= '2000-01-01'&&day<=payToday()&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&validMonth(period)&&n!==null&&n>0&&(!!src||linked)&&(!edit||reason.trim().length>=3)&&(mode==='period'||(daily&&selections.every(s=>s.valid)&&total<=n&&selections.length<=370));
 const legacy=activePayments(data).filter(p=>p.worker===worker&&p.id!==edit?.id&&!Array.isArray(p.shift_allocations)&&p.period===allocMonth).reduce((s,p)=>s+cents(p.amount),0);
 const chooseWorker=(w:string)=>{setWorker(w);setMode(rateAt(fin,w,payToday())?.mode==='daily'?'shifts':'period');setSelected({});};
 const selectSlot=(key:string,cap:number)=>{setSelected(prev=>{const next={...prev};if(key in next)delete next[key];else next[key]=moneyInput(cap);return next;});};
 const save=async()=>{
  if(!valid||n===null)return;
  if(!edit&&worker&&coverage.free>0&&mode==='shifts'&&!confirm('Radnica već ima neraspoređeni avans. Potvrđuješ li da sada stvarno isplaćuješ NOVI novac, a ne samo raspoređuješ postojeći?'))return;
  if(edit&& !confirm('Sačuvati korekciju postojeće isplate, bez kreiranja nove isplate?'))return;
  rid.current=rid.current||crypto.randomUUID();
  const payload={id:edit?.id||rid.current,worker,day,period,amount:n/100,source:src||null,note,
    allocations:mode==='shifts'?selections.map(s=>({day:s.day,shift:s.shift,amount:s.amount!/100})):null,
    reason:reason.trim(),expected_version:originalVersion.current};
  if(await act(edit?'payroll_edit':'payroll_create',payload)){rid.current=null;onFinish();}
 };
 return <PayPanel title={edit?'Uredi / rasporedi postojeću isplatu':'Nova isplata ili avans'} subtitle={edit?'Sačuvaj korekciju postojećeg iznosa. Ne knjiži isti novac ponovo.':'Upiši samo novac koji je radnici zaista isplaćen. Datum isplate određuje cash flow; odabrane smjene određuju na koju zaradu se iznos odnosi.'}>
  {stale&&<p className="alert error">Isplata je u međuvremenu izmijenjena. Odustani i ponovo otvori zapis.</p>}
  {linked&&<p className="alert">Ova isplata je iz zaključene smjene. Iznos, radnicu, datum i napomenu mijenjaš samo odobrenom korekcijom smjene. Raspodjelu i izvor možeš urediti ovdje.</p>}
  <div className="formgrid">
   <PayField label="Radnica"><select disabled={linked} value={worker} onChange={e=>chooseWorker(e.target.value)}><option value="">Odaberi</option>{workers.filter(w=>w.active||w.id===worker).map(w=><option key={w.id} value={w.id}>{w.full_name}</option>)}</select></PayField>
   <PayField label="Datum stvarne isplate"><input type="date" min="2000-01-01" max={payToday()} disabled={linked} value={day} onChange={e=>setDay(e.target.value)}/></PayField>
   <PayField label="Iznos isplate (KM)"><input inputMode="decimal" disabled={linked} value={amount} onChange={e=>setAmount(e.target.value)}/></PayField>
   <PayField label="Izvor novca"><select value={src} onChange={e=>setSrc(e.target.value)}><option value="">Odaberi</option>{[...accounts,'owner'].map(a=><option key={a} value={a}>{accountName(a)}</option>)}</select></PayField>
   <PayField label="Namjena isplate"><select value={mode} onChange={e=>setMode(e.target.value)}><option value="period">{daily?'Za obračunski mjesec (bez oznake smjena)':'Mjesečna plata / avans'}</option>{daily&&<option value="shifts">Smjene / slobodni avans</option>}</select></PayField>
   <PayField label={mode==='period'?'Za obračunski mjesec':'Evidencijski mjesec (raspodjela po datumima)'}><input type="month" disabled={linked} value={period} onChange={e=>setPeriod(e.target.value)}/></PayField>
   <PayField label="Napomena"><input maxLength={500} disabled={linked} value={note} onChange={e=>setNote(e.target.value)}/></PayField>
   {edit&&<PayField label="Razlog korekcije"><input maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></PayField>}
  </div>
  {mode==='shifts'&&<>
   <h3>Odaberi smjene koje ova isplata pokriva</h3>
   <div className="toolbar"><PayField label="Mjesec smjena"><input type="month" value={allocMonth} onChange={e=>{if(e.target.value)setAllocMonth(e.target.value);}}/></PayField><span className="muted">Možeš birati smjene iz različitih mjeseci.</span></div>
   {legacy>0&&<p className="alert">U mjesecu prikazanih smjena već postoji {payMoney(legacy)} isplata bez pojedinačne raspodjele. Ako je to ovaj avans, uredi postojeću isplatu u istoriji umjesto novog unosa.</p>}
   <PayGrid headers={['Datum','Smjena','Status','Dnevnica','Već pokriveno*','Odaberi']}>{slots.map(s=>{const cap=Math.max(0,s.rate-s.allocated);const checked=s.key in selected;return <tr key={s.key}><td>{payDate(s.day)}</td><td>{payShift(s.shift)}</td><td>{s.worked?'Odrađena':'Planirana'}</td><td>{payMoney(s.rate)}</td><td>{payMoney(s.allocated)}</td><td><label><input aria-label={'Odaberi '+s.day+' '+s.shift} type="checkbox" checked={checked} disabled={busy||(!checked&&cap<=0)} onChange={()=>selectSlot(s.key,cap)}/> {cap>0?payMoney(cap):'Pokrivena'}</label></td></tr>;})}</PayGrid>
   {!slots.length&&<p className="empty">Nema smjena na dnevnicu za odabrani mjesec. Možeš sačuvati slobodan avans i rasporediti ga nakon unosa rasporeda.</p>}
   <p className="muted">* Iznos raspoređen kroz druge isplate. Stare isplate za cijeli mjesec nisu pojedinačno označene.</p>
   {selections.length>0&&<><h3>Odabrane smjene ({selections.length})</h3><PayGrid headers={['Datum','Smjena','Raspoloživo do dnevnice','Iznos iz ove isplate','']}>{selections.map(s=><tr key={s.key}><td>{payDate(s.day)}</td><td>{payShift(s.shift)}{!s.slot&&<small className="block danger">Više nije dodijeljena radnici</small>}</td><td>{payMoney(s.max)}</td><td><input aria-label={'Iznos za '+s.day+' '+s.shift} inputMode="decimal" value={s.value} onChange={e=>setSelected(prev=>({...prev,[s.key]:e.target.value}))}/>{!s.valid&&<small className="block danger">Ispravi iznos ili ukloni</small>}</td><td><PayBtn secondary disabled={busy} onClick={()=>selectSlot(s.key,0)}>Ukloni</PayBtn></td></tr>)}</PayGrid></>}
   <div className="metrics"><PayMetric label="Raspoređeno" value={payMoney(total)}/><PayMetric label="Slobodno za buduću raspodjelu" value={<span className={n!==null&&total>n?'danger':''}>{n===null?'—':payMoney(n-total)}</span>}/></div>
   <div className="toolbar">{!linked&&<PayBtn secondary disabled={busy||!selections.length||!selections.every(s=>s.valid)} onClick={()=>setAmount(moneyInput(total))}>Iznos isplate = zbir odabranih smjena</PayBtn>}</div>
   {n!==null&&total>n&&<p className="danger">Raspodjela je veća od stvarnog iznosa isplate.</p>}
  </>}
  <div className="toolbar"><PayBtn disabled={busy||!valid} onClick={()=>void save()}>{edit?'Sačuvaj izmjene':mode==='shifts'&&selections.length===0?'Evidentiraj slobodni avans':'Evidentiraj isplatu'}</PayBtn>{edit&&<PayBtn secondary disabled={busy} onClick={onFinish}>Odustani</PayBtn>}</div>
 </PayPanel>;
}

function Settings({workers,data,act,busy}:{workers:Row[];data:Row;act:PayAct;busy:boolean}){
 const pay=array(data.pay),[worker,setWorker]=useState(''),[mode,setMode]=useState('daily'),[rate,setRate]=useState(''),[authId,setAuthId]=useState(''),[fullName,setFullName]=useState('');
 const choose=(id:string)=>{setWorker(id);const r=pay.find(p=>p.worker===id);setMode(String(r?.mode||'daily'));setRate(r?String(r.rate):'');};
 return <>
  <PayPanel title="Ugovorene plate i dnevnice" subtitle="Promjena stope se čuva od dana promjene. Za stari mjesec koristi korekciju obračuna, ne promjenu ugovorene stope.">
   <PayGrid headers={['Radnica','Način obračuna','Ugovoreni iznos','']}>{workers.map(w=>{const p=pay.find(x=>x.worker===w.id);return <tr key={w.id}><td>{w.full_name}</td><td>{p?.mode==='monthly'?'Mjesečna plata':p?.mode==='daily'?'Po smjeni':'Nije podešeno'}</td><td>{p?payMoney(cents(p.rate)):'—'}</td><td><PayBtn secondary disabled={busy} onClick={()=>choose(w.id)}>Uredi</PayBtn></td></tr>;})}</PayGrid>
   <div className="toolbar"><PayField label="Radnica"><select value={worker} onChange={e=>choose(e.target.value)}><option value="">Odaberi</option>{workers.map(w=><option key={w.id} value={w.id}>{w.full_name}</option>)}</select></PayField><PayField label="Obračun"><select value={mode} onChange={e=>setMode(e.target.value)}><option value="monthly">Mjesečna plata</option><option value="daily">Po smjeni</option></select></PayField><PayField label="Iznos (KM)"><input inputMode="decimal" value={rate} onChange={e=>setRate(e.target.value)}/></PayField><PayBtn disabled={busy||!worker||payCents(rate)===null} onClick={async()=>{if(await act('pay',{worker,mode,rate:payCents(rate)!/100})){setWorker('');setRate('');}}}>Sačuvaj promjenu stope</PayBtn></div>
  </PayPanel>
  <PayPanel title="Korisnički nalozi" subtitle="Nove prijave kreiraju se u Supabase Authentication. Ovdje poveži UUID, ime i aktivnost.">
   <div className="toolbar"><input placeholder="Auth UUID" value={authId} onChange={e=>setAuthId(e.target.value)}/><input placeholder="Ime radnice" value={fullName} onChange={e=>setFullName(e.target.value)}/><PayBtn disabled={busy||!authId||!fullName} onClick={async()=>{if(await act('profile',{id:authId,full_name:fullName,active:true})){setAuthId('');setFullName('');}}}>Dodaj profil</PayBtn></div>
   <PayGrid headers={['Radnica','Status','']}>{workers.map(w=><tr key={w.id}><td>{w.full_name}</td><td>{w.active?'Aktivna':'Neaktivna'}</td><td><PayBtn secondary disabled={busy} onClick={()=>void act('profile',{id:w.id,full_name:w.full_name,active:!w.active})}>{w.active?'Deaktiviraj':'Aktiviraj'}</PayBtn></td></tr>)}</PayGrid>
  </PayPanel>
 </>;
}
