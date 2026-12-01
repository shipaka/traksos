import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Queryable,Db} from '../src/db/index.ts';
import {isDirectoryEntranceId,directoryEntranceVisible,directoryEntranceFingerprint,applyDirectoryEntrance,type DirectoryEntranceSnapshot} from '../src/services/stoDirectoryEntranceSource.ts';
import {StoEntranceCorrections} from '../src/services/stoEntranceCorrections.ts';
import {Router,type AuthUser} from '../src/http/router.ts';
import {registerStoEntranceCorrectionRoutes} from '../src/http/stoEntranceCorrectionRoutes.ts';
import {decodeEntranceAck,decodeEntranceMine,directoryEntranceId} from '../../web/src/stoEntranceCorrectionView.ts';

const id='directory:synthetic-site';
const uuid='11111111-1111-4111-8111-111111111111';
const site:DirectoryEntranceSnapshot={id,name:'СТО',address:'Адрес въезда',lat:59.9,lng:30.3,
  state:'published',revision:3,source_reuse_checked:true,location_checked:true};
const decision={decision:'approve' as const,point:{lat:59.91,lng:30.31},source:'site_visit' as const,
  reference:'Акт осмотра 123',note:'Въезд проверен',confirmed:true as const};
test('directory target uses actual namespace, publication rights and valid map coordinate range',()=>{
  assert.equal(isDirectoryEntranceId(id),true);
  assert.equal(directoryEntranceId(id),true);
  for(const x of [uuid,'directory:','directory:UPPER','directory:x/y','directory:'+('x'.repeat(120))]){
    assert.equal(isDirectoryEntranceId(x),false);assert.equal(directoryEntranceId(x),false);
  }
  assert.equal(directoryEntranceVisible(site),true);
  for(const patch of [{state:'draft'},{state:'hidden'},{source_reuse_checked:false},{location_checked:false},{lat:null},{lat:86},{revision:0}]){
    assert.equal(directoryEntranceVisible({...site,...patch}),false);
  }
});
test('exact canonical revision prevents ABA and changed proof or location',()=>{
  const base=directoryEntranceFingerprint(site);
  for(const patch of [{revision:4},{state:'hidden'},{lat:59.91},{location_checked:false},{name:'Другой объект'}])
    assert.notEqual(directoryEntranceFingerprint({...site,...patch}),base);
  assert.equal(directoryEntranceFingerprint({...site}),base);
});
test('directory correction only changes allowed coordinates/review metadata with revision predicate',async()=>{
  let sql='',params:unknown[]=[];
  const q={one:async(s:string,p:unknown[])=>{sql=s;params=p;return {id};}} as unknown as Queryable;
  await applyDirectoryEntrance(q,site,decision,uuid);
  assert.deepEqual(params,[id,3,59.91,30.31,uuid]);
  const set=sql.split(' where ')[0];
  assert.ok(set.includes('revision=revision+1'));
  assert.ok(set.includes('geocode_source=null'));
  for(const field of ['state=','source_reuse_checked=','location_checked=','phone=','category=','name=','address='])
    assert.ok(!set.includes(field));
  assert.ok(sql.includes("revision=$2 and state='published' and source_reuse_checked and location_checked"));
  await assert.rejects(applyDirectoryEntrance(q,{...site,state:'hidden'},decision,uuid),{status:409});
  await assert.rejects(applyDirectoryEntrance(q,site,{...decision,point:{lat:86,lng:30}},uuid),{status:400});
  await assert.rejects(applyDirectoryEntrance({one:async()=>null} as unknown as Queryable,site,decision,uuid),{status:409});
});
test('external routes independently disabled; partner and directory IDs cannot cross namespaces',async()=>{
  const db=new Proxy({},{get(){throw Error('must not access DB');}}) as Db;
  const service=new StoEntranceCorrections(db,true,false);
  const user={id:uuid,roles:['client'],status:'active',phone:'',name:null,owner_id:null} as AuthUser;
  await assert.rejects(service.submit(user,id,uuid,{point:decision.point}),{status:400});
  const router=new Router();
  registerStoEntranceCorrectionRoutes(router,service,true,false);
  assert.equal(router.match('POST','/api/sto-directory/'+id+'/entrance-corrections'),null);
  const directoryRouter=new Router();
  registerStoEntranceCorrectionRoutes(directoryRouter,new StoEntranceCorrections(db,true,true),true,true);
  assert.ok(directoryRouter.match('GET','/api/sto-directory/'+id+'/entrance-correction-capability'));
  assert.ok(directoryRouter.match('POST','/api/sto-directory/'+id+'/entrance-corrections'));
  const cross=directoryRouter.match('POST','/api/sto-directory/'+uuid+'/entrance-corrections')!;
  assert.throws(()=>cross.route.handler({params:cross.params,user,body:{}}),{status:400});
  const partner=directoryRouter.match('POST','/api/services/'+id+'/entrance-corrections')!;
  assert.throws(()=>partner.route.handler({params:partner.params,user,body:{}}),{status:400});
});
test('UI acknowledgement remains bound to exact catalog namespace and id',()=>{
  const ack={id:uuid,centerId:id,status:'pending',createdAt:'2026-12-01T04:30:00Z',decidedAt:null};
  assert.deepEqual(decodeEntranceAck(ack,id),ack);
  assert.equal(decodeEntranceAck(ack,uuid),null);
  assert.throws(()=>decodeEntranceMine([ack],uuid));
  assert.deepEqual(decodeEntranceMine([ack],id),[ack]);
});
