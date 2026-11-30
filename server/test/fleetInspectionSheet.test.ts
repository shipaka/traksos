import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {FleetInspectionSheet,validateSheetCommand,type InspectionSheetAuthorization} from '../src/services/fleetInspectionSheet.ts';
const uuid=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor:AuthUser={id:uuid(1),phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const scope={organizationId:uuid(2),vehicleId:uuid(3),sheetId:uuid(4)};
const defect={defectId:uuid(5),recommendedWork:'Проверить узел',photoIds:[uuid(6)]};
const part={lineId:uuid(7),defectId:defect.defectId,assembly:'Узел',partNumber:null,quantity:2,compatibility:{status:'unverified'}};
const command={revisionId:uuid(8),expectedVersion:0,state:'draft',confirmationNote:null,
  content:{inspectionAtMs:10,defects:[defect],parts:[part]}};
const code=(c:string)=>(e:unknown)=>typeof e==='object'&&e!==null&&'code' in e&&e.code===c;
test('sheet accepts only existing defect references and validated quantities',()=>{
  assert.equal(validateSheetCommand(command,20).content.parts[0].quantity,2);
  for(const content of [{...command.content,defects:[defect,defect]},
    {...command.content,parts:[{...part,defectId:uuid(9)}]},
    {...command.content,parts:[{...part,quantity:0}]},
    {...command.content,defects:[{...defect,photoIds:[uuid(6),uuid(6)]}]}])
    assert.throws(()=>validateSheetCommand({...command,content},20),code('invalid_inspection_sheet'));
});
test('confirmation reason and identified verified parts required; no future inspection',()=>{
  assert.throws(()=>validateSheetCommand({...command,state:'confirmed'},20),code('confirmation_note_required'));
  assert.throws(()=>validateSheetCommand({...command,content:{...command.content,parts:[{...part,compatibility:{status:'verified',basis:'Проверено'}}]}},20),code('invalid_inspection_sheet'));
  assert.throws(()=>validateSheetCommand(command,9),code('invalid_inspection_sheet'));
});
function fixture(){
  let exists=false,photo=true,allowConfirm=false,allowPart=false,rows:any[]=[];
  let lockStage=0;
  const q={
    async query(sql:string,p:unknown[]=[]){
      if(sql==='set transaction isolation level read committed'){
        assert.equal(lockStage,0);assert.deepEqual(p,[]);lockStage=1;return [];
      }
      assert.equal(lockStage,2);
      assert.deepEqual(p.slice(0,2),[scope.organizationId,scope.vehicleId]);
      if(sql.includes('insert into fleet_inspection_sheets')){exists=true;return [];}
      if(sql.includes('fleet_defect_photos'))return photo?[{id:uuid(6)}]:[];
      throw Error(sql);
    },
    async one(sql:string,p:unknown[]){
      if(sql.includes('from fleet_organizations')){
        assert.equal(lockStage,1);assert.match(sql,/for update$/);assert.deepEqual(p,[scope.organizationId]);lockStage=2;return {id:scope.organizationId};
      }
      assert.deepEqual(p.slice(0,2),[scope.organizationId,scope.vehicleId]);
      if(sql.includes('select sheet_id'))return exists?{sheet_id:scope.sheetId}:null;
      if(sql.includes('from fleet_defects'))return p[2]===defect.defectId?{defect_id:p[2]}:null;
      if(sql.includes('insert into fleet_inspection_sheet_revisions')){
        const row={revision:p[3],revision_id:p[4],author_id:p[5],recorded_at_ms:p[6],state:p[7],content:JSON.parse(String(p[8])),confirmation_note:p[9]};
        rows.push(row);return row;
      }
      if(sql.includes('revision_id=$4'))return rows.find(r=>r.revision_id===p[3])??null;
      if(sql.includes('order by revision desc'))return p[3]===null?rows.at(-1)??null:rows.find(r=>r.revision===p[3])??null;
      throw Error(sql);
    },
  } as unknown as Queryable;
  const db={tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>{
    lockStage=0;const before=[...rows],was=exists;try{return await fn(q);}catch(e){rows=before;exists=was;throw e;}
  }} as Db;
  const acl:InspectionSheetAuthorization={
    async read(tx,a,s){assert.equal(tx,q);assert.equal(a.id,actor.id);assert.deepEqual(s,scope);},
    async edit(){assert.equal(lockStage,2);},
    async confirm(){if(!allowConfirm)throw Object.assign(Error(),{code:'forbidden'});},
    async verifyPart(){if(!allowPart)throw Object.assign(Error(),{code:'forbidden'});},
  };
  return {db,service:new FleetInspectionSheet(db,acl,()=>20),count:()=>rows.length,
    denyPhoto:()=>{photo=false;},allowConfirm:()=>{allowConfirm=true;},allowPart:()=>{allowPart=true;}};
}
test('revision retry is idempotent and older revision stays readable',async()=>{
  const f=fixture(),first=await f.service.save(actor,scope,command);
  assert.equal(first.sheet.version,1);assert.equal(first.sheet.purchaseCreated,false);
  assert.equal((await f.service.save(actor,scope,command)).replayed,true);
  await f.service.save(actor,scope,{...command,revisionId:uuid(9),expectedVersion:1});
  assert.equal((await f.service.read(actor,scope,1)).sheet.revisionId,command.revisionId);
  assert.equal(f.count(),2);
  await assert.rejects(f.service.save(actor,scope,{...command,revisionId:uuid(10)}),code('inspection_version_changed'));
});
test('missing photo or separate confirmation and compatibility permission prevents write',async()=>{
  const f=fixture();
  await assert.rejects(f.service.save(actor,scope,{...command,state:'confirmed',confirmationNote:'Осмотр проверен'}),code('forbidden'));
  f.allowConfirm();
  const verified={...command,content:{...command.content,parts:[{...part,partNumber:'ABC',compatibility:{status:'verified',basis:'Проверено по каталогу'}}]}};
  await assert.rejects(f.service.save(actor,scope,verified),code('forbidden'));
  f.allowPart();f.denyPhoto();
  await assert.rejects(f.service.save(actor,scope,command),code('not_found'));
  assert.equal(f.count(),0);
  await assert.rejects(new FleetInspectionSheet(f.db).read(actor,scope),code('forbidden'));
});
