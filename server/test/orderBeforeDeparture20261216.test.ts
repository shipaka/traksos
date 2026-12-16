import test from 'node:test';
import assert from 'node:assert/strict';
import {readBeforeDeparture,type BeforeDepartureDetail} from '../../web/src/screens/orderBeforeDeparture20261216.ts';

const sample={id:'right-order',you:'performer',status:'accepted',service:'electric',performer:{id:'right-master',kind:'master'},
address:'Учебный адрес',vehicle:{brand:'КамАЗ',model:'5490',year:2020,vin:'WDB9634031L123456',plate:'ЧУЖОЙ-НОМЕР'},
description:'Плохо заводится WDB9634031L123456. '+ '🚛'.repeat(250),
site:{when:'time',time:'19:45'},acceptedAt:'2026-12-16T08:30:00Z',eta:15,
client:{phone:'PRIVATE-PHONE'},lat:40,lng:50,destination:'DO-NOT-READ'};
const view=(detail:BeforeDepartureDetail=sample,id='right-order',user='right-master',current=true)=>readBeforeDeparture(detail,id,user,current);
test('departure context is limited to current assigned master before departure',()=>{
 assert.ok(view());
 assert.equal(view(sample,'other-order'),null);
 assert.equal(view(sample,'other-master'),null);
 assert.equal(view(sample,'right-order','guest'),null);
 assert.equal(view(sample,'right-order','right-master',false),null);
 for(const you of ['candidate','client','admin',undefined])assert.equal(view({...sample,you}),null);
 for(const status of ['searching','en_route','arrived','working','cancelled','completed',undefined])assert.equal(view({...sample,status}),null);
 for(const service of ['tow','consult',undefined])assert.equal(view({...sample,service}),null);
 assert.equal(view({...sample,performer:{id:'right-master',kind:'tow'}}),null);
 assert.equal(view({...sample,unilateralClosure:{status:'disputed'}}),null);
});
test('summary is compact and shows neither VIN, plate, phone or synthetic timing',()=>{
 const shown=view()!;
 assert.equal(shown.destination,'Учебный адрес');
 assert.equal(shown.time,'Время прибытия не подтверждено.');
 assert.equal(shown.vehicle,'КамАЗ 5490 2020');
 assert.match(shown.task,/VIN скрыт/);
 assert.equal(Array.from(shown.task).length,190);
 assert.ok(shown.task.endsWith('…'));
 assert.doesNotMatch(JSON.stringify(shown),/WDB9634031L123456|ЧУЖОЙ|PRIVATE-PHONE|19:45|DO-NOT-READ/);
 const missing=view({...sample,address:undefined,description:null,vehicle:null})!;
 assert.match(missing.destination,/уточните его/i);
 assert.match(missing.task,/не добавил/);
});
