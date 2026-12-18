import test from 'node:test';
import assert from 'node:assert/strict';
import {validateManualFiscal,shiftDifference,sumFiscal} from '../lib/fiscal.ts';
const fixture=[
  {
    "code": "1",
    "qty": "88,000",
    "amount": "193,60"
  },
  {
    "code": "5",
    "qty": "1,000",
    "amount": "3,00"
  },
  {
    "code": "10",
    "qty": "2,000",
    "amount": "4,40"
  },
  {
    "code": "15",
    "qty": "1,000",
    "amount": "2,50"
  },
  {
    "code": "19",
    "qty": "1,000",
    "amount": "3,00"
  },
  {
    "code": "21",
    "qty": "1,000",
    "amount": "3,00"
  },
  {
    "code": "23",
    "qty": "2,000",
    "amount": "6,00"
  },
  {
    "code": "24",
    "qty": "2,000",
    "amount": "6,00"
  },
  {
    "code": "33",
    "qty": "1,000",
    "amount": "3,00"
  },
  {
    "code": "37",
    "qty": "14,000",
    "amount": "49,00"
  },
  {
    "code": "49",
    "qty": "2,000",
    "amount": "6,00"
  },
  {
    "code": "55",
    "qty": "2,000",
    "amount": "6,00"
  },
  {
    "code": "65",
    "qty": "1,000",
    "amount": "3,00"
  },
  {
    "code": "130",
    "qty": "1,000",
    "amount": "2,20"
  },
  {
    "code": "510",
    "qty": "2,000",
    "amount": "5,00"
  },
  {
    "code": "513",
    "qty": "1,000",
    "amount": "2,50"
  },
  {
    "code": "522",
    "qty": "4,000",
    "amount": "12,00"
  },
  {
    "code": "524",
    "qty": "1,000",
    "amount": "3,00"
  },
  {
    "code": "533",
    "qty": "1,000",
    "amount": "2,50"
  }
];
const codes=fixture.map(r=>r.code);
test('ručni unos izvještaja: 19 šifara i 315,70 KM',()=>{const r=validateManualFiscal(fixture,'315,70',codes);assert.equal(r.ok,true);assert.equal(r.rows.length,19);assert.equal(r.total,315.7);assert.equal(r.rows[0].qty,88);});
test('decimalni zarez ili tačka',()=>{assert.equal(validateManualFiscal([{code:'1',qty:'1.5',amount:'3,30'}],'3.30',codes).ok,true);});
test('dnevni minus prva smjena',()=>{const r=shiftDifference([{code:'1',qty:50,amount:110},{code:'37',qty:6,amount:21}],validateManualFiscal(fixture,'315.70',codes).rows);assert.equal(r.find(x=>x.code==='1').qty,38);assert.equal(r.find(x=>x.code==='37').qty,8);assert.equal(sumFiscal(r),184.7);});
test('nepotpun ili manji dnevni izvještaj se odbija',()=>{assert.throws(()=>shiftDifference([{code:'1',qty:2,amount:4.4}],[{code:'1',qty:1,amount:2.2}]));assert.throws(()=>shiftDifference([{code:'1',qty:2,amount:4.4}],[]));});
test('duplikat i nepoznata šifra se odbijaju',()=>{const row={code:'1',qty:'1',amount:'2.20'};assert.equal(validateManualFiscal([row,row],'4.40',codes).ok,false);assert.equal(validateManualFiscal([{...row,code:'9999'}],'2.20',codes).ok,false);});
test('prazno polje, neispravan iznos i pogrešan zbir se odbijaju',()=>{const row={code:'1',qty:'1',amount:'2.20'};for(const change of [{qty:''},{qty:'0'},{qty:'-1'},{amount:''},{amount:'2.222'},{amount:'abc'}])assert.equal(validateManualFiscal([{...row,...change}],'2.20',codes).ok,false);assert.equal(validateManualFiscal([row],'2.21',codes).ok,false);});
test('smjena bez prometa je dozvoljena samo uz eksplicitnu nulu',()=>{assert.equal(validateManualFiscal([],'0',codes).ok,true);assert.equal(validateManualFiscal([],'',codes).ok,false);assert.equal(validateManualFiscal([],'1',codes).ok,false);});
