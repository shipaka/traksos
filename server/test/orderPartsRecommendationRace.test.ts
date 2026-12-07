import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setup, ok } from './helpers.ts';

test('parts HTTP/PG: competing revisions and reviews serialize without changing the order', {timeout:60000}, async()=>{
  const t=await setup({orderPartsRecommendationsEnabled:true});
  try {
    const payer=await t.login('+79991230201'), master=await t.login('+79991230202','master');
    const vehicle=(await t.db.one<{id:string}>("insert into vehicles(owner_id,brand) values($1,'MAN') returning id",[payer.id]))!.id;
    const order=(await t.db.one<{id:string}>("insert into orders(client_id,created_by,vehicle_id,service,performer_id,status,accepted_at) values($1,$1,$2,'electric',$3,'working',now()) returning id",[payer.id,vehicle,master.id]))!.id;
    const path='/api/orders/'+order+'/parts-recommendation';
    const first={id:randomUUID(),orderId:order,revision:1,rows:[{id:randomUUID(),vehicleId:vehicle,name:'Фильтр',quantity:1,purpose:'Замена'}]};
    const submit=(value:unknown)=>t.api('POST',path+'/submit',value,master.token);
    const review=(revision:number,decision:'accept'|'reject')=>({proposalId:first.id,revision,rows:[{id:first.rows[0].id,decision}]});
    const decide=(value:unknown)=>t.api('POST',path+'/decide',value,payer.token);
    const current=async()=>ok(await t.api('GET',path,undefined,payer.token)).current;
    const initialOrder=await t.db.one('select status,work_amount from orders where id=$1',[order]);

    assert.equal((await submit(first)).status,200);
    const choices=[review(1,'accept'),review(1,'reject')];
    const outcomes=await Promise.all(choices.map(decide));
    assert.deepEqual(outcomes.map(x=>x.status).sort(),[200,409]);
    const chosen=choices[outcomes.findIndex(x=>x.status===200)];
    assert.deepEqual((await current()).decisions,chosen.rows);
    assert.equal(ok(await decide(chosen)).replayed,true);

    const alternatives=[2,3].map(quantity=>({...first,revision:2,rows:[{...first.rows[0],quantity}]}));
    const submissions=await Promise.all(alternatives.map(submit));
    assert.deepEqual(submissions.map(x=>x.status).sort(),[200,409]);
    const winner=alternatives[submissions.findIndex(x=>x.status===200)];
    assert.deepEqual((await current()).recommendation,winner);
    assert.equal((await current()).decisions,null);
    assert.equal(ok(await submit(winner)).replayed,true);

    const third={...winner,revision:3,rows:[{...winner.rows[0],quantity:4}]};
    const [approval,advance]=await Promise.all([decide(review(2,'accept')),submit(third)]);
    assert.equal(advance.status,200);
    assert.ok([200,409].includes(approval.status));
    const visible=await current();
    assert.deepEqual(visible.recommendation,third);
    assert.equal(visible.decisions,null);
    assert.equal((await decide(review(2,'accept'))).status,409);

    const versions=await t.db.query<{revision:number;rows:unknown}>('select revision,rows from order_parts_recommendation_revisions where order_id=$1 order by revision',[order]);
    assert.deepEqual(versions,[first,winner,third].map(x=>({revision:x.revision,rows:x.rows})));
    const reviews=await t.db.query<{revision:number;decisions:unknown}>('select revision,decisions from order_parts_recommendation_reviews where order_id=$1 order by revision',[order]);
    assert.deepEqual(reviews,approval.status===200
      ? [{revision:1,decisions:chosen.rows},{revision:2,decisions:review(2,'accept').rows}]
      : [{revision:1,decisions:chosen.rows}]);
    assert.deepEqual(await t.db.one('select status,work_amount from orders where id=$1',[order]),initialOrder);
    assert.equal((await t.db.query('select id from payments where order_id=$1',[order])).length,0);
  } finally {await t.close();}
});
