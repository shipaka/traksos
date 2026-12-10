import test from 'node:test';
import assert from 'node:assert/strict';
import {FleetService} from '../src/services/fleet.ts';
import type {Db} from '../src/db/index.ts';

test('QR status only returns whether current authenticated caller is assigned to exact sticker',async()=>{
  let params:unknown[]=[];let sql='';
  const fleet=new FleetService({one:async(s:string,p:unknown[])=>{sql=s;params=p;return {joined:true,driver_id:'private'};}} as unknown as Db,{} as any,{} as any);
  assert.deepEqual(await fleet.qrJoinStatus({id:'current'} as any,'sticker'),{joined:true});
  assert.deepEqual(params,['sticker','current']);
  assert.match(sql,/v\.driver_id=u\.id/);
  assert.match(sql,/u\.owner_id=v\.owner_id/);
  assert.match(sql,/'driver'=any\(u\.roles\)/);
});
test('QR status is false when current assignment is not confirmed',async()=>{
  const fleet=new FleetService({one:async()=>({joined:false})} as unknown as Db,{} as any,{} as any);
  assert.deepEqual(await fleet.qrJoinStatus({id:'current'} as any,'sticker'),{joined:false});
});
test('QR status rejects revoked or unknown sticker without returning driver data',async()=>{
  const fleet=new FleetService({one:async()=>null} as unknown as Db,{} as any,{} as any);
  await assert.rejects(fleet.qrJoinStatus({id:'current'} as any,'old-sticker'),{status:404});
});
