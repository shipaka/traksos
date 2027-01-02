import { test } from 'node:test';
import assert from 'node:assert/strict';
import { customerStageFor, practiceKindFor, practiceStages } from '../../web/src/screens/trainingDemoModel.ts';
import {
  scenarioLibrary, scenariosForRole, allowedScenario, chooseScenarioOption, scenarioCabinetLink,
  type CourseRole, type ScenarioChoice, type ScenarioStep,
} from '../../web/src/screens/scenarioLibrary.ts';

const roles:CourseRole[]=['owner','driver','master','tow','service','insurer','inspection','courier','moderator','admin'];

test('each role receives its own curated and searchable scenario encyclopedia',()=>{
  const names=new Set<string>();
  for(const item of scenarioLibrary) {
    assert.match(item.id,/^[a-z][a-z0-9-]+$/);
    assert.equal(names.has(item.id),false,'duplicate scenario id: '+item.id);
    names.add(item.id);
    assert.ok(item.title.length>12,item.id);
    assert.ok(item.summary.length>20,item.id);
    assert.ok(item.outcome.length>20,item.id);
    assert.ok(item.steps.length>=3,item.id);
    assert.ok(item.link.startsWith('/')&&!item.link.includes('://'),item.id);
    assert.ok(item.roles.length>=1,item.id);
    for(const role of item.roles) assert.ok(roles.includes(role),item.id+': invalid role');
  }
  for(const role of roles) {
    const library=scenariosForRole(role);
    assert.ok(library.length>=2,role+' needs more than one situation');
    assert.ok(library.every(s=>s.roles.includes(role)),role+' leaked another role');
    assert.ok(library.every(s=>allowedScenario(role,s.id)?.id===s.id),role+' cannot open its case');
    assert.ok(scenariosForRole(role,'несуществующий-специальный-запрос').length===0);
  }
  assert.ok(scenariosForRole('master','клиент отказывается платить').some(s=>s.id==='refuses-to-pay'));
  assert.ok(scenariosForRole('owner','сумма выше').some(s=>s.id==='bill-changed'));
  assert.ok(scenariosForRole('driver','мастер не приехал').some(s=>s.id==='no-show'));
  assert.ok(scenariosForRole('admin','поддержка не ответила').some(s=>s.id==='admin-escalation'));
  assert.ok(scenariosForRole('inspection','ошибка в данных').some(s=>s.id==='inspection-conflict'));
});

test('only intended roles can see their cases even when they guess a URL',()=>{
  assert.equal(allowedScenario('service','advert-in-air'),null);
  assert.equal(allowedScenario('tow','bill-changed'),null);
  assert.equal(allowedScenario('driver','refuses-to-pay'),null);
  assert.equal(allowedScenario('insurer','moderator-conflict'),null);
  assert.ok(allowedScenario('master','refuses-to-pay'));
  assert.ok(allowedScenario('owner','advert-in-air'));
  assert.ok(allowedScenario('moderator','advert-in-air'));
  assert.equal(allowedScenario('driver','wrong-id'),null);
});

test('every case has three meaningful decisions and one recommended outcome per step',()=>{
  for(const scenario of scenarioLibrary) {
    scenario.steps.forEach((step,index)=>{
      assert.ok(step.situation.length>20,scenario.id+': situation');
      assert.ok(step.where.length>8,scenario.id+': location');
      assert.ok(step.why.length>15,scenario.id+': rationale');
      assert.equal(step.choices.length,3,scenario.id+': choice count');
      assert.equal(step.choices.filter(x=>x.recommended).length,1,scenario.id+': must not silently accept a harmful answer');
      const labels=new Set(step.choices.map(x=>x.label));
      assert.equal(labels.size,step.choices.length,scenario.id+': options must differ');
      for(const choice of step.choices) {
        assert.ok(choice.label.length>14,scenario.id+': short action');
        assert.ok(choice.feedback.length>25,scenario.id+': explain consequences');
      }
      const goodIndex=step.choices.findIndex(x=>x.recommended);
      const good=chooseScenarioOption(scenario,index,goodIndex);
      assert.equal(good.valid,true);
      assert.equal(good.recommended,true);
      assert.equal(good.finished,index===scenario.steps.length-1);
      assert.equal(good.nextStage,Math.min(index+1,scenario.steps.length-1));
      for(const [j,choice] of step.choices.entries()) {
        if(choice.recommended) continue;
        const bad=chooseScenarioOption(scenario,index,j);
        assert.equal(bad.valid,true);
        assert.equal(bad.recommended,false);
        assert.equal(bad.nextStage,index,'unsafe action must not skip course');
        assert.equal(bad.finished,false);
        assert.equal(bad.feedback,choice.feedback);
      }
    });
  }
});

test('dispatch conflict guidance is admin-only and teaches readback, not automatic retry',()=>{
  const item=allowedScenario('admin','dispatch-setting-conflict');
  assert.ok(item);
  assert.equal(allowedScenario('moderator','dispatch-setting-conflict'),null);
  assert.equal(allowedScenario('owner','dispatch-setting-conflict'),null);
  assert.equal(item.link,'/admin/section/dispatch');
  assert.match(item.steps[0].choices.find(x=>x.recommended)?.label??'',/Перечитать/);
  assert.match(item.steps[1].choices.find(x=>x.recommended)?.feedback??'',/Нового запроса на запись/);
  assert.match(item.steps[2].choices.find(x=>x.recommended)?.feedback??'',/не превращается автоматически/);
});

test('invalid scenario inputs never advance or complete',()=>{
  const s=scenarioLibrary[0];
  for(const [stage,answer] of [[-1,0],[s.steps.length,0],[0,-1],[0,42],[1,1.5]]){
    const x=chooseScenarioOption(s,stage,answer);
    assert.equal(x.valid,false);
    assert.equal(x.finished,false);
  }
});

test('real staff escalation is taught accurately and does not auto-create a ticket',()=>{
  const admin=allowedScenario('admin','admin-escalation');
  assert.ok(admin);
  const text=admin.steps.map(x=>x.situation+' '+x.why+' '+x.choices.map(c=>c.feedback).join(' ')).join(' ');
  assert.match(text,/модератор/);
  assert.match(text,/60 минут/);
  assert.match(text,/администратор/);
  assert.match(allowedScenario('master','refuses-to-pay')?.steps[2].why??'',/модератор/);
  assert.match(allowedScenario('driver','no-show')?.summary??'',/пропал/);
  // Only help routes are suggested; there is no attempt to call a production endpoint.
  assert.ok(scenarioLibrary.every(x=>x.link.startsWith('/')));
});


test('performer training explains the actual immutable 0% promotion and fee cap',()=>{
  const closing=practiceStages.performer.find(s=>s.title.includes('В истории'));
  assert.ok(closing,'performer practice must end with real finance guidance');
  assert.match(closing.explanation,/5 000 ₽/);
  assert.match(closing.explanation,/0%/);
  assert.match(closing.explanation,/баллов мастера равны нулю/);
  assert.match(closing.why,/при создании реальной заявки/);
});

test('owner and driver course teaches the real verified-only dispatch policy',()=>{
  for(const role of ['owner','driver'] as const){
    const item=allowedScenario(role,'verified-only-search');
    assert.ok(item,role+' must receive verification choices');
    assert.equal(item.steps.length,3);
    const teaching=item.steps.map(step=>step.situation+' '+step.where+' '+step.why+' '+step.choices.map(c=>c.feedback).join(' ')).join(' ');
    assert.match(teaching,/Только проверенные/);
    assert.match(teaching,/непроверенн/);
    assert.match(teaching,/сервер сохранит/);
  }
  assert.equal(allowedScenario('master','verified-only-search'),null);
  assert.equal(allowedScenario('insurer','verified-only-search'),null);
});

test('courier has a private role-specific training path and truthful handover sequence',()=>{
  assert.equal(practiceKindFor('courier'),'courier');
  assert.equal(practiceKindFor('inspection'),'inspection');
  assert.equal(practiceStages.courier.length,7);
  assert.match(practiceStages.courier[4].explanation,/код/i);
  assert.match(practiceStages.courier[5].explanation,/подтверждает сам клиент/i);
  const courier=scenariosForRole('courier');
  assert.ok(courier.length>=3,'courier should have two private situations and safe common cases');
  assert.ok(courier.some(s=>s.id==='courier-code-handover'));
  assert.ok(courier.some(s=>s.id==='courier-code-locked'));
  assert.ok(courier.some(s=>s.id==='app-not-working'));
  for(const id of ['courier-code-handover','courier-code-locked']){
    const scenario=allowedScenario('courier',id);
    assert.ok(scenario);
    assert.equal(scenario.steps.length,3);
    for(const wrongRole of ['owner','driver','master','tow','service','insurer','inspection','moderator','admin'] as const)
      assert.equal(allowedScenario(wrongRole,id),null,wrongRole+' should not receive courier case');
    const text=scenario.steps.map(x=>x.situation+' '+x.why+' '+x.choices.map(c=>c.label).join(' ')).join(' ');
    assert.match(text,/код/i);
  }
  assert.ok(courier.every(x=>x.link.startsWith('/')));
});


test('calendar training separates pending proposals, reservations and actual availability by role',()=>{
  for(const role of ['owner','driver','master','tow'] as const){
    const item=allowedScenario(role,'calendar-reservation-conflict');
    assert.ok(item);
    assert.equal(item.steps.length,4);
    const text=item.steps.map(step=>step.situation+' '+step.why+' '+step.choices.map(c=>c.feedback).join(' ')).join(' ');
    assert.match(text,/желаемое время не обещает/);
    assert.match(text,/блокирует отправку и оплату/);
    assert.match(text,/неистёкший подтверждённый резерв/);
    assert.match(text,/пустой календарь не гарантирует/);
    assert.match(text,/одна заявка в обоих днях/);
    assert.match(text,/закончился ровно в полночь/);
    assert.equal(item.link,'/help','course must not link a performer to a customer-only calendar');
  }
  for(const role of ['insurer','service','inspection','courier','moderator','admin'] as const)
    assert.equal(allowedScenario(role,'calendar-reservation-conflict'),null);
});


test('workshop referral training distinguishes sharing, booking consent and receipt recovery',()=>{
  for(const role of ['owner','driver','master','tow','service'] as const){
    const item=allowedScenario(role,'sto-linked-handoff');
    assert.ok(item);
    const [proposal,permission,recovery]=item.steps;
    assert.match(proposal.why,/сам по себе не передаёт техническое заключение/);
    assert.match(permission.why,/не создаёт запись и не подтверждает оплату/);
    assert.match(permission.choices.find(c=>c.recommended)!.label,/машину, прицеп, заключение/);
    assert.match(permission.choices.find(c=>c.recommended)!.feedback,/без подписи мастера и номера исходной заявки/);
    assert.match(recovery.where,/Проверить отправку/);
    for(const [index,choice] of recovery.choices.entries())
      assert.equal(chooseScenarioOption(item,2,index).finished,choice.recommended);
    assert.equal(scenariosForRole(role,'заключение мастера').some(i=>i.id===item.id),true);
  }
  for(const role of ['insurer','inspection','courier','moderator','admin'] as const)
    assert.equal(allowedScenario(role,'sto-linked-handoff'),null);
});

test('STO civil-date training separates calendar day from confirmed time and avoids duplicate bookings',()=>{
  for(const role of ['owner','driver','service'] as const){
    const item=allowedScenario(role,'sto-booking-civil-day');
    assert.ok(item);
    assert.equal(item.steps.length,3);
    assert.match(JSON.stringify(item.steps[1]),/25:61/);
    assert.match(JSON.stringify(item.steps[1]),/00:00–23:59/);
    const correct=item.steps.map(s=>s.choices.find(c=>c.recommended)?.feedback??'').join(' ');
    assert.match(correct,/дата записи сохраняется при смене часового пояса/);
    assert.match(correct,/без точного часа не означает запись на определённое время/);
    assert.match(correct,/невозможное время не отправляется/);
    assert.match(correct,/не меняем запись или оплату автоматически/);
    assert.equal(item.link,'/help');
  }
  for(const role of ['master','tow','insurer','inspection','courier','moderator','admin'] as const)
    assert.equal(allowedScenario(role,'sto-booking-civil-day'),null);
});

test('owner and driver learn that monthly limits do not transfer between employers',()=>{
  for(const role of ['owner','driver'] as const){
    const item=allowedScenario(role,'driver-limit');
    assert.ok(item);
    const step=item.steps.find(s=>s.situation.includes('сменил автопарк'));
    assert.ok(step);
    const recommended=step.choices.filter(c=>c.recommended);
    assert.equal(recommended.length,1);
    assert.match(recommended[0]!.label,/только заявки за счёт нового владельца/);
    assert.match(recommended[0]!.feedback,/исходного плательщика/);
  }
  assert.equal(allowedScenario('master','driver-limit'),null);
});


test('technical support course explains consent and uncertainty without pretending the feature is always enabled',()=>{
  for(const role of roles){
    const item=allowedScenario(role,'app-not-working');
    assert.ok(item,role+' needs a technical support course');
    assert.equal(item.steps.length,3);
    const text=item.steps.map(step=>[step.situation,step.where,step.why,...step.choices.map(c=>c.label+' '+c.feedback)].join(' ')).join(' ');
    assert.match(text,/Сообщить о проблеме/);
    assert.match(text,/явное согласие/);
    assert.match(text,/только при включённой функции/);
    assert.match(text,/после перезагрузки проверить список обращений/);
    assert.match(text,/Не меняйте текст/);
    assert.equal(item.link,'/support/new');
  }
});

test('optional parts recommendation training preserves revision and payment boundaries',()=>{
  for(const role of ['owner','master'] as const){
    const item=allowedScenario(role,'parts-recommendation-review');
    assert.ok(item);assert.equal(item.steps.length,3);
    const text=item.steps.map(step=>step.why+' '+step.choices.map(choice=>choice.feedback).join(' ')).join(' ');
    assert.match(text,/по умолчанию отключён/);
    assert.match(text,/Новая редакция требует отдельного решения/);
    assert.match(text,/неизменённый запрос/);
    assert.match(text,/не создаёт платёж/);
  }
  for(const role of ['driver','tow','service','insurer','inspection','courier','moderator','admin'] as const)
    assert.equal(allowedScenario(role,'parts-recommendation-review'),null);
});

test('STO training distinguishes a page filter from the complete financial history',()=>{
  const item=allowedScenario('service','sto-invoice-history');
  assert.ok(item);
  assert.equal(item.link,'/base/money');
  assert.equal(item.steps.length,3);
  const text=item.steps.map(step=>[step.situation,step.why,...step.choices.map(c=>c.feedback)].join(' ')).join(' ');
  assert.match(text,/не ограничена текущей страницей/);
  assert.match(text,/только к текущей странице/);
  assert.match(text,/не является подтверждённым нулём/);
  assert.match(text,/не заменяет сверку банковских документов/);
  assert.ok(scenariosForRole('service','старые счета').some(s=>s.id===item.id));
  for(const role of roles.filter(r=>r!=='service'))assert.equal(allowedScenario(role,item.id),null);
});

test('order chat course teaches explicit same-key recovery, archive and current participant access',()=>{
  for(const role of ['owner','driver','master','tow','service'] as const){
    const item=allowedScenario(role,'order-chat-send-recovery');
    assert.ok(item);
    assert.equal(item.steps.length,3);
    assert.equal(item.link,'/help');
    const text=item.steps.map(s=>s.situation+' '+s.why+' '+s.choices.filter(c=>c.recommended).map(c=>c.label+' '+c.feedback).join(' ')).join(' ');
    assert.match(text,/тот же идентификатор/);
    assert.match(text,/точный прежний текст/);
    assert.match(text,/повторный запрос отправки не нужен/);
    assert.match(text,/в архиве только читать/);
    assert.match(text,/Прежний водитель после утраты привязки не получает доступ/);
    assert.match(text,/отпечаток, а не исходный текст/);
  }
  for(const role of ['insurer','inspection','courier','moderator','admin'] as const)
    assert.equal(allowedScenario(role,'order-chat-send-recovery'),null);
});


test('station admission course keeps existing repairs and verification separate',()=>{
  const item=allowedScenario('service','station-admission-pause');
  assert.ok(item);
  assert.equal(item.steps.length,4);
  assert.equal(item.link,'/help');
  const text=item.steps.map(s=>s.why+' '+s.choices.filter(c=>c.recommended).map(c=>c.feedback).join(' ')).join(' ');
  assert.match(text,/текущие записи и ремонты сохраняются/);
  assert.match(text,/проверить фактический статус/);
  assert.match(text,/Если виды приёма изменились, перечитайте настройки и подтвердите актуальный список заново/);
  assert.match(text,/не заменяет проверку СТО и график/);
  assert.match(text,/не гарантирует свободное время/);
  const booking=item.steps[3];
  assert.match(booking.situation,/25:99/);
  const correct=booking.choices.findIndex(x=>x.recommended);
  const decision=chooseScenarioOption(item,3,correct);
  assert.equal(decision.finished,true);
  assert.match(decision.feedback,/00:00–23:59/);
  assert.match(decision.feedback,/до 300 символов/);
  assert.match(decision.feedback,/может не заполнять примерное время/);
  assert.match(decision.feedback,/не является подтверждением СТО/);
  const unsafe=booking.choices.findIndex(x=>x.label.includes('Подтвердить 25:99'));
  assert.equal(chooseScenarioOption(item,3,unsafe).finished,false);
  for(const role of ['owner','driver','master','tow','insurer','inspection','courier','moderator','admin'] as const)
    assert.equal(allowedScenario(role,'station-admission-pause'),null);
});

test('STO revision course requires current payer approval and separate invoice components',()=>{
  for(const role of ['owner','service'] as const){
    const item=allowedScenario(role,'sto-current-invoice-revision');
    assert.ok(item);
    assert.equal(item.steps.length,3);
    assert.match(item.steps[0].why,/финального отчёта и подтверждения плательщика/);
    assert.match(item.steps[1].why,/отдельной суммой запчастей/);
    assert.match(item.steps[2].choices.find(c=>c.recommended)!.label,/актуальную версию/);
  }
  for(const role of ['driver','master','tow','insurer','inspection','courier','moderator','admin'] as const)
    assert.equal(allowedScenario(role,'sto-current-invoice-revision'),null);
});

test('garage trailer course separates live scope, recommendation and historical snapshot',()=>{
  for(const role of ['owner','driver'] as const){
    const item=allowedScenario(role,'garage-trailer-scope');assert.ok(item);
    assert.equal(item.steps.length,3);
    assert.match(item.steps[0].why,/актуальную сцепку/);
    assert.match(item.steps[1].why,/тому же прицепу/);
    assert.match(item.steps[2].why,/на момент оформления/);
  }
  for(const role of ['master','tow','service','insurer','inspection','courier','moderator','admin'] as const)
    assert.equal(allowedScenario(role,'garage-trailer-scope'),null);
});


test('active GPS privacy course distinguishes current assignment, stale position and payment',()=>{
  for(const role of ['owner','driver','master','tow'] as const){
    const item=allowedScenario(role,'active-order-gps-privacy');
    assert.ok(item);
    assert.equal(item.steps.length,3);
    const teaching=item.steps.map(x=>x.situation+' '+x.why+' '+x.choices.map(c=>c.feedback).join(' ')).join(' ');
    assert.match(teaching,/больше двух минут/);
    assert.match(teaching,/не запускает оплату/);
    assert.match(teaching,/прежнего мастера через историю не раскрываются/);
    assert.match(teaching,/повторно проверяет права доступа/);
    assert.equal(item.link,'/help');
  }
  for(const role of ['service','insurer','inspection','courier','moderator','admin'] as const)
    assert.equal(allowedScenario(role,'active-order-gps-privacy'),null);
});


test('planned visit course separates intent, estimated capacity and financial consent',()=>{
  for(const role of ['owner','driver','master','tow'] as const){
    const item=allowedScenario(role,'planned-visit-precheckout');assert.ok(item);
    assert.equal(item.steps.length,3);assert.equal(item.link,'/help');
    const teaching=item.steps.map(x=>x.situation+' '+x.why+' '+x.choices.map(c=>c.feedback).join(' ')).join(' ');
    assert.match(teaching,/не является финансовым согласием/);
    assert.match(teaching,/не гарантирует свободный интервал/);
    assert.match(teaching,/не создаёт заказ/);
    assert.match(teaching,/реальная оплата недоступна/);
    assert.match(teaching,/истечение планового интервала не доказывает выполнение или возврат денег/);
  }
  for(const role of ['service','insurer','inspection','courier','moderator','admin'] as const)
    assert.equal(allowedScenario(role,'planned-visit-precheckout'),null);
});


test('GPS delivery course is limited to mobile workers and does not promise background tracking or arrival',()=>{
  for(const role of ['master','tow'] as const){
    const item=allowedScenario(role,'performer-gps-acknowledgment');assert.ok(item);
    assert.equal(item.steps.length,3);
    assert.match(item.steps[0].why,/свежую точку/);
    assert.match(item.steps[1].why,/фоновая передача Android не подтверждена/);
    assert.match(item.steps[0].choices[2].feedback,/не является доказательством прибытия или оплаты/);
    assert.match(item.steps[2].choices[1].feedback,/не запускают оплату/);
    assert.match(item.steps[2].choices[0].feedback,/действующая заявка/);
  }
  for(const role of ['owner','driver','service','insurer','inspection','courier','moderator','admin'] as const)
    assert.equal(allowedScenario(role,'performer-gps-acknowledgment'),null);
});

test('courier delivery support course teaches assigned active delivery and secret boundaries',()=>{
  const course=allowedScenario('courier','courier-code-locked');
  assert.ok(course);
  assert.equal(allowedScenario('owner','courier-code-locked'),null);
  assert.match(course.steps[1].choices[0].label,/назначенного активного рейса/);
  assert.match(course.steps[1].choices[0].feedback,/проверяет действующее назначение/);
  assert.match(course.steps[1].choices[0].feedback,/Не передавайте код вручения/);
  assert.match(course.steps[1].choices[0].feedback,/не меняет статус доставки/);
});


test('scheduled line expiry course teaches current status and preserves accepted work',()=>{
  const id='performer-scheduled-line-expiry';
  const master=allowedScenario('master',id);
  assert.ok(master);
  assert.ok(allowedScenario('tow',id));
  assert.equal(allowedScenario('owner',id),null);
  assert.equal(allowedScenario('service',id),null);
  assert.match(master.steps[0].why,/актуальный график и ручное продление/);
  assert.match(master.steps[1].why,/не отменяет принятую работу/);
  assert.match(master.steps[2].why,/Незакреплённые приглашения освобождаются/);
  assert.match(master.steps[2].choices[0].feedback,/действующие приглашения/);
});


test('live invitation course distinguishes expired calls, manual SOS bidding and current access',()=>{
  const id='live-invitation-access';
  const course=allowedScenario('master',id);
  assert.ok(course);
  assert.ok(allowedScenario('tow',id));
  assert.equal(allowedScenario('owner',id),null);
  assert.match(course.steps[0].why,/отменённые и просроченные звонки не восстанавливаются/);
  assert.match(course.steps[1].why,/В торгах SOS клиент сам выбирает отклик/);
  assert.match(course.steps[1].why,/поиск может расшириться или завершиться/);
  assert.match(course.steps[1].choices[0].feedback,/Не выезжайте по одному отклику/);
  assert.match(course.steps[1].choices[1].feedback,/таймер не назначает исполнителя по отклику SOS/);
  assert.match(course.steps[2].why,/текущей ролью и состоянием аккаунта/);
});


test('dispatch recovery course requires confirmed state and no duplicate order',()=>{
  const id='dispatch-recovery-confirmed-state';
  for(const role of ['owner','driver','master','tow'] as const)assert.ok(allowedScenario(role,id));
  assert.equal(allowedScenario('insurer',id),null);
  const course=allowedScenario('master',id);
  assert.ok(course);
  assert.match(course.steps[0].why,/не гарантирует выезд/);
  assert.match(course.steps[1].choices[0].feedback,/проверяется на сервере/);
  assert.match(course.steps[2].why,/не отменяет принятую работу/);
});


test('performer order history course is scoped and does not equate missing rows with cancellation or payment',()=>{
  const item=allowedScenario('master','performer-order-history');
  assert.ok(item);
  assert.equal(allowedScenario('tow',item.id)?.id,item.id);
  for(const role of ['owner','driver','service','admin'] as const)assert.equal(allowedScenario(role,item.id),null);
  assert.equal(item.link,'/work/jobs');
  assert.match(item.steps[0].why,/не зависит/);
  assert.match(item.steps[1].why,/точному номеру/);
  assert.match(item.steps[2].why,/не меняет статус/);
});

test('client active order course preserves approval, current assignment and archive boundary',()=>{
  const id='client-active-order-archive';
  for(const role of ['owner','driver'] as const)assert.ok(allowedScenario(role,id));
  for(const role of ['master','tow','service','admin'] as const)assert.equal(allowedScenario(role,id),null);
  const item=allowedScenario('driver',id);
  assert.ok(item);
  assert.match(item.steps[0].why,/не зависят от лимита истории/);
  assert.match(item.steps[1].why,/не означает принятие или оплату/);
  assert.match(item.steps[2].why,/действующего назначения/);
});

test('support queue course prioritizes the nearest first-response deadline for staff only',()=>{
  const course=allowedScenario('admin','admin-escalation');
  assert.ok(course);
  assert.ok(allowedScenario('moderator','admin-escalation'));
  assert.equal(allowedScenario('owner','admin-escalation'),null);
  const step=course.steps.find(s=>s.situation.includes('много новых обращений'));
  assert.ok(step);
  assert.match(step.why,/по ближайшему сроку во всей выбранной очереди/);
  assert.match(step.why,/по 30 обращений/);
  assert.doesNotMatch(step.why,/200 записей/);
  assert.equal(scenarioCabinetLink(course,'admin'),'/admin/section/support');
  assert.equal(scenarioCabinetLink(course,'moderator'),'/moderation/support');
  for(const role of roles.filter(r=>r!=='admin'&&r!=='moderator'))assert.equal(allowedScenario(role,course.id),null);
  assert.equal(scenarioCabinetLink(allowedScenario('owner','app-not-working')!,'owner'),'/support/new');
  assert.match(step.why,/даже если просрочка ещё не отмечена/);
  assert.equal(step.choices[0].recommended,true);
  assert.match(step.choices[0].feedback,/не меняет правила эскалации/);
});


test('STO customer training distinguishes catalogue match and explicit booking submission',()=>{
  const stage=customerStageFor('СТО',3);
  assert.match(stage.explanation,/заявленную услугу/);
  assert.match(stage.explanation,/неизвестное расстояние не входит в радиус/);
  assert.match(stage.explanation,/предвыбор услуги не отправляет запись автоматически/);
  assert.match(stage.explanation,/ожидает подтверждения станции/);
});

test('repeat invitation training preserves old financial state and requires acceptance',()=>{
  const item=allowedScenario('master','repeat-after-emergency-release');
  assert.ok(item);
  const teaching=item.steps.map(s=>[s.situation,s.why,...s.choices.map(c=>c.feedback)].join(' ')).join(' ');
  assert.match(teaching,/не означает поступления денег/);
  assert.match(teaching,/не означает автоматического назначения/);
  assert.match(teaching,/Обычные ограничения доступности и резерва сохраняются/);
  assert.match(teaching,/не меняет финансовый статус старого заказа/);
  assert.equal(allowedScenario('driver',item.id),null);
});

test('repeat invitation course explains live eligibility rather than guaranteed assignment',()=>{
  const item=allowedScenario('master','repeat-after-emergency-release');
  assert.ok(item);
  assert.ok(item.steps.some(step=>step.choices.some(choice=>choice.recommended&&choice.feedback.includes('повторно проверяет роль, профиль и доступность'))));
});

test('completed work payment course separates confirmation from payment and prevents duplicate writes',()=>{
  const item=allowedScenario('owner','completed-work-payment-status');
  assert.ok(item);
  assert.ok(allowedScenario('driver',item.id));
  assert.equal(allowedScenario('master',item.id),null);
  assert.match(item.steps[0].why,/подтверждение работы не означает поступление денег/);
  assert.match(item.steps[1].why,/не означает, что платёж прошёл/);
  assert.match(item.steps[2].choices[0].feedback,/не создавайте повторный платёж/);
  for(let stage=0;stage<item.steps.length;stage++){
    assert.equal(chooseScenarioOption(item,stage,0).recommended,true);
    assert.equal(chooseScenarioOption(item,stage,1).recommended,false);
  }
});


test('optional performer settings reset course remains role-scoped',()=>{
  const id='performer-reset-optional-settings';
  for(const role of ['master','tow'] as const)assert.ok(allowedScenario(role,id));
  assert.equal(allowedScenario('owner',id),null);
  assert.equal(allowedScenario('driver',id),null);
});

test('insurance recovery teaches readback and same-intent retry only to intended roles',()=>{
  const item=allowedScenario('insurer','insurance-docs');
  assert.ok(item);
  assert.ok(allowedScenario('owner','insurance-docs'));
  assert.equal(allowedScenario('master','insurance-docs'),null);
  const step=item.steps.find(s=>s.situation.includes('Ответ на отправку уточнения потерян'));
  assert.ok(step);
  const correct=step.choices.find(c=>c.recommended);
  assert.match(correct?.label??'',/Сверить переписку без новой отправки/);
  assert.match(correct?.feedback??'',/тот же ключ/);
});

test('station catalogue training separates verified place, ranking and booking for both client roles',()=>{
  const id='sto-catalog-place-and-sort';
  for(const role of ['owner','driver'] as const){
    const course=allowedScenario(role,id);
    assert.ok(course);
    assert.equal(course.link,'/services');
    assert.equal(course.steps.length,4);
    const correct=course.steps.map(step=>step.choices.filter(x=>x.recommended));
    assert.deepEqual(correct.map(x=>x.length),[1,1,1,1]);
    assert.match(correct[0][0].label,/Повторить.*район/);
    assert.match(correct[1][0].label,/Свободнее.*расстояние/);
    assert.match(correct[2][0].feedback,/не обещает партнёрство.*не создаёт запись/);
    assert.match(correct[3][0].label,/Перечитать новый вопрос.*той же записи/);
    assert.match(correct[3][0].feedback,/устаревший ответ не подтверждает новый вопрос/);
  }
  assert.equal(allowedScenario('master',id),null);
});

test('STO verification notice training stays in the service cabinet and never guesses older results',()=>{
  const item=allowedScenario('service','station-verification-notice');
  assert.ok(item);
  assert.deepEqual(item.roles,['service']);
  assert.ok(scenariosForRole('service','результат проверки').includes(item));
  for(const role of roles.filter(role=>role!=='service'))assert.equal(allowedScenario(role,item.id),null);
  const fragments=[/только при действующем доступе к кабинету СТО/,/карточку СТО или документы мастера/,/не подтверждает адрес и не публикует точку автоматически/];
  for(const [stage,pattern] of fragments.entries()){
    const step:ScenarioStep=item.steps[stage];
    const good:number=step.choices.findIndex((choice:ScenarioChoice)=>choice.recommended);
    assert.equal(chooseScenarioOption(item,stage,good).finished,stage===fragments.length-1);
    assert.match(chooseScenarioOption(item,stage,good).feedback,pattern);
    step.choices.forEach((choice:ScenarioChoice,index:number)=>{
      if(!choice.recommended)assert.equal(chooseScenarioOption(item,stage,index).nextStage,stage);
    });
  }
});


test('STO specialty training separates refrigeration and truck wash and teaches confirmed scope',()=>{
  for(const role of ['owner','driver','service'] as const){
    const item=allowedScenario(role,'sto-refrigeration-truck-wash');
    assert.ok(item);
    assert.equal(item.steps.length,3);
    assert.equal(item.link,'/help');
    const correct=item.steps.map(s=>s.choices.find(c=>c.recommended)?.feedback??'').join(' ');
    assert.match(correct,/холодильных установок/);
    assert.match(correct,/Марку установки знать необязательно/);
    assert.match(correct,/Мойка не означает ремонт двигателя/);
    assert.match(correct,/отклоняется сервером/);
  }
  for(const role of ['master','tow','insurer','inspection','courier','moderator','admin'] as const)
    assert.equal(allowedScenario(role,'sto-refrigeration-truck-wash'),null);
});

test('Предложение об улучшении отделено от сообщения о сбое для каждой роли', () => {
  for (const role of roles) {
    const scenario = scenariosForRole(role).find(item => item.id === 'app-not-working');
    assert.ok(scenario, role);
    const step = scenario.steps.find(item => item.where.includes('Сообщить о проблеме'));
    assert.ok(step);
    const feedback = step.choices.find(choice => choice.recommended)?.feedback ?? '';
    assert.match(feedback, /Поддержка → Предложить улучшение/);
    assert.match(feedback, /без вашего согласия/);
  }
});

test('support training tells staff to clear assignment filters for an SLA review',()=>{
  for(const role of ['admin','moderator'] as const){
    const item=allowedScenario(role,'admin-escalation');
    assert.ok(item);
    const step=item.steps.find(s=>s.situation.includes('скоро истекает срок'));
    assert.ok(step);
    const advice=step.choices.find(c=>c.recommended)?.feedback??'';
    assert.match(advice,/Сбросьте фильтр «Мои» или «Без ответственного»/);
    assert.match(advice,/не назначает ответственного/);
  }
  assert.equal(allowedScenario('owner','admin-escalation'),null);
});

test('STO booking recovery teaches readback before another application',()=>{
  for(const role of ['owner','driver'] as const){
    const item=allowedScenario(role,'sto-booking-civil-day');
    assert.ok(item);
    const stage=2,step=item.steps[stage];
    assert.match(step.where,/Проверить отправку/);
    const recommended=step.choices.findIndex(choice=>choice.recommended);
    assert.match(step.choices[recommended].feedback,/сначала откройте историю/);
    assert.match(step.choices[recommended].feedback,/без изменения полей/);
    assert.equal(chooseScenarioOption(item,stage,recommended).finished,true);
    for(const [index,choice] of step.choices.entries())if(!choice.recommended)
      assert.equal(chooseScenarioOption(item,stage,index).finished,false);
  }
});

test('support reply course distinguishes a retry from a new message and checks history after reload',()=>{
  for(const role of ['owner','driver','master','courier','moderator','admin'] as const){
    const item=scenariosForRole(role,'').find(v=>v.id==='support-reply-same-attempt');
    assert.ok(item,role);
    const copy=JSON.stringify(item);
    assert.match(copy,/повторить тот же текст/i);
    assert.match(copy,/перечитать своё обращение/i);
    assert.match(copy,/после перезагрузки или смены аккаунта/i);
    assert.equal(item.link,'/support');
  }
});

test('учебный выезд предшествует прибытию у всех выездных исполнителей',()=>{
  for(const role of ['master','tow','master_service']){
    const stages=practiceStages[practiceKindFor(role)];
    const accepted=stages.findIndex(s=>s.status==='Принято');
    assert.ok(accepted>=0);
    assert.equal(stages[accepted].button,'Выехал');
    assert.equal(stages[accepted+1].status,'Выехал');
    assert.equal(stages[accepted+1].button,'На месте');
    assert.equal(stages.findIndex(s=>s.status==='На месте'),accepted+2);
  }
});

test('owner and driver check the same order after a missing decision alert',()=>{
  for(const role of ['owner','driver'] as const){
    const step=allowedScenario(role,'driver-limit')?.steps.find(s=>s.situation.includes('водитель не получил уведомление'));
    assert.ok(step);
    const good=step.choices.filter(c=>c.recommended);
    assert.equal(good.length,1);
    assert.match(good[0]!.label,/ту же заявку и проверить статус/);
    assert.match(good[0]!.feedback,/ждёт решения.*владелец.*не подтверждает оплату или назначение/);
  }
});

test('owner decision race and on-road client card preserve the actual customer scope',()=>{
  for(const role of ['owner','driver'] as const){
    const step=allowedScenario(role,'driver-limit')?.steps.find(s=>s.situation.includes('Два решения владельца'));
    assert.ok(step);
    assert.match(step.why,/только пока заявка ждёт согласования/);
    const recommended=step.choices.filter(c=>c.recommended);
    assert.equal(recommended.length,1);
    assert.match(recommended[0]!.label,/Обновить карточку/);
    assert.match(recommended[0]!.feedback,/не меняет состоявшийся статус.*не создаёт ещё одного события, сообщения или уведомления/);
  }
  for(const role of ['master','tow'] as const){
    const step=allowedScenario(role,'performer-order-history')?.steps.find(s=>s.situation.includes('принадлежит другой компании'));
    assert.ok(step);
    assert.match(step.why,/только для клиента исходной заявки.*завершённых или ожидающих подтверждения/);
    const recommended=step.choices.filter(c=>c.recommended);
    assert.equal(recommended.length,1);
    assert.match(recommended[0]!.feedback,/из заказа без актуального госномера другого владельца; чужой архив не открывается/);
  }
});

test('consultation acceptance, same vehicle and one-time discount are separate decisions',()=>{
  for (const role of ['owner','driver'] as const) {
    const course=allowedScenario(role,'consult-follow-up');
    assert.ok(course);
    assert.deepEqual(course.steps.map(s=>s.choices.filter(c=>c.recommended).length),[1,1,1,1]);
    assert.match(course.steps[3]!.why,/смены цены требуется повторное согласие/);
    assert.match(course.steps[0]!.why,/Без вашего подтверждения.*открытой/);
    assert.match(course.steps[1]!.why,/исходной машине/);
    assert.match(course.steps[2]!.why,/разовой скидки.*при оформлении/);
  }
  assert.equal(allowedScenario('master','consult-follow-up'),null);
});
