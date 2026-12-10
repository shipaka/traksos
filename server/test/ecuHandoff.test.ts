import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok,type T} from './helpers.ts';

let t:T;
let admin:{token:string;id:string},owner:{token:string;id:string};
let master:{token:string;id:string},expert:{token:string;id:string},outsider:{token:string;id:string};
before(async()=>{
 t=await setup();
 admin=await t.login('+79990000001');
 owner=await t.login('+79997802001');
 master=await t.login('+79997802002','master');
 expert=await t.login('+79997802003','master');
 outsider=await t.login('+79997802004');
});
after(()=>t.close());

test('ECU handoff: named original worker, no money, verified station, versioned choice, historical access',async()=>{
 const truck=ok(await t.api('POST','/api/vehicles',{
  brand:'Renault',model:'Premium',year:2010,plate:'А222АА178'},owner.token));
 ok(await t.api('PATCH','/api/vehicles/'+truck.id+'/details',{
  vin:'VF611MTA000123456',engine:'DXi 11'},owner.token));
 const source=ok(await t.api('POST','/api/orders',{
  service:'electric',vehicleId:truck.id,zoneId:'spb',regionId:'spb',
  address:'Санкт-Петербург, Софийская улица, 60',
  description:'Машина не заводится, ошибка на ECU',paymentMethod:'cash'
 },owner.token)).order;
 await t.db.query("update orders set status='arrived',performer_id=$2,arrived_at=$3,result_note=$4 where id=$1",
  [source.id,master.id,t.clock.now(),'Проверены массы и питания, нет связи с блоком управления']);
 const countPayments=async()=>(await t.db.query('select id from payments where order_id=$1',[source.id])).length;
 const beforePayments=await countPayments();
 // A former technician cannot create a handoff after reassignment.
 await t.db.query('update orders set performer_id=$2 where id=$1',[source.id,expert.id]);
 assert.equal((await t.api('POST','/api/orders/'+source.id+'/ecu-handoff',{
  summary:'Проверены цепи питания и масса, подозрение на ЭБУ'
 },master.token)).status,403);
 assert.equal((await t.db.query('select id from ecu_handoffs where source_order_id=$1',[source.id])).length,0);
 await t.db.query('update orders set performer_id=$2 where id=$1',[source.id,master.id]);
 const openPath='/api/orders/'+source.id+'/ecu-handoff';
 const payload={summary:'Проверены цепи питания и масса, подозрение на ЭБУ, VIN VF611MTA000123456, номер А222АА178'};
 await t.db.exec(`create function reject_ecu_open_inbox() returns trigger language plpgsql as $$
  begin if new.kind='ecu_handoff' then raise exception 'injected ECU open inbox outage'; end if; return new; end; $$;
  create trigger reject_ecu_open_inbox before insert on notifications
  for each row execute function reject_ecu_open_inbox();`);
 try{
  assert.ok((await t.api('POST',openPath,payload,master.token)).status>=400);
  assert.equal((await t.db.query('select id from ecu_handoffs where source_order_id=$1',[source.id])).length,0);
  assert.equal((await t.db.query("select id from order_events where order_id=$1 and type='ecu_handoff_created'",[source.id])).length,0);
 }finally{
  await t.db.exec('drop trigger reject_ecu_open_inbox on notifications; drop function reject_ecu_open_inbox();');
 }
 const opens=await Promise.all(Array.from({length:4},()=>t.api('POST',openPath,payload,master.token)));
 const replies=opens.map(ok);
 const sent=replies.find(x=>x.created===true);
 assert.ok(sent);
 assert.equal(replies.filter(x=>x.created).length,1);
 assert.ok(replies.every(x=>x.id===sent.id));
 assert.equal((await t.db.one<{n:number}>(
  "select count(*)::int as n from notifications where user_id=$1 and kind='ecu_handoff' and data->>'handoffId'=$2",[owner.id,sent.id]))?.n,1);
 assert.equal(ok(await t.api('POST','/api/orders/'+source.id+'/ecu-handoff',{
  summary:'Повторное нажатие из-за плохой связи — ничего нового не создаём'
 },master.token)).created,false);
 assert.equal((await t.db.query('select id from ecu_handoffs where source_order_id=$1',[source.id])).length,1);
 const linked=ok(await t.api('GET','/api/orders/'+source.id+'/ecu-handoff',undefined,owner.token));
 assert.equal(linked.id,sent.id);
 assert.equal((await t.api('GET','/api/ecu/handoffs/'+sent.id,undefined,outsider.token)).status,403);
 assert.equal((await t.api('POST','/api/ecu/handoffs/'+sent.id+'/quote',
  {diagnosisPrice:250000,explanation:'Проверю внутреннюю цепь на стенде'},expert.token)).status,403);
 const caseRow=ok(await t.api('GET','/api/admin/cases/'+source.id,undefined,admin.token));
 assert.ok(caseRow.case_number?.startsWith('М-'),'ECU referral upgrades single order into a numbered case');
 assert.equal(caseRow.ecu_referrals[0].source_order_id,source.id);
 assert.equal(caseRow.ecu_referrals[0].stage_no,2);
 assert.equal(caseRow.stages[0].performer_id,master.id);
 assert.equal(caseRow.ecu_referrals[0].diagnosis_price,null);
 await t.api('PUT','/api/performer/profile',{kind:'ecu',name:'Мастерская блоков ЭБУ'},expert.token);
 const submitted=ok(await t.api('PUT','/api/ecu/station',{
  publicName:'Стенд ЭБУ Север',address:'Санкт-Петербург, улица Салова, 45'
 },expert.token));
 assert.equal(submitted.station.approved_at,null);
 assert.deepEqual(ok(await t.api('GET','/api/ecu/handoffs',undefined,expert.token)),[]);
 assert.deepEqual(ok(await t.api('GET','/api/ecu/handoffs/page?view=active&page=1',undefined,expert.token)),{items:[],hasMore:false});
 assert.equal((await t.api('GET','/api/ecu/handoffs/page?view=history&page=1',undefined,outsider.token)).status,403);
 assert.equal((await t.api('POST','/api/admin/ecu/stations/'+expert.id+'/verify',
  {approved:true},admin.token)).status,409);
 ok(await t.api('POST','/api/admin/performers/'+expert.id+'/verify',
  {decision:'approved'},admin.token));
 ok(await t.api('POST','/api/admin/ecu/stations/'+expert.id+'/verify',
  {approved:true},admin.token));
 const approvedStation=ok(await t.api('GET','/api/ecu/station',undefined,expert.token)).station;
 assert.ok(approvedStation.approved_at);
 const noChange=ok(await t.api('PUT','/api/ecu/station',{
  publicName:'Стенд ЭБУ Север',address:'Санкт-Петербург, улица Салова, 45'
 },expert.token));
 assert.equal(noChange.station.approved_at,approvedStation.approved_at,'unchanged address retains approval');
 const inbox=ok(await t.api('GET','/api/ecu/handoffs',undefined,expert.token));
 assert.equal(inbox.some((x:any)=>x.id===sent.id),true);
 const activePage=ok(await t.api('GET','/api/ecu/handoffs/page?view=active&page=1',undefined,expert.token));
 assert.equal(activePage.items.some((x:any)=>x.id===sent.id),true);
 assert.equal(ok(await t.api('GET','/api/ecu/handoffs/page?view=history&page=1',undefined,expert.token)).items.some((x:any)=>x.id===sent.id),false);
 assert.equal((await t.api('GET','/api/ecu/handoffs/page?page=0',undefined,expert.token)).status,400);
 const candidate=ok(await t.api('GET','/api/ecu/handoffs/'+sent.id,undefined,expert.token));
 assert.equal(candidate.actor,'candidate');
 assert.deepEqual(candidate.history,[]);
 assert.equal(candidate.vehicle.vin,null);
 assert.doesNotMatch(candidate.summary,/VF611MTA000123456|А222АА178/,
  'VIN и госномер не должны утекать в свободном техническом тексте кандидату');
 assert.match(candidate.summary,/VIN скрыт|госномер скрыт/);
 // Force a real database failure at the durable notification boundary.
 await t.db.exec(`create function reject_ecu_inbox() returns trigger language plpgsql as $$
  begin if new.kind='ecu_handoff' then raise exception 'injected ecu inbox outage'; end if; return new; end; $$;
  create trigger reject_ecu_inbox before insert on notifications
  for each row execute function reject_ecu_inbox();`);
 try{
  const failed=await t.api('POST','/api/ecu/handoffs/'+sent.id+'/quote',{
   diagnosisPrice:250000,explanation:'Диагностика на стенде, проверка питания и связи ЭБУ'
  },expert.token);
  assert.ok(failed.status>=400);
  assert.equal((await t.db.query('select id from ecu_quotes where handoff_id=$1',[sent.id])).length,0);
 }finally{
  await t.db.exec('drop trigger reject_ecu_inbox on notifications;');
 }
 const q1=ok(await t.api('POST','/api/ecu/handoffs/'+sent.id+'/quote',{
  diagnosisPrice:250000,explanation:'Диагностика на стенде, проверка питания и связи ЭБУ'
 },expert.token));
 assert.equal(q1.version,1);
 const replay=ok(await t.api('POST','/api/ecu/handoffs/'+sent.id+'/quote',{
  diagnosisPrice:250000,explanation:'Диагностика на стенде, проверка питания и связи ЭБУ'
 },expert.token));
 assert.equal(replay.id,q1.id);
 assert.equal(replay.version,1);
 assert.equal((await t.db.one<{n:number}>(
  "select count(*)::int as n from notifications where user_id=$1 and title='Специалист ЭБУ прислал цену диагностики' and data->>'handoffId'=$2",
  [owner.id,sent.id]))?.n,1);

 const q2=ok(await t.api('POST','/api/ecu/handoffs/'+sent.id+'/quote',{
  diagnosisPrice:350000,explanation:'Диагностика на стенде с осциллографом и заключением'
 },expert.token));
 assert.equal(q2.version,2);
 assert.equal((await t.api('POST','/api/ecu/handoffs/'+sent.id+'/choose',{
  quoteId:q1.id,version:1,price:250000,agree:true
 },owner.token)).status,409);
 assert.equal((await t.api('POST','/api/ecu/handoffs/'+sent.id+'/choose',{
  quoteId:q2.id,version:2,price:350000,agree:false
 },owner.token)).status,400);
 await t.db.exec('create trigger reject_ecu_inbox before insert on notifications for each row execute function reject_ecu_inbox();');
 try{
  const failed=await t.api('POST','/api/ecu/handoffs/'+sent.id+'/choose',{
   quoteId:q2.id,version:2,price:350000,agree:true
  },owner.token);
  assert.ok(failed.status>=400);
  assert.equal((await t.db.one<{state:string}>('select state from ecu_handoffs where id=$1',[sent.id]))?.state,'pending');
  assert.equal((await t.db.query("select id from order_events where order_id=$1 and type='ecu_quote_selected'",[source.id])).length,0);
 }finally{
  await t.db.exec('drop trigger reject_ecu_inbox on notifications; drop function reject_ecu_inbox();');
 }
 ok(await t.api('POST','/api/ecu/handoffs/'+sent.id+'/choose',{
  quoteId:q2.id,version:2,price:350000,agree:true
 },owner.token));
 assert.equal((await t.db.one<{n:number}>(
  "select count(*)::int as n from notifications where user_id=$1 and kind='ecu_handoff' and title='Клиент выбрал вашу диагностику ЭБУ' and data->>'handoffId'=$2",
  [expert.id,sent.id]))?.n,1);
 assert.equal((await countPayments()),beforePayments,'no new payment/hold from technical handoff');
 const chosen=ok(await t.api('GET','/api/ecu/handoffs/'+sent.id,undefined,expert.token));
 assert.equal(chosen.actor,'expert');
 assert.equal(chosen.vehicle.vin,'VF611MTA000123456');
 assert.equal(chosen.history.length,1,'selected specialist reads the source technician report');
 assert.match(chosen.history[0].resultNote,/цепи|питания|массы/i);
 assert.equal(chosen.station.public_name,'Стенд ЭБУ Север');
 await t.db.exec(`create function reject_ecu_note_close_inbox() returns trigger language plpgsql as $$
  begin if new.kind='ecu_handoff' then raise exception 'injected ecu note/close inbox outage'; end if; return new; end; $$;
  create trigger reject_ecu_note_close_inbox before insert on notifications
  for each row execute function reject_ecu_note_close_inbox();`);
 try{
  const failedNote=await t.api('POST','/api/ecu/handoffs/'+sent.id+'/notes',{
   body:'Техническое уточнение при сбое уведомлений'
  },expert.token);
  assert.ok(failedNote.status>=400);
  const failedClose=await t.api('POST','/api/ecu/handoffs/'+sent.id+'/close',{
   reason:'Попытка закрыть передачу при сбое уведомлений'
  },owner.token);
  assert.ok(failedClose.status>=400);
  assert.equal((await t.db.query('select id from ecu_handoff_notes where handoff_id=$1',[sent.id])).length,0);
  assert.equal((await t.db.one<{state:string}>('select state from ecu_handoffs where id=$1',[sent.id]))?.state,'selected');
  assert.equal((await t.db.query("select id from order_events where order_id=$1 and type='ecu_handoff_closed'",[source.id])).length,0);
 }finally{
  await t.db.exec('drop trigger reject_ecu_note_close_inbox on notifications; drop function reject_ecu_note_close_inbox();');
 }
 const noteRequest='1203baad-ec01-48ef-9e11-4a7c3d89e001';
 const notePayload={body:'Нужна доставка блока. Позвоните +7 999 123 45 67',requestId:noteRequest};
 const note=ok(await t.api('POST','/api/ecu/handoffs/'+sent.id+'/notes',notePayload,expert.token));
 assert.match(note.body,/номер скрыт/);
 const repeatedNote=ok(await t.api('POST','/api/ecu/handoffs/'+sent.id+'/notes',notePayload,expert.token));
 assert.equal(repeatedNote.id,note.id);
 assert.equal((await t.api('POST','/api/ecu/handoffs/'+sent.id+'/notes',{
  body:'Другой текст в той же попытке',requestId:noteRequest
 },expert.token)).status,409);
 const myNotes=ok(await t.api('GET','/api/ecu/handoffs/'+sent.id,undefined,expert.token)).notes;
 assert.equal(myNotes.find((n:any)=>n.id===note.id)?.request_id,noteRequest);
 const ownerNotes=ok(await t.api('GET','/api/ecu/handoffs/'+sent.id,undefined,owner.token)).notes;
 assert.equal(ownerNotes.find((n:any)=>n.id===note.id)?.request_id,null);
 assert.equal((await t.api('POST','/api/ecu/handoffs/'+sent.id+'/notes',
  {body:'Вы не участник'},outsider.token)).status,403);
 ok(await t.api('POST','/api/ecu/handoffs/'+sent.id+'/close',{
  reason:'Диагностика согласована, технические вопросы закрыты'
 },owner.token));
 const closed=ok(await t.api('GET','/api/ecu/handoffs/'+sent.id,undefined,expert.token));
 assert.equal(closed.state,'closed');
 assert.equal(closed.selectedQuoteId,q2.id);
 assert.equal(Number(closed.quotes.find((q:any)=>q.id===q2.id).diagnosis_price),350000);
 assert.ok(closed.notes.some((n:any)=>n.body.includes('Диагностика согласована')));
 ok(await t.api('POST','/api/admin/ecu/stations/'+expert.id+'/verify',{approved:false},admin.token));
 const archive=ok(await t.api('GET','/api/ecu/handoffs/page?view=history&page=1',undefined,expert.token));
 assert.equal(archive.items.some((x:any)=>x.id===sent.id),true,'selected expert archive remains accessible after station revocation');
 assert.equal(ok(await t.api('GET','/api/ecu/handoffs/page?view=active&page=1',undefined,expert.token)).items.some((x:any)=>x.id===sent.id),false);
 assert.equal(ok(await t.api('GET','/api/ecu/handoffs/page?view=history&page=1',undefined,master.token)).items.some((x:any)=>x.id===sent.id),false,'other specialist cannot enumerate selected archive');
 const repeatedClose=await Promise.all(Array.from({length:3},()=>t.api('POST','/api/ecu/handoffs/'+sent.id+'/close',{
  reason:'Повторное закрытие после восстановления связи'
 },owner.token)));
 repeatedClose.forEach(r=>assert.equal(r.status,200));
 for(const [recipient,title] of [[owner.id,'Новое сообщение по передаче ЭБУ'],[expert.id,'Передача ЭБУ закрыта']]){
  assert.equal((await t.db.one<{n:number}>(
   "select count(*)::int as n from notifications where user_id=$1 and kind='ecu_handoff' and title=$2 and data->>'handoffId'=$3",
   [recipient,title,sent.id]))?.n,1);
 }
 assert.equal((await t.db.query("select id from order_events where order_id=$1 and type='ecu_handoff_closed'",[source.id])).length,1);
 assert.equal((await countPayments()),beforePayments);
 assert.equal(ok(await t.api('POST','/api/orders/'+source.id+'/ecu-handoff',{
  summary:'Прежняя передача уже закрыта, новая не создаётся'
 },master.token)).created,false);
});
