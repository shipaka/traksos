import assert from 'node:assert/strict';
import test from 'node:test';
import {cleanDiscussionComment} from '../src/services/techBaseDtcDiscussion.ts';

test('normalizes whitespace and removes formatting-only characters',()=>{
 assert.equal(cleanDiscussionComment('На стенде\u200B    журнал\n помог отличить сбой связи.'),'На стенде журнал помог отличить сбой связи.');
});
test('rejects short or oversized comments',()=>{
 for(const s of ['Привет','а'.repeat(801),null])assert.throws(()=>cleanDiscussionComment(s),/от 20 до 800/);
});
test('contacts, external links and customer identifiers are not accepted',()=>{
 for(const s of ['+7 999 555 35 35','a@example.invalid','https://example.invalid','1HGCM82633A004352','А123ВС 78','＋７ ９９９ ５５５ ３５ ３５']){
  assert.throws(()=>cleanDiscussionComment('Учебный пример текста с личными данными '+s),/личные данные/);
 }
 assert.equal(cleanDiscussionComment('После кода 641:2 проверили запись о сбое связи.'),'После кода 641:2 проверили запись о сбое связи.');
});
