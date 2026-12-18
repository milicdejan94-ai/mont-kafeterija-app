import test from 'node:test';
import assert from 'node:assert/strict';
import {pnl,payroll,ledger,cashflow,balancesAt,depositPeriod,invoices,cents,revisionVersion} from '../lib/finance.ts';

const data={
 shifts:[
  {id:'s1',day:'2026-12-16',worker:'e',status:'closed',revenue:200,warehouse_revenue:100,card_sales:0,lines:[{product_id:'p',name:'Cola',location:'bar',kind:'fiscal',qty:10,cost:25,amount:200},{name:'Voda',location:'storage',kind:'warehouse',qty:5,cost:15,amount:100},{name:'Cola',location:'bar',kind:'extra',qty:1,cost:2.5,amount:20}]},
  {id:'s2',day:'2026-12-17',worker:'i',status:'closed',revenue:100,warehouse_revenue:50,card_sales:0,lines:[{name:'Kafa',location:'bar',kind:'fiscal',qty:50,cost:12.25,amount:100},{name:'Voda',location:'storage',kind:'warehouse',qty:3,cost:10,amount:50}]}
 ],
 workers:[{id:'a',full_name:'Ajla',role:'bartender',active:true},{id:'e',full_name:'Elvira',role:'bartender',active:true},{id:'i',full_name:'Ivona',role:'bartender',active:true}],
 payments:[{id:'p1',day:'2026-12-16',period:'2026-12',worker:'e',amount:50,cash_source:'bar'},{id:'p2',day:'2027-01-01',period:'2026-12',worker:'a',amount:1050,cash_source:'bank'}],
 expenses:[{id:'e1',day:'2026-12-16',paid_day:'2026-12-17',payment_status:'paid',cash_source:'storage',category:'Režije',location:'shared',amount:20},{id:'e2',day:'2026-12-17',payment_status:'unpaid',location:'bar',amount:30}],
 counts:[{kind:'opening',status:'applied',location:'bar',applied_at:'2026-12-16',rows:[{difference:10,unit_cost:10}]},{kind:'control',status:'applied',location:'bar',applied_at:'2026-12-17',rows:[{difference:-2,unit_cost:3}]}],
 receipts:[{id:'r1',date:'2026-12-16',supplier:'Piće',total_purchase:100}]
};
const fin={
 opening:{start_day:'2026-12-16',bar:10,storage:20,bank:100},
 rates:[{worker:'a',effective_day:'1900-01-01',mode:'monthly',rate:1050},{worker:'e',effective_day:'1900-01-01',mode:'daily',rate:50},{worker:'i',effective_day:'1900-01-01',mode:'daily',rate:40}],
 payroll_overrides:[],
 coffee_lots:[{id:'c1',day:'2026-12-17',supplier:'Kafa',name:'Mingos',total_cost:60}],
 entries:[{id:'d1',day:'2026-12-18',kind:'deposit',source:'bar',destination:'bank',amount:150,period_from:'2026-12-16',period_to:'2026-12-17'},
 {id:'d2',day:'2026-12-18',kind:'deposit',source:'storage',destination:'bank',amount:100,period_from:'2026-12-16',period_to:'2026-12-17'},
 {id:'void',day:'2026-12-18',kind:'deposit',source:'bar',destination:'bank',amount:1000,voided_at:'2026-12-18'}],
 vendor_payments:[{id:'vp1',day:'2026-12-17',receipt_id:'r1',source:'bar',amount:40},{id:'vp2',day:'2026-12-17',coffee_lot_id:'c1',source:'owner',amount:60}]
};
test('P&L: fiskalno i magacin, samo COGS, interna potrošnja i plate po obračunu, ne isplati',()=>{
 const r=pnl(data,fin,'2026-12');assert.equal(r.total.revenue,45000);assert.equal(r.total.sold,6225);assert.equal(r.total.internal,250);assert.equal(r.total.expense,5000);assert.equal(r.total.inventory,600);assert.equal(r.total.payroll,114000);
 assert.equal(r.total.result,45000-6225-250-5000-600-114000);
 assert.equal(r.col.shared.payroll,114000);assert.equal(r.col.bar.expense,3000);assert.equal(r.col.shared.expense,2000);
});
test('plate: isplata u januaru se odnosi na decembar, a dnevnice po smjenama',()=>{
 const r=payroll(data,fin,'2026-12');assert.equal(r.find(x=>x.id==='a').paid,105000);assert.equal(r.find(x=>x.id==='e').earned,5000);assert.equal(r.find(x=>x.id==='i').due,4000);
 const o={...fin,payroll_overrides:[{worker:'a',month:'2026-12-01',amount:500}]};assert.equal(payroll(data,o,'2026-12').find(x=>x.id==='a').earned,50000);
});
test('istorijska dnevnica ne mijenja se zbog kasnije stope',()=>{
 const f={...fin,rates:[...fin.rates,{worker:'e',effective_day:'2026-12-17',mode:'daily',rate:55}]};
 assert.equal(payroll(data,f,'2026-12').find(x=>x.id==='e').earned,5000);
});
test('cashflow: dva pazara su unutrašnji prenos; dobavljač, plata i trošak samo jednom',()=>{
 const l=ledger(data,fin),r=cashflow(l,fin.opening,'2026-12-01','2026-12-31');
 assert.deepEqual(r.begin,{bar:1000,storage:2000,bank:10000});
 assert.deepEqual(r.end,{bar:7000,storage:5000,bank:35000});
 assert.equal(r.deposits.bar,15000);assert.equal(r.deposits.storage,10000);assert.equal(r.externalIn,45000);assert.equal(r.externalOut,11000);assert.equal(r.ownerPaid,6000);
 assert.equal(r.end.bar+r.end.storage+r.end.bank,r.begin.bar+r.begin.storage+r.begin.bank+r.externalIn-r.externalOut);
});
test('neplaćen trošak nema cashflow; klasifikovan trošak slijedi datum plaćanja',()=>{
 const l=ledger(data,fin);assert(!l.some(x=>x.id==='e2'));assert.equal(l.find(x=>x.id==='e1').day,'2026-12-17');
 assert.deepEqual(balancesAt(l,fin.opening,'2026-12-15'),null);
 assert.equal(balancesAt(l,fin.opening,'2026-12-16').bar,16000);
 assert.equal(balancesAt(l,fin.opening,'2027-01-01').bank,-70000);
});
test('period pazara: više dana, djelimična preklapanja se ne pripisuju i stornirano se ne broji',()=>{
 const l=ledger(data,fin);
 const whole=depositPeriod(l,'2026-12-16','2026-12-17','bar');
 assert.deepEqual(whole,{sales:30000,paidOut:9000,allocated:15000,difference:6000,overlap:0,overlapCount:0});
 const partial=depositPeriod(l,'2026-12-16','2026-12-16','bar');
 assert.equal(partial.allocated,0);assert.equal(partial.overlap,15000);assert.equal(partial.overlapCount,1);
});
test('neraspoređene isplate označavaju privremeno stanje, bez nagađanja izvora',()=>{
 const d={...data,payments:[...data.payments,{id:'u',day:'2026-12-17',period:'2026-12',worker:'i',amount:40}]};
 const r=cashflow(ledger(d,fin),fin.opening,'2026-12-01','2026-12-31');
 assert.equal(r.unknown,4000);assert.equal(r.unresolvedBefore,4000);assert.equal(r.end.bar,7000);
});
test('dobavljači: dvije vrste računa, djelimična isplata i vlasnička sredstva',()=>{
 const r=invoices(data,fin);
 assert.equal(r.find(x=>x.id==='r1').due,6000);assert.equal(r.find(x=>x.id==='c1').due,0);
 const f={...fin,vendor_payments:[{...fin.vendor_payments[0],voided_at:'2026-12-18'}]};assert.equal(invoices(data,f).find(x=>x.id==='r1').due,10000);
});
test('početno stanje nije prihod; prethodne transakcije ne umanjuju početni saldo',()=>{
 const l=ledger(data,fin),opening={start_day:'2026-12-18',bar:1000,storage:1000,bank:500};
 const r=cashflow(l,opening,'2026-12-01','2026-12-31');
 assert.equal(r.externalIn,0);assert.equal(r.externalOut,0);assert.deepEqual(r.end,{bar:85000,storage:90000,bank:75000});
});
test('ne izmišljamo mjesečnu platu za mjesec prije početka evidencije',()=>{
 assert.equal(payroll(data,fin,'2026-11').find(x=>x.id==='a').earned,0);
});

test('korekcija početnog stanja preračunava saldo bez dodatnog prometa ili knjiženja',()=>{
 const before=ledger(data,fin),corrected={...fin,opening:{...fin.opening,bar:35,storage:0,bank:150}};
 assert.deepEqual(ledger(data,corrected),before);
 assert.deepEqual(balancesAt(before,corrected.opening,'2026-12-31'),{bar:9500,storage:3000,bank:40000});
 assert.deepEqual(pnl(data,corrected,'2026-12').total,pnl(data,fin,'2026-12').total);
});
test('izmjena datuma početnog stanja mijenja samo početnu granicu novčanog toka',()=>{
 const corrected={...fin,opening:{...fin.opening,start_day:'2026-12-17'}};
 const l=ledger(data,corrected);
 assert.deepEqual(l,ledger(data,fin));
 assert.equal(balancesAt(l,corrected.opening,'2026-12-16'),null);
 const r=cashflow(l,corrected.opening,'2026-12-01','2026-12-31');
 assert.equal(r.externalIn,15000);assert.equal(r.externalOut,6000);
});
test('izmjena i storno kontrole gotovine ne knjiže promet, trošak niti novčano kretanje',()=>{
 const l=ledger(data,fin),p=pnl(data,fin,'2026-12').total;
 const count={id:'count1',day:'2026-12-18',account:'bar',actual:99};
 for(const c of [count,{...count,account:'bank',actual:500},{...count,voided_at:'2026-12-19'}]){
  const revised={...fin,counts:[c]};
  assert.deepEqual(ledger(data,revised),l);
  assert.deepEqual(pnl(data,revised,'2026-12').total,p);
 }
});
test('verzija korekcije čuva punu preciznost servera i originalni datum starih zapisa',()=>{
 const created_at='2026-12-16T10:12:11.123456+00:00',updated_at='2026-12-18T12:12:11.345678+00:00';
 assert.equal(revisionVersion({created_at,updated_at:null}),created_at);
 assert.equal(revisionVersion({created_at,updated_at}),updated_at);
});
