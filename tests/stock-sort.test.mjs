import assert from 'node:assert/strict';
import test from 'node:test';
import { stockList } from '../lib/stock-sort.ts';

const rows = Object.freeze([
  Object.freeze({ location: 'bar', name: 'Voda', quantity: '10' }),
  Object.freeze({ location: 'bar', name: 'Kafa', quantity: 6.08 }),
  Object.freeze({ location: 'bar', name: 'Jelen', quantity: '2' }),
  Object.freeze({ location: 'bar', name: 'Cola', quantity: 0 }),
  Object.freeze({ location: 'bar', name: 'Fanta', quantity: -1 }),
  Object.freeze({ location: 'bar', name: 'Bavaria', quantity: 2 }),
  Object.freeze({ location: 'storage', name: 'Voda', quantity: 1 }),
  Object.freeze({ location: 'storage', name: 'Jelen', quantity: 100 }),
  Object.freeze({ location: 'storage', name: 'Cola', quantity: 20 }),
]);
const names = list => list.map(r => r.name);

test('šank: brojčano sortiranje opadajuće i rastuće, uključujući nulu i negativno stanje', () => {
  assert.deepEqual(names(stockList(rows, 'bar', '', 'quantity-desc')), ['Voda', 'Kafa', 'Bavaria', 'Jelen', 'Cola', 'Fanta']);
  assert.deepEqual(names(stockList(rows, 'bar', '', 'quantity-asc')), ['Fanta', 'Cola', 'Bavaria', 'Jelen', 'Kafa', 'Voda']);
});
test('magacin: zasebno sortiranje u oba smjera', () => {
  assert.deepEqual(names(stockList(rows, 'storage', '', 'quantity-desc')), ['Jelen', 'Cola', 'Voda']);
  assert.deepEqual(names(stockList(rows, 'storage', '', 'quantity-asc')), ['Voda', 'Cola', 'Jelen']);
});
test('pretraga radi uz sortiranje, bez miješanja lagera', () => {
  assert.deepEqual(names(stockList(rows, 'bar', 'A', 'quantity-desc')), ['Voda', 'Kafa', 'Bavaria', 'Cola', 'Fanta']);
  assert.deepEqual(names(stockList(rows, 'storage', 'A', 'quantity-asc')), ['Voda', 'Cola']);
});
test('abecedni poredak i prazni rezultati; originalni podaci ostaju netaknuti', () => {
  assert.deepEqual(names(stockList(rows, 'bar', '', 'name')), ['Bavaria', 'Cola', 'Fanta', 'Jelen', 'Kafa', 'Voda']);
  assert.deepEqual(stockList(rows, 'bar', 'nepostojeće', 'quantity-desc'), []);
  assert.equal(rows[0].name, 'Voda');
  assert.equal(rows[0].quantity, '10');
});
test('neispravne količine ne remete redoslijed validnih količina', () => {
  const bad = [{ location: 'bar', name: 'Nepoznato', quantity: '—' }, ...rows];
  for (const order of ['quantity-desc', 'quantity-asc']) {
    assert.equal(stockList(bad, 'bar', '', order).at(-1).name, 'Nepoznato');
  }
});
