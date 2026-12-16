const entries={"a16-40f0e3":["40F0E3","A16","M3","КЗ на плюс",["m3","M3"],"motor","plus"],"a16-40f0e4":["40F0E4","A16","M3","КЗ на массу",["m3","M3"],"motor","ground"],"a16-40f0e5":["40F0E5","A16","M3","Обрыв",["m3","M3"],"motor","open"],"a16-54f0e3":["54F0E3","A16","R904","КЗ на плюс",["heater","R904"],"heater","plus"],"a16-54f0e4":["54F0E4","A16","R904","КЗ на массу",["heater","R904"],"heater","ground"],"a16-54f0e5":["54F0E5","A16","R904","Обрыв",["heater","R904"],"heater","open"],"a16-60f0e3":["60F0E3","A16","E27","КЗ на плюс",["exit","E27"],"lamp","plus"],"a16-60f0e4":["60F0E4","A16","E27","КЗ на массу",["exit","E27"],"lamp","ground"],"a16-60f0e5":["60F0E5","A16","E27","Обрыв",["exit","E27"],"lamp","open"],"a16-70f0e5":["70F0E5","A16","A28","Обрыв или КЗ",["a28","A28"],"switch","open-short"],"a17-40f0e3":["40F0E3","A17","M4","КЗ на плюс",["m4","M4"],"motor","plus"],"a17-40f0e4":["40F0E4","A17","M4","КЗ на массу",["m4","M4"],"motor","ground"],"a17-40f0e5":["40F0E5","A17","M4","Обрыв",["m4","M4"],"motor","open"],"a17-54f0e3":["54F0E3","A17","R905","КЗ на плюс",["heater","R905"],"heater","plus"],"a17-54f0e4":["54F0E4","A17","R905","КЗ на массу",["heater","R905"],"heater","ground"],"a17-54f0e5":["54F0E5","A17","R905","Обрыв",["heater","R905"],"heater","open"],"a17-60f0e3":["60F0E3","A17","E28","КЗ на плюс",["exit","E28"],"lamp","plus"],"a17-60f0e4":["60F0E4","A17","E28","КЗ на массу",["exit","E28"],"lamp","ground"],"a17-60f0e5":["60F0E5","A17","E28","Обрыв",["exit","E28"],"lamp","open"],"a17-70f0e5":["70F0E5","A17","A29","Обрыв или КЗ на массу",["a29","A29"],"switch","open-ground"]} as const;
type Code=keyof typeof entries;
const prefix='actros-door-dtc-';
export type ActrosDoorDtcSketchKey=`${typeof prefix}${Code}`;
export function isActrosDoorDtcSketch(x:unknown):x is ActrosDoorDtcSketchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.hasOwn(entries,x.slice(prefix.length));
}
export function actrosDoorDtcTarget(id:string){
 const key=id.startsWith(prefix)?id.slice(prefix.length):'';
 return Object.hasOwn(entries,key)?entries[key as Code][4]:null;
}
export function actrosDoorDtcCodesForNode(id:string){
 const key=id.startsWith('actros-cab-door-')?id.slice('actros-cab-door-'.length):'';
 return Object.entries(entries).flatMap(([codeKey,[code,ecu,target,event,[node]]])=>
  node===key?[{id:prefix+codeKey,code,ecu,target,event}]:[]);
}
export function ActrosDoorDtcSketch({kind}:{kind:ActrosDoorDtcSketchKey}){
 const [code,ecu,target,event,,group,eventKind]=entries[kind.slice(prefix.length) as Code];
 const press=group==='switch',ink='#bdd8ed',gold='#ffd483',body='#28435b',pale='#edf7ff';
 return <svg viewBox="0 0 640 330" role="img" aria-label={ecu+' '+code+' · '+target} data-actros-door-dtc={kind}>
  <rect x="1" y="1" width="638" height="328" rx="16" fill="#102337" stroke="#7193ac"/>
  <g fontFamily="system-ui,sans-serif" fill={pale} textAnchor="middle">
   <text x="320" y="37" fontSize="27" fontWeight="700">{ecu} · {code}</text>
   <text x="320" y="67" fontSize="19" fill={ink}>{ecu==='A16'?'Дверь водителя':'Передняя дверь пассажира'}</text>
   <path d="M66 103h476q17 0 21 17v101H65z" fill={body} stroke={ink} strokeWidth="2"/>
   <rect x="96" y="129" width="126" height="62" rx="8" fill="#132a3d" stroke={ink} strokeWidth="2"/>
   <rect x="417" y="129" width="121" height="62" rx="8" fill="#132a3d" stroke={ink} strokeWidth="2"/>
   <path d={eventKind==='open'||press?'M222 160h65m66 0h64':'M222 160h195'} stroke={ink} strokeWidth="3" fill="none"/>
   <text x="159" y="151" fontSize="21">{press?target:ecu}</text>
   <text x="159" y="175" fontSize="15" fill={ink}>{press?'Панель двери':'Записал код'}</text>
   <text x="477" y="151" fontSize="21">{press?ecu:target}</text>
   <text x="477" y="175" fontSize="15" fill={ink}>{press?'Записал код':group==='motor'?'Стекло':group==='heater'?'Нагрев зеркала':'Подсветка двери'}</text>
   {(eventKind==='open'||press)&&<g fill={gold}><circle cx="287" cy="160" r="5"/><circle cx="353" cy="160" r="5"/></g>}
   {(eventKind==='ground'||eventKind==='open-ground')&&<path d="M320 168v28m-18 0h36m-29 7h22m-17 7h12" stroke={gold} strokeWidth="3"/>}
   {eventKind==='plus'&&<><path d="M320 160v32" stroke={gold} strokeWidth="3"/><text x="320" y="210" fontSize="22" fill={gold}>+</text></>}
   {eventKind==='open-short'&&<text x="320" y="204" fontSize="23" fill={gold}>?</text>}
   <text x="320" y="260" fontSize="23" fill={gold}>{event}</text>
   <text x="320" y="284" fontSize="16" fill={ink}>{press?'Не назначает повреждённый контакт панели':'Не доказывает неисправность самого узла'}</text>
   <text x="320" y="313" fontSize="14">TrakSOS · условная цепь, не распиновка</text>
  </g>
 </svg>;
}
