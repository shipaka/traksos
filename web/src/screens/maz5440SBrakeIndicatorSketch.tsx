const layouts={
 'abs-tractor':['abs','1'], 'abs-trailer':['abs','2'], 'abs-link':['abs','3'], 'abs-switch':['abs','4'],
 esc:['abs','5'],retarder:['abs','6'],'asr-indicator':['asr','1'],'asr-switch':['asr','2'],
 'coupling-control':['trailer','1'],'coupling-feed':['trailer','5'],'coupling-abs':['trailer','8'],
 'coupling-abs-park':['trailer','4'],'coupling-24v':['trailer','2, 3'],'coupling-24v-park':['trailer','6, 7'],
} as const;
type Target=keyof typeof layouts;
const prefix='maz-5440-s-brake-view-';
export type Maz5440SBrakeIndicatorKey=`maz-5440-s-brake-view-${Target}`;
export function isMaz5440SBrakeIndicatorSketch(value:unknown):value is Maz5440SBrakeIndicatorKey{
 return typeof value==='string'&&value.startsWith(prefix)&&Object.hasOwn(layouts,value.slice(prefix.length));
}
export function isMaz5440SBrakePanel(value:unknown){
 return isMaz5440SBrakeIndicatorSketch(value)&&layouts[value.slice(prefix.length) as Target][0]!=='trailer';
}
const heads={abs:'Индикация и управление АБС',asr:'Индикация и управление ПБС',trailer:'Соединения полуприцепа'};
const tips={abs:'Номера памятки 082500100 · не расположение ламп на плате',asr:'Памятка 083500100 · клавиша ASR и отдельный индикатор TC',trailer:'Позиции 230100100 · вид на панель за кабиной, не контакты'};
const bg='#122336',metal='#263c51',line='#7598b6',light='#eaf4ff',gold='#ffd276',active='#61491f';
const absSlots=[['1',145,137,'АБС тягача'],['2',331,137,'АБС прицепа'],['3',145,232,'Связь АБС'],['4',509,137,'Режим ABS'],['5',331,232,'ESP / ESC'],['6',509,232,'Замедлитель']] as const;
const asrSlots=[['1',414,182,'Индикатор TC'],['2',205,235,'Клавиша ASR']] as const;
const ports=[['1',105,168,'Управл.'],['2',218,144,'24 В'],['3',319,137,'24 В'],['4',425,128,'ABS парк'],['5',524,132,'Питание'],['6',271,227,'24 В парк'],['7',384,210,'24 В парк'],['8',500,197,'ABS']] as const;
export function Maz5440SBrakeIndicatorSketch({kind}:{kind:Maz5440SBrakeIndicatorKey}){
 const [group,target]=layouts[kind.slice(prefix.length) as Target];
 const marked=target.split(', ');
 return <svg viewBox="0 0 640 360" role="img" aria-label={heads[group]} data-maz-s-brake-view={kind}>
  <rect x="2" y="2" width="636" height="356" rx="18" fill={bg}/>
  <text x="24" y="34" fill={light} fontSize="24" fontWeight="700">{heads[group]}</text>
  <text x="615" y="31" textAnchor="end" fill={gold} fontSize="13">TRAKSOS</text>
  <text x="24" y="63" fill={gold} fontSize="15">МАЗ-5440С5/С9 · позиция {target}</text>
  {group==='trailer'?<g>
   <path d="M56 157 L522 99 L590 127 L128 198Z" fill="#435b71" stroke={line} strokeWidth="2"/>
   <path d="M128 198L590 127V212L129 282Z" fill={metal} stroke={line} strokeWidth="2"/>
   <path d="M85 280L528 223L575 253L137 318Z" fill="none" stroke={line} strokeWidth="2"/>
   {ports.map(([key,x,y,label])=>{
    const yes=marked.includes(key),pneumatic=key==='1'||key==='5';
    return <g key={key} data-position={key} data-selected={yes||undefined}>
     {yes&&<rect x={x-43} y={y-34} width="86" height="72" rx="10" fill={active} stroke={gold} strokeWidth="2" data-tech-zoom-target={key===marked[0]||undefined}/>}
     <circle cx={x} cy={y} r={pneumatic?13:18} fill={pneumatic?(key==='1'?'#f7b637':'#e45c56'):bg} stroke={yes?gold:line} strokeWidth="3"/>
     <text x={x} y={y+4} textAnchor="middle" fill={pneumatic?bg:light} fontWeight="700" fontSize="13">{key}</text>
     <text x={x} y={y+33} textAnchor="middle" fill={yes?gold:light} fontSize="13">{label}</text>
    </g>;
   })}
  </g>:<g>
   <rect x="57" y="95" width="524" height="187" rx="14" fill={metal} stroke={line} strokeWidth="2"/>
   {group==='asr'&&<g><rect x="160" y="127" width="90" height="42" rx="8" fill={bg} stroke={line}/><text x="205" y="153" fill={line} textAnchor="middle" fontSize="16">ABS</text></g>}
   {(group==='abs'?absSlots:asrSlots).map(([key,x,y,label])=>{
    const yes=key===target;
    const switchNode=(group==='abs'&&key==='4')||(group==='asr'&&key==='2');
    return <g key={key} data-position={key} data-selected={yes||undefined}>
     {yes&&<rect x={x-66} y={y-32} width="132" height="69" rx="10" fill={active} stroke={gold} strokeWidth="2" data-tech-zoom-target="true"/>}
     {switchNode?<rect x={x-23} y={y-22} width="46" height="34" rx="4" fill={bg} stroke={yes?gold:line} strokeWidth="2"/>:
      <circle cx={x} cy={y-5} r="18" fill={bg} stroke={yes?gold:line} strokeWidth="2"/>}
     <text x={x} y={y} textAnchor="middle" fill={yes?gold:light} fontWeight="700" fontSize="15">{key}</text>
     <text x={x} y={y+26} textAnchor="middle" fill={yes?gold:light} fontSize="15">{label}</text>
    </g>;
   })}
  </g>}
  <text x="24" y="336" fill={light} fontSize="15">{tips[group]}</text>
 </svg>;
}
