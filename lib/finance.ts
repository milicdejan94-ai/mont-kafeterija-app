export type Row=Record<string,any>;
// Preserve the exact server timestamp (including sub-millisecond precision).
export const revisionVersion=(row:Row)=>String(row.updated_at||row.created_at||'');
export type Account='bar'|'storage'|'bank';
export type Endpoint=Account|'owner'|'unknown'|null;
export type CashLine={id:string;day:string;kind:string;label:string;amount:number;from:Endpoint;to:Endpoint;period_from?:string;period_to?:string};
export const accounts:Account[]=['bar','storage','bank'];
export const accountName=(x:Endpoint|string)=>(({bar:'Šank',storage:'Magacin',bank:'Banka',owner:'Vlastita sredstva',unknown:'Neraspoređeno',shared:'Zajedničko'} as Record<string,string>)[String(x)]||'—');
export const array=(x:unknown):Row[]=>Array.isArray(x)?x:[];
export const cents=(x:unknown)=>{const n=Number(x??0);return Number.isFinite(n)?Math.round(n*100):0;};
export const monthEnd=(month:string)=>{const [y,m]=month.split('-').map(Number);return month+'-'+String(new Date(Date.UTC(y,m,0)).getUTCDate()).padStart(2,'0');};
export const localDay=(value:unknown)=>{if(!value)return '';const s=String(value);if(/^\d{4}-\d{2}-\d{2}$/.test(s))return s;const d=new Date(s);return Number.isFinite(d.valueOf())?new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Sarajevo',year:'numeric',month:'2-digit',day:'2-digit'}).format(d):'';};
const source=(x:unknown):Endpoint=>['bar','storage','bank','owner'].includes(String(x))?x as Endpoint:'unknown';
const known=(x:Endpoint):x is Account=>x==='bar'||x==='storage'||x==='bank';

export const activePayments=(data:Row)=>array(data.payments).filter(p=>!p.voided_at);
export const rateAt=(fin:Row,worker:string,day:string)=>array(fin.rates).filter(r=>r.worker===worker&&r.effective_day<=day).sort((a,b)=>String(b.effective_day).localeCompare(String(a.effective_day)))[0];
export const shiftKey=(day:string,shift:string)=>day+'/'+shift;
export const countVersion=(row:Row)=>String(row.pnl_updated_at||row.applied_at||row.created_at||'');
export const inventoryNet=(row:Row)=>cents(array(row.rows).reduce((sum,r)=>sum+Number(r.difference||0)*Number(r.unit_cost||0),0));
export type PaySlot={key:string;day:string;shift:string;worker:string;worked:boolean;rate:number;allocated:number};
export type AllocationInfo={applied:number;reserved:number;free:number;invalid:number};
// Actual shift takes priority over the plan. If reassigned or a rate changes,
// credit stays with the original recipient, and surplus becomes unallocated.
export function paymentCoverage(data:Row,fin:Row,worker:string,excludeId?:string){
 const slots=new Map<string,PaySlot>();
 const rows=new Map<string,Row>();
 for(const s of array(data.schedule))rows.set(shiftKey(s.day,s.shift),{...s,worked:false});
 for(const s of array(data.shifts))rows.set(shiftKey(s.day,s.shift),{...s,worked:true});
 for(const [key,s] of rows){
  if(s.worker!==worker||!['first','second'].includes(s.shift))continue;
  const r=rateAt(fin,worker,s.day);
  if(r?.mode==='daily')slots.set(key,{key,day:s.day,shift:s.shift,worker,worked:s.worked,rate:cents(r.rate),allocated:0});
 }
 const payments=activePayments(data).filter(p=>p.worker===worker&&p.id!==excludeId);
 const byPayment:Record<string,AllocationInfo>={};
 let free=0,reserved=0,invalid=0;
 for(const p of [...payments].sort((a,b)=>String(a.created_at||a.day).localeCompare(String(b.created_at||b.day))||String(a.id).localeCompare(String(b.id)))){
  if(!Array.isArray(p.shift_allocations))continue;
  let left=cents(p.amount),applied=0,planned=0,invalidAmount=0;
  for(const a of array(p.shift_allocations)){
   const requested=Math.max(0,Math.min(left,cents(a.amount))),slot=slots.get(shiftKey(a.day,a.shift));
   const covered=slot?Math.max(0,Math.min(requested,slot.rate-slot.allocated)):0;
   if(slot)slot.allocated+=covered;
   if(slot?.worked)applied+=covered;else planned+=covered;
   invalidAmount+=requested-covered;
   left-=covered;
  }
  byPayment[p.id]={applied,reserved:planned,free:left,invalid:Math.min(left,invalidAmount)};
  free+=left;reserved+=planned;invalid+=Math.min(left,invalidAmount);
 }
 return {slots:[...slots.values()].sort((a,b)=>a.key.localeCompare(b.key)),byPayment,free,reserved,invalid};
}

export function payroll(data:Row,fin:Row,month:string) {
 const shifts=array(data.shifts).filter(s=>String(s.day).startsWith(month)),end=monthEnd(month);
 const workers=array(data.workers).filter(w=>w.role==='bartender');
 const firstRecordedMonth=array(data.shifts).map(s=>String(s.day).slice(0,7)).sort()[0]||String(fin.opening?.start_day||'').slice(0,7);
 return workers.map(w=>{
  const worked=shifts.filter(s=>s.worker===w.id),latest=rateAt(fin,w.id,end),override=array(fin.payroll_overrides).find(r=>r.worker===w.id&&String(r.month).startsWith(month));
  let earned=0;
  if(latest?.mode==='monthly'&&(w.active||worked.length>0)&&(worked.length>0||!!firstRecordedMonth&&month>=firstRecordedMonth))earned=cents(latest.rate);
  else earned=worked.reduce((s,x)=>{const r=rateAt(fin,w.id,x.day);return s+(r?.mode==='daily'?cents(r.rate):0);},0);
  if(override)earned=cents(override.amount);
  const pay=activePayments(data).filter(p=>p.worker===w.id);
  const coverage=paymentCoverage(data,fin,w.id);
  const legacyPaid=pay.filter(p=>p.period===month&&!Array.isArray(p.shift_allocations)).reduce((s,p)=>s+cents(p.amount),0);
  const applied=coverage.slots.filter(s=>s.worked&&s.day.startsWith(month)).reduce((s,p)=>s+p.allocated,0);
  const paid=legacyPaid+applied;
  const paidCash=pay.filter(p=>String(p.day).startsWith(month)).reduce((s,p)=>s+cents(p.amount),0);
  return {id:w.id,name:w.full_name,shifts:worked.length,earned,paid,due:earned-paid,mode:latest?.mode||'',override:!!override,rate:latest?.rate,missing:!latest&&worked.length>0,
   legacyPaid,applied,paidCash,unallocated:coverage.free,reserved:coverage.reserved,invalid:coverage.invalid,periodAdvance:Math.max(0,paid-earned),dueAfterFree:Math.max(0,earned-paid-coverage.free)};
 });
}
type PnlLocation='bar'|'storage'|'shared';
type PnlColumn={revenue:number;sold:number;internal:number;expense:number;inventory:number;payroll:number;result:number};
const blank=():PnlColumn=>({revenue:0,sold:0,internal:0,expense:0,inventory:0,payroll:0,result:0});
export function pnl(data:Row,fin:Row,month:string) {
 const col:Record<PnlLocation,PnlColumn>={bar:blank(),storage:blank(),shared:blank()};
 const shifts=array(data.shifts).filter(s=>String(s.day).startsWith(month));
 const productGroups:Record<string,{name:string;location:string;qty:number;revenue:number;cost:number;internal:number}>={};
 const costs={bar:{sold:0,internal:0},storage:{sold:0,internal:0}};
 let card=0;
 for(const s of shifts){
  col.bar.revenue+=cents(s.revenue);col.storage.revenue+=cents(s.warehouse_revenue);card+=cents(s.card_sales);
  for(const l of array(s.lines)){
   const loc=l.location==='storage'?'storage':'bar';
   const kind=l.kind==='extra'?'internal':'sold';
   costs[loc][kind]+=Number(l.cost||0);
   const key=loc+'|'+(l.product_id||l.name);
   const r=productGroups[key]??(productGroups[key]={name:String(l.name||'Artikal'),location:loc,qty:0,revenue:0,cost:0,internal:0});
   if(kind==='internal'){r.internal+=Number(l.cost||0);}
   else{r.qty+=Number(l.qty||0);r.revenue+=cents(l.amount);r.cost+=Number(l.cost||0);}
  }
 }
 for(const loc of ['bar','storage'] as const){col[loc].sold=cents(costs[loc].sold);col[loc].internal=cents(costs[loc].internal);}
 for(const e of array(data.expenses).filter(e=>String(e.day).startsWith(month))){
  const loc=e.location==='bar'||e.location==='storage'?e.location as PnlLocation:'shared';col[loc].expense+=cents(e.amount);
 }
 // Inventory shortages increase cost; surpluses decrease it. Opening counts are not profit.
 for(const c of array(data.counts).filter(c=>c.kind==='control'&&c.pnl_treatment!=='initial'&&c.status==='applied'&&localDay(c.applied_at).startsWith(month))){
  const loc=c.location==='storage'?'storage':'bar';
  col[loc].inventory-=inventoryNet(c);
 }
 const excludedCounts=array(data.counts).filter(c=>c.kind==='control'&&c.pnl_treatment==='initial'&&c.status==='applied'&&localDay(c.applied_at).startsWith(month));
 const excludedInventory=excludedCounts.reduce((s,c)=>s+inventoryNet(c),0);
 const wages=payroll(data,fin,month);
 col.shared.payroll=wages.reduce((s,r)=>s+r.earned,0);
 for(const c of Object.values(col))c.result=c.revenue-c.sold-c.internal-c.expense-c.inventory-c.payroll;
 const total=blank();
 for(const c of Object.values(col))for(const k of Object.keys(total) as (keyof PnlColumn)[])total[k]+=c[k];
 const products=Object.values(productGroups).map(r=>({...r,cost:cents(r.cost),internal:cents(r.internal),profit:r.revenue-cents(r.cost)-cents(r.internal)})).sort((a,b)=>b.profit-a.profit);
 return {col,total,wages,products,excludedInventory,excludedCounts:excludedCounts.length,shifts:shifts.length,card,earliest:array(data.shifts).map(s=>String(s.day)).sort()[0]||'',openCorrections:shifts.filter(s=>s.status!=='closed').length};
}
export function invoices(data:Row,fin:Row) {
 const paid=array(fin.vendor_payments).filter(p=>!p.voided_at);
 return [...array(data.receipts).map(r=>({id:r.id,kind:'receipt',day:localDay(r.date),supplier:r.supplier||'Dobavljač',description:r.document_number||'Prijem robe',amount:cents(r.total_purchase)})),
  ...array(fin.coffee_lots).map(l=>({id:l.id,kind:'coffee',day:l.day,supplier:l.supplier,description:l.name+(l.document?' · '+l.document:''),amount:cents(l.total_cost)}))]
 .map(r=>{const p=paid.filter(x=>r.kind==='coffee'?x.coffee_lot_id===r.id:x.receipt_id===r.id).reduce((s,x)=>s+cents(x.amount),0);return {...r,paid:p,due:r.amount-p};})
 .sort((a,b)=>String(b.day).localeCompare(String(a.day)));
}
export function ledger(data:Row,fin:Row):CashLine[] {
 const out:CashLine[]=[];
 const add=(id:string,day:string,kind:string,label:string,amount:number,from:Endpoint,to:Endpoint,period_from?:string,period_to?:string)=>{if(amount>0&&day)out.push({id,day,kind,label,amount,from,to,period_from,period_to});};
 for(const s of array(data.shifts)){
  // The business uses cash only. An old nonzero card entry is flagged separately.
  add(s.id+'b',s.day,'sale','Promet šanka',cents(s.revenue),null,'bar');
  add(s.id+'s',s.day,'sale','Promet magacina',cents(s.warehouse_revenue),null,'storage');
  // Remove non-cash payments from the expected cash. Their settlement/location is unknown
  // and must be checked rather than inventing a bank credit.
  const card=cents(s.card_sales);
  if(card>0){
   const b=Math.min(card,Math.max(0,cents(s.revenue)));
   add(s.id+'cb',s.day,'card_exception','Kartični promet — provjeriti',b,'bar','unknown');
   add(s.id+'cs',s.day,'card_exception','Kartični promet — provjeriti',Math.min(card-b,Math.max(0,cents(s.warehouse_revenue))),'storage','unknown');
  }
 }
 for(const p of activePayments(data))add(p.id,p.day,'payroll','Isplata radnice',cents(p.amount),source(p.cash_source),null);
 for(const e of array(data.expenses)){
  if(e.payment_status==='unpaid')continue;
  add(e.id,e.paid_day||e.day,'expense',String(e.category||'Trošak'),cents(e.amount),e.payment_status==='paid'?source(e.cash_source):'unknown',null);
 }
 for(const p of array(fin.vendor_payments))if(!p.voided_at)add(p.id,p.day,'supplier','Plaćanje dobavljača',cents(p.amount),source(p.source),null);
 for(const e of array(fin.entries))if(!e.voided_at)add(e.id,e.day,e.kind,e.kind==='deposit'?'Polaganje pazara':String(e.note||e.kind),cents(e.amount),e.source||null,e.destination||null,e.period_from,e.period_to);
 return out.sort((a,b)=>a.day.localeCompare(b.day)||a.id.localeCompare(b.id));
}
const zero=()=>({bar:0,storage:0,bank:0});
function apply(balance:Record<Account,number>,l:CashLine){if(known(l.from))balance[l.from]-=l.amount;if(known(l.to))balance[l.to]+=l.amount;}
export function balancesAt(lines:readonly CashLine[],opening:Row|null,day:string,inclusive=true){
 if(!opening||day<opening.start_day)return null;
 const b={bar:cents(opening.bar),storage:cents(opening.storage),bank:cents(opening.bank)};
 for(const l of lines)if(l.day>=opening.start_day&&(inclusive?l.day<=day:l.day<day))apply(b,l);
 return b;
}
export function cashflow(lines:readonly CashLine[],opening:Row|null,from:string,to:string) {
 const start=opening&&from<opening.start_day?opening.start_day:from;
 const selected=opening&&to>=start?lines.filter(l=>l.day>=start&&l.day<=to):[];
 const begin=balancesAt(lines,opening,start,false),end=balancesAt(lines,opening,to);
 const inflows=zero(),outflows=zero(),deposits={bar:0,storage:0},netByKind:Record<string,number>={};
 let externalIn=0,externalOut=0,ownerPaid=0,unknown=0,card=0;
 for(const l of selected){
  if(known(l.to))inflows[l.to]+=l.amount;
  if(known(l.from))outflows[l.from]+=l.amount;
  if(l.kind==='deposit'&&(l.from==='bar'||l.from==='storage'))deposits[l.from]+=l.amount;
  if(l.from==='owner')ownerPaid+=l.amount;
  if(l.from==='unknown')unknown+=l.amount;
  if(l.kind==='card_exception')card+=l.amount;
  if(!known(l.from)&&known(l.to))externalIn+=l.amount;
  if(known(l.from)&&!known(l.to))externalOut+=l.amount;
  if(l.from!=='unknown'&&l.from!=='owner'){
   const net=(known(l.to)?l.amount:0)-(known(l.from)?l.amount:0);
   netByKind[l.kind]=(netByKind[l.kind]||0)+net;
  }
 }
 const unresolvedBefore=opening?lines.filter(l=>l.day>=opening.start_day&&l.day<=to&&(l.from==='unknown'||l.kind==='card_exception')).reduce((s,l)=>s+l.amount,0):0;
 return {start,selected,begin,end,inflows,outflows,deposits,externalIn,externalOut,ownerPaid,unknown,card,unresolvedBefore,netByKind};
}
// Period attribution for deposits: whole records only; overlapping multi-day
// deposits are shown separately and never falsely assigned to one day.
export function depositPeriod(lines:readonly CashLine[],from:string,to:string,account:'bar'|'storage') {
 const sales=lines.filter(l=>l.day>=from&&l.day<=to&&l.kind==='sale'&&l.to===account).reduce((s,l)=>s+l.amount,0);
 const paidOut=lines.filter(l=>l.day>=from&&l.day<=to&&['payroll','expense','supplier','owner_out','cash_short','card_exception'].includes(l.kind)&&l.from===account).reduce((s,l)=>s+l.amount,0);
 const deposits=lines.filter(l=>l.kind==='deposit'&&l.from===account&&l.period_from&&l.period_to);
 const inside=deposits.filter(l=>l.period_from!>=from&&l.period_to!<=to);
 const overlap=deposits.filter(l=>l.period_from!<=to&&l.period_to!>=from&&!inside.includes(l));
 const allocated=inside.reduce((s,l)=>s+l.amount,0);
 return {sales,paidOut,allocated,difference:sales-paidOut-allocated,overlap:overlap.reduce((s,l)=>s+l.amount,0),overlapCount:overlap.length};
}
