import test from 'node:test';
import assert from 'node:assert/strict';
import {paymentCoverage,payroll,pnl,ledger,activePayments,countVersion,inventoryNet} from '../lib/finance.ts';
const financial={
 opening:{start_day:'2026-12-16',bar:0,storage:0,bank:0},
 rates:[
  {worker:'e',mode:'daily',rate:50,effective_day:'1900-01-01'},
  {worker:'i',mode:'daily',rate:40,effective_day:'1900-01-01'},
  {worker:'a',mode:'monthly',rate:1050,effective_day:'1900-01-01'},
 ],payroll_overrides:[]
};
const workers=[
 {id:'a',full_name:'Ajla',role:'bartender',active:true},
 {id:'e',full_name:'Elvira',role:'bartender',active:true},
 {id:'i',full_name:'Ivona',role:'bartender',active:true}
];
const slot=(day,shift='first',worker='e')=>({day,shift,worker});
const completed=(day,shift='first',worker='e')=>({...slot(day,shift,worker),id:day+shift,status:'closed',revenue:0});
const allocate=(day,shift='first',amount=50)=>({day,shift,amount});
const payout=(id,amount,allocations,worker='e')=>({id,worker,day:'2026-12-18',period:'2026-12',cash_source:'bar',amount,shift_allocations:allocations,created_at:'2026-12-18T12:00:00Z'});
const base={
 workers,
 shifts:[completed('2026-12-18'),completed('2026-12-19','second')],
 schedule:[slot('2026-12-18'),slot('2026-12-19','second'),slot('2026-12-21'),slot('2027-01-02','second')],
 payments:[payout('adv',200,[allocate('2026-12-18'),allocate('2026-12-19','second'),allocate('2026-12-21'),allocate('2027-01-02','second')])]
};
const workerPay=(d,month='2026-12',worker='e',fin=financial)=>payroll(d,fin,month).find(w=>w.id===worker);
test('avans 200 KM: 100 pokriva dvije završene smjene, 100 rezervisano, jedan novčani odliv',()=>{
 const c=paymentCoverage(base,financial,'e'),w=workerPay(base);
 assert.deepEqual(c.byPayment.adv,{applied:10000,reserved:10000,free:0,invalid:0});
 assert.equal(w.earned,10000);assert.equal(w.paid,10000);assert.equal(w.due,0);assert.equal(w.reserved,10000);
 assert.deepEqual(ledger(base,financial).filter(x=>x.kind==='payroll').map(({id,day,amount})=>({id,day,amount})),[{id:'adv',day:'2026-12-18',amount:20000}]);
});
test('završena unaprijed plaćena smjena automatski troši rezervaciju i prelazi u P&L bez ponovne isplate',()=>{
 const d={...base,shifts:[...base.shifts,completed('2027-01-02','second')]};
 const w=workerPay(d,'2027-01');assert.equal(w.earned,5000);assert.equal(w.paid,5000);assert.equal(w.due,0);
 assert.equal(w.reserved,5000);assert.equal(ledger(d,financial).filter(x=>x.kind==='payroll').length,1);
 assert.equal(pnl(d,financial,'2027-01').total.payroll-pnl(base,financial,'2027-01').total.payroll,5000);
});
test('slobodni avans nije izmišljeno pokriće smjene; naknadna raspodjela ne stvara novu isplatu',()=>{
 const d={...base,payments:[payout('free',150,[])]};
 let w=workerPay(d);assert.equal(w.unallocated,15000);assert.equal(w.paid,0);assert.equal(w.due,10000);assert.equal(w.dueAfterFree,0);
 const next={...d,payments:[payout('free',150,[allocate('2026-12-18'),allocate('2026-12-19','second')])]};
 w=workerPay(next);assert.equal(w.unallocated,5000);assert.equal(w.paid,10000);assert.equal(w.due,0);
 assert.deepEqual(ledger(d,financial),ledger(next,financial));assert.equal(pnl(d,financial,'2026-12').total.result,pnl(next,financial,'2026-12').total.result);
});
test('izmijenjen raspored i stvarna druga radnica: avans ostaje originalnoj radnici',()=>{
 const d={...base,schedule:base.schedule.map(s=>s.day==='2026-12-21'?{...s,worker:'i'}:s),shifts:[...base.shifts,completed('2027-01-02','second','i')]};
 const c=paymentCoverage(d,financial,'e');
 assert.deepEqual(c.byPayment.adv,{applied:10000,reserved:0,free:10000,invalid:10000});
 assert.equal(workerPay(d,'2027-01','i').due,4000);assert.equal(workerPay(d,'2027-01','e').paid,0);
 assert.deepEqual(ledger(d,financial).filter(x=>x.kind==='payroll'),ledger(base,financial).filter(x=>x.kind==='payroll'));
});
test('promjena stope i višak rezervacije ne stvaraju negativan avans ili duplo pokriće',()=>{
 const fin={...financial,rates:[...financial.rates,{worker:'e',effective_day:'2026-12-21',mode:'daily',rate:40}]};
 const d={...base,payments:[...base.payments,payout('adv2',20,[allocate('2026-12-21','first',20)])]};
 const c=paymentCoverage(d,fin,'e');
 assert.equal(c.slots.find(s=>s.day==='2026-12-21').allocated,4000);
 assert.equal(c.reserved,8000);assert.equal(c.free,4000);assert.equal(c.invalid,4000);
 assert.equal(c.free+c.reserved+c.byPayment.adv.applied,22000);
});
test('djelimično plaćanje i preostala dnevnica; drugi dio iste smjene iz druge isplate',()=>{
 const d={...base,payments:[payout('a',20,[allocate('2026-12-18','first',20)]),payout('b',30,[allocate('2026-12-18','first',30)])]};
 const c=paymentCoverage(d,financial,'e'),w=workerPay(d);
 assert.equal(c.slots.find(s=>s.day==='2026-12-18').allocated,5000);assert.equal(w.paid,5000);assert.equal(w.due,5000);
 const i=paymentCoverage(d,financial,'e','a');assert.equal(i.slots.find(s=>s.day==='2026-12-18').allocated,3000);
});
test('stornirana admin isplata ne ulazi u salda, avans ili obračun isplaćenog',()=>{
 const d={...base,payments:[{...base.payments[0],voided_at:'2026-12-20T09:00:00Z'}]};
 assert.equal(activePayments(d).length,0);assert.equal(workerPay(d).paid,0);assert.equal(workerPay(d).reserved,0);
 assert.equal(ledger(d,financial).filter(x=>x.kind==='payroll').length,0);
 assert.equal(pnl(d,financial,'2026-12').total.payroll,pnl(base,financial,'2026-12').total.payroll);
});
test('stara periodična isplata ostaje u mjesecu; ne nagađamo koja smjena je plaćena',()=>{
 const d={...base,payments:[payout('legacy',75,null)]};const w=workerPay(d);
 assert.equal(w.paid,7500);assert.equal(w.due,2500);assert.equal(w.legacyPaid,7500);
 assert.equal(paymentCoverage(d,financial,'e').slots.find(s=>s.day==='2026-12-18').allocated,0);
});
test('Ajlin avans za naredni mjesec knjiži odliv sada, ali pokriva samo izabrani mjesec',()=>{
 const d={...base,payments:[{...payout('ajla',300,null,'a'),period:'2027-01'}]};
 assert.equal(workerPay(d,'2026-12','a').paid,0);
 assert.equal(workerPay(d,'2027-01','a').paid,30000);
 assert.equal(workerPay(d,'2027-01','a').due,75000);
 assert.equal(ledger(d,financial).find(x=>x.id==='ajla').day,'2026-12-18');
});
test('početno usklađivanje izvan P&L-a, redovni višak i manjak ostaju, lager nije izmijenjen',()=>{
 const c={id:'c',kind:'control',status:'applied',location:'bar',applied_at:'2026-12-18',rows:[{difference:20,unit_cost:3}]};
 const shortage={...c,id:'d',location:'storage',rows:[{difference:-3,unit_cost:2}]};
 const d={...base,counts:[c,shortage],stock:[{product_id:'p',location:'bar',quantity:20}]};
 const before=pnl(d,financial,'2026-12');
 const corrected={...d,counts:[{...c,pnl_treatment:'initial'},shortage]};
 const after=pnl(corrected,financial,'2026-12');
 assert.equal(before.total.inventory,-5400);assert.equal(after.total.inventory,600);
 assert.equal(after.excludedInventory,6000);assert.equal(after.excludedCounts,1);
 assert.equal(after.total.result,before.total.result-6000);
 assert.deepEqual(corrected.stock,d.stock);assert.deepEqual(ledger(d,financial),ledger(corrected,financial));
 assert.equal(inventoryNet(c),6000);
 assert.equal(countVersion({...c,pnl_updated_at:'2026-12-20T01:00:00.123456Z'}),'2026-12-20T01:00:00.123456Z');
});
test('mjesečna korekcija koristi isti obračun u P&L-u i pregledu radnica',()=>{
 const fin={...financial,payroll_overrides:[{worker:'a',month:'2026-12-01',amount:500},{worker:'e',month:'2026-12-01',amount:80}]};
 const result=payroll(base,fin,'2026-12');
 assert.deepEqual(pnl(base,fin,'2026-12').wages,result);
 assert.equal(pnl(base,fin,'2026-12').total.payroll,result.reduce((s,w)=>s+w.earned,0));
});
