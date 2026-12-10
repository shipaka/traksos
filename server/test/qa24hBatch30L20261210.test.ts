import test from 'node:test';
import assert from 'node:assert/strict';
import {diagnosticsQuery} from '../../web/src/screens/adminDiagnosticsFilters20261124.ts';
import {readFleetAccountantCabinet} from '../src/services/fleetAccountantCabinet.ts';

const actor='10000000-0000-4000-8000-000000000001',org='10000000-0000-4000-8000-000000000002';
test('SMS rejection is selectable and whitespace does not alter UUID query',()=>{
  const filters={category:'auth_sms_request_rejected',status:'429',since:'',until:'',requestId:actor};
  assert.equal(new URLSearchParams(diagnosticsQuery(filters)).get('category'),'auth_sms_request_rejected');
  assert.equal(diagnosticsQuery(filters),diagnosticsQuery({...filters,requestId:actor+' '}));
  assert.throws(()=>diagnosticsQuery({...filters,category:'unrecognized'}));
});
test('accountant invoice exact number and status are parameters inside existing scope',async()=>{
  let captured:unknown[]|undefined;
  const q={one:async(sql:string,args:unknown[])=>{
    captured=args;
    assert.match(sql,/m\.member_role='accountant'/);
    assert.match(sql,/s\.revoked_at is null/);
    assert.match(sql,/lower\(d\.invoice_number\)=lower\(\$5::text\)/);
    assert.match(sql,/d\.status=\$6::text/);
    return {authorized:true,invoices:[]};
  }};
  const result=await readFleetAccountantCabinet(q as any,actor,org,50,null,{number:' Т-2 ',document:'issued',bank:'unknown'});
  assert.deepEqual(captured,[actor,org,null,51,'Т-2','issued','unknown']);
  assert.deepEqual(result,{invoices:[],nextCursor:null});
  await assert.rejects(readFleetAccountantCabinet(q as any,actor,org,50,null,{bank:'invalid'}));
});
