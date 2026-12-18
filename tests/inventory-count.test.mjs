import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCountQuantity,countPayload} from '../lib/inventory-count.ts';
const row=(id,actual,expected)=>({id,actual,expected});
test('djelimični popis ažurira samo jedan ili više unesenih artikala',()=>{
 const rows=[row('pivo','24',18),row('sok','',9),row('vino','',4)];
 assert.deepEqual(countPayload(rows,true),[{product_id:'pivo',qty:24,expected:18}]);
 assert.equal(countPayload(rows,false),null);
});
test('izričita nula se knjiži, prazno se ne mijenja; negativan portal nije prepreka',()=>{
 assert.deepEqual(countPayload([row('pivo','0',-3),row('sok',' ',5)],true),[{product_id:'pivo',qty:0,expected:-3}]);
 assert.equal(countPayload([row('pivo','',-3)],true),null);
});
test('stvarne količine ne mogu biti negativne; decimalni zarez i tačka rade',()=>{
 assert.equal(parseCountQuantity('1,25'),1.25);
 assert.equal(parseCountQuantity('0.125'),0.125);
 for(const x of ['-2','NaN','Infinity','1e3','0.0009','10000001','']) assert.equal(parseCountQuantity(x),null);
 assert.equal(countPayload([row('a','-1',2)],true),null);
});
test('puni popis i dalje zahtijeva sve količine',()=>{
 assert.deepEqual(countPayload([row('a','0',5),row('b','4',3)],false),[{product_id:'a',qty:0,expected:5},{product_id:'b',qty:4,expected:3}]);
 assert.equal(countPayload([row('a','0',5),row('b','',3)],false),null);
});
