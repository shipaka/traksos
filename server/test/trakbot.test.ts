import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok, type T } from './helpers.ts';
import { composeTrakBotReply, extractDtcCodes } from '../src/services/trakbot.ts';

let t: T;
let admin: any, client: any, stranger: any;
before(async () => {
  t = await setup();
  admin = await t.login('+79990000001');
  client = await t.login('+79997777001');
  stranger = await t.login('+79997777002');
});
after(() => t.close());

test('TrakBot: code parsing, no fabricated diagnosis, no hard sell', () => {
  assert.deepEqual(extractDtcCodes('Ошибка P0087 и p0420, повтор P0087'), ['P0087', 'P0420']);
  assert.deepEqual(extractDtcCodes('SPN 1234 FMI 5'), []);
  const response = composeTrakBotReply('Scania ошибка P0087', [
    { code: 'P0087', title_en: 'Fuel rail pressure low', title_ru: 'Низкое давление в рампе',
      detail_ru: 'Требует проверки', detail_en: null, source_url: 'editorial',
      review_state: 'pilot', protocol: 'OBD2', make: 'GENERIC' },
  ]);
  assert.match(response, /P0087/);
  assert.match(response, /не подтверждённый диагноз/i);
  assert.doesNotMatch(response, /оплат|купи|заплат|подписк/i);
  const unknown = composeTrakBotReply('U3210', []);
  assert.match(unknown, /проверенной расшифровки пока нет/i);
  assert.doesNotMatch(unknown, /замени|сломался|точно вышел из строя/i);
  const risk = composeTrakBotReply('неисправны тормоза EBS', []);
  assert.match(risk, /не продолжайте движение/i);
});

test('Private TrakBot: consent to chat, separate user histories, no billing, no leaks to order feed', async () => {
  const empty = ok(await t.api('GET', '/api/trakbot/messages', undefined, client.token));
  assert.equal(empty.messages.length, 0);
  const a = ok(await t.api('POST', '/api/trakbot/answer', {
    message: 'Iveco Stralis P0087', vehicle: { make: 'Iveco', model: 'Stralis', year: 2013, ecu: 'EDC' },
  }, client.token));
  assert.equal(a.freePilot, true);
  assert.equal(a.chargeAllowed, false);
  assert.equal(a.coverage, 'generic_found');
  assert.match(a.message.body, /P0087/);
  assert.match(a.message.body, /Iveco/);
  assert.match(a.message.body, /редакционная карточка TrakSOS/);
  assert.match(a.message.body, /пилотная карточка, не заводская проверка/);
  const own = ok(await t.api('GET', '/api/trakbot/messages', undefined, client.token));
  assert.equal(own.messages.length, 2);
  assert.equal(own.messages[0].role, 'user');
  assert.equal(own.messages[1].role, 'bot');
  assert.equal(own.messages[1].body, a.message.body, 'provenance must persist with the private reply');
  const other = ok(await t.api('GET', '/api/trakbot/messages', undefined, stranger.token));
  assert.equal(other.messages.length, 0);
  const b = ok(await t.api('POST', '/api/trakbot/answer', { message: 'SPN 123 FMI 2' }, stranger.token));
  assert.equal(b.coverage, 'not_supported');
  assert.match(b.message.body, /пока не поддерживается/);
  assert.equal(b.handoffSuggested, true);
  assert.equal(b.chargeAllowed, false);
  assert.equal((await t.api('GET', '/api/trakbot/messages')).status, 401);
});

test('Technical codes are hidden from ordinary clients and accessible to staff', async () => {
  assert.equal((await t.api('GET', '/api/tech/codes?q=P0087', undefined, client.token)).status, 403);
  const list = ok(await t.api('GET', '/api/tech/codes?q=P0087', undefined, admin.token));
  assert.ok(list.items.some((x: any) => x.code === 'P0087'));
  assert.ok(list.items[0].source_license);
});

test('TrakBot rejects oversized inputs', async () => {
  assert.equal((await t.api('POST','/api/trakbot/answer',{message:'x'.repeat(701)},client.token)).status,400);
});


test('TrakBot masks phone and VIN before persisting private chat text', async () => {
  const stored = ok(await t.api('POST','/api/trakbot/answer',{
    message: 'Ошибка P0087, звоните +7 (911) 123-45-67, VIN WAUZZZ8V6JA123456',
  }, client.token));
  assert.match(stored.userMessage.body, /\[номер скрыт\]/);
  assert.match(stored.userMessage.body, /\[VIN скрыт\]/);
  assert.doesNotMatch(stored.userMessage.body, /911|WAUZZZ8V6JA123456/);
  const result = ok(await t.api('GET','/api/trakbot/messages',undefined,client.token));
  const recent = result.messages.slice(-2);
  assert.match(recent[0].body, /\[номер скрыт\]/);
  assert.match(recent[0].body, /\[VIN скрыт\]/);
  assert.doesNotMatch(recent[0].body, /911|WAUZZZ8V6JA123456/);
});


test('TrakBot: copied code, unsupported subtype and explicit overflow', () => {
  assert.deepEqual(extractDtcCodes('Р0087, P 0087, С0035, В0010'), ['P0087','C0035','B0010']);
  assert.deepEqual(extractDtcCodes('XP0087 P0087Z'), []);
  assert.match(composeTrakBotReply('Р0087 и P 0087', []), /Распознано: Р0087 → P0087/);
  const suffix = composeTrakBotReply('P0087-00', []);
  assert.match(suffix, /Исходный код P0087-00/);
  assert.match(suffix, /подтип -00 не расшифрован/);
  const overflow = composeTrakBotReply('P0087 P0101 P0300 P0335 P0401 P0420', []);
  assert.match(overflow, /Не разобраны: P0420/);
  assert.deepEqual(extractDtcCodes('P0087 P0101 P0300 P0335 P0401 P0420'), ['P0087','P0101','P0300','P0335','P0401']);
});

test('TrakBot history: numeric chronological ordering, bounded older page and account scope',async()=>{
  const owner=await t.login('+79997777007');
  const another=await t.login('+79997777008');
  await t.db.query(`insert into trakbot_messages(user_id,role,body)
    select $1,case when i%2=1 then 'user' else 'bot' end,'history fixture '||i
    from generate_series(1,62) i order by i`,[owner.id]);
  const latest=ok(await t.api('GET','/api/trakbot/messages',undefined,owner.token));
  assert.equal(latest.messages.length,60);
  assert.equal(latest.messages[0].body,'history fixture 3');
  assert.equal(latest.messages[59].body,'history fixture 62');
  assert.equal(latest.nextBefore,latest.messages[0].id);
  const older=ok(await t.api('GET','/api/trakbot/messages?before='+latest.nextBefore,undefined,owner.token));
  assert.deepEqual(older.messages.map((m:any)=>m.body),['history fixture 1','history fixture 2']);
  assert.equal(older.nextBefore,null);
  const all=[...older.messages,...latest.messages];
  assert.ok(all.every((m:any,i:number)=>i===0||BigInt(m.id)>BigInt(all[i-1].id)));
  assert.equal(ok(await t.api('GET','/api/trakbot/messages?before='+latest.nextBefore,undefined,another.token)).messages.length,0);
  assert.equal((await t.api('GET','/api/trakbot/messages?before=99999999999999999999',undefined,owner.token)).status,400);
});
