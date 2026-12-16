import assert from 'node:assert/strict';
import test from 'node:test';
import { decideTrakBotAiLane as decide,decodeTrakBotClarifier,safeTrakBotHints,TRAKBOT_AI_LIMIT_24H } from '../src/domain/trakbotAiRouting.ts';
const signals={enabled:true,consent:true,hasLocalGuide:false,hasLocalReply:false,hasDtc:false,exactGroundedDtc:false,unsupportedDtc:false,neutral:false};
test('known paths and canned responses make no provider call',()=>{
 assert.equal(decide('уточни датчик',{...signals,hasLocalGuide:true}),'local');
 assert.equal(decide('пошути',{...signals,hasLocalReply:true,neutral:true}),'local');
 assert.equal(decide('P0123',{...signals,hasDtc:true,exactGroundedDtc:true}),'local');
});
test('unknown code and safety remain local; explicit explanation uses verified facts only',()=>{
 assert.equal(decide('объясни Z123',{...signals,hasDtc:true}),'local');
 assert.equal(decide('объясни P0123',{...signals,hasDtc:true,exactGroundedDtc:true}),'grounded');
 assert.equal(decide('объясни ABS P0123',{...signals,hasDtc:true,exactGroundedDtc:true}),'local');
 assert.equal(decide('машину ведёт, рулевое плохо',{...signals,neutral:true}),'local');
});
test('no account state, prices or provider work without consent',()=>{
 for(const text of ['где мой заказ на фильтр','цена датчика','статус заявки','схема https://test.invalid','розетка на имя abc@example.test'])
   assert.equal(decide(text,signals),'local');
 assert.equal(decide('фильтр',{...signals,consent:false}),'local');
 assert.equal(decide('фильтр',{...signals,enabled:false}),'local');
});
test('ambiguous words can request one canned clarification, not generated facts',()=>{
 assert.equal(decide('штука вроде фильтра',signals),'clarify');
 assert.deepEqual(safeTrakBotHints('фильтр, меня зовут Алексей, 12345'),['фильтр']);
 assert.equal(decodeTrakBotClarifier('part'),'Как называется деталь или что написано на её маркировке?');
 for(const bad of [null,'constructor','part\nexample','цена 5000','/orders','__proto__']) assert.equal(decodeTrakBotClarifier(bad),null);
 assert.equal(TRAKBOT_AI_LIMIT_24H,5);
});
