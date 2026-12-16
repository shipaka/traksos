const maps={"c5-main":["С5 · 9JS135TA: основная коробка","main"],"c5-range":["С5 · 9JS135TA: демультипликатор","range"],"c5-neutral":["С5 · 9JS135TA: индикатор нейтрали","neutral"],"c5-high":["С5 · 9JS135TA: лампа диапазона","lamp"],"c5-reverse":["С5 · 9JS135TA: задний ход R","reverse"],"c9-main":["С9 · 16JS200TA: основная коробка","main"],"c9-range":["С9 · 16JS200TA: демультипликатор","range"],"c9-split":["С9 · 16JS200TA: делитель L/S","split"],"c9-lamps":["С9 · 16JS200TA: две лампы на тахометре","lamps"],"c9-reverse":["С9 · 16JS200TA: задний ход R1/R2","reverse"]} as const;
type Key=keyof typeof maps;
const prefix='maz-5440-s-fastgear-';
export type Maz5440SFastGearKey=`${typeof prefix}${Key}`;
export function isMaz5440SFastGearSketch(k:unknown):k is Maz5440SFastGearKey{return typeof k==='string'&&k.startsWith(prefix)&&Object.hasOwn(maps,k.slice(prefix.length))}
const plate='#263949',blue='#89afc6',ink='#edf5fa',amber='#ffd176',shadow='#142331';
function Lever({mark}:{mark:boolean}){return <g data-tech-zoom-target={mark||undefined}>
 <path d="M92 271h90l20 28H72z" fill="#435a6b" stroke={blue} strokeWidth="2"/>
 <path d="M128 271l10-65" fill="none" stroke={mark?amber:blue} strokeWidth="10" strokeLinecap="round"/>
 <rect x="114" y="176" width="57" height="32" rx="14" fill={shadow} stroke={mark?amber:blue} strokeWidth="3"/>
 <text x="137" y="327" textAnchor="middle" fill={ink}>Рычаг в кабине</text>
 </g>}
function Lamp({x,y,name,on}:{x:number;y:number;name:string;on:boolean}){return <g>
 <circle cx={x} cy={y} r="19" fill={on?'#856239':shadow} stroke={on?amber:blue} strokeWidth="2"/>
 <text x={x} y={y+5} textAnchor="middle" fill={ink} fontWeight="700">{name}</text>
 </g>}
export function Maz5440SFastGearSketch({kind}:{kind:Maz5440SFastGearKey}){
 const key=kind.slice(prefix.length) as Key,[title,zone]=maps[key];
 const c5=key.startsWith('c5'),isGate=zone==='reverse'||zone==='range',isDash=zone==='neutral'||zone==='lamp'||zone==='lamps',reverse=zone==='reverse';
 return <svg viewBox="0 0 640 364" data-maz-s-fastgear={key} role="img" aria-label={title}>
 <rect x="2" y="2" width="636" height="360" rx="16" fill={shadow}/>
 <g fontSize="15" fontFamily="system-ui,sans-serif"><text x="24" y="38" fill={ink} fontSize={title.length>34?19:22} fontWeight="700">{title}</text>
 <text x="616" y="24" fill={amber} fontSize="12" textAnchor="end">TRAKSOS</text>
 <text x="24" y="65" fill={blue}>Условный ориентир · исполнение сверить по табличке КПП</text>
 <Lever mark={zone==='main'}/>
 {isGate&&<g>
  <rect x="247" y="110" width="347" height="173" rx="16" fill={plate} stroke={blue} strokeWidth="2"/>
  <path d="M284 194h273m-216-34v68m164-68v68" fill="none" stroke={blue} strokeWidth="3"/>
  <g data-tech-zoom-target="true">
   <path d={reverse?'M285 194v49h57':'M341 194h164'} fill="none" stroke={amber} strokeWidth="6" strokeLinecap="round"/>
   {reverse?<text x="295" y="262" fill={ink}>{c5?'R · одна позиция':'R1 / R2'}</text>:<g fill={ink}>
    <text x="344" y="143" textAnchor="middle">{c5?'C, 1–4':'1–8'}</text><text x="505" y="143" textAnchor="middle">{c5?'5–8':'9–16'}</text>
    <text x="420" y="249" textAnchor="middle">Два диапазона</text></g>}
  </g><text x="420" y="315" fill={blue} textAnchor="middle">Обозначения, не схема движения рычага</text>
 </g>}
 {isDash&&<g>
  <path d="M232 274v-99q36-66 89-66h206q49 16 70 66v99z" fill={plate} stroke={blue} strokeWidth="2"/>
  <text x="415" y="151" fill={ink} textAnchor="middle">{zone==='neutral'?'Фрагмент панели':'Условное поле тахометра'}</text>
  <g data-tech-zoom-target="true">
   {zone==='lamps'?<><Lamp x={340} y={201} name="3" on/><Lamp x={480} y={201} name="4" on/>
    <text x="340" y="245" textAnchor="middle" fill={ink}>Диапазон</text><text x="480" y="245" textAnchor="middle" fill={ink}>Делитель</text></>:<>
    <Lamp x={415} y={201} name={zone==='neutral'?'N':'↑'} on/>
    <text x="415" y="245" textAnchor="middle" fill={ink}>{zone==='neutral'?'Нейтраль':'Верхний диапазон'}</text>
   </>}
  </g><text x="415" y="315" fill={blue} textAnchor="middle">Отметки условные, без распиновки</text>
 </g>}
 {zone==='main'&&<g>
  <path d="M212 198h75m-10-6 10 6-10 6" fill="none" stroke={amber} strokeWidth="3"/>
  <path d="M294 175l49-41h149l37 28v91l-37 23H342l-47-44z" fill={plate} stroke={blue} strokeWidth="2"/>
  <path d="M330 187h169m-169 19h169m-169 19h169" stroke={blue} strokeWidth="2" opacity=".8"/>
  <path d="M529 201h55m-55 13h55" stroke={blue} strokeWidth="4"/>
  <text x="413" y="120" textAnchor="middle" fill={ink}>{c5?'5 ступеней основной КП':'4 ступени основной КП'}</text>
  <text x="418" y="309" textAnchor="middle" fill={blue}>Корпус КПП схематично</text>
 </g>}
 {zone==='split'&&<g>
  <g data-tech-zoom-target="true"><rect x="252" y="119" width="158" height="139" rx="31" fill={plate} stroke={blue} strokeWidth="3"/>
   <path d="M290 177h82v33h-82z" fill={shadow} stroke={amber} strokeWidth="2"/>
   <path d="M330 211v-27l28-38" fill="none" stroke={amber} strokeWidth="7" strokeLinecap="round"/>
   <text x="282" y="158" fill={ink}>L</text><text x="373" y="158" fill={ink}>S</text>
   <text x="331" y="238" fill={ink} textAnchor="middle">Флажок на рукоятке</text></g>
  <path d="M424 204h39m-9-6 9 6-9 6m14-25h76v38h-76zM544 204h44" fill="none" stroke={blue} strokeWidth="3"/>
  <text x="516" y="262" fill={ink} textAnchor="middle">Пневмоцилиндр</text>
  <text x="432" y="313" fill={blue} textAnchor="middle">Связь, не трасса трубок</text>
 </g>}
 </g></svg>;
}
