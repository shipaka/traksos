import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readShopSuppliedReference} from '../../web/src/shopSuppliedReferenceView.ts';

const snapshot=JSON.parse(readFileSync(new URL('../src/shop-data/supplied-exact-references.json',import.meta.url),'utf8'));
const entry={brand:'TangDe',article:'TD04-63-111AA-126535',name:'Фара',category:'light'};
const response=(reference:unknown)=>({catalogReferenceVersion:1,catalogReferences:[reference],page:0,offersEnabled:false});

test('all supplied catalogue projections render as reference DTOs, including original Cyrillic and compounds',()=>{
  assert.equal(snapshot.entries.length,43);
  for(const {brand,article,name,category} of snapshot.entries){
    const reference={brand,article,name,category};
    assert.deepEqual(readShopSuppliedReference(response(reference),0),reference,article);
  }
});

test('a malformed or differently scoped response cannot become a supplied reference card',()=>{
  for(const raw of [null,[],{}, {...response(entry),catalogReferenceVersion:0},
    {...response(entry),offersEnabled:true}, {...response(entry),page:1},
    {...response(entry),catalogReferences:[entry,entry]},
    response({...entry,price:0}),response({...entry,id:'not-a-product'}),
    response({...entry,article:'TD0463111AA126535'}),
    response({...entry,article:'XW8-ZZZ61-ZJG012345'}),
    response({...entry,article:'VIN: XW8-ZZZ61-ZJG012345'}),
    response({...entry,brand:'LUZAR'}),
    response({...entry,name:'VIN XW8-ZZZ61-ZJG012345'}),
    response({...entry,name:'Фара\u200b'}),response({...entry,article:'LFh\n08B4'}),
    response({...entry,name:'x'.repeat(251)}),
  ])assert.equal(readShopSuppliedReference(raw,0),null,JSON.stringify(raw));
  assert.deepEqual(readShopSuppliedReference(response(entry),0),entry);
});
