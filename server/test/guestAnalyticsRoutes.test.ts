import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PUBLIC_HOME_TILES} from '../../web/src/guestCatalog.ts';
import {createGuestClickBinding,guestSectionForHref} from '../../web/src/guestAnalyticsRoutes.ts';
import {guestServiceIds} from '../../web/src/guestAnalytics.ts';

test('approved public tile routes are classified without conflating driver air with pneumatics',()=>{
  assert.deepEqual(PUBLIC_HOME_TILES.map(t=>guestSectionForHref(t.href)),['sos','driver_air','sto','ecu','parts','insurance']);
  for(const key of ['van','tow','consult','inspection'])assert.equal(guestSectionForHref('#/explore/'+key),key);
  for(const path of [null,'#/login','#/explore/air?phone=x','#/explore/unknown','https://example.test/#/explore/tow','#/explore/tow/123','constructor','#/explore/tech'])assert.equal(guestSectionForHref(path),null);
  assert.ok(guestServiceIds.includes('air'));
  assert.ok(guestServiceIds.includes('driver_air'));
});
test('real public destination clicks only collect in an eligible consented guest home',async()=>{
  let hash='#/',eligible=true;
  const calls:{action:string;body:any}[]=[];
  const binding=createGuestClickBinding({
    eligible:()=>eligible,currentHash:()=>hash,randomId:randomUUID,now:()=>1000,
    post:async(action,body)=>{
      calls.push({action,body});
      if(action==='consent')return {sessionId:randomUUID(),expiresAt:new Date(5000).toISOString(),policyRevision:'v1'};
      return action==='events'?{status:'stored'}:{ok:true};
    },
  });
  assert.equal(binding.click('#/explore/tow'),false);
  assert.equal(calls.length,0);
  assert.equal(await binding.consent('v1'),true);
  assert.equal(binding.click('#/explore/air'),true);
  assert.equal(calls[1].action,'events');
  assert.equal(calls[1].body.events[0].serviceId,'driver_air');
  assert.equal(calls[1].body.events[0].kind,'click');
  assert.deepEqual(Object.keys(calls[1].body.events[0]).sort(),['chainId','eventId','kind','serviceId']);
  hash='#/explore/air';
  assert.equal(binding.click('#/explore/tow'),false);
  hash='#/';
  eligible=false;
  assert.equal(binding.click('#/explore/tow'),false);
  assert.equal(await binding.stop(),true);
  eligible=true;
  assert.equal(binding.click('#/explore/tow'),false);
  assert.equal(calls.at(-1)?.action,'revoke');
});
