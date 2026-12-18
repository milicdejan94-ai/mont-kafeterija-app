"use client";
import React,{useState} from 'react';
import {array,payroll,revisionVersion,type Row} from '@/lib/finance';
import {scaled} from '@/lib/coffee';

export const payToday=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Sarajevo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export const payMoney=(n:number)=>(n/100).toLocaleString('bs-BA',{minimumFractionDigits:2,maximumFractionDigits:2})+' KM';
export const payDate=(d:string)=>d?String(d).slice(0,10).split('-').reverse().join('.')+'.':'—';
export const payShift=(s:string)=>s==='first'?'I smjena':'II smjena';
export const payCents=(s:string)=>{const n=scaled(s,2);return n!==null&&n<=10_000_000_000?n:null;};
export type PayAct=(action:string,data:Row)=>Promise<boolean>;
export function PayField({label,children}:{label:string;children:React.ReactNode}){return <label className="field"><span>{label}</span>{children}</label>;}
export function PayBtn({children,onClick,disabled=false,secondary=false}:{children:React.ReactNode;onClick:()=>void;disabled?:boolean;secondary?:boolean}){return <button type="button" className={'btn '+(secondary?'secondary':'')} disabled={disabled} onClick={onClick}>{children}</button>;}
export function PayPanel({title,subtitle,children}:{title:string;subtitle?:string;children:React.ReactNode}){return <section className="panel"><h2>{title}</h2>{subtitle&&<p className="muted">{subtitle}</p>}{children}</section>;}
export function PayGrid({headers,children}:{headers:string[];children:React.ReactNode}){return <div className="tablewrap"><table><thead><tr>{headers.map((h,i)=><th key={i}>{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;}
export function PayMetric({label,value}:{label:string;value:React.ReactNode}){return <div className="metric"><small>{label}</small><strong>{value}</strong></div>;}

export function PayrollOverview({data,fin,month,act,busy}:{data:Row;fin:Row;month:string;act:PayAct;busy:boolean}){
 const rows=payroll(data,fin,month),[worker,setWorker]=useState(''),[amount,setAmount]=useState(''),[why,setWhy]=useState('');
 const selected=rows.find(w=>w.id===worker);
 const override=array(fin.payroll_overrides).find(o=>o.worker===worker&&String(o.month).startsWith(month));
 const select=(id:string)=>{setWorker(id);const r=rows.find(w=>w.id===id);setAmount(r?String(r.earned/100):'');setWhy('');};
 return <PayPanel title="Obračun plata i avansa" subtitle="Isti obračun u Radnice i plate i u P&L-u. Dnevnice nastaju po odrađenim smjenama, a mjesečna plata po ugovorenom iznosu. Evidencija prije početka rada u aplikaciji nije automatski rekonstruisana.">
  <PayGrid headers={['Radnica','Smjene','Obračunato','Pokriveno za mjesec','Za isplatu*','Avans za mjesec','Rezervisano za smjene**','Neraspoređeni avans**']}>
   {rows.map(w=><tr key={w.id}><td><strong>{w.name}</strong>{w.override&&<small className="block muted">Korigovan obračun</small>}{w.missing&&<small className="block danger">Nedostaje stopa</small>}</td><td>{w.shifts}</td><td>{payMoney(w.earned)}</td><td>{payMoney(w.paid)}</td><td className={w.due>0?'danger':''}>{payMoney(Math.max(0,w.due))}</td><td>{payMoney(w.periodAdvance)}</td><td>{payMoney(w.reserved)}</td><td className={w.unallocated>0?'positive':''}>{payMoney(w.unallocated)}{w.invalid>0&&<small className="block danger">Promjena smjene ili stope: provjeri raspodjelu.</small>}</td></tr>)}
  </PayGrid>
  <p className="muted">* Prije raspoređivanja slobodnog avansa. Ako postoji neraspoređeni avans, rasporedi ga na smjene prije nove isplate. ** Rezervacije i slobodni avans prikazani su ukupno, kroz sve mjesece; ne sabiraju se ponovo sa mjesečnim iznosom. Stare mjesečne isplate ostaju u svom mjesecu dok ih ne rasporediš na smjene.</p>
  <details><summary>Ispravi obračun za ovaj mjesec</summary>
   <div className="toolbar">
    <PayField label="Radnica"><select value={worker} onChange={e=>select(e.target.value)}><option value="">Odaberi</option>{rows.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></PayField>
    <PayField label="Ukupan obračun (KM)"><input inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></PayField>
    <PayField label="Razlog"><input maxLength={500} value={why} onChange={e=>setWhy(e.target.value)}/></PayField>
    <PayBtn secondary disabled={busy||!selected||payCents(amount)===null||why.trim().length<3||month>payToday().slice(0,7)} onClick={async()=>{if(await act('payroll_override',{worker,month,amount:payCents(amount)!/100,note:why.trim()})){setWorker('');setAmount('');setWhy('');}}}>Sačuvaj obračun</PayBtn>
    {override&&<PayBtn secondary disabled={busy||why.trim().length<3} onClick={async()=>{if(!confirm('Vratiti automatski obračun za izabrani mjesec?'))return;if(await act('payroll_reset_override',{id:worker,month,reason:why.trim(),expected_version:revisionVersion(override)})){setWorker('');setAmount('');setWhy('');}}}>Vrati automatski</PayBtn>}
   </div>
   <p className="muted">Korekcija mijenja samo obračun zarade, ne novčanu isplatu niti ugovorenu stopu. Ovdje možeš ispraviti nepotpun početni mjesec.</p>
  </details>
 </PayPanel>;
}
