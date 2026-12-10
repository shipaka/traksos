import test from 'node:test';
import assert from 'node:assert/strict';
import {groupCabinetMenu} from '../../web/src/cabinetMenuGroups.ts';
test('order history belongs to history and Mini diagnostics to work tools',()=>{
  const groups=groupCabinetMenu([['/orders/history','История заявок'],['/garage','Мой гараж'],['/reviews','Мои отзывы']],[['/mini-diagnostic','Мои диагностики'],['/support','Поддержка']]);
  assert.deepEqual(groups.history.map(x=>x[0]),['/orders/history','/reviews']);
  assert.deepEqual(groups.work.map(x=>x[0]),['/mini-diagnostic','/garage']);
  assert.deepEqual(groups.guidance.map(x=>x[0]),['/support']);
});
test('menu does not invent routes or duplicate omitted quick links',()=>{
  const groups=groupCabinetMenu([['/orders/history','История']],[],['/orders/history']);
  assert.equal(Object.values(groups).flat().length,0);
});
