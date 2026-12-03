import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseStaffDirectoryQuery} from '../src/domain/platformStaffDirectoryQuery.ts';
import {decodeStaffDiscovery,decodeStaffDirectory,decodeStaffReport,staffDirectoryPath,type DirectoryFilter} from '../../web/src/screens/platformStaffView.ts';

const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const other='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const invitedAt='2026-11-01T10:00:00.000Z',expiresAt='2026-11-01T11:00:00.000Z';
const acceptedAt='2026-11-01T10:30:00.000Z',endedAt='2026-11-02T10:00:00.000Z';
const assignment={id,role:'accountant',state:'active',expiresAt};
const row={...assignment,name:'Сотрудник',invitedAt,acceptedAt,endedAt:null,access:'eligible'};
const filter:DirectoryFilter={state:'current',role:null,cursor:null};
const period={from:'2026-11-01',to:'2026-12-01'};
const directory=(items:unknown[],nextCursor:string|null=null)=>({items,nextCursor});
const query=(text:string)=>parseStaffDirectoryQuery(new URLSearchParams(text));

test('staff directory query defaults and exact bounded arguments',()=>{
  assert.deepEqual(query(''),{state:'current',role:null,cursor:null,limit:30});
  assert.deepEqual(query('state=ended&role=analyst&cursor='+id+'&limit=50'),{state:'ended',role:'analyst',cursor:id,limit:50});
  for(const q of ['limit=0','limit=51','limit=01','limit=1.5','limit=+1','state=all','state=','role=admin','role=','cursor=','cursor=x','state=current&state=active','role=analyst&role=analyst','%73tate=active&state=invited','foo=1'])assert.throws(()=>query(q));
});
test('staff directory path carries only selected role state and cursor',()=>{
  const path=staffDirectoryPath('/api/platform-staff/cabinet',{state:'ended',role:'analyst',cursor:id});
  assert.deepEqual(query(path.split('?')[1]),{state:'ended',role:'analyst',cursor:id,limit:30});
});
test('staff discovery rejects malformed and cross-purpose records',()=>{
  const allowed={enabled:true,canManage:false,assignments:[assignment]};
  assert.deepEqual(decodeStaffDiscovery(allowed),allowed);
  assert.deepEqual(decodeStaffDiscovery({enabled:false,canManage:false,assignments:[]}),{enabled:false,canManage:false,assignments:[]});
  for(const d of [{...allowed,enabled:false},{...allowed,canManage:true},{...allowed,assignments:[assignment,assignment]},
    {...allowed,assignments:[{...assignment,state:'ended'}]},{...allowed,assignments:[{...assignment,role:'admin'}]},
    {...allowed,assignments:[{...assignment,expiresAt:'2026-02-31T10:00:00.000Z'}]}, {...allowed,roles:['admin']}])
    assert.throws(()=>decodeStaffDiscovery(d));
});
test('owner directory keeps current and historical rows separated',()=>{
  assert.deepEqual(decodeStaffDirectory(directory([row]),filter).items,[row]);
  const ended={...row,state:'ended',endedAt,access:'not_applicable'};
  assert.deepEqual(decodeStaffDirectory(directory([ended]),{...filter,state:'ended'}).items,[ended]);
  assert.throws(()=>decodeStaffDirectory(directory([ended]),filter));
  assert.throws(()=>decodeStaffDirectory(directory([row]),{...filter,role:'analyst'}));
  assert.throws(()=>decodeStaffDirectory(directory([row]),{...filter,cursor:id}));
});
test('directory rejects inconsistent history dates duplicate ids and invalid cursor',()=>{
  for(const value of [directory([row,row]),directory([{...row,phone:'+79990000001'}]),directory([{...row,acceptedAt:null}]),
    directory([{...row,state:'invited'}]),directory([{...row,endedAt}]),directory([{...row,acceptedAt:expiresAt}]),
    directory([{...row,invitedAt:'2026-02-31T10:00:00.000Z'}]),directory([row],other),directory([row],id)])
    assert.throws(()=>decodeStaffDirectory(value,filter));
});
test('directory accepts a full page with an exact final-row cursor',()=>{
  const rows=Array.from({length:30},(_,i)=>({...row,id:'aaaaaaaa-aaaa-4aaa-8aaa-'+String(i).padStart(12,'0')}));
  const last=rows[29].id;
  assert.equal(decodeStaffDirectory(directory(rows,last),filter).nextCursor,last);
  assert.throws(()=>decodeStaffDirectory(directory(rows,rows[0].id),filter));
  assert.throws(()=>decodeStaffDirectory(directory([...rows,{...row,id:other}]),filter));
});
test('role-specific projections decode counts and signed ledger amounts exactly',()=>{
  const accountant={role:'accountant',period,data:{entries:'10',platformNet:'-12345',clientPayments:'0',refunds:'500'}};
  assert.deepEqual(decodeStaffReport(accountant,'accountant'),accountant);
  const analyst={role:'analyst',period,data:{orders:null}};
  assert.deepEqual(decodeStaffReport(analyst,'analyst'),analyst);
  const advertiser={role:'advertiser',period:null,data:{activePromotions:'2'},attribution:'unavailable'};
  assert.deepEqual(decodeStaffReport(advertiser,'advertiser'),advertiser);
  assert.equal(decodeStaffReport({role:'analyst',period:{from:'2026-12-01',to:'2027-01-01'},data:{orders:'100'}},'analyst').data.orders,'100');
});
test('report rejects cross-role data, invalid periods, extra information and fake attribution',()=>{
  const valid={role:'analyst',period,data:{orders:'10'}};
  for(const report of [{...valid,role:'accountant'}, {...valid,data:{orders:10}}, {...valid,data:{orders:'-1'}},
    {...valid,data:{orders:'01'}}, {...valid,data:{orders:'10',clientIds:[id]}}, {...valid,period:{from:'2026-11-01',to:'2026-11-30'}},
    {...valid,period:{from:'2026-13-01',to:'2027-01-01'}}])
    assert.throws(()=>decodeStaffReport(report,'analyst'));
  assert.throws(()=>decodeStaffReport({role:'advertiser',period:null,data:{activePromotions:'1'},attribution:'verified'},'advertiser'));
});

test('blocked filter is only a subset of accepted appointments',()=>{
  const blocked={...row,access:'blocked'};
  assert.deepEqual(query('state=blocked&role=accountant'),{state:'blocked',role:'accountant',cursor:null,limit:30});
  assert.deepEqual(decodeStaffDirectory(directory([blocked]),{...filter,state:'blocked'}).items,[blocked]);
  assert.deepEqual(decodeStaffDirectory(directory([blocked]),{...filter,state:'active'}).items,[blocked]);
  assert.throws(()=>decodeStaffDirectory(directory([row]),{...filter,state:'blocked'}));
  for(const access of ['not_applicable','online',null])assert.throws(()=>decodeStaffDirectory(directory([{...row,access}]),filter));
  assert.throws(()=>decodeStaffDirectory(directory([{...row,state:'ended',endedAt,access:'blocked'}]),{...filter,state:'ended'}));
  assert.throws(()=>decodeStaffDiscovery({enabled:true,canManage:false,assignments:[{...assignment,state:'blocked'}]}));
});
