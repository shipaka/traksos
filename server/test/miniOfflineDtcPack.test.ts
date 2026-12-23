import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {registerMiniSubscriptions} from '../src/services/miniSubscriptions.ts';
import {dtcRevision,type DtcContent,type DtcApplicability} from '../src/domain/sharedDtcCatalog.ts';
import type {Ctx,Router} from '../src/http/router.ts';
import type {Db} from '../src/db/index.ts';

test('Mini offline endpoint scopes and bounds an entitled driver package without leaking details',async()=>{
  const flags=['MINI_SUBSCRIPTIONS_ENABLED','MINI_TECHBASE_OFFLINE_DTC_ENABLED'] as const;
  const before=flags.map(k=>process.env[k]);
  process.env[flags[0]]='true';delete process.env[flags[1]];
  const routes=new Map<string,(c:Ctx)=>Promise<unknown>>();
  const router={get(path:string,_auth:boolean,handler:(c:Ctx)=>Promise<unknown>){routes.set(path,handler);},post(){},delete(){},put(){},patch(){}};
  const token='a'.repeat(64), account='account-test', owner='test-owner';
  const expires=new Date(Date.now()+60_000);
  const scope={id:'scope',vehicle_kind:'truck',vehicle_make:'Brand',vehicle_model:'Model',generation:'G1',year_from:2012,year_to:2014,component_variant:'V1',system_name:'System',evidence_url:'https://example.test/evidence'} satisfies DtcApplicability;
  function row(code:string,overrides:Partial<DtcApplicability>={},audience='driver'){
    const a={...scope,...overrides};
    const d:DtcContent={protocol:'OEM',make:'Brand',ecu:'ECU',code,title_en:'Example',title_ru:'Короткая подпись',
      detail_en:'premium sentinel',detail_ru:'premium sentinel',source_url:'https://example.test/record',source_license:'reviewed',
      review_state:'approved',applicability:[a]};
    const {id,...association}=a;
    const {applicability:_,...record}=d;
    return {...record,...association,applicability_id:id,audience,permission_basis:'test',content_sha256:dtcRevision(d)};
  }
  let queryResult=[row('A'),row('B',{component_variant:'V2'}),row('C',{generation:'G2'}),row('D',{year_to:2012}),row('E',{},'master')];
  let sub={owner_id:owner,account_id:account,expires_at:expires,revoked_at:null as Date|null};
  let catalogQueries=0;
  const q={
    async one(sql:string,params:unknown[]){
      if(sql.includes('select owner_id'))return params[0]===createHash('sha256').update(token).digest('hex')?{owner_id:owner}:null;
      if(sql.includes('select id from users'))return {id:owner};
      if(sql.includes('select * from mini_subscriptions'))return sub;
      if(sql.includes('select roles from users'))return {roles:['client']};
      throw Error('unexpected one');
    },
    async query(sql:string,params:unknown[]){
      catalogQueries++;
      assert.match(sql,/limit 4097/);
      assert.match(sql,/lower\(v\.component_variant\)=\$6/);
      assert.deepEqual(params,['driver','truck','brand','model',2013,'v1','g1']);
      return queryResult;
    }
  };
  const db={tx<T>(f:(value:typeof q)=>T){return f(q);}};
  try{
    registerMiniSubscriptions(router as unknown as Router,db as unknown as Db);
    const handler=routes.get('/api/mini/techbase/offline-dtc')!;
    const selector='kind=truck&make=Brand&model=Model&year=2013&variant=V1&generation=G1';
    const get=async(k=token,s=selector)=>handler({headers:{'x-mini-subscription-key':k},query:new URLSearchParams(s)} as unknown as Ctx);
    await assert.rejects(get(),{status:404});
    process.env[flags[1]]='true';
    await assert.rejects(get(''),{status:403});
    await assert.rejects(get(token,selector+'&variant=V1'),{status:400});
    await assert.rejects(get(token,selector.replace('V1','*')),{status:400});
    assert.equal(catalogQueries,0);
    const pack=await get() as Record<string,unknown>;
    assert.equal(pack.schema,1);assert.equal(pack.accountId,account);assert.equal(pack.expiresAt,expires.getTime());
    assert.match(String(pack.version),/^[a-f0-9]{64}$/);
    assert.deepEqual(pack.records,[{protocol:'OEM',make:'Brand',ecu:'ECU',code:'A',title:'Короткая подпись'}]);
    assert.doesNotMatch(JSON.stringify(pack),/premium sentinel|https:\/\//);
    queryResult.reverse();
    assert.deepEqual(await get(),pack);
    queryResult=[];
    await assert.rejects(get(),{status:404});
    queryResult=Array(4097).fill(row('A'));
    await assert.rejects(get(),{status:409});
    sub={...sub,revoked_at:new Date()};
    await assert.rejects(get(),{status:403});
    sub={...sub,revoked_at:null,expires_at:new Date(0)};
    await assert.rejects(get(),{status:403});
  }finally{
    flags.forEach((f,i)=>{if(before[i]===undefined)delete process.env[f];else process.env[f]=before[i];});
  }
});
