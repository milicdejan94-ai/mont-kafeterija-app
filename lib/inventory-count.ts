export type CountInput={id:string;actual:string;expected:number};
export function parseCountQuantity(value:string):number|null {
 const raw=value.trim().replace(',','.');
 if(!/^\d+(\.\d{1,3})?$/.test(raw))return null;
 const n=Number(raw);
 return Number.isFinite(n)&&n>=0&&n<=10_000_000?n:null;
}
// Empty is omitted only in partial mode; explicit zero is a real count.
export function countPayload(rows:readonly CountInput[],partial:boolean){
 const chosen=partial?rows.filter(r=>r.actual.trim()!==''):rows;
 if(!chosen.length)return null;
 const items=chosen.map(r=>({product_id:r.id,qty:parseCountQuantity(r.actual),expected:r.expected}));
 if(items.some(r=>r.qty===null||!Number.isFinite(r.expected)))return null;
 return items.map(r=>({...r,qty:r.qty!}));
}
