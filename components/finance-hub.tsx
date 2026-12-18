"use client";
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {supabase} from '@/lib/supabaseClient';
import {scaled} from '@/lib/coffee';
import {accounts,accountName,array,cents,monthEnd,localDay,pnl,ledger,cashflow,balancesAt,depositPeriod,invoices,revisionVersion,activePayments,countVersion,inventoryNet,type Row,type Account,type CashLine} from '@/lib/finance';
import {PayrollOverview} from './payroll-shared';

const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Sarajevo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const money=(n:number)=> (n/100).toLocaleString('bs-BA',{minimumFractionDigits:2,maximumFractionDigits:2})+' KM';
const dateName=(d:string)=>d?d.split('-').reverse().join('.')+'.':'—';
const numeric=(s:string)=>{const n=scaled(s.startsWith('-')?s.slice(1):s,2);return n===null?null:(s.startsWith('-')?-n:n)/100;};
const positive=(s:string)=>(numeric(s)??0)>0;
const normalDay=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&s<=today();
const typeNames:Record<string,string>={sale:'Promet',deposit:'Polaganje pazara',transfer:'Prenos novca',payroll:'Plate i dnevnice',expense:'Operativni troškovi',supplier:'Dobavljači',owner_in:'Uplata vlasnika',owner_out:'Povlačenje vlasnika',cash_over:'Višak gotovine',cash_short:'Manjak gotovine',card_exception:'Kartični promet – provjera'};
function Field({label,children}:{label:string;children:React.ReactNode}){return <label className="field"><span>{label}</span>{children}</label>;}
function Btn({children,onClick,disabled=false,secondary=false}:{children:React.ReactNode;onClick:()=>void;disabled?:boolean;secondary?:boolean}){return <button type="button" className={'btn '+(secondary?'secondary':'')} disabled={disabled} onClick={onClick}>{children}</button>;}
function Panel({title,children,subtitle}:{title:string;children:React.ReactNode;subtitle?:string}){return <section className="panel"><h2>{title}</h2>{subtitle&&<p className="muted">{subtitle}</p>}{children}</section>;}
function Grid({headers,children}:{headers:string[];children:React.ReactNode}){return <div className="tablewrap"><table><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;}
function Metric({label,value}:{label:string;value:React.ReactNode}){return <div className="metric"><small>{label}</small><strong>{value}</strong></div>;}
function Source({value,onChange,owner=true,onlyCash=false}:{value:string;onChange:(v:string)=>void;owner?:boolean;onlyCash?:boolean}){return <select value={value} onChange={e=>onChange(e.target.value)}><option value="">Odaberi</option>{accounts.filter(a=>!onlyCash||a!=='bank').map(a=><option key={a} value={a}>{accountName(a)}</option>)}{owner&&!onlyCash&&<option value="owner">Vlastita sredstva</option>}</select>;}
function exportCsv(filename:string,header:string[],rows:(string|number)[][]){
 const encode=(x:string|number)=>{const s=String(x);return '"'+(typeof x==='string'&&/^[=+@\-]/.test(s)?"'"+s:s).replace(/"/g,'""')+'"';};
 const text='\ufeff'+[header,...rows].map(row=>row.map(encode).join(';')).join('\n');
 const url=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}));
 const link=document.createElement('a');link.href=url;link.download=filename+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
type Act=(action:string,data:Row)=>Promise<boolean>;
const views=[['pnl','Mjesečni P&L'],['cash','Cash flow'],['deposit','Polaganje pazara'],['payments','Plate i troškovi'],['vendor','Dobavljači']] as const;
type View=typeof views[number][0];
export default function FinanceHub({data,onChanged}:{data:Row;onChanged:()=>Promise<void>}){
 const [fin,setFin]=useState<Row|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const [month,setMonth]=useState(today().slice(0,7)),[view,setView]=useState<View>('pnl');
 const inflight=useRef(false),pending=useRef<{action:string,id:string}|null>(null);
 const reload=useCallback(async()=>{const {data:r,error:e}=await supabase.rpc('mont_fin_read');if(e){setError(e.message);return false;}setFin(r);return true;},[]);
 useEffect(()=>{void reload();},[reload]);
 const act:Act=async(action,payload)=>{
  if(inflight.current)return false;inflight.current=true;setBusy(true);setError('');setNotice('');
  try{
   const id=pending.current?.action===action?pending.current.id:crypto.randomUUID();
   pending.current={action,id};
   const {error:e}=action.startsWith('payroll_')&&action!=='payroll_override'?await supabase.rpc('mont_payroll_action',{action:action.slice(8),data:payload}):await supabase.rpc(action.startsWith('correct_')?'mont_fin_correct':'mont_fin_action',{action,data:{...payload,id}});
   if(e)throw e;
   pending.current=null;setNotice('Sačuvano.');await reload();await onChanged();return true;
  }catch(e:any){setError(e?.message||'Greška. Osvježite i provjerite istoriju prije ponovnog unosa.');return false;}
  finally{inflight.current=false;setBusy(false);}
 };
 if(!fin)return <Panel title="Finansije"><p className={error?'danger':'muted'}>{error||'Učitavanje finansijske evidencije…'}</p><Btn secondary onClick={()=>{setError('');void reload();}}>Osvježi</Btn></Panel>;
 const from=month+'-01',to=monthEnd(month),lines=ledger(data,fin),opening=fin.opening||null;
 const openCorrections=array(data.shifts).filter(s=>String(s.day).startsWith(month)&&s.status!=='closed').length;
 return <>
  {error&&<div role="alert" className="alert error">{error}</div>}
  {notice&&<div className="alert success">{notice}</div>}
  <section className="panel fin-nav"><div className="toolbar"><Field label="Mjesec izvještaja"><input type="month" max={today().slice(0,7)} value={month} onChange={e=>{if(e.target.value)setMonth(e.target.value);}}/></Field><Btn secondary disabled={busy} onClick={()=>{setError('');void reload();void onChanged();}}>Osvježi podatke</Btn></div><div className="fin-tabs">{views.map(([v,title])=><button key={v} type="button" className={'btn '+(v===view?'':'secondary')} onClick={()=>setView(v)} aria-pressed={v===view}>{title}</button>)}</div></section>
  {view!=='pnl'&&openCorrections>0&&<div className="alert">{openCorrections} evidentiranih smjena u ovom mjesecu čeka korekciju; rezultati su privremeni.</div>}
  {view==='pnl'&&<Profit data={data} fin={fin} month={month} act={act} busy={busy}/>}
  {view==='cash'&&<Cash opening={opening} lines={lines} fin={fin} from={from} to={to} act={act} busy={busy}/>}
  {view==='deposit'&&<Deposits opening={opening} lines={lines} fin={fin} from={from} to={to} act={act} busy={busy}/>}
  {view==='payments'&&<Payments data={data} month={month} act={act} busy={busy}/>}
  {view==='vendor'&&<Vendors data={data} fin={fin} from={from} to={to} act={act} busy={busy}/>}
 </>;
}

function Profit({data,fin,month,act,busy}:{data:Row;fin:Row;month:string;act:Act;busy:boolean}){
 const report=pnl(data,fin,month),{col,total,products}=report;
 const controlCounts=array(data.counts).filter(c=>c.kind==='control'&&c.status==='applied'&&localDay(c.applied_at).startsWith(month));
 const reportRows=[['Promet','revenue',1],['Nabavna vrijednost prodate robe','sold',-1],['Interna potrošnja – nabavni trošak','internal',-1],['Manjak / višak sa kontrolnih popisa','inventory',-1],['Operativni troškovi','expense',-1],['Obračunate plate i dnevnice','payroll',-1],['Rezultat prije poreza','result',1]] as const;
 const expenseGroups:Record<string,number>={};for(const e of array(data.expenses).filter(e=>String(e.day).startsWith(month)))expenseGroups[e.category||'Ostalo']=(expenseGroups[e.category||'Ostalo']||0)+cents(e.amount);
 return <>
  <Panel title="Mjesečni bilans uspjeha (P&L)" subtitle="Interni upravljački izvještaj u KM. Nabavke se vrednuju u punom iznosu plaćenom dobavljaču, uključujući PDV; promet u punom naplaćenom iznosu, bez obračuna izlaznog PDV-a. Zajednički troškovi nisu proizvoljno raspodijeljeni.">
   <div className="metrics"><Metric label="Ukupan promet" value={money(total.revenue)}/><Metric label="Bruto rezultat nakon robe i interne potrošnje" value={money(total.revenue-total.sold-total.internal)}/><Metric label="Rezultat prije poreza" value={<span className={total.result<0?'danger':'positive'}>{money(total.result)}</span>}/><Metric label="Marža rezultata" value={total.revenue?((total.result/total.revenue)*100).toFixed(1)+'%':'—'}/></div>
   {(!report.earliest||report.earliest>month+'-01')&&<p className="muted">Evidencija prometa ne pokriva cijeli odabrani mjesec. Izvještaj nije kompletan za aktivnosti prije početka evidencije.</p>}
   {report.excludedCounts>0&&<p className="muted">Početno usklađivanje isključeno iz rezultata: {money(report.excludedInventory)} neto razlike ({report.excludedCounts} popisa).</p>}
   {report.openCorrections>0&&<p className="danger">{report.openCorrections} evidentiranih smjena čeka korekciju; rezultati su privremeni.</p>}
   <Grid headers={['Stavka','Šank','Magacin','Zajedničko','Ukupno']}>{reportRows.map(([label,key,sign])=><tr key={key} className={key==='result'?'fin-total':''}><td>{label}</td>{(['bar','storage','shared'] as const).map(loc=><td key={loc}>{money(col[loc][key]*sign)}</td>)}<td>{money(total[key]*sign)}</td></tr>)}</Grid>
   <div className="toolbar"><Btn secondary onClick={()=>exportCsv('MONT-PnL-'+month,['Stavka','Šank KM','Magacin KM','Zajedničko KM','Ukupno KM'],reportRows.map(([name,key,sign])=>[name,col.bar[key]*sign/100,col.storage[key]*sign/100,col.shared[key]*sign/100,total[key]*sign/100]))}>Excel CSV</Btn><Btn secondary onClick={()=>window.print()}>Štampaj / PDF</Btn></div>
  </Panel>
  <Panel title="Troškovi po kategoriji"><Grid headers={['Kategorija','Iznos']}>{Object.entries(expenseGroups).sort((a,b)=>b[1]-a[1]).map(([k,v])=><tr key={k}><td>{k}</td><td>{money(v)}</td></tr>)}</Grid>{!Object.keys(expenseGroups).length&&<p className="empty">Nema evidentiranih operativnih troškova u mjesecu.</p>}</Panel>
  <PayrollOverview key={month} data={data} fin={fin} month={month} act={act} busy={busy}/>
  <Panel title="Finansijska namjena kontrolnih popisa" subtitle="Ako je stari kontrolni popis služio samo početnom usklađivanju, označi ga ovdje. Izvještaj više neće tretirati njegov višak ili manjak kao rezultat poslovanja. Količine i istorija lagera se ne mijenjaju.">
   <Grid headers={['Datum odobrenja','Lager','Artikala','Neto višak / manjak','Namjena','']}>{controlCounts.map(c=><tr key={c.id}><td>{dateName(localDay(c.applied_at))}</td><td>{accountName(c.location)}</td><td>{array(c.rows).length}</td><td>{money(inventoryNet(c))}</td><td>{c.pnl_treatment==='initial'?'Početno usklađivanje (izvan P&L-a)':'Redovni kontrolni popis'}{c.pnl_reason&&<small className="block muted">{c.pnl_reason}</small>}</td><td><Btn secondary disabled={busy} onClick={async()=>{const treatment=c.pnl_treatment==='initial'?'control':'initial';const reason=prompt(treatment==='initial'?'Razlog: zašto je popis početno usklađivanje?':'Razlog vraćanja u redovni popis:');if(!reason||reason.trim().length<3||reason.trim().length>500)return;if(confirm('Promijeniti namjenu samo ovog popisa? Lager ostaje netaknut.'))await act('payroll_classify_count',{id:c.id,treatment,reason:reason.trim(),expected_version:countVersion(c)});}}>{c.pnl_treatment==='initial'?'Vrati u P&L':'Označi početno usklađivanje'}</Btn></td></tr>)}</Grid>
   {!controlCounts.length&&<p className="empty">Nema odobrenih kontrolnih popisa u mjesecu.</p>}
  </Panel>
  <Panel title="Rezultat po artiklu" subtitle="Promet minus trošak prodatih i interno potrošenih količina. Ostali troškovi i plate nisu uključeni u rezultat artikla.">
   <Grid headers={['Artikal','Lager','Prodato','Promet','Nabavni trošak','Interna potrošnja','Razlika']}>{products.map((p,i)=><tr key={i}><td>{p.name}</td><td>{accountName(p.location)}</td><td>{p.qty.toLocaleString('bs-BA',{maximumFractionDigits:3})}</td><td>{money(p.revenue)}</td><td>{money(p.cost)}</td><td>{money(p.internal)}</td><td className={p.profit<0?'danger':'positive'}>{money(p.profit)}</td></tr>)}</Grid>
  </Panel>
 </>;
}

function Opening({act,busy}:{act:Act;busy:boolean}){
 const [day,setDay]=useState(today()),[bar,setBar]=useState(''),[storage,setStorage]=useState(''),[bank,setBank]=useState('');
 const good=normalDay(day)&&numeric(bar)!==null&&numeric(storage)!==null&&numeric(bank)!==null&&Number(numeric(bar))>=0&&Number(numeric(storage))>=0;
 return <Panel title="Početno stanje novca" subtitle="Unesi stvarno stanje gotovine šanka, magacina i banke na POČETKU odabranog dana. Promet i isplate od toga dana nadalje ulaze u obračun. Ako unosiš stanje nakon današnjeg prometa, koristi početak sljedećeg dana kada dođe. Ne unosi pazar iz ranijih dana dvaput.">
  <div className="formgrid"><Field label="Datum početka evidencije"><input type="date" max={today()} value={day} onChange={e=>setDay(e.target.value)}/></Field>{[[bar,setBar,'Šank'],[storage,setStorage,'Magacin'],[bank,setBank,'Banka']].map(([v,set,l])=><Field label={String(l)+' (KM)'} key={String(l)}><input inputMode="decimal" value={String(v)} onChange={e=>(set as (x:string)=>void)(e.target.value)}/></Field>)}</div>
  <div className="toolbar"><Btn disabled={busy||!good} onClick={()=>{if(confirm('Potvrditi stvarno početno stanje novca?'))void act('opening',{day,bar:numeric(bar),storage:numeric(storage),bank:numeric(bank)});}}>Potvrdi početno stanje</Btn></div>
 </Panel>;
}
function OpeningEditor({opening,act,busy}:{opening:Row;act:Act;busy:boolean}){
 const [editing,setEditing]=useState(false),[day,setDay]=useState(String(opening.start_day)),[bar,setBar]=useState(String(opening.bar)),[storage,setStorage]=useState(String(opening.storage)),[bank,setBank]=useState(String(opening.bank)),[reason,setReason]=useState('');
 const reset=()=>{setEditing(false);setDay(String(opening.start_day));setBar(String(opening.bar));setStorage(String(opening.storage));setBank(String(opening.bank));setReason('');};
 const changed=day!==opening.start_day||cents(numeric(bar))!==cents(opening.bar)||cents(numeric(storage))!==cents(opening.storage)||cents(numeric(bank))!==cents(opening.bank);
 const good=normalDay(day)&&day>='2000-01-01'&&numeric(bar)!==null&&numeric(storage)!==null&&numeric(bank)!==null&&Number(numeric(bar))>=0&&Number(numeric(storage))>=0&&reason.trim().length>=3&&changed;
 return <Panel title="Početno stanje novca" subtitle={'Stanje na početku '+dateName(opening.start_day)+' · prije prometa i isplata tog dana.'}>
  <div className="metrics">{accounts.map(a=><Metric key={a} label={accountName(a)} value={money(cents(opening[a]))}/>)}</div>
  {opening.correction_reason&&<p className="muted">Posljednja korekcija: {opening.correction_reason}</p>}
  {!editing?<div className="toolbar"><Btn secondary disabled={busy} onClick={()=>setEditing(true)}>Uredi početno stanje</Btn></div>:<>
   <div className="formgrid">
    <Field label="Datum početka"><input type="date" min="2000-01-01" max={today()} value={day} onChange={e=>setDay(e.target.value)}/></Field>
    <Field label="Šank (KM)"><input inputMode="decimal" value={bar} onChange={e=>setBar(e.target.value)}/></Field>
    <Field label="Magacin (KM)"><input inputMode="decimal" value={storage} onChange={e=>setStorage(e.target.value)}/></Field>
    <Field label="Banka (KM)"><input inputMode="decimal" value={bank} onChange={e=>setBank(e.target.value)}/></Field>
    <Field label="Razlog izmjene"><input maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Npr. pogrešno upisano stanje"/></Field>
   </div>
   <p className="muted">Korekcija ponovo obračunava salda i očekivana stanja. Ne stvara uplatu, isplatu niti promet. Original ostaje u Istoriji izmjena.</p>
   {day!==opening.start_day&&<p className="danger">Promjena datuma uključuje ili isključuje novčana kretanja iz početnog obračuna. Ranije kontrole ostaju sačuvane, ali kontrole prije novog datuma nemaju očekivano stanje.</p>}
   <div className="toolbar"><Btn disabled={busy||!good} onClick={async()=>{if(!confirm(day!==opening.start_day?'Promijeniti početni datum i iznose? Salda će se preračunati od novog datuma.':'Sačuvati ispravku početnog stanja? Salda će se preračunati.'))return;if(await act('correct_opening',{day,bar:numeric(bar),storage:numeric(storage),bank:numeric(bank),reason:reason.trim(),expected_version:revisionVersion(opening)}))reset();}}>Sačuvaj izmjene</Btn><Btn secondary disabled={busy} onClick={reset}>Odustani</Btn></div>
  </>}
 </Panel>;
}

function CashCountRow({count,opening,lines,act,busy}:{count:Row;opening:Row;lines:CashLine[];act:Act;busy:boolean}){
 const [editing,setEditing]=useState(false),[day,setDay]=useState(String(count.day)),[account,setAccount]=useState(String(count.account)),[actual,setActual]=useState(String(count.actual)),[note,setNote]=useState(String(count.note||'')),[reason,setReason]=useState('');
 const reset=()=>{setEditing(false);setDay(String(count.day));setAccount(String(count.account));setActual(String(count.actual));setNote(String(count.note||''));setReason('');};
 const voided=!!count.voided_at;
 const expected=voided?undefined:balancesAt(lines,opening,count.day)?.[count.account as Account],diff=expected===undefined?null:cents(count.actual)-expected;
 const preview=balancesAt(lines,opening,day)?.[account as Account];
 const changed=day!==count.day||account!==count.account||cents(numeric(actual))!==cents(count.actual)||note!==(count.note||'');
 const valid=normalDay(day)&&day>=opening.start_day&&accounts.includes(account as Account)&&numeric(actual)!==null&&(account==='bank'||Number(numeric(actual))>=0)&&reason.trim().length>=3&&changed;
 return <>
  <tr><td>{dateName(count.day)}</td><td>{accountName(count.account)}</td><td>{expected===undefined?'—':money(expected)}</td><td>{money(cents(count.actual))}</td><td className={diff===null?'muted':diff===0?'positive':'danger'}>{diff===null?'—':money(diff)}</td>
   <td>{voided?'Stornirano: '+count.void_reason:count.correction_reason?'Korigovano: '+count.correction_reason:'Aktivno'}{count.note&&<div className="muted">{count.note}</div>}</td>
   <td>{!voided&&<div className="toolbar"><Btn secondary disabled={busy||editing} onClick={()=>setEditing(true)}>Uredi</Btn><Btn secondary disabled={busy||editing} onClick={async()=>{const why=prompt('Razlog storniranja kontrole (3–500 znakova):');if(!why||why.trim().length<3||why.trim().length>500)return;if(confirm('Stornirati ovu kontrolu? Original ostaje sačuvan, a stanje novca se ne mijenja.'))await act('correct_void_count',{target_id:count.id,reason:why.trim(),expected_version:revisionVersion(count)});}}>Storniraj</Btn></div>}</td>
  </tr>
  {editing&&!voided&&<tr><td colSpan={7}>
   <div className="formgrid">
    <Field label="Datum stanja (kraj dana)"><input type="date" min={opening.start_day} max={today()} value={day} onChange={e=>setDay(e.target.value)}/></Field>
    <Field label="Račun"><select value={account} onChange={e=>setAccount(e.target.value)}>{accounts.map(a=><option key={a} value={a}>{accountName(a)}</option>)}</select></Field>
    <Field label="Stvarno stanje (KM)"><input inputMode="decimal" value={actual} onChange={e=>setActual(e.target.value)}/></Field>
    <Field label="Napomena"><input maxLength={500} value={note} onChange={e=>setNote(e.target.value)}/></Field>
    <Field label="Razlog izmjene"><input maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></Field>
   </div>
   <p className="muted">Očekivano: {preview===undefined?'—':money(preview)} · Nova razlika: {preview===undefined||numeric(actual)===null?'—':money(cents(numeric(actual))-preview)}</p>
   <div className="toolbar"><Btn disabled={busy||!valid} onClick={async()=>{if(await act('correct_count',{target_id:count.id,day,account,actual:numeric(actual),note,reason:reason.trim(),expected_version:revisionVersion(count)}))reset();}}>Sačuvaj izmjene</Btn><Btn secondary disabled={busy} onClick={reset}>Odustani</Btn></div>
  </td></tr>}
 </>;
}
function Cash({opening,lines,fin,from,to,act,busy}:{opening:Row|null;lines:CashLine[];fin:Row;from:string;to:string;act:Act;busy:boolean}){
 const [kind,setKind]=useState('transfer'),[day,setDay]=useState(today()),[src,setSrc]=useState(''),[dst,setDst]=useState(''),[amount,setAmount]=useState(''),[note,setNote]=useState('');
 const [countDay,setCountDay]=useState(today()),[countAcc,setCountAcc]=useState('bar'),[actual,setActual]=useState(''),[countNote,setCountNote]=useState('');
 if(!opening)return <Opening act={act} busy={busy}/>;
 const f=cashflow(lines,opening,from,to),currentUnresolved=cashflow(lines,opening,opening.start_day,today()).unresolvedBefore,now=balancesAt(lines,opening,today()),expected=balancesAt(lines,opening,countDay)?.[countAcc as Account];
 const needsSrc=['transfer','owner_out','cash_short'].includes(kind),needsDst=['transfer','owner_in','cash_over'].includes(kind);
 const valid=normalDay(day)&&day>=opening.start_day&&positive(amount)&&(!needsSrc||!!src)&&(!needsDst||!!dst)&&(kind!=='transfer'||src!==dst&&!(src!=='bank'&&dst==='bank'))&&(kind==='transfer'||note.trim().length>=3);
 return <>
  <OpeningEditor key={revisionVersion(opening)} opening={opening} act={act} busy={busy}/>
  <Panel title="Stanje novca" subtitle={'Početak evidencije: '+dateName(opening.start_day)+' · ovo su obračunska stanja, poredi ih sa stvarnim novcem i bankovnim izvodom.'}>
   <div className="metrics">{accounts.map(a=><Metric key={a} label={accountName(a)+' · sada'} value={<span className={(now?.[a]??0)<0?'danger':''}>{now?money(now[a]):'—'}</span>}/>)}</div>
   {currentUnresolved>0&&<div className="alert">Neraspoređene isplate ili kartični promet od početnog stanja: {money(currentUnresolved)}. Stanja po računima su privremena dok se stavke ne usklade u Plate i troškovi ili ispravkom smjene.</div>}
   {to<opening.start_day?<p className="muted">Odabrani mjesec je prije početka finansijske evidencije. P&L se može pregledati nezavisno.</p>:<Grid headers={['Račun','Početno u periodu','Prilivi','Odlivi','Završno stanje']}>{accounts.map(a=><tr key={a}><td>{accountName(a)}</td><td>{money(f.begin?.[a]??0)}</td><td>{money(f.inflows[a])}</td><td>{money(f.outflows[a])}</td><td className={(f.end?.[a]??0)<0?'danger':''}>{money(f.end?.[a]??0)}</td></tr>)}</Grid>}
   <div className="metrics"><Metric label="Vanjski prilivi u račune" value={money(f.externalIn)}/><Metric label="Vanjski odlivi iz računa" value={money(f.externalOut)}/><Metric label="Vlastitim sredstvima plaćeno" value={money(f.ownerPaid)}/><Metric label="Položen pazar (prenos)" value={money(f.deposits.bar+f.deposits.storage)}/></div>
   <p className="muted">Polaganje pazara i ostali prenosi između računa ne povećavaju ukupan prihod niti vanjske prilive. Vlastita sredstva izvan poslovnih računa ne umanjuju stanje tih računa.</p>
   <Grid headers={['Vrsta toka','Neto kretanje poslovnog novca']}>{Object.entries(f.netByKind).map(([k,v])=><tr key={k}><td>{typeNames[k]||k}</td><td>{money(v)}</td></tr>)}</Grid>
  </Panel>
  <Panel title="Ostala kretanja novca">
   <div className="formgrid"><Field label="Vrsta"><select value={kind} onChange={e=>setKind(e.target.value)}><option value="transfer">Prenos (npr. podizanje iz banke)</option><option value="owner_in">Uplata vlasnika</option><option value="owner_out">Povlačenje vlasnika</option><option value="cash_over">Utvrđeni višak / korekcija</option><option value="cash_short">Utvrđeni manjak / korekcija</option></select></Field><Field label="Datum"><input type="date" max={today()} min={opening.start_day} value={day} onChange={e=>setDay(e.target.value)}/></Field>{needsSrc&&<Field label="Izvor"><Source value={src} onChange={setSrc} owner={false}/></Field>}{needsDst&&<Field label="Odredište"><Source value={dst} onChange={setDst} owner={false}/></Field>}<Field label="Iznos (KM)"><input inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></Field><Field label="Napomena / razlog"><input value={note} onChange={e=>setNote(e.target.value)}/></Field></div>
   <div className="toolbar"><Btn disabled={busy||!valid} onClick={async()=>{if(await act('entry',{kind,day,source:src,destination:dst,amount:numeric(amount),note})){setAmount('');setNote('');}}}>Evidentiraj kretanje</Btn></div>
   <p className="muted">Za uplatu pazara na banku koristi Polaganje pazara. Ne knjiži isto plaćanje ponovo kao drugo kretanje.</p>
  </Panel>
  <Panel title="Kontrola stvarnog stanja novca" subtitle="Uporedi očekivano stanje sa stvarnim stanjem na kraju izabranog dana. Brojanje samo evidentira razliku, ne mijenja novčani tok.">
   <div className="formgrid"><Field label="Datum stanja (kraj dana)"><input type="date" max={today()} min={opening.start_day} value={countDay} onChange={e=>setCountDay(e.target.value)}/></Field><Field label="Račun"><select value={countAcc} onChange={e=>setCountAcc(e.target.value)}>{accounts.map(a=><option key={a} value={a}>{accountName(a)}</option>)}</select></Field><Field label="Stvarno stanje (KM)"><input inputMode="decimal" value={actual} onChange={e=>setActual(e.target.value)}/></Field><Field label="Napomena"><input value={countNote} onChange={e=>setCountNote(e.target.value)}/></Field></div><div className="toolbar"><span>Očekivano: {expected===undefined?'—':money(expected)} · Razlika: {expected===undefined||numeric(actual)===null?'—':money(cents(numeric(actual))-expected)}</span><Btn disabled={busy||expected===undefined||!normalDay(countDay)||numeric(actual)===null||(countAcc!=='bank'&&Number(numeric(actual))<0)} onClick={async()=>{if(await act('count',{day:countDay,account:countAcc,actual:numeric(actual),note:countNote})){setActual('');setCountNote('');}}}>Sačuvaj kontrolu</Btn></div>
   <Grid headers={['Datum','Račun','Očekivano','Stvarno','Razlika','Status / napomena','Akcije']}>{array(fin.counts).filter(c=>c.day>=from&&c.day<=to).map(c=><CashCountRow key={c.id+'-'+revisionVersion(c)} count={c} opening={opening} lines={lines} act={act} busy={busy}/>)}</Grid>
   {!array(fin.counts).some(c=>c.day>=from&&c.day<=to)&&<p className="empty">Nema kontrola u odabranom mjesecu.</p>}
   <p className="muted">Stornirane kontrole ostaju vidljive radi istorije; ne učestvuju u prikazu razlike.</p>
  </Panel>
  <Panel title="Istorija novčanog toka"><div className="toolbar"><Btn secondary onClick={()=>exportCsv('MONT-cashflow-'+from.slice(0,7),['Datum','Vrsta','Izvor','Odredište','KM','Opis'],[...f.selected].reverse().map(l=>[l.day,typeNames[l.kind]||l.kind,accountName(l.from),accountName(l.to),l.amount/100,l.label]))}>Excel CSV</Btn><Btn secondary onClick={()=>window.print()}>Štampaj / PDF</Btn></div><Grid headers={['Datum','Vrsta','Od','Na','Iznos','Opis']}>{[...f.selected].reverse().map(l=><tr key={l.id}><td>{dateName(l.day)}</td><td>{typeNames[l.kind]||l.kind}</td><td>{accountName(l.from)}</td><td>{accountName(l.to)}</td><td>{money(l.amount)}</td><td>{l.label}</td></tr>)}</Grid>
   <h3>Ručna kretanja – korekcija</h3><Grid headers={['Datum','Vrsta','Iznos','Status','']}>{array(fin.entries).filter(e=>e.day>=from&&e.day<=to).map(e=><tr key={e.id}><td>{dateName(e.day)}</td><td>{typeNames[e.kind]||e.kind}</td><td>{money(cents(e.amount))}</td><td>{e.voided_at?'Stornirano: '+e.void_reason:'Aktivno'}</td><td>{!e.voided_at&&<Btn secondary disabled={busy} onClick={()=>{const n=prompt('Razlog storniranja (najmanje 3 znaka):');if(n&&n.trim().length>=3)void act('void_entry',{target_id:e.id,note:n});}}>Storniraj</Btn>}</td></tr>)}</Grid>
  </Panel>
 </>;
}

function Deposits({opening,lines,fin,from,to,act,busy}:{opening:Row|null;lines:CashLine[];fin:Row;from:string;to:string;act:Act;busy:boolean}){
 const [day,setDay]=useState(today()),[source,setSource]=useState('bar'),[periodFrom,setFrom]=useState(today()),[periodTo,setTo]=useState(today()),[amount,setAmount]=useState(''),[ref,setRef]=useState(''),[note,setNote]=useState('');
 const [checkFrom,setCheckFrom]=useState(from),[checkTo,setCheckTo]=useState(to);
 useEffect(()=>{setCheckFrom(from);setCheckTo(to);},[from,to]);
 if(!opening)return <Opening act={act} busy={busy}/>;
 const balance=balancesAt(lines,opening,today()),f=cashflow(lines,opening,from,to),currentUnresolved=cashflow(lines,opening,opening.start_day,today()).unresolvedBefore;
 const available=balancesAt(lines,opening,day)?.[source as Account];
 const valid=normalDay(day)&&day>=opening.start_day&&normalDay(periodFrom)&&normalDay(periodTo)&&periodFrom<=periodTo&&periodTo<=day&&positive(amount);
 const entries=array(fin.entries).filter(e=>e.kind==='deposit'&&e.day>=from&&e.day<=to);
 return <>
  <Panel title="Pazar i stanje gotovine" subtitle="Isti novac se samo prenosi na banku. Prikazano preostalo stanje uključuje prethodno stanje, promet, klasifikovane isplate i druga kretanja.">
   <div className="metrics">{(['bar','storage'] as const).flatMap(a=>[<Metric key={a+'b'} label={accountName(a)+' · obračunski saldo gotovine'} value={balance?money(balance[a]):'—'}/>,<Metric key={a+'d'} label={accountName(a)+' · položeno u mjesecu'} value={money(f.deposits[a])}/>])}</div>
   {currentUnresolved>0&&<div className="alert">Postoje neraspoređene isplate/kartične stavke: {money(currentUnresolved)}. Saldo nije konačno usklađen.</div>}
  </Panel>
  <Panel title="Novo polaganje pazara">
   <div className="formgrid"><Field label="Izvor pazara"><select value={source} onChange={e=>setSource(e.target.value)}><option value="bar">Šank</option><option value="storage">Magacin</option></select></Field><Field label="Datum polaganja"><input type="date" min={opening.start_day} max={today()} value={day} onChange={e=>setDay(e.target.value)}/></Field><Field label="Pazar od"><input type="date" max={day} value={periodFrom} onChange={e=>setFrom(e.target.value)}/></Field><Field label="Pazar do"><input type="date" max={day} value={periodTo} onChange={e=>setTo(e.target.value)}/></Field><Field label="Položeno (KM)"><input inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></Field><Field label="Broj uplatnice"><input value={ref} onChange={e=>setRef(e.target.value)}/></Field><Field label="Napomena"><input value={note} onChange={e=>setNote(e.target.value)}/></Field></div>
   {available!==undefined&&positive(amount)&&cents(numeric(amount))>available&&<p className="danger">Iznos je veći od trenutno obračunskog salda za datum polaganja. Provjeri prije potvrde.</p>}
   <div className="toolbar"><Btn disabled={busy||!valid} onClick={async()=>{if(available!==undefined&&cents(numeric(amount))>available&&!confirm('Pazar prelazi obračunsko stanje. Evidentirati stvarnu uplatu uz upozorenje?'))return;if(await act('entry',{kind:'deposit',source,day,period_from:periodFrom,period_to:periodTo,amount:numeric(amount),reference:ref,note})){setAmount('');setRef('');setNote('');}}}>Evidentiraj polaganje</Btn></div>
  </Panel>
  <Panel title="Provjera pazara za period" subtitle="Poređenje prometa, isplata sa tog lagera i uplata označenih za izabrani period. Uplata za više dana broji se jednom; djelimična preklapanja se posebno prikazuju. Za fizičko usklađivanje koristi stvarno stanje gotovine.">
   <div className="toolbar"><Field label="Od"><input type="date" value={checkFrom} onChange={e=>setCheckFrom(e.target.value)}/></Field><Field label="Do"><input type="date" value={checkTo} onChange={e=>setCheckTo(e.target.value)}/></Field></div>
   {checkFrom&&checkTo&&checkFrom<=checkTo&&<Grid headers={['Lager','Promet','Evidentirane isplate','Položeno za period','Razlika','Preklapanje uplata']}>{(['bar','storage'] as const).map(a=>{const r=depositPeriod(lines,checkFrom,checkTo,a);return <tr key={a}><td>{accountName(a)}</td><td>{money(r.sales)}</td><td>{money(r.paidOut)}</td><td>{money(r.allocated)}</td><td className={r.difference===0&&!r.overlapCount?'positive':'danger'}>{money(r.difference)}</td><td>{r.overlapCount?money(r.overlap)+' · '+r.overlapCount+' uplata':'—'}</td></tr>;})}</Grid>}
   <p className="muted">Razlika je orijentaciona ako je potrošen pazar ranijih dana, postoji početna gotovina, drugi prenosi ili uplata prelazi granice perioda. Nije automatski utvrđeni manjak.</p>
  </Panel>
  <Panel title="Istorija polaganja" subtitle="Mjesec filtrira prema datumu stvarne uplate, a period pazara ostaje odvojen."><Btn secondary onClick={()=>exportCsv('MONT-polaganja-'+from.slice(0,7),['Datum uplate','Lager','Pazar od','Pazar do','KM','Uplatnica','Napomena','Status'],entries.map(e=>[e.day,accountName(e.source),e.period_from,e.period_to,Number(e.amount),e.reference||'',e.note||'',e.voided_at?'Stornirano':'Aktivno']))}>Excel CSV</Btn>
   <Grid headers={['Datum uplate','Lager','Period pazara','Iznos','Uplatnica','Status','']}>{entries.map(e=><tr key={e.id}><td>{dateName(e.day)}</td><td>{accountName(e.source)}</td><td>{dateName(e.period_from)} – {dateName(e.period_to)}</td><td>{money(cents(e.amount))}</td><td>{e.reference||'—'}{e.note?' · '+e.note:''}</td><td>{e.voided_at?'Stornirano: '+e.void_reason:'Položeno'}</td><td>{!e.voided_at&&<Btn secondary disabled={busy} onClick={()=>{const n=prompt('Razlog storniranja:');if(n&&n.trim().length>=3)void act('void_entry',{target_id:e.id,note:n});}}>Storniraj</Btn>}</td></tr>)}</Grid>{!entries.length&&<p className="empty">Nema polaganja u odabranom mjesecu.</p>}
  </Panel>
 </>;
}

function PayoutSource({p,act,busy}:{p:Row;act:Act;busy:boolean}){
 const [src,setSrc]=useState(p.cash_source||'');
 useEffect(()=>{setSrc(p.cash_source||'');},[p.cash_source]);
 return <div className="toolbar"><Source value={src} onChange={setSrc}/><Btn secondary disabled={busy||!src||src===p.cash_source} onClick={()=>{const reason=p.cash_source?prompt('Razlog izmjene izvora isplate:'):'Potvrda izvora isplate';if(reason&&reason.trim().length>=3&&reason.trim().length<=500)void act('payroll_source',{id:p.id,source:src,expected_version:revisionVersion(p),reason:reason.trim()});}}>Sačuvaj izvor</Btn></div>;
}
function ExpenseSource({e,act,busy}:{e:Row;act:Act;busy:boolean}){
 const [src,setSrc]=useState(e.cash_source||''),[status,setStatus]=useState(e.payment_status==='unpaid'?'unpaid':'paid'),[day,setDay]=useState(e.paid_day||e.day);
 useEffect(()=>{setSrc(e.cash_source||'');setStatus(e.payment_status==='unpaid'?'unpaid':'paid');setDay(e.paid_day||e.day);},[e.cash_source,e.payment_status,e.paid_day,e.day]);
 return <div className="toolbar">{!e.shift_id&&<select aria-label="Status plaćanja" value={status} onChange={x=>setStatus(x.target.value)}><option value="paid">Plaćeno</option><option value="unpaid">Neplaćeno</option></select>}
  {status==='paid'&&<><Source value={src} onChange={setSrc}/><input aria-label="Datum isplate" type="date" max={today()} disabled={!!e.shift_id} value={day} onChange={x=>setDay(x.target.value)}/></>}
  <Btn secondary disabled={busy||(status==='paid'&&(!src||!normalDay(day)))} onClick={()=>void act('expense_source',{target_id:e.id,status,source:src,paid_day:day})}>Sačuvaj</Btn></div>;
}
function Payments({data,month,act,busy}:{data:Row;month:string;act:Act;busy:boolean}){
 const [day,setDay]=useState(today()),[category,setCategory]=useState('Režije'),[amount,setAmount]=useState(''),[loc,setLoc]=useState('shared'),[status,setStatus]=useState('paid'),[source,setSource]=useState(''),[paidDay,setPaidDay]=useState(today()),[note,setNote]=useState('');
 const pay=activePayments(data),expenses=array(data.expenses),name=(id:string)=>array(data.workers).find(w=>w.id===id)?.full_name||'Radnica';
 const pendingPay=pay.filter(p=>!p.cash_source),pendingExp=expenses.filter(e=>!e.payment_status||e.payment_status==='unclassified');
 const visiblePay=pay.filter(p=>String(p.day).startsWith(month)||!p.cash_source);
 const visibleExp=expenses.filter(e=>String(e.day).startsWith(month)||String(e.paid_day||'').startsWith(month)||!e.payment_status||e.payment_status==='unclassified'||e.payment_status==='unpaid');
 const valid=normalDay(day)&&positive(amount)&&category.trim().length>=2&&(status==='unpaid'||normalDay(paidDay)&&!!source);
 return <>
  <Panel title="Usklađivanje izvora isplata" subtitle="Isplate evidentirane u smjenama već postoje u evidenciji plata. Samo im dodijeli izvor novca – nemoj ih unositi ponovo.">
   <div className="metrics"><Metric label="Isplate radnica bez izvora" value={money(pendingPay.reduce((s,p)=>s+cents(p.amount),0))}/><Metric label="Troškovi bez potvrđenog izvora" value={money(pendingExp.reduce((s,e)=>s+cents(e.amount),0))}/></div>
   <p className="muted">Neraspoređene stavke iz svih mjeseci ostaju vidljive. Kod odobrene korekcije smjene postojeće isplate mogu biti ponovo kreirane, tada je potrebno potvrditi izvor.</p>
   <Grid headers={['Datum isplate','Za mjesec','Radnica','Iznos','Trenutni izvor','Dodijeli izvor']}>{visiblePay.map(p=><tr key={p.id}><td>{dateName(p.day)}</td><td>{Array.isArray(p.shift_allocations)?'Po smjenama / avans':p.period}</td><td>{name(p.worker)}</td><td>{money(cents(p.amount))}</td><td className={!p.cash_source?'danger':''}>{accountName(p.cash_source||'unknown')}</td><td><PayoutSource p={p} act={act} busy={busy}/></td></tr>)}</Grid>
   {!visiblePay.length&&<p className="empty">Nema isplata.</p>}
   <p className="muted">Novu isplatu upiši u Radnice i plate, gdje biraš izvor i stvarni datum isplate.</p>
  </Panel>
  <Panel title="Novi operativni trošak" subtitle="Datum troška ulazi u P&L, datum stvarnog plaćanja i izvor ulaze u cash flow. Nabavku pića/kafe vodi kroz Nabavku/Kafa, a isplatu dobavljaču kroz Dobavljači.">
   <div className="formgrid"><Field label="Datum troška"><input type="date" max={today()} value={day} onChange={e=>setDay(e.target.value)}/></Field><Field label="Kategorija"><input list="mont-cost-categories" value={category} onChange={e=>setCategory(e.target.value)}/><datalist id="mont-cost-categories">{['Režije','Kirija','Struja','Voda','Internet','Doprinosi','Održavanje','Bankarske naknade','Ostalo'].map(v=><option value={v} key={v}/>)}</datalist></Field><Field label="Pripada trošku"><select value={loc} onChange={e=>setLoc(e.target.value)}><option value="shared">Zajedničko</option><option value="bar">Šank</option><option value="storage">Magacin</option></select></Field><Field label="Iznos (KM)"><input inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></Field><Field label="Status"><select value={status} onChange={e=>setStatus(e.target.value)}><option value="paid">Plaćeno</option><option value="unpaid">Još nije plaćeno</option></select></Field>{status==='paid'&&<><Field label="Odakle je plaćeno"><Source value={source} onChange={setSource}/></Field><Field label="Datum plaćanja"><input type="date" max={today()} value={paidDay} onChange={e=>setPaidDay(e.target.value)}/></Field></>}<Field label="Napomena"><input value={note} onChange={e=>setNote(e.target.value)}/></Field></div>
   <div className="toolbar"><Btn disabled={busy||!valid} onClick={async()=>{if(await act('expense',{day,category,amount:numeric(amount),location:loc,status,source,paid_day:paidDay,note})){setAmount('');setNote('');}}}>Evidentiraj trošak</Btn></div>
  </Panel>
  <Panel title="Troškovi i plaćanja" subtitle="Troškovi odabranog mjeseca, neplaćeni troškovi i troškovi bez potvrđenog izvora.">
   <Grid headers={['Datum troška','Kategorija','Pripada','Iznos','Plaćanje','Uskladi']}>{visibleExp.map(e=><tr key={e.id}><td>{dateName(e.day)}</td><td>{e.category}</td><td>{accountName(e.location||'shared')}</td><td>{money(cents(e.amount))}</td><td className={e.payment_status!=='paid'?'danger':''}>{e.payment_status==='paid'?accountName(e.cash_source)+' · '+dateName(e.paid_day):e.payment_status==='unpaid'?'Neplaćeno':'Potrebna potvrda'}</td><td><ExpenseSource e={e} act={act} busy={busy}/></td></tr>)}</Grid>
  </Panel>
 </>;
}
function Vendors({data,fin,from,to,act,busy}:{data:Row;fin:Row;from:string;to:string;act:Act;busy:boolean}){
 const all=invoices(data,fin),[selection,setSelection]=useState(''),[day,setDay]=useState(today()),[source,setSource]=useState(''),[amount,setAmount]=useState(''),[note,setNote]=useState('');
 const selected=all.find(x=>x.kind+':'+x.id===selection),open=all.filter(x=>x.due>0);
 const pays=array(fin.vendor_payments).filter(p=>p.day>=from&&p.day<=to);
 const visible=all.filter(x=>x.due>0||x.day>=from&&x.day<=to);
 const sums=all.reduce((s,x)=>({amount:s.amount+x.amount,paid:s.paid+x.paid,due:s.due+x.due}),{amount:0,paid:0,due:0});
 return <>
  <Panel title="Računi dobavljača" subtitle="Prijemi pića i nabavke nemiješane kafe povlače se automatski. Račun bez evidentirane isplate nije nužno stvarno dugovanje, posebno za ranije plaćene nabavke. Unesi stvaran datum ranijeg plaćanja; prije početnog stanja neće umanjivati početni novac.">
   <div className="metrics"><Metric label="Evidentirane nabavke (sve)" value={money(sums.amount)}/><Metric label="Evidentirano plaćeno" value={money(sums.paid)}/><Metric label="Bez evidentirane isplate" value={money(sums.due)}/></div>
   <Grid headers={['Datum nabavke','Dobavljač','Račun / artikal','Iznos','Plaćeno','Preostalo','']}>{visible.map(r=><tr key={r.kind+r.id}><td>{dateName(r.day)}</td><td>{r.supplier}</td><td>{r.description}</td><td>{money(r.amount)}</td><td>{money(r.paid)}</td><td className={r.due>0?'danger':'positive'}>{money(r.due)}</td><td>{r.due>0&&<Btn secondary onClick={()=>{setSelection(r.kind+':'+r.id);setAmount(String(r.due/100));}}>Odaberi</Btn>}</td></tr>)}</Grid>
  </Panel>
  <Panel title="Evidentiraj plaćanje dobavljača" subtitle="Dozvoljena je djelimična isplata ili više isplata za jedan račun. U P&L ulazi trošak prodate robe, a ne cjelokupna nabavka.">
   <div className="formgrid"><Field label="Račun"><select value={selection} onChange={e=>{setSelection(e.target.value);const r=all.find(x=>x.kind+':'+x.id===e.target.value);setAmount(r?String(r.due/100):'');}}><option value="">Odaberi račun</option>{open.map(r=><option key={r.kind+r.id} value={r.kind+':'+r.id}>{r.supplier} · {r.description} · {dateName(r.day)} · {money(r.due)}</option>)}</select></Field><Field label="Datum stvarne isplate"><input type="date" max={today()} value={day} onChange={e=>setDay(e.target.value)}/></Field><Field label="Izvor novca"><Source value={source} onChange={setSource}/></Field><Field label="Iznos (KM)"><input inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></Field><Field label="Napomena"><input value={note} onChange={e=>setNote(e.target.value)}/></Field></div>
   <div className="toolbar"><Btn disabled={busy||!selected||!positive(amount)||cents(numeric(amount))>selected.due||!source||!normalDay(day)} onClick={async()=>{if(selected&&await act('vendor_payment',{invoice_kind:selected.kind,target_id:selected.id,day,source,amount:numeric(amount),note})){setSelection('');setAmount('');setNote('');}}}>Sačuvaj plaćanje</Btn></div>
  </Panel>
  <Panel title="Istorija plaćanja dobavljača"><Grid headers={['Datum','Račun','Izvor','Iznos','Status','']}>{pays.map(p=>{const r=all.find(x=>x.kind==='coffee'?x.id===p.coffee_lot_id:x.id===p.receipt_id);return <tr key={p.id}><td>{dateName(p.day)}</td><td>{r?.supplier||'—'} · {r?.description||'—'}</td><td>{accountName(p.source)}</td><td>{money(cents(p.amount))}</td><td>{p.voided_at?'Stornirano: '+p.void_reason:'Plaćeno'}</td><td>{!p.voided_at&&<Btn secondary disabled={busy} onClick={()=>{const n=prompt('Razlog storniranja:');if(n&&n.trim().length>=3)void act('void_vendor',{target_id:p.id,note:n});}}>Storniraj</Btn>}</td></tr>;})}</Grid></Panel>
 </>;
}
