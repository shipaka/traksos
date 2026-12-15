const valveNames={y12:'Y12 · первая передняя, слева',y13:'Y13 · первая передняя, справа',y14:'Y14 · вторая передняя, слева',y15:'Y15 · вторая передняя, справа',y16:'Y16 · первая задняя, слева',y17:'Y17 · первая задняя, справа',y18:'Y18 · вторая задняя, слева',y19:'Y19 · вторая задняя, справа'} as const;
const captions={...valveNames,inputs:'Что A26 учитывает в S1F',fallback:'Резервное демпфирование S1F'} as const;
type Key=keyof typeof captions;
type ValveKey=keyof typeof valveNames;
const prefix='actros-roll-control-';
export type ActrosRollControlSketchKey=`${typeof prefix}${Key}`;
export function isActrosRollControlSketch(x:unknown):x is ActrosRollControlSketchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.hasOwn(captions,x.slice(prefix.length));
}
export function isActrosRollControlFunctional(x:unknown):boolean{
 return x==='actros-roll-control-inputs'||x==='actros-roll-control-fallback';
}
const ink='#1c425c',warm='#8f4716',font={fontFamily:'system-ui,sans-serif',fontWeight:650};
const metal={fill:'#deebf6',stroke:ink,strokeWidth:3}, mark={fill:'#ffe0a2',stroke:warm,strokeWidth:3};
function Label({x,y,children}:{x:number;y:number;children:string}){return <text x={x} y={y} fill={ink} fontSize="18" {...font}>{children}</text>;}
function Line({d,soft=false}:{d:string;soft?:boolean}){return <path d={d} stroke={soft?ink:warm} strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round"/>;}
function Part({x,y,w=130,label,accent=false}:{x:number;y:number;w?:number;label:string;accent?:boolean}){
 return <g><rect x={x} y={y} width={w} height="48" rx="8" {...(accent?mark:metal)}/><text x={x+w/2} y={y+30} textAnchor="middle" fill={ink} fontSize="18" {...font}>{label}</text></g>;
}
function ValveLocation({valve}:{valve:ValveKey}){
 const secondFront=valve==='y14'||valve==='y15',secondRear=valve==='y18'||valve==='y19';
 const axes=secondFront?[128,167,235,273]:secondRear?[140,233,269]:[143,251];
 const row=secondFront?1:secondRear?2:valve==='y16'||valve==='y17'?1:0;
 const left=['y12','y14','y16','y18'].includes(valve);
 const y=axes[row];
 return <>
  <path d="M229 121h97v166h-97zM244 122v164m67-164v164" {...metal}/>
  {axes.map((ay,i)=><g key={ay}><path d={`M164 ${ay}h209`} stroke={ink} strokeWidth="4"/>
   <rect x="146" y={ay-15} width="21" height="31" rx="6" {...(left&&row===i?mark:metal)}/>
   <rect x="369" y={ay-15} width="21" height="31" rx="6" {...(!left&&row===i?mark:metal)}/>
  </g>)}
  <Line d="M276 120v-20m-7 8 7-8 7 8" soft/>
  <Label x={300} y={111}>Перед</Label>
  <Line d={left?`M146 ${y}H68`:`M391 ${y}h34`}/>
  <text x={left?23:429} y={y+5} fill={warm} fontSize="21" {...font}>{valve.toUpperCase()}</text>
  <path d="M518 132v51m-17 0h34v63h-34zM518 247v23" {...metal}/>
  <rect x="528" y="229" width="31" height="18" rx="4" {...mark}/>
  <Line d="M559 239h38" soft/>
  <Label x={452} y={291}>Клапан снизу</Label>
  <Label x={31} y={301}>{secondFront?'Пример 8×4 ENA':secondRear?'Пример 6×4':'Пример 4×2'}</Label>
 </>;
}
export function actrosRollPlacementForClcs(x:unknown):ActrosRollControlSketchKey|null{
 if(typeof x!=='string')return null;
 const match=x.match(/^actros-clcs-part-(y1[2-9])$/);
 return match?`actros-roll-control-${match[1] as ValveKey}`:null;
}
export function ActrosRollControlSketch({kind,legacy}:{kind:ActrosRollControlSketchKey;legacy?:string}){
 const k=kind.slice(prefix.length) as Key;
 return <svg viewBox="0 0 640 338" aria-label={captions[k]} role="img" data-actros-roll-control={kind} data-actros-clcs-part-sketch={legacy} style={{width:'100%',height:'auto',display:'block'}}>
  <rect x="3" y="3" width="634" height="332" rx="16" fill="#fafcfe" stroke="#adbfcc" strokeWidth="2"/>
  <path d="M4 23 Q4 4 25 4 H615 Q636 4 636 23V55H4Z" fill="#18293e"/>
  <text x="23" y="37" fill="#fff" fontSize="21" {...font}>TRAKSOS · ACTROS 963</text>
  <text x="613" y="37" textAnchor="end" fill="#ffd394" fontSize="20" {...font}>S1F WR</text>
  <text x="23" y="88" fill={ink} fontSize="24" {...font}>{captions[k]}</text>
  {k==='inputs'?<>
   <Part x={29} y={120} w={150} label="Ход подвески"/><Part x={29} y={184} w={150} label="Давление"/>
   <Part x={29} y={248} w={150} label="EBS / ESP / A5"/><Part x={267} y={182} w={109} label="A26" accent/>
   <Part x={459} y={182} w={149} label="Амортизаторы"/>
   <Line d="M181 145h45v60h38m-83 2h45m-45 64h45v-64m153 0h78m-13-9 13 9-13 9"/>
  </>:k==='fallback'?<>
   <Part x={46} y={124} w={192} label="Управление A26"/><Part x={400} y={124} w={172} label="Обычный режим"/>
   <Part x={46} y={221} w={192} label="Нет тока / сбой" accent/><Part x={400} y={221} w={172} label="Базовый режим" accent/>
   <Line d="M241 148h156m-12-9 12 9-12 9m-144 88h156m-12-9 12 9-12 9"/>
   <Label x={231} y={299}>Описан режим, не тест</Label>
  </>:<ValveLocation valve={k}/>}
  <text x="23" y="323" fill={ink} fontSize="15" {...font}>Авторская карта · не распиновка · не процедура испытаний</text>
 </svg>;
}
