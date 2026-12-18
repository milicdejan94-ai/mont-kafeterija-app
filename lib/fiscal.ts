export type FiscalRow = {code:string; qty:number; amount:number};
export type ManualFiscalRow = {code:string; qty:string; amount:string};
export const sumFiscal=(r:FiscalRow[])=>Math.round(r.reduce((s,x)=>s+x.amount,0)*100)/100;
// Manual input allows a decimal comma or point, without grouping separators.
function manualNumber(raw:string, decimals:number):number {
 const s=raw.trim();
 if(!new RegExp(`^\\d+(?:[.,]\\d{1,${decimals}})?$`).test(s))return NaN;
 return Number(s.replace(',','.'));
}
type Validation={ok:true;rows:FiscalRow[];total:number;sum:number;error:''}|{ok:false;sum:number;error:string};
export function validateManualFiscal(input:ManualFiscalRow[],reportedTotal:string,confirmedCodes:string[]):Validation {
 const sum=Math.round(input.reduce((a,r)=>{const n=manualNumber(r.amount,2);return a+(Number.isFinite(n)?n:0);},0)*100)/100;
 const fail=(error:string):Validation=>({ok:false,sum,error});
 const codes=new Set(confirmedCodes),seen=new Set<string>();const rows:FiscalRow[]=[];
 for(const r of input){
  if(!codes.has(r.code))return fail('Odaberite potvrđenu fiskalnu šifru za svaku stavku.');
  if(seen.has(r.code))return fail('Ista fiskalna šifra ne može biti unesena dvaput.');
  seen.add(r.code);
  const qty=manualNumber(r.qty,3),amount=manualNumber(r.amount,2);
  if(!Number.isFinite(qty)||qty<=0||qty>1000000)return fail('Unesite količinu veću od nule za svaki artikal.');
  if(!Number.isFinite(amount)||amount<0||amount>10000000)return fail('Unesite ispravan ukupni iznos za svaki artikal (najviše dvije decimale).');
  rows.push({code:r.code,qty,amount});
 }
 const total=manualNumber(reportedTotal,2);
 if(!Number.isFinite(total)||total<0)return fail('Unesite ukupan iznos sa fiskalnog izvještaja.');
 if(Math.round(total*100)!==Math.round(sumFiscal(rows)*100))return fail('Zbir stavki mora odgovarati ukupnom fiskalnom prometu.');
 return {ok:true,rows,total,sum:sumFiscal(rows),error:''};
}
export function shiftDifference(first:FiscalRow[],daily:FiscalRow[]){const m=new Map(first.map(x=>[x.code,x]));const out=daily.map(x=>{const p=m.get(x.code);m.delete(x.code);const qty=x.qty-(p?.qty||0),amount=Math.round((x.amount-(p?.amount||0))*100)/100;if(qty<0||amount<0)throw new Error('Dnevni izvještaj manji od prve smjene');return {...x,qty,amount};});if([...m.values()].some(x=>x.qty>0))throw new Error('Nedostaje šifra prve smjene');return out;}
