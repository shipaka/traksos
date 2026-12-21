// Local developer tool. No public sign-in route, production keys or shared DB.
import pg from 'pg';
import http from 'node:http';
import {randomBytes} from 'node:crypto';
import {spawn,execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {SANDBOX_ROLES,issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';

const database = new URL(process.env.REVIEW_DATABASE_URL || 'postgres://postgres@127.0.0.1:5432/review_sandbox');
if (!['postgres:', 'postgresql:'].includes(database.protocol) || database.hostname !== '127.0.0.1' ||
    database.pathname !== '/review_sandbox' || database.search || database.hash || process.env.NODE_ENV === 'production')
  throw Error('Для просмотра нужна отдельная локальная база review_sandbox');
if (!existsSync('web/dist/index.html')) throw Error('Сначала выполните npm run build');
const key = () => randomBytes(32).toString('hex');
const app = 'http://127.0.0.1:18231';
const portal = 'http://127.0.0.1:18230';
const env = {
  PATH:process.env.PATH, NODE_ENV:'development', DATABASE_URL:database.href,
  PORT:'18231', PUBLIC_URL:app, CORS_ORIGINS:app, TRAKSOS_LOCAL_REVIEW:'1',
  SANDBOX_INSTANCE:'true', SANDBOX_SHARED_SECRET:key(), APP_SECRET:key(),
  ADMIN_PHONES:'+79000000001', MODERATOR_PHONES:'+79000000005',
  TRAKSOS_SHOP_FIXTURES:'1', PAYMENT_PROVIDER:'mock',
  TRAKSOS_SANDBOX_MOCK_CHECKOUT:'true', TRAKSOS_FLEET_STAFF_PILOT:'true',
  TRAKSOS_PLATFORM_STAFF_PILOT:'true', SMS_PROVIDER:'log', PUSH_PROVIDER:'log',
};
const options = {env,stdio:'inherit'};
execFileSync(process.execPath,['--import','tsx','server/src/seedSandbox.ts'],options);
// The fixture flag alone leaves the default catalogue closed.
const db = new pg.Client({connectionString:database.href});
await db.connect();
try {
  await db.query(`insert into settings(key,value) values ('shop','{"enabled":true}'::jsonb)
    on conflict(key) do update set value=settings.value || excluded.value,updated_at=now()`);
} finally { await db.end(); }
const child = spawn(process.execPath,['--import','tsx','server/src/main.ts'],options);
child.once('exit',code=>process.exit(code ?? 1));
process.on('exit',()=>child.kill());
for(const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>child.kill());
const labels = {
  client:'Клиент',owner:'Владелец парка',driver:'Водитель',master:'Выездной мастер',
  tow:'Эвакуатор',service:'СТО',master_service:'Мастер и СТО',insurer:'Страхование',
  inspection:'Техосмотр',courier:'Курьер',moderator:'Модератор',admin:'Администратор',
};
const page = `<!doctype html><html lang="ru"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Кабинеты TrakSOS</title><style>
*{box-sizing:border-box}body{margin:auto;padding:6vh 5vw;max-width:1050px;background:#081826;color:#eff8ff;font:16px/1.5 system-ui}
strong{color:#ff9648;letter-spacing:2px}h1{font-size:clamp(28px,5vw,46px);margin:16px 0 0}
p{color:#b4cad9;margin:6px 0 28px}form{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(230px,100%),1fr));gap:12px}
button{color:inherit;background:#10293b;padding:20px;text-align:left;border:1px solid #345266;border-radius:16px;font:600 17px system-ui;cursor:pointer}
button:hover,button:focus-visible{background:#173c54;outline:2px solid #56ddec}
button:after{content:"→";float:right;color:#56ddec}a{display:inline-block;color:#62e2ef;padding:20px 0}
</style><main><strong>TRAKSOS / ПРОВЕРКА</strong><h1>Выберите кабинет</h1>
<p>Учебная база · 12 ролей. Вернитесь сюда для смены роли. Для одновременной работы используйте разные профили браузера.</p>
<form method="post">${SANDBOX_ROLES.map(role=>`<button formaction="/${role}">${labels[role]}</button>`).join('')}</form>
<a href="${app}/">Открыть сайт в текущей сессии →</a></main></html>`;
http.createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'");
  res.setHeader('Referrer-Policy','strict-origin');
  if(req.headers.host!=='127.0.0.1:18230') return res.writeHead(403).end();
  if(req.method==='GET' && req.url==='/') return res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'}).end(page);
  const role = SANDBOX_ROLES.find(r=>req.url==='/'+r);
  if(!role || req.method!=='POST' || req.headers.origin!==portal) return res.writeHead(403).end();
  const ticket = issueSandboxTicket(role,env.SANDBOX_SHARED_SECRET);
  res.writeHead(303,{Location:app+'/#/sandbox-enter?ticket='+encodeURIComponent(ticket)}).end();
}).listen(18230,'127.0.0.1',()=>console.log('Кабинеты TrakSOS',portal));
