export type FiscalRow = {code:string; qty:number; amount:number};
export function decimal(s:string):number {
 const v=s.trim().replace(/\s/g,'');
 if(!/^[\d.,]+$/.test(v)) return NaN;
 return Number(v.includes(',')?v.replace(/\./g,'').replace(',','.'):v);
}
export function normalizeCode(s:string){return s.replace(/^0+(?=\d)/,'');}
export function parseFiscal(text:string){
 const rows:FiscalRow[]=[]; const warnings:string[]=[]; const lines=text.split(/\r?\n/); let code=''; let total:number|null=null; let date='';
 for(const raw of lines){const line=raw.trim();
  const d=line.match(/(?:za\s+dan|за\s+дан|datum)\s*:?\s*(\d{2})[./](\d{2})[./](\d{4})/i); if(d)date=`${d[3]}-${d[2]}-${d[1]}`;
  const t=line.match(/(?:ukupno|укупно|ukupan\s+promet|total)\s*[:=]?\s*([\d.,]+)\s*(?:KM)?\s*$/i); if(t) total=decimal(t[1]);
  const c=line.match(/^(\d{8})\s+(.+)$/); if(c){if(code) warnings.push(`Nedostaju iznosi za ${code}`);code=normalizeCode(c[1]);}
  if(!code)continue;
  const nums=(c?c[2]:line).match(/\d+[.,]\d+/g)||[];
  if(nums.length>=3){const [price,qty,amount]=nums.slice(-3).map(decimal); if([price,qty,amount].every(Number.isFinite)){rows.push({code,qty,amount});if(Math.abs(price*qty-amount)>0.03)warnings.push(`Provjerite iznose šifre ${code}`);code='';}}
 }
 if(code)warnings.push(`Nedostaju iznosi za ${code}`);
 if(!rows.length)warnings.push('Nijedna stavka nije prepoznata. Unesite ručno.');
 if(total===null)warnings.push('Upišite ukupni iznos sa fotografije.');
 if(new Set(rows.map(r=>r.code)).size!==rows.length)warnings.push('Duplikati šifara.');
 return {rows,total,date,warnings};
}
export const sumFiscal=(r:FiscalRow[])=>Math.round(r.reduce((s,x)=>s+x.amount,0)*100)/100;
export function shiftDifference(first:FiscalRow[],daily:FiscalRow[]){const m=new Map(first.map(x=>[x.code,x]));const out=daily.map(x=>{const p=m.get(x.code);m.delete(x.code);const qty=x.qty-(p?.qty||0),amount=Math.round((x.amount-(p?.amount||0))*100)/100;if(qty<0||amount<0)throw new Error('Dnevni izvještaj manji od prve smjene');return {...x,qty,amount};});if([...m.values()].some(x=>x.qty>0))throw new Error('Nedostaje šifra prve smjene');return out;}
