import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveGuideDestination } from '../src/services/trakbotGuide.ts';
import { setup, ok } from './helpers.ts';

test('TrakBot work queue suggestions retain role boundaries', () => {
  const question = 'Где мои рабочие заявки?';
  for (const [role,path] of [['insurer','/insurance/requests'],['service','/base'],['master','/work/jobs'],['tow','/work/jobs'],['client','/orders'],['driver','/orders']]) {
    assert.equal(resolveGuideDestination(question,[role])?.destination.path,path,role);
  }
  assert.equal(resolveGuideDestination(question,[])?.destination.path,undefined);
});

test('TrakBot service-only verification fallback is reachable and does not grant tech access', async () => {
  const t = await setup();
  try {
    const service = await t.login('+79995556677','service');
    const master = await t.login('+79992223344','master');
    const question = {message:'Где найти техническую базу?'};
    const serviceReply = ok(await t.api('POST','/api/trakbot/answer',question,service.token));
    assert.equal(serviceReply.message.action_path,'/support');
    assert.match(serviceReply.message.body,/подтверждённый профиль/);
    const history = ok(await t.api('GET','/api/trakbot/messages',undefined,service.token));
    assert.equal(history.messages.at(-1).action_path,'/support');
    assert.equal((await t.api('GET','/api/tech/codes?q=P0087',undefined,service.token)).status,403);
    const masterReply = ok(await t.api('POST','/api/trakbot/answer',question,master.token));
    assert.equal(masterReply.message.action_path,'/work/docs');
  } finally { await t.close(); }
});
