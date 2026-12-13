import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import {SettingsService} from '../src/services/settings.ts';
import {ReferralService} from '../src/services/referral.ts';
import type {Notifier} from '../src/services/notify.ts';

test('settlement reads cold settings using the held connection, not an exhausted pool',{timeout:15000},async()=>{
  const t=await setup();
  // Ten live transactions exhaust the configured pool before settings are read.
  let entered=0,unblock!:()=>void;
  const barrier=new Promise<void>(resolve=>{unblock=resolve;});
  let timer:ReturnType<typeof setTimeout>;
  const watchdog=new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error('No connection left for a nested pool checkout')),10000);});
  const settings=new SettingsService(t.db);
  const referral=new ReferralService(t.db,settings,{} as Notifier,t.clock.now);
  try{
    const user=await t.login('+79996667234','client');
    // Expiration lookup and notification must use the same transaction.
    const grant=()=>t.db.tx(q=>referral.grant(q,{userId:user.id,amount:200,kind:'welcome',note:'Изолированный тест баллов'}));
    const real=t.db.query;
    let globalReads=0;
    t.db.query=async (...args:Parameters<typeof t.db.query>)=>{
      globalReads++;
      throw new Error('Settlement attempted a second pool read: '+String(args[0]));
    };
    try{
      assert.equal(await grant(),200);
      const reads=Promise.all(Array.from({length:10},()=>t.db.tx(async q=>{
        ++entered;if(entered===10)unblock();
        await barrier;
        const fees=await settings.get('fees',q);
        const snapshot=await settings.all(q);
        assert.equal(fees.clientFeePct,snapshot.fees.clientFeePct);
        assert.ok(Number.isFinite(snapshot.referral.clientSpendCapPct));
        assert.equal((await referral.available(user.id,100_000,q)).balance,200);
        assert.equal((await referral.clientAvailable(user.id,100_000,5_000,q)).balance,200);
      })));
      await Promise.race([reads,watchdog]);
      assert.equal(globalReads,0);
    }finally{t.db.query=real;}
  }finally{clearTimeout(timer!);await t.close();}
});
