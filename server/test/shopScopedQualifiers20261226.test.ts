import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {modelSearch,scopedModelTerms} from '../src/services/shopModels.ts';
import {archivePage} from '../src/services/shopArchive.ts';
const card={brand:'Вольво',model:'FH12',year:1999,engine:'D12C'};
const terms=(q:string,v=card)=>{const m=modelSearch(q);assert.ok(m,q);return scopedModelTerms(m,v);};
test('scoped qualifier parser never strips a mismatched model, year, explicit engine or a bare article',()=>{
  assert.equal(terms('Volvo FH12 1999 фонарь'),'фонарь');
  assert.equal(terms('Volvo FH12 1999 г. фонарь'),'фонарь');
  assert.equal(terms('Volvo FH12 D12C фонарь'),'фонарь');
  assert.equal(terms('Volvo FH12 1999 D12C фонарь'),'фонарь');
  assert.equal(terms('Volvo FH12 D12C 1999 фонарь'),'фонарь');
  assert.equal(terms('фонарь Volvo FH12 1999 г. двигатель D12C'),'фонарь');
  assert.equal(terms('Volvo FH12 1998 фонарь'),undefined);
  assert.equal(terms('Volvo FH12 1998 г. фонарь'),undefined);
  assert.equal(terms('Volvo FH12 двигатель D13C фонарь'),undefined);
  assert.equal(terms('Volvo FH12 двигатель'),'двигатель');
  assert.equal(terms('Volvo FH12 двигатель в сборе'),'двигатель в сборе');
  assert.equal(terms('Volvo FH12 дизель фильтр',{...card,engine:'дизель'}),'дизель фильтр');
  assert.equal(terms('Volvo FH16 1999 г. фонарь'),undefined);
  assert.equal(terms('Volvo FH12 1999'),'1999');
  assert.equal(terms('Volvo FH12 D12C'),'D12C');
  assert.equal(terms('Volvo FH12 фонарь',{...card,model:'FH12 D12C'}),'фонарь');
  assert.equal(terms('Volvo FH12 фонарь',{...card,model:'FH12 D13C'}),undefined);
  assert.equal(terms('Volvo FH12 1999 г. 1999 г. фонарь'),undefined);
  assert.equal(archivePage('all','Volvo FH12 1999 г. фонарь',0,24).total,0);
});
test('real scoped HTTP results only use explicit reviewed fitments for current card facts',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001'),owner=await t.login('+79997111124','client'),stranger=await t.login('+79997111125','client');
    ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true},admin.token));
    const vehicle=ok(await t.api('POST','/api/vehicles',{brand:card.brand,model:card.model,year:card.year},owner.token));
    ok(await t.api('PATCH',`/api/vehicles/${vehicle.id}/details`,{vin:'TEST1234567890123',engine:card.engine},owner.token));
    const other=ok(await t.api('POST','/api/vehicles',{brand:'Вольво',model:'FH16',year:1999},owner.token));
    const product=async(article:string,name:string)=>ok(await t.api('POST','/api/admin/shop/products',{category:'light',article,brand:'Volvo',name,price:200000,stock:1},admin.token));
    const good=await product('Q-10001','Учебный фонарь'),wrong=await product('Q-10002','Учебный фонарь'),bare=await product('1999','Деталь номер 1999');
    const fit=async(ids:string[],id:string)=>{
      const path='/api/admin/shop/fitments',body={target:{kind:'vehicle',id},productIds:ids,original:false};
      const preview=ok(await t.api('POST',path,{...body,action:'preview'},admin.token));
      ok(await t.api('POST',path,{...body,action:'confirm',revision:preview.revision,evidence:'Учебный источник'},admin.token));
    };
    await fit([good.id,bare.id],vehicle.id);await fit([wrong.id],other.id);
    const search=(q:string,token=owner.token)=>t.api('GET',`/api/shop/search?category=light&vehicleId=${vehicle.id}&q=${encodeURIComponent(q)}`,undefined,token);
    for(const q of ['Volvo FH12 фонарь','Volvo FH12 1999 фонарь','Volvo FH12 1999 г. фонарь','Volvo FH12 D12C фонарь','Volvo FH12 1999 D12C фонарь','фонарь Volvo FH12 1999 г. двигатель D12C']){
      const body=ok(await search(q));assert.deepEqual(body.items.map((p:any)=>p.id),[good.id],q);
    }
    for(const q of ['Volvo FH12 1998 фонарь','Volvo FH12 двигатель D13C фонарь','Volvo FH16 фонарь'])assert.deepEqual(ok(await search(q)).items,[],q);
    assert.deepEqual(ok(await search('Volvo FH12 1999')).items.map((p:any)=>p.id),[bare.id]);
    assert.equal((await search('Volvo FH12 1999 г. фонарь',stranger.token)).status,403);
  }finally{await t.close();}
});
