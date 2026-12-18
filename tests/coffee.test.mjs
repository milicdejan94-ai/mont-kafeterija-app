import test from 'node:test';
import assert from 'node:assert/strict';
import {scaled,recipePreview,averageCost} from '../lib/coffee.ts';

const lots=[
 {id:'a',name:'Barcaffè',supplier:'A',day:'2026-12-18',total_kg:12,total_cost:470,remaining_kg:12},
 {id:'b',name:'Mingos',supplier:'B',day:'2026-12-18',total_kg:12,total_cost:360,remaining_kg:12},
 {id:'c',name:'Treća',supplier:'C',day:'2026-12-18',total_kg:1,total_cost:20,remaining_kg:1},
];
test('gratis ulazi u količinu, a ne u trošak; proizvoljan omjer',()=>{
 const x=recipePreview(lots,[{lot_id:'a',kg:'3'},{lot_id:'b',kg:'1'}],'3','1');
 assert.equal(x.ok,true);assert.equal(x.kg,4);assert.equal(x.cost,147.5);assert.equal(x.unitCost,36.875);
});
test('tri vrste i decimalni zarez',()=>{
 const x=recipePreview(lots,[{lot_id:'a',kg:'1,25'},{lot_id:'b',kg:'0,5'},{lot_id:'c',kg:'0,25'}],'2','0');
 assert.equal(x.ok,true);assert.equal(x.kg,2);
 assert.ok(Math.abs(x.cost-(470/12*1.25+15+5))<1e-10);
});
test('nedovoljno robe, duplikat, negativno, prazno i nesklad raspodjele se odbijaju',()=>{
 for(const items of [[{lot_id:'a',kg:'13'}],[{lot_id:'a',kg:'1'},{lot_id:'a',kg:'1'}],[{lot_id:'a',kg:'-1'}],[{lot_id:'a',kg:''}]]) assert.equal(recipePreview(lots,items,'2','0').ok,false);
 assert.equal(recipePreview(lots,[{lot_id:'a',kg:'2'}],'1','0').ok,false);
});
test('preciznost: grami i feningi',()=>{
 assert.equal(scaled('0,008',3),8);assert.equal(scaled('2,20',2),220);
 for(const bad of ['-1','NaN','Infinity','0.0001','','1e4']) assert.equal(scaled(bad,3),null);
});
test('ponderisani prosjek ostavlja stari lager i dodaje samo novu mješavinu',()=>{
 assert.equal(averageCost(2,47,4,38.5),41.333333333333336);
 assert.equal(averageCost(0,47,4,38.5),38.5);
 assert.throws(()=>averageCost(-1,47,4,38.5));
});
