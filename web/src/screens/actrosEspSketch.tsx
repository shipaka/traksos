const captions={wabco:'A25 · Wabco',knorr:'A25a · Knorr',sas:'B66 · датчик рулевого колеса','sas-variants':'B66 · два варианта','esp-can':'CAN 6d · тормозная сеть',indicators:'ICUC A1 · индикаторы ESP',course:'Как EBS сопоставляет курс',understeer:'Пример · недостаточная поворачиваемость',oversteer:'Пример · избыточная поворачиваемость',rollover:'Связи при риске опрокидывания'} as const;
type Key=keyof typeof captions;
const prefix='actros-esp-';
export type ActrosEspSketchKey=`${typeof prefix}${Key}`;
export function isActrosEspSketch(x:unknown):x is ActrosEspSketchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.prototype.hasOwnProperty.call(captions,x.slice(prefix.length));
}
export function isActrosEspFunctional(x:unknown):boolean{
 return isActrosEspSketch(x)&&x!=='actros-esp-wabco'&&x!=='actros-esp-knorr'&&x!=='actros-esp-sas';
}
const ink='#18425e',amber='#924c10',f={fontFamily:'system-ui,sans-serif',fontWeight:650};
const warn={fill:'#ffde9f',stroke:amber,strokeWidth:3};
const part={fill:'#dbeaf6',stroke:ink,strokeWidth:3};
function Line({d,gold=false}:{d:string;gold?:boolean}){return <path d={d} stroke={gold?amber:ink} strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round"/>;}
function Label({x,y,children}:{x:number;y:number;children:string}){return <text x={x} y={y} fill={ink} fontSize="19" {...f}>{children}</text>;}
function Block({x,y,w=128,label,target=false}:{x:number;y:number;w?:number;label:string;target?:boolean}){
 return <g><rect x={x} y={y} width={w} height="48" rx="8" {...(target?warn:part)}/><text x={x+w/2} y={y+30} textAnchor="middle" fill={ink} fontSize="19" {...f}>{label}</text></g>;
}
function Wheel({x,y,on=false}:{x:number;y:number;on?:boolean}){return <rect x={x} y={y} width="25" height="43" rx="7" {...(on?warn:part)}/>;}
export function ActrosEspSketch({kind}:{kind:ActrosEspSketchKey}){
 const k=kind.slice(prefix.length) as Key;
 return <svg viewBox="0 0 640 338" aria-label={captions[k]} role="img" data-actros-esp={kind} style={{width:'100%',height:'auto',display:'block'}}>
  <rect x="3" y="3" width="634" height="332" rx="16" fill="#fafcfe" stroke="#adbfcc" strokeWidth="2"/>
  <path d="M4 23 Q4 4 25 4 H615 Q636 4 636 23V55H4Z" fill="#18293e"/>
  <text x="23" y="37" fill="#fff" fontSize="21" {...f}>TRAKSOS · ACTROS 963</text>
  <text x="613" y="37" textAnchor="end" fill="#ffd394" fontSize="20" {...f}>ESP</text>
  <text x="23" y="88" fill={ink} fontSize="23" {...f}>{captions[k]}</text>
  {(k==='wabco'||k==='knorr')&&<>
   <rect x="116" y="112" width="409" height="23" rx="5" {...part}/><rect x="116" y="239" width="409" height="23" rx="5" {...part}/>
   <rect x="303" y="135" width="32" height="104" {...part}/><rect x="295" y="167" width="48" height="40" rx="5" {...warn}/>
   <rect x="357" y="145" width="106" height="64" rx="18" {...part}/><path d="M437 146v-9h16v9" fill="#dbeaf6" stroke={ink} strokeWidth="3"/>
   <Line d="M297 186H201v-14"/><Label x={142} y={165}>{k==='wabco'?'A25 · Wabco':'A25a · Knorr'}</Label>
   <Label x={362} y={185}>Бак</Label><Label x={296} y={291}>Поперечина</Label>
   <Line d="M92 187H40m12-8-12 8 12 8"/><Label x={26} y={219}>Перед</Label>
  </>}
  {k==='sas'&&<>
   <circle cx="181" cy="177" r="63" fill="none" stroke={ink} strokeWidth="10"/><Line d="M123 177h116m-58 0v55"/>
   <circle cx="181" cy="177" r="13" {...part}/><path d="M246 163h278v28H246z" {...part}/><ellipse cx="273" cy="177" rx="24" ry="42" {...warn}/>
   <Line d="M273 135v-22h77" gold/><Label x={357} y={120}>Датчик B66</Label><Label x={121} y={274}>Колесо руля</Label><Label x={363} y={228}>Колонка</Label>
  </>}
  {k==='sas-variants'&&<>
   <Block x={231} y={110} w={180} label="Угол / обороты"/><Line d="M321 158v37m-155 29v-29h311v29"/>
   <Block x={75} y={225} w={181} label="Относительный"/><Block x={384} y={225} w={184} label="Абсолютный" target/>
   <Label x={86} y={302}>Без хранения</Label><Label x={393} y={302}>L1N · память</Label>
  </>}
  {k==='esp-can'&&<>
   <Block x={35} y={119} label="A25 Wabco"/><Block x={477} y={119} label="A10b"/><Line d="M165 135h310m-310 13h310"/><Label x={272} y={125}>CAN 6d</Label>
   <Block x={35} y={194} label="A25a Knorr"/><Block x={477} y={194} label="A10c"/><Line d="M165 210h310m-310 13h310"/><Label x={272} y={200}>CAN 6d</Label>
   <Line d="M163 278h313" gold/><Block x={35} y={254} label="B66" target/><Label x={268} y={269}>CAN 3</Label>
  </>}
  {k==='indicators'&&<>
   <path d="M104 120 Q320 84 536 120v154H104z" {...part}/>
   <circle cx="227" cy="198" r="43" {...warn}/><circle cx="414" cy="198" r="43" {...warn}/>
   <Label x={209} y={206}>h20</Label><Label x={396} y={206}>h22</Label>
   <Label x={186} y={257}>ESP OFF</Label><Label x={363} y={257}>Состояние</Label><Label x={254} y={301}>Приборка A1</Label>
  </>}
  {k==='course'&&<>
   <Block x={34} y={119} label="B66 · угол"/><Block x={34} y={209} label="B13–B16"/><Block x={238} y={164} w={165} label="EBS A10b/c" target/>
   <Block x={477} y={164} label="A25/A25a"/><Line d="M164 143h44v42h27m-71 48h44v-42m197-4h70"/>
   <Label x={37} y={287}>Запрос водителя</Label><Label x={450} y={287}>Динамика</Label>
  </>}
  {(k==='understeer'||k==='oversteer')&&<>
   <path d="M370 303c90-60 105-143 22-206" stroke="#688ca5" strokeWidth="8" strokeDasharray="13 8" fill="none"/>
   <path d="m368 104 24-7 10 24" fill="none" stroke={ink} strokeWidth="4"/>
   <path d="M191 128h123v133H191z" {...part}/><Line d="M177 157h150m-150 79h150"/>
   <Wheel x={162} y={135} on={k==='oversteer'}/><Wheel x={318} y={135}/><Wheel x={162} y={215}/><Wheel x={318} y={215} on={k==='understeer'}/>
   <Label x={217} y={120}>Перед</Label><Label x={28} y={282}>Наружу</Label><Label x={420} y={282}>Внутрь</Label>
  </>}
  {k==='rollover'&&<>
   <Block x={35} y={158} label="A25/A25a"/><Block x={246} y={158} w={148} label="EBS" target/>
   <Block x={469} y={111} w={137} label="A3 / A4"/><Block x={469} y={232} w={137} label="Торможение"/>
   <Line d="M165 182h79m-12-8 12 8-12 8m165-10h35v-45h34m-12-8 12 8-12 8m-22 37v76h34m-12-8 12 8-12 8"/>
   <Label x={31} y={284}>Поперечное ускорение</Label>
  </>}
  <text x="24" y="322" fill={ink} fontSize="15" {...f}>Авторская карта · не распиновка · не процедура испытаний</text>
 </svg>;
}
