const layout={
 'id-plate':['front','1','Табличка',97,129,111,105], coolant:['front','2','Охлаждающая жидкость',383,173,399,112],
 'hvac-filter':['front','3','Фильтр климата',300,132,296,101], 'clutch-tank':['front','4','Бачок сцепления',544,126,532,99],
 'washer-fill':['front','5','Омыватель',560,204,537,174], 'heater-fill':['front','6','Подогреватель',105,270,115,300],
 'heater-valve':['front','9','Кран отопителя',203,118,200,163], 'lever-store':['rail','A','Держатель рычага',273,171,270,240],
 pump:['pump','1','Корпус насоса',311,175,243,120], selector:['pump','3','Реверсивная рукоятка',386,231,421,263],
 'reservoir-cap':['oil','2','Резьбовая пробка',327,134,327,107], 'oil-level':['oil','1','Бачок и ось насоса',305,182,304,258],
} as const;
type Key=keyof typeof layout;
export type Maz5440SFrontServiceSketchKey=`maz-5440-s-front-service-${Key}`;
const prefix='maz-5440-s-front-service-';
const groups={front:'Под решёткой · фронтальный вид',rail:'У основания кабины · держатель',pump:'Ручной насос · условный вид',oil:'Бачок насоса · условный вид'};
export function isMaz5440SFrontServiceSketch(x:unknown):x is Maz5440SFrontServiceSketchKey{return typeof x==='string'&&x.startsWith(prefix)&&Object.hasOwn(layout,x.slice(prefix.length))}
const plate='#273e54',dark='#122336',edge='#799ab8',ink='#eaf4ff',gold='#ffd276';
export function Maz5440SFrontServiceSketch({kind}:{kind:Maz5440SFrontServiceSketchKey}){
 const key=kind.slice(prefix.length) as Key,[zone,,title]=layout[key];
 return <svg viewBox="0 0 640 358" role="img" aria-label={title} data-maz-s-front-service={key}>
 <rect x="2" y="2" width="636" height="354" rx="18" fill={dark}/>
 <text x="24" y="38" fill={ink} fontSize="22" fontWeight="700">{groups[zone]}</text>
 <text x="613" y="35" textAnchor="end" fill={gold} fontSize="13">TRAKSOS</text>
 <text x="24" y="64" fill={edge} fontSize="15">МАЗ-5440С5/С9 · только совпадающая комплектация</text>
 {zone==='front'?<>
    <path d="M66 288V128l43-40h430l40 39v161Z" fill={plate} stroke={edge} strokeWidth="3"/>
    <path d="M92 256h455m-453 17h452M117 149v90m398-90v90" fill="none" stroke={edge} strokeWidth="3"/>
    <rect x="204" y="178" width="243" height="65" rx="10" fill={dark} stroke={edge}/>
    <path d="M211 197h227m-227 17h227m-227 17h227" fill="none" stroke={edge} strokeWidth="2"/>
    <rect x="258" y="113" width="89" height="37" rx="7" fill={dark} stroke={edge}/>
    <path d="M273 125h58m-58 11h58" stroke={edge} strokeWidth="2"/>
    <circle cx="383" cy="173" r="13" fill={dark} stroke={edge}/>
    <rect x="521" y="112" width="43" height="29" rx="5" fill={dark} stroke={edge}/>
    <path d="M544 194h27v24h-27zm-454 64h30v25H90Z" fill={dark} stroke={edge}/>
    <path d="M78 119h39v21H78z M184 108h36v20h-36z" fill={dark} stroke={edge}/>
    <text x="23" y="330" fill={edge} fontSize="14">Вид от бампера · стороны не равны сторонам по ходу</text>
 </>:zone==='rail'?<>
    <path d="M89 123h419l43 49v66H101L77 210v-63Z" fill={plate} stroke={edge} strokeWidth="3"/>
    <path d="M102 164h405v55H102z" fill={dark} stroke={edge} strokeWidth="3"/>
    <path d="M135 179h309m-44-13v36" stroke={edge} strokeWidth="5" fill="none"/>
    <rect x="185" y="166" width="173" height="31" rx="8" fill="#435e73" stroke={edge}/>
    <text x="24" y="330" fill={edge} fontSize="14">Левая продольная балка основания кабины</text>
 </>:<>
    <path d="M232 135h136l37 33v100H232Z" fill={plate} stroke={edge} strokeWidth="3"/>
    <rect x="251" y="168" width="72" height="46" rx="5" fill={dark} stroke={edge}/>
    <path d="M368 177l95-23 32 7" fill="none" stroke={edge} strokeWidth="11"/>
    <path d="M386 219v17l15 12" fill="none" stroke={edge} strokeWidth="5"/>
    <rect x="315" y="123" width="23" height="18" rx="3" fill={dark} stroke={edge}/>
    {zone==='oil'&&<path d="M242 178h154" fill="none" stroke={edge} strokeDasharray="5 6" strokeWidth="2"/>}
    <text x="24" y="330" fill={edge} fontSize="14">Без гидролиний и рабочих действий</text>
 </>}
 {Object.entries(layout).filter(([,v])=>v[0]===zone).map(([id,[,pos,name,x,y,lx,ly]])=>{
   const selected=id===key;
   return selected?<g key={id} data-selected="true" data-tech-zoom-target="true">
     <line x1={x} y1={y} x2={lx} y2={ly-12} stroke={gold} strokeWidth="2"/>
     <circle cx={x} cy={y} r="8" fill={gold}/>
     <rect x={lx-96} y={ly-13} width="192" height="29" rx="8" fill="#554226" stroke={gold}/>
     <text x={lx} y={ly+6} textAnchor="middle" fill="#fff4dd" fontSize="13" fontWeight="700">{pos} · {name}</text>
   </g>:<circle key={id} cx={x} cy={y} r="4" fill={dark} stroke={edge}/>;
 })}
 </svg>;
}
