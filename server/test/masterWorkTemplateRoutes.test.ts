import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import {Router,type AuthUser} from '../src/http/router.ts';
import {registerMasterWorkTemplateRoutes} from '../src/http/masterWorkTemplateRoutes.ts';
import type {MasterWorkTemplates} from '../src/services/masterWorkTemplates.ts';

type Mutation=Awaited<ReturnType<MasterWorkTemplates['create']>>;
type ActiveList=Awaited<ReturnType<MasterWorkTemplates['list']>>;
type History=Awaited<ReturnType<MasterWorkTemplates['history']>>;
type ArchivePage=Awaited<ReturnType<MasterWorkTemplates['archived']>>;

test('opt-in template routes isolate accounts, validate input and preserve retry semantics',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const m=await t.login('+79996674411','master'),n=await t.login('+79996674412','master');
    const c=await t.login('+79996674413');
    const actor=(id:string,roles=['master']):AuthUser=>({id,roles,status:'active',phone:'',name:null,owner_id:null});
    const a=actor(m.id),b=actor(n.id),client=actor(c.id,['client']);
    const router=new Router(),path='/api/master/work-templates';
    assert.equal(router.match('GET',path),null);
    registerMasterWorkTemplateRoutes(router,t.db);
    const invoke=async<T=unknown>(method:string,url:string,user:AuthUser|null,body?:unknown,query=''):Promise<T>=>{
      const match=router.match(method,url);assert.ok(match);
      assert.deepEqual(match.route.auth,['master']);
      return await match.route.handler({user,body,params:match.params,query:new URLSearchParams(query)}) as T;
    };
    const key=randomUUID(),url=path+'/'+key,history=url+'/history',archive=url+'/archive';
    const draft={title:'Проверка пневматики',unit:'работа',quantityMilli:1000,referenceUnitPriceKopecks:null};
    const input={templateId:key,draft};
    await assert.rejects(invoke('GET',path,null),{status:403});
    await assert.rejects(invoke('GET',path,client),{status:403});
    await assert.rejects(invoke('GET',path,a,undefined,'ownerId='+n.id),{status:400});
    await assert.rejects(invoke('POST',path,a,{...input,ownerId:n.id}),{status:400});
    await assert.rejects(invoke('POST',path,a,{...input,draft:{...draft,amount:1}}),{status:400});
    await assert.rejects(invoke('POST',path,a,{...input,draft:{...draft,quantityMilli:'1000'}}),{status:400});
    await assert.rejects(invoke('POST',path,a,{...input,templateId:'invalid'}),{status:400});
    await assert.rejects(invoke('POST',path,a,input,'force=true'),{status:400});
    assert.equal((await invoke<Mutation>('POST',path,a,input)).replayed,false);
    assert.equal((await invoke<Mutation>('POST',path,a,input)).replayed,true);
    assert.equal((await invoke<ActiveList>('GET',path,a)).length,1);
    assert.deepEqual(await invoke('GET',path,b),[]);
    await assert.rejects(invoke('GET',history,b),{status:404});
    await assert.rejects(invoke('PUT',url,b,{expectedRevision:1,draft}),{status:404});
    await assert.rejects(invoke('POST',archive,b,{expectedRevision:1}),{status:404});
    const change={expectedRevision:1,draft:{...draft,quantityMilli:2000}};
    assert.equal((await invoke<Mutation>('PUT',url,a,change)).revision.revision,2);
    assert.equal((await invoke<Mutation>('PUT',url,a,change)).replayed,true);
    await assert.rejects(invoke('PUT',url,a,{...change,draft:{...draft,quantityMilli:3000}}),{status:409});
    for(const query of ['beforeRevision=2&beforeRevision=1','beforeRevision=0','beforeRevision=2.0','beforeRevision=2147483647','beforeRevision=2&ownerId='+m.id])
      await assert.rejects(invoke('GET',history,a,undefined,query),{status:400});
    assert.deepEqual((await invoke<History>('GET',history,a,undefined,'beforeRevision=2')).items.map((x:{revision:number})=>x.revision),[1]);
    await assert.rejects(invoke('POST',archive,a,{expectedRevision:1}),{status:409});
    assert.equal((await invoke<Mutation>('POST',archive,a,{expectedRevision:2})).revision.archived,true);
    assert.equal((await invoke<Mutation>('POST',archive,a,{expectedRevision:2})).replayed,true);
    assert.deepEqual(await invoke('GET',path,a),[]);
    const archived=path+'/archive';
    const firstPage=await invoke<ArchivePage>('GET',archived,a);
    assert.deepEqual(firstPage.items.map((x:{templateId:string})=>x.templateId),[key]);
    assert.equal(firstPage.items[0].revision,3);
    assert.equal(firstPage.nextAfter,null);
    assert.deepEqual(await invoke('GET',archived,b),{items:[],nextAfter:null});
    await assert.rejects(invoke('GET',archived,client),{status:403});
    for(const query of ['afterTemplateId=invalid','afterTemplateId='+key+'&afterTemplateId='+key,'ownerId='+m.id])
      await assert.rejects(invoke('GET',archived,a,undefined,query),{status:400});
    // Fixture adds 50 more historical templates plus an active one, then checks both pages.
    const extra=Array.from({length:50},()=>randomUUID());
    for(const id of extra)await t.db.query(
      "insert into master_work_template_revisions(owner_id,template_id,revision,title,unit,quantity_milli,archived) values($1,$2,1,'Старый шаблон','работа',1000,false),($1,$2,2,'Старый шаблон','работа',1000,true)",[m.id,id]);
    await invoke('POST',path,a,{templateId:randomUUID(),draft:{...draft,title:'Активный шаблон'}});
    const page1=await invoke<ArchivePage>('GET',archived,a);
    assert.equal(page1.items.length,50);
    assert.equal(page1.nextAfter,page1.items[49].templateId);
    const page2=await invoke<ArchivePage>('GET',archived,a,undefined,'afterTemplateId='+page1.nextAfter);
    assert.equal(page2.items.length,1);
    assert.equal(page2.nextAfter,null);
    assert.deepEqual([...page1.items,...page2.items].map((x:{templateId:string})=>x.templateId),[key,...extra].sort());
    assert.ok([...page1.items,...page2.items].every((x:{archived:boolean})=>x.archived));
    await t.db.query("update users set roles='{client}'::text[] where id=$1",[m.id]);
    await assert.rejects(invoke('GET',path,a),{status:403});
    await assert.rejects(invoke('GET',archived,a),{status:403});
    await assert.rejects(invoke('GET',history,a),{status:403});
    await assert.rejects(invoke('POST',path,a,input),{status:403});
    await assert.rejects(invoke('PUT',url,a,change),{status:403});
    await assert.rejects(invoke('POST',archive,a,{expectedRevision:2}),{status:403});
  }finally{await t.close();}
});
