import test from 'node:test';import assert from 'node:assert/strict';import {parseFiscal,decimal,shiftDifference,sumFiscal} from '../lib/fiscal.ts';
const fixture=`За дан: 14.12.2026 00:00 - 22:21
00000001 KAFA ESPRESSO (A)
2,20 88,000 193,60
00000005 CAPPUCINO (A)
3,00 1,000 3,00
00000010 CAJ MENTA (A)
2,20 2,000 4,40
00000015 CEDEVITA NARANDZA (A)
2,50 1,000 2,50
00000019 CAPPY NARANDZA (A)
3,00 1,000 3,00
00000021 CAPPY JAGODA (A)
3,00 1,000 3,00
00000023 COCA COLA (A)
3,00 2,000 6,00
00000024 COCA COLA ZERO (A)
3,00 2,000 6,00
00000033 JELEN (A)
3,00 1,000 3,00
00000037 BAVARIA (A)
3,50 14,000 49,00
00000049 JEGERMEISTER 0.03 (A)
3,00 2,000 6,00
00000055 GUARANA (A)
3,00 2,000 6,00
00000065 MULTI SOLA (A)
3,00 1,000 3,00
00000130 CAJ KAMILICA (A)
2,20 1,000 2,20
00000510 VITINKA EX NARANDZA 0.25 (A)
2,50 2,000 5,00
00000513 VITINKA EX KRUSKA 0.25 (A)
2,50 1,000 2,50
00000522 SOLA LEDENI CAJ BRESKVA (A)
3,00 4,000 12,00
00000524 COCTA (A)
3,00 1,000 3,00
00000533 VITINKA EX ZMAJEVO VOCE (A)
2,50 1,000 2,50
Укупно: 315,70`;
test('transkripcija dostavljene fotografije: 19 šifara i 315,70 KM',()=>{const r=parseFiscal(fixture);assert.equal(r.rows.length,19);assert.equal(r.total,315.7);assert.equal(sumFiscal(r.rows),315.7);assert.equal(r.date,'2026-12-14');assert.equal(r.rows[0].qty,88);assert.deepEqual(r.warnings,[]);});
test('decimalni separator',()=>{assert.equal(decimal('88,000'),88);assert.equal(decimal('1.234,50'),1234.5);assert.ok(Number.isNaN(decimal('abc')));});
test('dnevni minus prva smjena',()=>{const r=shiftDifference([{code:'1',qty:50,amount:110},{code:'37',qty:6,amount:21}],parseFiscal(fixture).rows);assert.equal(r.find(x=>x.code==='1').qty,38);assert.equal(r.find(x=>x.code==='37').qty,8);assert.equal(sumFiscal(r),184.7);});
test('nepotpun ili manji dnevni izvještaj se odbija',()=>{assert.throws(()=>shiftDifference([{code:'1',qty:2,amount:4.4}],[{code:'1',qty:1,amount:2.2}]));assert.throws(()=>shiftDifference([{code:'1',qty:2,amount:4.4}],[]));});
test('duplikat OCR šifre označen',()=>{assert.ok(parseFiscal('00000001 A\n2,20 1,000 2,20\n00000001 A\n2,20 1,000 2,20\nUkupno: 4,40').warnings.includes('Duplikati šifara.'));});
