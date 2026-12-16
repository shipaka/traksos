import {test} from 'node:test';
import assert from 'node:assert/strict';
import {supplierPriceSeries,plotPricePoints,supplierDuration} from '../src/shopSupplierPresentation.ts';
const base={supplierCode:'autokontinent',article:'A1',brand:'TEST',warehouse:'A',sourceNote:'Документ',availability:'unknown'};
const row=(id,time,price,extra={})=>({...base,id,observedAt:time,priceKopecks:price,...extra});
test('price history keeps supplier, warehouse and article identities separate',()=>{
 const rows=[row('b','2026-12-15T10:00:00Z',120000),row('a','2026-12-14T10:00:00Z',110000),row('c','2026-12-16T10:00:00Z',null),
 row('d','2026-12-16T10:00:00Z',105000,{warehouse:'B'}),row('e','2026-12-16T10:00:00Z',115000,{supplierCode:'other'}),row('f','2026-12-16T10:00:00Z',80000,{article:'A2'}),row('g','2026-12-16T10:00:00Z',90000,{brand:'OTHER'})];
 const series=supplierPriceSeries(rows);
 assert.equal(series.length,5);
 assert.deepEqual(series[0].points.map(x=>[x.id,x.price]),[['a',110000],['b',120000]]);
 assert.equal(series.flatMap(x=>x.points).length,6);
});
test('one observation and equal price/time ranges do not generate non-finite graph coordinates',()=>{
 const p={id:'a',time:100,price:100};
 assert.deepEqual(plotPricePoints([]),[]);
 assert.deepEqual(plotPricePoints([p]),[{x:140,y:35}]);
 const same=plotPricePoints([p,{...p,id:'b'}]);
 assert.ok(same.every(x=>Number.isFinite(x.x)&&Number.isFinite(x.y)));
 const uneven=plotPricePoints([p,{id:'b',time:200,price:200},{id:'c',time:500,price:100}]);
 assert.ok(uneven[1].x<140);
 assert.ok(uneven[1].y<uneven[0].y);
});
test('unknown durations stay unknown and zero is a valid measured interval',()=>{
 assert.equal(supplierDuration(null,0),'Нет данных');
 assert.equal(supplierDuration(0,0),'Нет данных');
 assert.equal(supplierDuration(0,1),'0 мин · 1 набл.');
 assert.equal(supplierDuration(90,2),'1,5 ч · 2 набл.');
});
