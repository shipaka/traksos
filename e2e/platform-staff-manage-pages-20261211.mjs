import {chromium,devices} from 'playwright';
import assert from 'node:assert/strict';
import pg from 'pg';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';

const base=process.env.BASE_URL;
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal(process.env.SANDBOX_INSTANCE,'true');
assert.equal(process.env.TRAKSOS_PLATFORM_STAFF_PILOT,'true');
const api=(path,t,init={})=>fetch(base+path,{...init,headers:{
  'content-type':'application/json',...(t?{authorization:'Bearer '+t}:{})}});
const auth=async role=>{
  const r=await api('/api/sandbox/exchange',null,{method:'POST',
    body:JSON.stringify({ticket:issueSandboxTicket(role,process.env.SANDBOX_SHARED_SECRET)})});
  assert.equal(r.status,200);return (await r.json()).token;
};
const admin=await auth('admin'), neutral=await auth('client');
const root='/api/platform-staff/cabinet';
for(const a of ['client','privacy']){
  const offer=await api('/api/offers/current/'+a,admin).then(r=>r.json());
  if(offer?.id)assert.ok((await api('/api/offers/'+offer.id+'/accept',admin,{method:'POST',body:'{}'})).ok);
}
const owner=(await api('/api/me',admin).then(r=>r.json())).id;
const db=new pg.Client({connectionString:process.env.DATABASE_URL});
await db.connect();
try{
  const people=(await db.query("insert into users(phone,name) select '+7900777'||lpad(i::text,4,'0'),'Учебный сотрудник '||i from generate_series(1,101) i returning id")).rows.map(x=>x.id);
  await db.query(`insert into platform_staff_cabinet_assignments(subject_id,issuer_id,staff_role,invited_at,expires_at,accepted_at)
    select u,$2,'advertiser',now()-interval '3 days',now()-interval '2 days',
    case when n=1 then now()-interval '3 days' else null end from unnest($1::uuid[]) with ordinality x(u,n)`,[people,owner]);
  assert.equal((await api(root+'/manage',admin)).status,409,'original client contract retained');
  assert.equal((await api(root+'/manage?page=1',neutral)).status,403,'unchanged manager-only read');
  assert.equal((await api(root+'/manage?page=0',admin)).status,400);
  assert.equal((await api(root+'/manage?page=1.5',admin)).status,400);
  const pgs=await Promise.all([1,2,3,4,5].map(async n=>{
    const r=await api(root+'/manage?page='+n,admin);
    assert.equal(r.status,200,'page '+n);
    const x=await r.json();
    assert.equal(x.page,n);assert.equal(x.pageSize,30);assert.equal(x.total,101);
    assert.ok(x.items.every(row=>Object.keys(row).sort().join(',')==='expiresAt,id,name,role,state'));
    return x.items;
  }));
  assert.deepEqual(pgs.map(x=>x.length),[30,30,30,11,0]);
  assert.equal(pgs[0][0].state,'active');
  const all=pgs.flat();
  assert.equal(new Set(all.map(x=>x.id)).size,101);
  assert.equal(all.filter(x=>x.state==='expired').length,100);

  const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
  try{await Promise.all([[320,568],[390,844],[1440,900]].map(async ([width,height])=>{
    const context=await b.newContext({viewport:{width,height},serviceWorkers:'block',locale:'ru-RU',reducedMotion:'reduce',
      ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
    try{
      const p=await context.newPage(), errors=[], requests=[];
      p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(8500);
      await context.addInitScript(t=>localStorage.setItem('traksos.token',t),admin);
      await context.route('**/*',r=>{
        if(new URL(r.request().url()).origin!==base||r.request().method()!=='GET')return r.abort();
        if(r.request().url().includes('/manage?page='))requests.push(new URL(r.request().url()).searchParams.get('page'));
        return r.continue();
      });
      await p.goto(base+'/#/platform-staff');
      const cookie=p.getByRole('button',{name:'Понятно',exact:true}).first();if(await cookie.isVisible())await cookie.click();
      const pagination=p.getByRole('navigation',{name:'Страницы назначений платформы'});
      const count=pagination.getByRole('status');
      await count.filter({hasText:'Страница 1 из 4 · всего 101'}).waitFor();
      const active=p.getByRole('button',{name:'Отозвать доступ',exact:true});
      await active.waitFor();assert.equal(await active.count(),1);
      assert.equal(await p.getByRole('button',{name:'Убрать истёкшее приглашение',exact:true}).count(),29);
      await p.getByLabel('Телефон существующего аккаунта').fill('+79009990001');
      const invite=p.getByRole('button',{name:'Пригласить сотрудника'});
      assert.ok(await invite.isEnabled(),'invites not blocked by historical backlog');
      assert.equal(await p.getByText('staff_list_limit',{exact:true}).count(),0);
      for(let i=2;i<=4;i++){
        await pagination.getByRole('button',{name:'Далее',exact:true}).press('Enter');
        await count.filter({hasText:`Страница ${i} из 4 · всего 101`}).waitFor();
      }
      assert.equal(await p.getByRole('button',{name:'Убрать истёкшее приглашение',exact:true}).count(),11);
      assert.equal(await pagination.getByRole('button',{name:'Далее',exact:true}).isEnabled(),false);
      await pagination.getByRole('button',{name:'Назад',exact:true}).press('Enter');
      await count.filter({hasText:'Страница 3 из 4 · всего 101'}).waitFor();
      assert.ok(await count.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>resolve(document.activeElement===el)))));
      assert.equal(await p.getByLabel('Телефон существующего аккаунта').inputValue(),'+79009990001');
      assert.ok(requests.includes('4'));assert.deepEqual(errors,[]);
      console.log('PASS staff manager',width,height,'101 records, active at start, invitations enabled, paging preserves draft');
    }finally{await context.close();}
  }));}finally{await b.close();}
}finally{await db.end();}
