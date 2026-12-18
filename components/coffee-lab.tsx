"use client";
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {supabase} from '@/lib/supabaseClient';
import {recipePreview,scaled,averageCost,type CoffeeIngredient,type CoffeeLot} from '@/lib/coffee';

type Row=Record<string,any>;
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Sarajevo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const money=(x:unknown,places=2)=>Number(x||0).toLocaleString('bs-BA',{minimumFractionDigits:places,maximumFractionDigits:places})+' KM';
const num=(x:unknown)=>Number(x||0).toLocaleString('bs-BA',{maximumFractionDigits:3});
const locName=(x:string)=>x==='bar'?'Šank':'Magacin';
const asRows=(x:unknown):Row[]=>Array.isArray(x)?x:[];
function Field({label,children}:{label:string;children:React.ReactNode}){return <label className="field"><span>{label}</span>{children}</label>;}
function Btn({children,onClick,disabled=false,secondary=false}:{children:React.ReactNode;onClick:()=>void;disabled?:boolean;secondary?:boolean}){return <button type="button" className={'btn '+(secondary?'secondary':'')} onClick={onClick} disabled={disabled}>{children}</button>;}
function Panel({title,children}:{title:string;children:React.ReactNode}){return <section className="panel"><h2>{title}</h2>{children}</section>;}
function Grid({headers,children}:{headers:string[];children:React.ReactNode}){return <div className="tablewrap"><table><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;}
const blankPurchase=()=>({day:today(),name:'',supplier:'',document:'',paid_kg:'',free_kg:'0',total_cost:'',note:''});

export default function CoffeeLab({products,stock,onChanged}:{products:Row[];stock:Row[];onChanged:()=>Promise<void>}){
 const [data,setData]=useState<Row|null>(null),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const [purchase,setPurchase]=useState(blankPurchase),[items,setItems]=useState<CoffeeIngredient[]>([{lot_id:'',kg:''}]);
 const [productId,setProductId]=useState(''),[bar,setBar]=useState(''),[storage,setStorage]=useState('0'),[note,setNote]=useState('');
 const purchaseId=useRef<string|null>(null),blendId=useRef<string|null>(null),inFlight=useRef(false);
 const [loaded,setLoaded]=useState(false);
 const reload=useCallback(async()=>{const {data:r,error:e}=await supabase.rpc('mont_coffee_read');if(e){setError(e.message);setLoaded(false);return false;}setData(r);setLoaded(true);return true;},[]);
 useEffect(()=>{void reload();},[reload]);
 const eligible=products.filter(p=>p.active&&String(p.unit).trim().toLowerCase()==='kg'&&Number(p.coffee_per_kg)>0);
 const chosen=eligible.find(p=>p.id===productId)||(eligible.length===1?eligible[0]:undefined);
 const lots=asRows(data?.lots) as CoffeeLot[], available=lots.filter(l=>Number(l.remaining_kg)>0),batches=asRows(data?.batches),costs=asRows(data?.costs);
 const paid=scaled(purchase.paid_kg,3),free=scaled(purchase.free_kg,3),bill=scaled(purchase.total_cost,2);
 const purchKg=paid===null||free===null?0:(paid+free)/1000;
 const canPurchase=purchKg>0&&bill!==null&&!(paid===0&&bill>0)&&purchase.name.trim().length>0&&purchase.supplier.trim().length>0&&purchase.day.length>0&&purchase.day<=today();
 const preview=recipePreview(lots,items,bar,storage);
 const allocations=[{loc:'bar',input:bar},{loc:'storage',input:storage}].map(({loc,input})=>{
  const current=Number(stock.find(s=>s.location===loc&&s.product_id===chosen?.id)?.quantity||0);
  const stored=costs.find(c=>c.location===loc&&c.product_id===chosen?.id);
  const beforeCost=Number(stored?.unit_cost??chosen?.purchase_price??0);
  const qty=(scaled(input,3)??0)/1000;
  return {loc,current,beforeCost,qty,estimated:qty>0&&current>=0?averageCost(current,beforeCost,qty,preview.unitCost):beforeCost,usesCatalog:!stored};
 });
 const blocked=allocations.some(a=>a.qty>0&&(a.current<0||(a.current>0&&a.beforeCost<=0)));
 const patchPurchase=(key:keyof typeof purchase,value:string)=>setPurchase(p=>({...p,[key]:value}));
 const patchItem=(i:number,key:keyof CoffeeIngredient,value:string)=>setItems(old=>old.map((r,j)=>j===i?{...r,[key]:value}:r));
 const submit=async(action:'purchase'|'blend',payload:Row)=>{
  if(inFlight.current||!loaded)return;
  inFlight.current=true;setBusy(true);setError('');setMessage('');
  const idRef=action==='purchase'?purchaseId:blendId;
  try{
   idRef.current=idRef.current||crypto.randomUUID();
   const {error:e}=await supabase.rpc('mont_coffee_action',{action,data:{...payload,id:idRef.current}});
   if(e)throw e;
   idRef.current=null;
   if(action==='purchase')setPurchase(blankPurchase());
   else {setItems([{lot_id:'',kg:''}]);setBar('');setStorage('0');setNote('');}
   setMessage(action==='purchase'?'Nabavka je evidentirana u nemiješanoj kafi.':'Mješavina je proknjižena na odabrane lagere.');
   await reload();await onChanged();
  }catch(e:any){setError(e?.message||'Greška prilikom snimanja. Osvježite i provjerite istoriju prije ponovnog unosa.');}
  finally{inFlight.current=false;setBusy(false);}
 };
 if(!loaded)return <Panel title="Kafa">{error?<p className="danger">{error}</p>:<p className="muted">Učitavanje evidencije...</p>}<Btn secondary onClick={()=>{setError('');void reload();}}>Osvježi</Btn></Panel>;
 return <>
  {error&&<div role="alert" className="alert error">{error}</div>}
  {message&&<div className="alert success">{message}</div>}
  <Panel title="Nemiješana kafa">
   <div className="metrics">
    <div className="metric"><small>Raspoloživo za miješanje</small><strong>{num(lots.reduce((s,l)=>s+Number(l.remaining_kg),0))} kg</strong></div>
    <div className="metric"><small>Nabavna vrijednost</small><strong>{money(lots.reduce((s,l)=>s+Number(l.remaining_kg)*Number(l.total_cost)/Number(l.total_kg),0))}</strong></div>
    <div className="metric"><small>Broj mješavina</small><strong>{batches.length}</strong></div>
   </div>
   <p className="muted">Ovdje knjiži samo nove nabavke koje još nisu uvedene u obični lager. Postojeće količine šanka i magacina ostaju netaknute.</p>
   <Grid headers={['Kafa','Dobavljač','Datum','Primljeno','Preostalo','Cijena / kg']}>
    {lots.map(l=><tr key={l.id}><td>{l.name}</td><td>{l.supplier}</td><td>{l.day}</td><td>{num(l.total_kg)} kg</td><td>{num(l.remaining_kg)} kg</td><td>{money(Number(l.total_cost)/Number(l.total_kg))}</td></tr>)}
   </Grid>
   {!lots.length&&<p className="empty">Još nema unesenih nabavki nemiješane kafe.</p>}
  </Panel>
  <Panel title="Nova nabavka kafe">
   <div className="formgrid">
    <Field label="Datum nabavke"><input type="date" max={today()} value={purchase.day} onChange={e=>patchPurchase('day',e.target.value)}/></Field>
    <Field label="Naziv kafe"><input placeholder="Barcaffè, Mingos..." maxLength={120} value={purchase.name} onChange={e=>patchPurchase('name',e.target.value)}/></Field>
    <Field label="Dobavljač"><input maxLength={160} value={purchase.supplier} onChange={e=>patchPurchase('supplier',e.target.value)}/></Field>
    <Field label="Broj računa (opciono)"><input value={purchase.document} onChange={e=>patchPurchase('document',e.target.value)}/></Field>
    <Field label="Plaćeno kg"><input inputMode="decimal" value={purchase.paid_kg} onChange={e=>patchPurchase('paid_kg',e.target.value)}/></Field>
    <Field label="Gratis kg"><input inputMode="decimal" value={purchase.free_kg} onChange={e=>patchPurchase('free_kg',e.target.value)}/></Field>
    <Field label="Ukupno plaćeno s PDV-om (KM)"><input inputMode="decimal" value={purchase.total_cost} onChange={e=>patchPurchase('total_cost',e.target.value)}/></Field>
    <Field label="Napomena"><input value={purchase.note} onChange={e=>patchPurchase('note',e.target.value)}/></Field>
   </div>
   <div className="toolbar"><span>{num(purchKg)} kg ukupno · {purchKg>0&&bill!==null?money(bill/100/purchKg)+'/kg':'—'}</span>
    <Btn disabled={!canPurchase||busy} onClick={()=>{if(paid!==null&&free!==null&&bill!==null)void submit('purchase',{...purchase,paid_kg:paid/1000,free_kg:free/1000,total_cost:bill/100});}}>Evidentiraj nabavku</Btn></div>
  </Panel>
  <Panel title="Nova mješavina">
   <p className="muted">Slobodno odaberi količine iz bilo kojeg raspoloživog lota. Knjiženje je na današnji datum; raspodjela dodaje novo proizvedenu kafu, ne prebacuje postojeći lager.</p>
   <Field label="Gotovi artikal kafe"><select value={chosen?.id||''} onChange={e=>setProductId(e.target.value)}><option value="">Odaberi kafu (kg)</option>{eligible.map(p=><option key={p.id} value={p.id}>{p.name} · {num(p.coffee_per_kg)} doza/kg</option>)}</select></Field>
   {!eligible.length&&<p className="danger">Nema aktivnog artikla kafe u kg s podešenim brojem doza po kilogramu. Provjeri Artikli i šifre.</p>}
   <div className="manual-fiscal-list">
    {items.map((r,i)=><div className="toolbar editbox" key={i}>
     <Field label="Nabavka / lot"><select value={r.lot_id} onChange={e=>patchItem(i,'lot_id',e.target.value)}><option value="">Odaberi nabavku</option>{available.filter(l=>l.id===r.lot_id||!items.some((z,j)=>j!==i&&z.lot_id===l.id)).map(l=><option key={l.id} value={l.id}>{l.name} · {l.day} · {num(l.remaining_kg)} kg · {l.supplier}</option>)}</select></Field>
     <Field label="Količina (kg)"><input inputMode="decimal" value={r.kg} onChange={e=>patchItem(i,'kg',e.target.value)}/></Field>
     <Btn secondary disabled={items.length===1||busy} onClick={()=>setItems(old=>old.filter((_,j)=>j!==i))}>Ukloni</Btn>
    </div>)}
   </div>
   <Btn secondary disabled={busy||items.length>=100||available.length<=items.length} onClick={()=>setItems(old=>[...old,{lot_id:'',kg:''}])}>+ Dodaj kafu / lot</Btn>
   <div className="metrics" style={{marginTop:14}}>
    <div className="metric"><small>Mješavina</small><strong>{num(preview.kg)} kg</strong></div>
    <div className="metric"><small>Ukupni nabavni trošak</small><strong>{money(preview.cost)}</strong></div>
    <div className="metric"><small>Cijena po kg</small><strong>{preview.kg?money(preview.unitCost):'—'}</strong></div>
    <div className="metric"><small>Cijena doze</small><strong>{preview.kg&&chosen?money(preview.unitCost/Number(chosen.coffee_per_kg),4):'—'}</strong></div>
   </div>
   <div className="formgrid"><Field label="Dodaj na šank (kg)"><input inputMode="decimal" value={bar} onChange={e=>setBar(e.target.value)}/></Field><Field label="Dodaj u magacin (kg)"><input inputMode="decimal" value={storage} onChange={e=>setStorage(e.target.value)}/></Field><Field label="Napomena"><input value={note} onChange={e=>setNote(e.target.value)}/></Field></div>
   {chosen&&preview.kg>0&&<Grid headers={['Lager','Trenutno','Dodatak','Prosjek poslije (KM/kg)']}>{allocations.map(a=><tr key={a.loc}><td>{locName(a.loc)}</td><td>{num(a.current)} kg</td><td>{num(a.qty)} kg</td><td>{money(a.estimated)}{a.qty>0&&a.current>0&&a.usesCatalog?' *':''}</td></tr>)}</Grid>}
   {allocations.some(a=>a.qty>0&&a.current>0&&a.usesCatalog)&&<p className="muted">* Prije prve mješavine postojeća kafa vrednuje se po trenutno upisanoj nabavnoj cijeni artikla. Ako nije tačna, prvo je provjeri u šifarniku.</p>}
   {blocked&&<p className="danger">Prvo provjeri početnu cijenu ili negativno stanje kafe.</p>}
   {!preview.ok&&<p className="muted">{preview.error}</p>}
   <div className="toolbar"><Btn disabled={busy||!chosen||!preview.ok||blocked} onClick={()=>{if(chosen&&confirm('Proknjižiti mješavinu? Sirovine će biti umanjene, a gotova kafa dodata na označene lagere.'))void submit('blend',{product_id:chosen.id,ingredients:items.map(r=>({lot_id:r.lot_id,kg:(scaled(r.kg,3)??0)/1000})),bar_kg:(scaled(bar,3)??0)/1000,storage_kg:(scaled(storage,3)??0)/1000,note});}}>Proknjiži mješavinu</Btn></div>
  </Panel>
  <Panel title="Istorija mješavina">
   <Grid headers={['Datum','Artikal','Mješavina','Trošak','KM/kg','Šank','Magacin','Receptura']}>
    {batches.map(b=><tr key={b.id}><td>{b.day}</td><td>{products.find(p=>p.id===b.product_id)?.name||'Kafa'}</td><td>{num(b.total_kg)} kg</td><td>{money(b.total_cost)}</td><td>{money(Number(b.total_cost)/Number(b.total_kg))}</td><td>{num(b.bar_kg)} kg</td><td>{num(b.storage_kg)} kg</td><td><details><summary>Prikaži</summary>{asRows(b.ingredients).map((r,i)=><div key={i}>{r.name} · {r.supplier} · {r.purchase_day} · {num(r.kg)} kg · {money(r.cost)}</div>)}{asRows(b.allocations).map((a,i)=><div key={i}>{locName(a.location)} · prosjek {money(a.avg_cost)}/kg</div>)}{b.note&&<div>{b.note}</div>}</details></td></tr>)}
   </Grid>
   {!batches.length&&<p className="empty">Još nema novih mješavina.</p>}
  </Panel>
 </>;
}
