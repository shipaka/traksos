import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import {SettingsService} from '../src/services/settings.ts';

test('settlement reads cold settings using the held connection, not an exhausted pool',{timeout:15000},async()=>{
  const t=await setup();
  // Ten live transactions exhaust the configured pool before settings are read.
  let entered=0,unblock!:()=>void;
  const barrier=new Promise<void>(resolve=>{unblock=resolve;});
  let timer:ReturnType<typeof setTimeout>;
  const watchdog=new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error('No connection left for a nested pool checkout')),10000);});
  const settings=new SettingsService(t.db);
  try{
    const real=t.db.query;
    let globalReads=0;
    t.db.query=async (...args:Parameters<typeof t.db.query>)=>{
      globalReads++;
      throw new Error('Settlement attempted a second pool read: '+String(args[0]));
    };
    try{
      const reads=Promise.all(Array.from({length:10},()=>t.db.tx(async q=>{
        ++entered;if(entered===10)unblock();
        await barrier;
        const fees=await settings.get('fees',q);
        const snapshot=await settings.all(q);
        assert.equal(fees.clientFeePct,snapshot.fees.clientFeePct);
        assert.ok(Number.isFinite(snapshot.referral.clientSpendCapPct));
      })));
      await Promise.race([reads,watchdog]);
      assert.equal(globalReads,0);
    }finally{t.db.query=real;}
  }finally{clearTimeout(timer!);await t.close();}
});
