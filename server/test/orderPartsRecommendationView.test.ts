import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {decodePartsView} from '../../web/src/screens/orderPartsRecommendationView.ts';

function fixture(){
  const orderId=randomUUID(),vehicleId=randomUUID();
  const rows=[{id:randomUUID(),vehicleId,name:'Фильтр',quantity:1,purpose:'Замена'},
    {id:randomUUID(),vehicleId,name:'Ремень',article:'ABC-123',quantity:2,purpose:'Ремонт'}];
  const recommendation={id:randomUUID(),orderId,revision:2,rows};
  const decisions=rows.map((row,i)=>({id:row.id,decision:i===0?'accept':'reject'}));
  const decode=(value:unknown)=>decodePartsView(value,orderId,vehicleId);
  return {orderId,vehicleId,rows,recommendation,decisions,decode};
}
test('parts read model distinguishes empty, pending and decided current snapshots',()=>{
  const {decode,recommendation,decisions}=fixture();
  assert.equal(decode({current:null}),null);
  assert.deepEqual(decode({current:{recommendation,decisions:null}}),{recommendation,decisions:null});
  assert.deepEqual(decode({current:{recommendation,decisions}}),{recommendation,decisions});
  assert.deepEqual(decode({current:{recommendation,decisions:[...decisions].reverse()}}),{recommendation,decisions:[...decisions].reverse()});
});
test('parts read model fails closed on foreign scope, duplicates and unsupported claims',()=>{
  const {decode,recommendation,rows}=fixture();
  const invalid=[
    {...recommendation,orderId:randomUUID()},
    {...recommendation,revision:0},
    {...recommendation,rows:[{...rows[0],vehicleId:randomUUID()}]},
    {...recommendation,rows:[rows[0],rows[0]]},
    {...recommendation,rows:[{...rows[0],quantity:0}]},
    {...recommendation,rows:[{...rows[0],quantity:1.5}]},
    {...recommendation,rows:[{...rows[0],name:' '}]},
    {...recommendation,rows:[{...rows[0],article:''}]},
    {...recommendation,rows:[{...rows[0],price:100}]},
    {...recommendation,rows:[{...rows[0],installed:true}]},
    {...recommendation,rows:[]},
  ];
  for(const value of invalid) assert.throws(()=>decode({current:{recommendation:value,decisions:null}}),/invalid_parts_view/);
});
test('parts read model rejects incomplete, duplicated, unknown and malformed decisions',()=>{
  const {decode,recommendation,decisions}=fixture();
  for(const value of [[],[decisions[0]],[decisions[0],decisions[0]],
    [decisions[0],{...decisions[1],id:randomUUID()}],
    [decisions[0],{...decisions[1],decision:'purchased'}],
    [decisions[0],{...decisions[1],payment:true}]]){
    assert.throws(()=>decode({current:{recommendation,decisions:value}}),/invalid_parts_view/);
  }
  for(const value of [null,{},[],{current:undefined},{current:null,extra:true},
    {current:{recommendation}},{current:{recommendation,decisions:null,price:10}}]){
    assert.throws(()=>decode(value),/invalid_parts_view/);
  }
});
