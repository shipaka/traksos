import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setup } from './helpers.ts';
import { OrderPartsRecommendations } from '../src/services/orderPartsRecommendations.ts';
import type { AuthUser } from '../src/http/router.ts';

test('real PG: scoped recommendation history, exact review, concurrent retry and revocation', async ()=>{
  const t=await setup();
  try {
    const user=async(phone:string,role:string):Promise<AuthUser>=>{
      const row=await t.db.one<AuthUser>("insert into users(phone,roles) values($1,array[$2]::text[]) returning id,phone,name,roles,status,owner_id",[phone,role]);
      return row!;
    };
    const payer=await user('+79991230001','client'), master=await user('+79991230002','master');
    const other=await user('+79991230003','client'), otherMaster=await user('+79991230004','master');
    const vehicle=(await t.db.one<{id:string}>("insert into vehicles(owner_id,brand) values($1,'MAN') returning id",[payer.id]))!.id;
    const otherVehicle=(await t.db.one<{id:string}>("insert into vehicles(owner_id,brand) values($1,'DAF') returning id",[other.id]))!.id;
    const order=(await t.db.one<{id:string}>("insert into orders(client_id,created_by,vehicle_id,service,performer_id,status,accepted_at) values($1,$1,$2,'electric',$3,'working',now()) returning id",[payer.id,vehicle,master.id]))!.id;
    const svc=new OrderPartsRecommendations(t.db);
    const initial={id:randomUUID(),orderId:order,revision:1,rows:[{id:randomUUID(),vehicleId:vehicle,name:'Фильтр',quantity:1,purpose:'Замена'}]};
    await assert.rejects(svc.submit(otherMaster,order,initial));
    await assert.rejects(svc.submit(payer,order,initial));
    await assert.rejects(svc.submit(master,order,{...initial,rows:[{...initial.rows[0],vehicleId:otherVehicle}]}));
    const a=await Promise.all([svc.submit(master,order,initial),svc.submit(master,order,initial)]);
    assert.deepEqual(a.map(x=>x.replayed).sort(),[false,true]);
    await assert.rejects(svc.current(other,order));
    await assert.rejects(svc.decide(master,order,{proposalId:initial.id,revision:1,rows:[]}));
    const decision={proposalId:initial.id,revision:1,rows:[{id:initial.rows[0].id,decision:'accept'}]};
    const reviews=await Promise.all([svc.decide(payer,order,decision),svc.decide(payer,order,decision)]);
    assert.deepEqual(reviews.map(x=>x.replayed).sort(),[false,true]);
    await assert.rejects(svc.decide(payer,order,{...decision,rows:[{id:initial.rows[0].id,decision:'reject'}]}),/parts_review_already_recorded/);
    const next={...initial,revision:2,rows:[{...initial.rows[0],quantity:2}]};
    await svc.submit(master,order,next);
    assert.equal((await svc.current(payer,order))?.decisions,null);
    await assert.rejects(svc.decide(payer,order,decision),/parts_stale_revision/);
    assert.equal((await t.db.query('select revision from order_parts_recommendation_revisions where order_id=$1',[order])).length,2);
    assert.equal((await t.db.query('select revision from order_parts_recommendation_reviews where order_id=$1',[order])).length,1);
    assert.deepEqual(await t.db.one('select status,work_amount from orders where id=$1',[order]),{status:'working',work_amount:null});
    await t.db.query("update users set roles=array['client'] where id=$1",[master.id]);
    await assert.rejects(svc.current(master,order));
    await t.db.query("update users set roles=array['master'] where id=$1",[master.id]);
    await t.db.query("update orders set performer_id=$2,accepted_at=accepted_at+interval '1 second' where id=$1",[order,otherMaster.id]);
    await assert.rejects(svc.current(otherMaster,order),/parts_assignment_changed/);
    await assert.rejects(svc.current(payer,order),/parts_assignment_changed/);
    await assert.rejects(svc.current(master,order));
  } finally { await t.close(); }
});
