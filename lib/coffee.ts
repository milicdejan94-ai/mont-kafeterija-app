export type CoffeeLot = {
 id:string; name:string; supplier:string; total_kg:number|string; total_cost:number|string;
 remaining_kg:number|string; day:string;
};
export type CoffeeIngredient = {lot_id:string; kg:string};
export function scaled(input: unknown, places: number): number | null {
 const s=String(input??'').trim().replace(',','.');
 if(!/^\d+(\.\d+)?$/.test(s))return null;
 const n=Number(s)*10**places;
 if(!Number.isFinite(n)||n<0||!Number.isSafeInteger(Math.round(n))||Math.abs(n-Math.round(n))>1e-6)return null;
 return Math.round(n);
}
export function recipePreview(lots:readonly CoffeeLot[],ingredients:readonly CoffeeIngredient[],bar:string,storage:string){
 const used=new Set<string>();
 let grams=0,cost=0;
 for(const item of ingredients){
  const lot=lots.find(l=>l.id===item.lot_id);
  const g=scaled(item.kg,3);
  const remaining=scaled(lot?.remaining_kg,3), total=scaled(lot?.total_kg,3), cents=scaled(lot?.total_cost,2);
  if(!lot||used.has(item.lot_id)||g===null||g<=0||remaining===null||g>remaining||total===null||total<=0||cents===null)
   return {ok:false,kg:0,cost:0,unitCost:0,error:'Odaberite različite lotove i unesite raspoložive količine.'};
  used.add(item.lot_id);
  grams+=g;
  cost+=g/total*cents/100;
 }
 const kg=grams/1000,unitCost=grams?cost/kg:0;
 const b=scaled(bar,3),s=scaled(storage,3);
 const ok=grams>0&&b!==null&&s!==null&&b+s===grams;
 return {ok,kg,cost,unitCost,error:ok?'':'Raspodjela šank + magacin mora odgovarati ukupnoj mješavini.'};
}
export function averageCost(beforeKg:number,beforeCost:number,addedKg:number,addedCost:number){
 if(beforeKg<0||addedKg<=0||beforeCost<0||addedCost<0||![beforeKg,beforeCost,addedKg,addedCost].every(Number.isFinite))throw new Error('Neispravna vrijednost lagera');
 return (beforeKg*beforeCost+addedKg*addedCost)/(beforeKg+addedKg);
}
