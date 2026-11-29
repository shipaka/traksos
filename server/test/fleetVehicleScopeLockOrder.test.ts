import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import type {Db,Queryable,Row} from '../src/db/index.ts';
import {FleetOrganizationInvitations} from '../src/services/fleetOrganizationInvitations.ts';
import {FleetOrganizationVehicleScope} from '../src/services/fleetOrganizationVehicleScope.ts';

function signal(){
  let done!:()=>void;
  const ready=new Promise<void>(resolve=>{done=resolve;});
  return {ready,done};
}
async function bounded(p:Promise<void>){
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    await Promise.race([p,new Promise<never>((_,reject)=>{
      timer=setTimeout(()=>reject(new Error('lock-order barrier not reached')),8000);
    })]);
  }finally{if(timer)clearTimeout(timer);}
}

test('scope grant and detail lock vehicle before account, with no deadlock retry',{timeout:60000},async()=>{
  const t=await setup();
  try{
    assert.equal(t.db.driver,'pg','requires PostgreSQL with separate connections');
    const owner=await t.login('+79996664111'),mechanic=await t.login('+79996664112','driver');
    const car=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},owner.token));
    const org=(await t.db.one<{id:string}>('insert into fleet_organizations(created_by) values ($1) returning id',[owner.id]))!.id;
    await t.db.query("insert into fleet_organization_memberships(organization_id,user_id,member_role,granted_by) values ($1,$2,'owner',$2)",[org,owner.id]);
    const invites=new FleetOrganizationInvitations(t.db);
    const invitation=await invites.create(owner.id,org,mechanic.id,'mechanic',3600);
    const {membershipId}=await invites.accept(mechanic.id,invitation.id);

    for(const operation of ['grant','read'] as const){
      const locked=signal(),attempted=signal();
      let competingAttempts=0,scopeAttempts=0;
      const observed:Db={...t.db,tx:fn=>t.db.tx(async q=>{
        scopeAttempts++;
        await q.query("set local lock_timeout='4s'");
        const wrapped:Queryable={
          query:q.query,
          one:async <T=Row>(sql:string,params?:unknown[])=>{
            if(sql.includes('from vehicles')&&sql.includes('for share'))attempted.done();
            return q.one<T>(sql,params);
          },
        };
        return fn(wrapped);
      })};
      const scope=new FleetOrganizationVehicleScope(observed);
      // Competing legacy-style transaction: hold vehicle, then acquire owner account.
      // If the scope already holds the owner account, this creates the old lock cycle.
      const competitor=t.db.tx(async q=>{
        competingAttempts++;
        await q.query("set local lock_timeout='4s'");
        await q.one('select id from vehicles where id=$1 for update',[car.id]);
        locked.done();
        await bounded(attempted.ready);
        await q.one('select id from users where id=$1 for update',[owner.id]);
      });
      const request=(async()=>{
        await bounded(locked.ready);
        return operation==='grant'
          ?scope.grant(owner.id,org,membershipId,car.id)
          :scope.readTechnicalVehicle(mechanic.id,org,car.id);
      })();
      const [competed,result]=await Promise.allSettled([competitor,request]);
      if(competed.status==='rejected')throw competed.reason;
      if(result.status==='rejected')throw result.reason;
      assert.equal(competingAttempts,1,'competing transaction must not require deadlock retry');
      assert.equal(scopeAttempts,1,'scope transaction must not require deadlock retry');
    }
    assert.equal((await new FleetOrganizationVehicleScope(t.db).readTechnicalVehicle(mechanic.id,org,car.id)).id,car.id);
  }finally{await t.close();}
});
