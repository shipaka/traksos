export type CabinetMenuLink=[path:string,label:string];

function isDocument(path:string) {
  return path==='/rules'||path==='/offers'||path==='/privacy'||
    path==='/work/docs'||path.startsWith('/offer/');
}
function isFinance(path:string) {
  return ['/work/me/money','/work/me/tax','/base/money','/economics','/admin/section/payments','/insurance/finance','/inspections/finance'].includes(path);
}
function isSettings(path:string) {
  return ['/profile','/work/me','/work/me/about','/work/me/phone','/work/me/cars','/work/me/schedule',
    '/work/filter','/base/me','/admin/section/settings'].includes(path);
}
function isWorkTool(path:string) {
  return path==='/shop'||path==='/mini-diagnostic'||path.startsWith('/techbase/');
}

/** Group only existing, role-filtered routes; never grant access here.
 * Preserve exact labels (except the canonical privacy policy label), and
 * prioritize available tools without introducing another destination. */
export function groupCabinetMenu(account:CabinetMenuLink[],help:CabinetMenuLink[],omit:readonly string[]=[]){
  const seen=new Set(omit);
  const helpPaths=new Set(help.map(([path])=>path));
  const work:CabinetMenuLink[]=[];
  const tools:CabinetMenuLink[]=[];
  const finance:CabinetMenuLink[]=[];
  const settings:CabinetMenuLink[]=[];
  const history:CabinetMenuLink[]=[];
  const guidance:CabinetMenuLink[]=[];
  const documents:CabinetMenuLink[]=[];
  for(const [path,label] of [...account,...help]){
    if(!path.startsWith('/')||!label.trim()||seen.has(path))continue;
    seen.add(path);
    const entry:CabinetMenuLink=[path,path==='/offer/privacy'?'Политика персональных данных':label];
    if(isDocument(path))documents.push(entry);
    else if(isFinance(path))finance.push(entry);
    else if(isSettings(path))settings.push(entry);
    else if(['/orders','/orders/history','/work/jobs','/reviews'].includes(path))history.push(entry);
    else if(isWorkTool(path))tools.push(entry);
    else if(helpPaths.has(path))guidance.push(entry);
    else work.push(entry);
  }
  return {work:[...tools,...work],finance,settings,history,guidance,documents};
}


const adminOrderPaths=new Set(['/admin/section/queue','/admin/section/orders','/admin/section/demand','/admin/section/dispatch']);
const adminPeoplePaths=new Set(['/admin/section/search','/admin/section/registry','/admin/section/people','/admin/section/access',
  '/admin/section/verify','/admin/section/bases','/admin/section/flagged','/platform-staff']);

/** Presentation only: partition the exact existing authorized link set. */
export function webCabinetMenuGroups(groups:ReturnType<typeof groupCabinetMenu>,admin:boolean){
  const sections:{key:string;label:string;glyph:string;links:CabinetMenuLink[]}[]=[];
  if(admin){
    sections.push(
      {key:'orders',label:'Заявки и диспетчерская',glyph:'clipboard',links:groups.work.filter(([path])=>adminOrderPaths.has(path))},
      {key:'people',label:'Люди, компании и доступы',glyph:'⚿',links:groups.work.filter(([path])=>adminPeoplePaths.has(path))},
    );
  }
  sections.push(
    {key:'work',label:'Рабочий кабинет',glyph:'▦',links:admin?groups.work.filter(([path])=>!adminOrderPaths.has(path)&&!adminPeoplePaths.has(path)):groups.work},
    {key:'settings',label:'Мой кабинет',glyph:'◉',links:groups.settings},
    {key:'finance',label:'Финансы',glyph:'wallet',links:groups.finance},
    {key:'history',label:'История',glyph:'clock',links:groups.history},
    {key:'guidance',label:'Помощь',glyph:'?',links:groups.guidance},
    {key:'documents',label:'Документы',glyph:'filetext',links:groups.documents},
  );
  return sections.filter(s=>s.links.length>0);
}
