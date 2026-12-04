import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('accountant assignment is addressed, read-only and bound to exact company invoice scopes',{timeout:60000},async()=>{
  const t=await setup({fleetStaffPilotEnabled:true});
  try{
    if(t.db.driver!=='pg')throw Error('Pilot requires PostgreSQL');
    const a=await t.login('+79996664701'),b=await t.login('+79996664702');
    const accountant=await t.login('+79996664703','driver'),stranger=await t.login('+79996664704','driver');
    const mechanic=await t.login('+79996664705','driver');
    const root='/api/fleet/staff';
    const api=(method:string,path:string,actor:typeof a,body?:unknown)=>t.api(method,path,body,actor.token);
    const org=async(actor:typeof a,inn:string)=>{
      const o=(await t.db.one<{id:string}>('insert into fleet_organizations(created_by) values ($1) returning id',[actor.id]))!.id;
      await t.db.query("insert into fleet_organization_memberships(organization_id,user_id,member_role,granted_by) values ($1,$2,'owner',$2)",[o,actor.id]);
      await t.db.query("insert into fleet_organization_legal_profiles(organization_id,revision,legal_kind,legal_name,inn,recorded_by) values ($1,1,'legal_entity','Fixture',$2,$3)",[o,inn,actor.id]);
      return o;
    };
    const oa=await org(a,'1234567890'),ob=await org(b,'1234567891');
    const pa=root+'/organizations/'+oa,pb=root+'/organizations/'+ob;
    const invoice=async(actor:typeof a,inn:string,num:string)=>{
      const o=(await t.db.one<{id:string}>("insert into orders(client_id,created_by,service,zone_id,status) values ($1,$1,'electric','spb','completed') returning id",[actor.id]))!.id;
      const p=(await t.db.one<{id:string}>("insert into payments(order_id,kind,method,amount,client_fee,total,status,provider,idempotency_key) values ($1,'work','invoice',1000000,50000,1050000,'pending','invoice',$2) returning id",[o,'staff-invoice-'+o]))!.id;
      await t.db.query("insert into tochka_invoice_documents(payment_id,order_id,invoice_number,buyer_inn,total_kopecks,status,created_by,buyer_snapshot,snapshot_payer_id) values ($1,$2,$3,$4,1050000,'issued',$5,$6,$5)",[p,o,num,inn,actor.id,{buyer:{taxCode:inn}}]);
      return p;
    };
    const bind=async(id:string,o:string,actor:typeof a)=>t.db.query('insert into fleet_organization_invoice_scopes(payment_id,organization_id,legal_revision,bound_by) values ($1,$2,1,$3)',[id,o,actor.id]);
    const good=await invoice(a,'1234567890','staff-a'),unbound=await invoice(a,'1234567890','staff-unbound');
    const wrongInn=await invoice(a,'1234567899','staff-wrong'),foreign=await invoice(b,'1234567891','staff-b');
    await bind(good,oa,a);await bind(wrongInn,oa,a);await bind(foreign,ob,b);
    assert.ok(unbound);
    const path=pa+'/accounting/invoices';
    assert.equal((await api('GET',path,accountant)).status,403);
    const invite=ok(await api('POST',pa+'/invite',a,{phone:'+79996664703',role:'accountant'}));
    assert.equal((await api('POST',root+'/invitations/'+invite.id+'/accept',stranger,{})).status,404);
    assert.equal(ok(await api('GET',root,accountant)).invitations[0].role,'accountant');
    const m=ok(await api('POST',root+'/invitations/'+invite.id+'/accept',accountant,{}));
    assert.equal(ok(await api('GET',root,accountant)).contexts[0].role,'accountant');
    assert.equal(ok(await api('GET',pa+'/manage',a)).employees[0].role,'accountant');
    const list=ok(await api('GET',path,accountant)).invoices;
    assert.equal(list.length,1);assert.equal(list[0].id,good);assert.equal(list[0].amountKopecks,'1050000');
    assert.deepEqual(Object.keys(list[0]).sort(),['id','invoiceNumber','amountKopecks','documentStatus','bankStatus','issuedAt'].sort());
    assert.equal((await api('GET',pb+'/accounting/invoices',accountant)).status,403);
    assert.equal((await api('GET',pa+'/vehicles',accountant)).status,403);
    assert.equal((await api('GET',pa+'/manage',accountant)).status,403);
    assert.equal((await api('POST',pa+'/invite',accountant,{phone:'+79996664704'})).status,403);
    assert.equal((await api('POST',path,accountant,{})).status,404);
    const mi=ok(await api('POST',pa+'/invite',a,{phone:'+79996664705',role:'mechanic'}));
    ok(await api('POST',root+'/invitations/'+mi.id+'/accept',mechanic,{}));
    assert.equal((await api('GET',path,mechanic)).status,403);
    ok(await api('POST',pa+'/members/'+m.membershipId+'/end',a,{reason:'Увольнение'}));
    assert.equal((await api('GET',path,accountant)).status,403);
    const second=ok(await api('POST',pb+'/invite',b,{phone:'+79996664703',role:'accountant'}));
    ok(await api('POST',root+'/invitations/'+second.id+'/accept',accountant,{}));
    assert.deepEqual(ok(await api('GET',pb+'/accounting/invoices',accountant)).invoices.map((i:any)=>i.id),[foreign]);
    assert.equal((await api('GET',path,accountant)).status,403);
    assert.ok(await t.db.one('select payment_id from tochka_invoice_documents where payment_id=$1',[good]));
    assert.deepEqual(await t.db.one('select roles,owner_id from users where id=$1',[accountant.id]),{roles:['driver'],owner_id:null});
  }finally{await t.close();}
});
