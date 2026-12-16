const captions={b26:'B26 · датчик под V2',b97:'B97 · температурный сигнал',v6:'V6 · запас для КПП и сцепления',lin10:'Резервная линия LIN 10',diagnostics:'Штатная диагностика A18',condensation:'B4A · сообщение о конденсате',regeneration:'Регенерация картриджа',deceleration:'Фаза замедления двигателем',fallback:'Механический резерв EAPU',isolation:'Защита исправных контуров'} as const;
type Key=keyof typeof captions;
const prefix='actros-eapu-fn-';
export type ActrosEapuFunctionSketchKey=`${typeof prefix}${Key}`;
export function isActrosEapuFunctionSketch(x:unknown):x is ActrosEapuFunctionSketchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.hasOwn(captions,x.slice(prefix.length));
}
export function isActrosEapuFunctional(x:unknown){
 return isActrosEapuFunctionSketch(x)&&x!=='actros-eapu-fn-b26'&&x!=='actros-eapu-fn-v6';
}
const ink='#1c425c',warm='#8f4716',f={fontFamily:'system-ui,sans-serif',fontWeight:650};
const metal={fill:'#deebf6',stroke:ink,strokeWidth:3}, mark={fill:'#ffe0a2',stroke:warm,strokeWidth:3};
function Label({x,y,children}:{x:number;y:number;children:string}){return <text x={x} y={y} fill={ink} fontSize="18" {...f}>{children}</text>;}
function Line({d,soft=false}:{d:string;soft?:boolean}){return <path d={d} stroke={soft?ink:warm} strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round"/>;}
function Part({x,y,w=130,label,accent=false}:{x:number;y:number;w?:number;label:string;accent?:boolean}){
 return <g><rect x={x} y={y} width={w} height="48" rx="8" {...(accent?mark:metal)}/><text x={x+w/2} y={y+30} textAnchor="middle" fill={ink} fontSize="18" {...f}>{label}</text></g>;
}
function Tank({x,y,name}:{x:number;y:number;name:string}){
 return <g transform={`translate(${x} ${y})`}><rect x="0" y="0" width="157" height="65" rx="24" {...metal}/><path d="M25 1v63m107-63v63" stroke={ink} strokeWidth="2"/><Label x={55} y={39}>{name}</Label></g>;
}
export function ActrosEapuFunctionSketch({kind}:{kind:ActrosEapuFunctionSketchKey}){
 const k=kind.slice(prefix.length) as Key;
 return <svg viewBox="0 0 640 338" aria-label={captions[k]} role="img" data-actros-eapu-function={kind} style={{width:'100%',height:'auto',display:'block'}}>
  <rect x="3" y="3" width="634" height="332" rx="16" fill="#fafcfe" stroke="#adbfcc" strokeWidth="2"/>
  <path d="M4 23 Q4 4 25 4 H615 Q636 4 636 23V55H4Z" fill="#18293e"/>
  <text x="23" y="37" fill="#fff" fontSize="21" {...f}>TRAKSOS · ACTROS 963</text>
  <text x="613" y="37" textAnchor="end" fill="#ffd394" fontSize="20" {...f}>EAPU</text>
  <text x="23" y="88" fill={ink} fontSize="24" {...f}>{captions[k]}</text>
  {k==='b26'&&<>
   <Tank x={217} y={127} name="V2"/>
   <path d="M281 192h28v29l-14 13-14-13z" {...mark}/>
   <Line d="M309 213h127v30" soft/><Label x={420} y={265}>B26</Label>
   <Label x={111} y={270}>Снизу ресивера 5.01</Label><Label x={406} y={156}>Передний контур</Label>
  </>}
  {k==='b97'&&<>
   <path d="M115 144v66a27 27 0 1 0 33 0v-66a16 16 0 0 0-33 0z" {...metal}/>
   <path d="M131 168v49" stroke={warm} strokeWidth="7" strokeLinecap="round"/><circle cx="131" cy="228" r="13" {...mark}/>
   <Line d="M166 201h223m-13-9 13 9-13 9"/><Part x={391} y={177} label="A18 EAPU"/>
   <Label x={185} y={181}>Температура B97</Label><Label x={79} y={286}>Не датчик давления и не B26</Label>
  </>}
  {k==='v6'&&<>
   <rect x="90" y="116" width="410" height="21" rx="5" {...metal}/><rect x="90" y="237" width="410" height="21" rx="5" {...metal}/>
   <rect x="216" y="137" width="61" height="100" rx="20" {...mark}/>
   <Line d="M280 177h103m-11-8 11 8-11 8"/><Label x={392} y={180}>КПП</Label>
   <Line d="M280 204h103m-11-8 11 8-11 8"/><Label x={392} y={213}>Сцепление</Label>
   <Label x={227} y={194}>V6</Label><Label x={117} y={287}>Трубчатая поперечина</Label><Label x={419} y={286}>Вид условный</Label>
  </>}
  {k==='lin10'&&<>
   <Part x={35} y={163} label="A18 EAPU"/><Part x={464} y={163} label="A1 ICUC" accent/>
   <Line d="M168 188h294m-12-9 12 9-12 9"/><Label x={260} y={172}>LIN 10</Label>
   <Label x={151} y={286}>По LIN 10 не читается диагностика A18</Label>
  </>}
  {k==='diagnostics'&&<>
   <Part x={42} y={160} label="A18"/><Line d="M176 184h107m-10-10 10 10-10 10"/><Label x={204} y={164}>CAN</Label>
   <path d="M298 114h248v140H298zM271 254h302l-22 24H290z" {...metal}/>
   <Label x={325} y={151}>Номер детали и версия</Label><Label x={325} y={182}>Показания и статусы</Label><Label x={325} y={213}>Память ошибок</Label>
  </>}
  {k==='condensation'&&<>
   <Part x={29} y={166} w={108} label="B26"/><Part x={179} y={166} w={101} label="A18"/>
   <Part x={320} y={166} w={114} label="MS"/><Part x={475} y={166} label="A1p1" accent/>
   <Line d="M139 191h38m-11-8 11 8-11 8m115-8h38m-11-8 11 8-11 8m115-8h38m-11-8 11 8-11 8"/>
   <Label x={82} y={258}>Датчик</Label><Label x={307} y={258}>Счётчик</Label><Label x={477} y={258}>Сообщение</Label>
  </>}
  {k==='regeneration'&&<>
   <Tank x={41} y={140} name="V1/V2"/><Line d="M201 172h233m-12-9 12 9-12 9"/>
   <path d="M435 132h103v89H435zm12 9v70m23-70v70m23-70v70m23-70v70" {...metal}/>
   <Label x={213} y={152}>Часть запаса воздуха</Label><Label x={425} y={257}>Картридж</Label>
  </>}
  {k==='deceleration'&&<>
   <path d="M50 246h165v-83h96" stroke={ink} strokeWidth="4" fill="none"/><path d="M60 167q68 16 147 61" fill="none" stroke={warm} strokeWidth="4"/>
   <Line d="M221 203h183m-12-9 12 9-12 9"/><Part x={406} y={176} w={167} label="A18 · наполнение" accent/>
   <Label x={50} y={281}>Режим замедления</Label>
  </>}
  {k==='fallback'&&<>
   <path d="M52 119h535v148H52z" {...metal}/>
   <Part x={88} y={168} w={188} label="Электроника"/>
   <Part x={344} y={168} w={204} label="Механика" accent/>
   <path d="M118 229h131m117 0h156" stroke={ink} strokeWidth="4" strokeDasharray="6 5"/>
   <Label x={115} y={150}>Штатный режим</Label><Label x={357} y={150}>Минимум функций</Label>
  </>}
  {k==='isolation'&&<>
   <Part x={40} y={171} label="EAPU"/>
   <Line d="M173 195h152v-51h87m-12-8 12 8-12 8m-75 43v49h87m-12-8 12 8-12 8"/>
   <Tank x={417} y={113} name="V1"/><Tank x={417} y={211} name="V2"/>
   <Label x={208} y={179}>Раздельная защита</Label>
  </>}
  <text x="24" y="322" fill={ink} fontSize="15" {...f}>Авторская карта · не распиновка · не процедура проверки</text>
 </svg>;
}
