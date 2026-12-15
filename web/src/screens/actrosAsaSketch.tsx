const entries={"a34":["rear","A34"],"b64":["front","B64"],"b65":["rear","B65"],"b66":["column","B66"],"y39":["rear","Y39"],"gear":["front","Редуктор"],"reservoir":["front","Бак ГУР"],"pump":["engine","Насос ГУР"],"cylinder":["rear","Цилиндр"],"divider":["front","Делитель"],"filter":["front","Фильтр"],"overview":["logic","Контуры ASA"]} as const;
type Code=keyof typeof entries;
const prefix='actros-asa-location-';
export type ActrosAsaSketchKey=`${typeof prefix}${Code}`;
export function isActrosAsaSketch(x:unknown):x is ActrosAsaSketchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.hasOwn(entries,x.slice(prefix.length));
}
export function isActrosAsaFunctional(x:unknown){return x==='actros-asa-location-overview';}
export function ActrosAsaSketch({kind}:{kind:ActrosAsaSketchKey}){
 const key=kind.slice(prefix.length) as Code,[art,label]=entries[key];
 const ink='#b8d5ea',accent='#ffd278',pale='#edf7ff',sub='#28435b';
 const marker=(x:number,y:number,short:string,pick:boolean)=><g>
  <rect x={x-43} y={y-17} width="86" height="32" rx="6" fill={pick?'#68502d':sub} stroke={pick?accent:ink} strokeWidth={pick?3:1.6}/>
  <text x={x} y={y+5} fontSize={short.length>7?14:17} fontWeight={pick?700:500}>{short}</text>
 </g>;
 const wheel=(x:number,y:number)=><rect x={x-23} y={y-21} width="46" height="42" rx="9" fill="#192b3a" stroke={ink} strokeWidth="2"/>;
 const rail=(y:number)=><path d={`M80 ${y}h482`} stroke="#64829a" strokeWidth="9" fill="none"/>;
 return <svg viewBox="0 0 640 330" role="img" aria-label={'Actros BM963 · '+label} data-actros-asa={kind}>
  <rect x="1" y="1" width="638" height="328" rx="16" fill="#102337" stroke="#7193ac"/>
  <g fontFamily="system-ui,sans-serif" fill={pale} textAnchor="middle">
   <text x="320" y="37" fontSize="27" fontWeight="700">{label}</text>
   <text x="320" y="65" fontSize="15" fill={ink}>{art==='rear'?'Рама · вид сверху, задняя часть':art==='front'?'Перед рамы · вид сверху':art==='engine'?'Двигатель и коробка · левая сторона':art==='column'?'Руль и колонка · условный разрез':'Функциональные связи ASA'}</text>
   {(art==='rear'||art==='front')&&<>
     {rail(114)}{rail(245)}
     <path d="M75 91H43m0 0 11-8m-11 8 11 8" stroke={accent} strokeWidth="3" fill="none"/>
     <text x="102" y="96" fontSize="13" fill={ink}>Перед</text>
     {art==='rear'?<>
      <path d="M497 99v159M281 99v159" stroke={ink} strokeWidth="5"/>
      {wheel(497,100)}{wheel(497,257)}{wheel(281,100)}{wheel(281,257)}
      <text x="281" y="289" fontSize="15">Ведущая ось</text><text x="497" y="289" fontSize="15">Управляемая ось</text>
      <text x="508" y="80" fontSize="13" fill={ink}>Правая сторона</text>
      <path d="M425 123v108m-12-19h24" stroke={key==='cylinder'?accent:ink} strokeWidth="10"/>
      {marker(411,115,'A34',key==='a34')}{marker(409,219,'B65',key==='b65')}{marker(340,181,'Y39',key==='y39')}
      {key==='cylinder'&&<path d="M457 164h-22" stroke={accent} strokeWidth="3"/>}
     </>:<>
      <path d="M285 94v164" stroke={ink} strokeWidth="5"/>
      {wheel(285,101)}{wheel(285,258)}
      <text x="285" y="290" fontSize="15">Передняя ось</text>
      <text x="443" y="267" fontSize="13" fill={ink}>Левая сторона</text>
      <path d="M218 224L265 246m-54-62v23m-68 1h32" stroke={ink} strokeWidth="3" fill="none"/>
      {marker(187,221,'Редуктор',key==='gear')}{['b64','divider','filter'].includes(key)&&marker(181,182,'B64',key==='b64')}
      {['b64','divider','filter'].includes(key)&&<>{marker(77,211,'Фильтр',key==='filter')}{marker(120,147,'Делитель',key==='divider')}</>}
      {marker(388,230,'Бак ГУР',key==='reservoir')}
      {key==='gear'&&<text x="435" y="200" fontSize="15" fill={ink}>Вариант C6C</text>}
     </>}
   </>}
   {art==='engine'&&<>
    <path d="M94 133h202l29 28v73H94zm232 24h48l76 33v35H326zM450 205h75" fill={sub} stroke={ink} strokeWidth="4"/>
    <path d="M114 116h158l23 18 M135 234v16h130v-16" fill="none" stroke={ink} strokeWidth="4"/>
    <text x="183" y="199" fontSize="19">Двигатель</text><text x="390" y="213" fontSize="18">КПП</text>
    {marker(302,114,'Насос',true)}<path d="M312 130v31" stroke={accent} strokeWidth="4"/>
   </>}
   {art==='column'&&<>
    <ellipse cx="187" cy="147" rx="82" ry="25" fill={sub} transform="rotate(-16 187 147)" stroke={ink} strokeWidth="6"/>
    <path d="M191 151l80 37 152 67" stroke={ink} strokeWidth="18"/>
    <path d="M247 168l-14 40m29-34-14 40" stroke={accent} strokeWidth="8"/>
    {marker(356,149,'B66',true)}<path d="M318 162l-55 23" stroke={accent} strokeWidth="3"/>
    <text x="125" y="216" fontSize="18">Рулевое колесо</text><text x="451" y="266" fontSize="18">Колонка</text>
   </>}
   {art==='logic'&&<>
    <path d="M157 135l102 34m-102 44 102-34 M345 174h53m85 0h26" fill="none" stroke={ink} strokeWidth="4"/>
    <path d="M384 265h60v-68" fill="none" stroke={accent} strokeWidth="3" strokeDasharray="6 4"/>
    {marker(111,132,'B64',false)}{marker(111,213,'B65',false)}{marker(303,174,'A34',false)}{marker(441,174,'Y39',false)}{marker(550,174,'Цилиндр',false)}
    <text x="232" y="112" fontSize="17" fill={ink}>Сигналы</text><text x="290" y="250" fontSize="16" fill={accent}>Насос → фильтр → делитель</text>
   </>}
   <text x="320" y="316" fontSize="14" fill={ink}>TrakSOS · ориентир, не монтаж и не схема магистралей</text>
  </g>
 </svg>;
}
