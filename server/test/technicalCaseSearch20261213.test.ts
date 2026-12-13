import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';

test('approved repair case search matches separate literal terms and reports a real next row',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const base='/api/tech/repair-cases';
    async function read(s:string){
      const response=await t.api('GET',base+'?q='+encodeURIComponent(s),undefined,admin.token);
      assert.equal(response.status,200);
      return response.body;
    }
    assert.deepEqual(await read(''),{items:[],hasMore:false,requestIdentity:true});
    await t.db.query(`insert into technical_repair_cases (author_id,make,model,ecu,code,symptoms,checks_performed,verified_fix,review_state)
      select $1,'Scania','R','EMS','QA' || n,'Первая строка' || chr(10) || 'Вторая строка','Учебная проверка','Учебный результат','approved'
      from generate_series(1,30) n`,[admin.id]);
    assert.equal((await read('Scania   R EMS')).items.length,30);
    assert.equal((await read('Scania')).hasMore,false);
    await t.db.query(`insert into technical_repair_cases (author_id,make,model,ecu,code,symptoms,checks_performed,verified_fix,review_state)
      values ($1,'Scania','R','EMS','QA31','Учебный текст','Учебная проверка','Учебный результат','approved'),
             ($1,'Scania','R','EMS','QA_PENDING','Учебный текст','Учебная проверка','Учебный результат','pending')`,[admin.id]);
    const capped=await read('Scania R');
    assert.equal(capped.items.length,30);
    assert.equal(capped.items[0].code,'QA31');
    assert.equal(capped.hasMore,true);
    const exact=await read('QA30');assert.equal(exact.items.length,1);assert.equal(exact.hasMore,false);
    assert.equal(exact.items[0].symptoms,'Первая строка\nВторая строка');
    assert.equal((await read('Scania DAF')).items.length,0);
    assert.equal((await read('%')).items.length,0);
    assert.equal((await read('QA_PENDING')).items.length,0);
  }finally{await t.close();}
});
