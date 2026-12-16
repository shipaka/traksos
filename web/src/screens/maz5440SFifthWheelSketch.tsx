const keys={
 plate:['seat','1','Опорная плита'],throat:['seat','A','Горловина'],
 'jaw-fixed':['lock','3','Захват'], 'jaw-locking':['lock','4','Защёлкивающийся захват'],
 'entry-face':['lock','5','Передний торец'], 'rear-face':['lock','6','Задний торец'],
 release:['side','2','Открывающий механизм'],'safety-latch':['side','7','Предохранительная планка'],
 handle:['side','8','Наружная ручка'],locknuts:['side','9','Гайки'],
} as const;
type Key=keyof typeof keys;
export type Maz5440SFifthWheelSketchKey=`maz-5440-s-fifthwheel-${Key}`;
const prefix='maz-5440-s-fifthwheel-';
export function isMaz5440SFifthWheelSketch(x:unknown):x is Maz5440SFifthWheelSketchKey{return typeof x==='string'&&x.startsWith(prefix)&&Object.hasOwn(keys,x.slice(prefix.length))}
const plate='#273e54',dark='#122336',edge='#799ab8',ink='#eaf4ff',gold='#ffd276';
function Pointer({keyId,x,y,lx,ly,selected}:{keyId:Key;x:number;y:number;lx:number;ly:number;selected:Key}){
 const yes=selected===keyId, colour=yes?gold:edge;
 return <g data-selected={yes||undefined} data-tech-zoom-target={yes||undefined}>
   <line x1={x} y1={y} x2={lx} y2={ly-12} stroke={colour} strokeWidth={yes?2:1.4}/>
   <circle cx={x} cy={y} r={yes?8:5} fill={yes?gold:plate} stroke={colour} strokeWidth="2"/>
   <rect x={lx-97} y={ly-13} width="194" height="28" rx="8" fill={yes?'#534125':dark} stroke={colour}/>
   <text x={lx} y={ly+6} textAnchor="middle" fill={yes?'#fff4d8':ink} fontSize="13" fontWeight={yes?700:400}>{keys[keyId][1]} · {keys[keyId][2]}</text>
 </g>;
}
export function Maz5440SFifthWheelSketch({kind}:{kind:Maz5440SFifthWheelSketchKey}){
 const key=kind.slice(prefix.length) as Key,zone=keys[key][0];
 return <svg viewBox="0 0 640 370" role="img" aria-label={keys[key][2]} data-maz-s-fifthwheel={key}>
  <rect x="2" y="2" width="636" height="366" rx="18" fill={dark}/>
  <text x="24" y="40" fill={ink} fontSize="23" fontWeight="700">Штатное ССУ МАЗ</text>
  <text x="616" y="38" textAnchor="end" fill={gold} fontSize="13">TRAKSOS</text>
  <text x="24" y="70" fill={edge} fontSize="15">{zone==='seat'?'Плита и путь шкворня':zone==='lock'?'Условный крупный план захватов':'Условный наружный вид бокового привода'}</text>
  {zone==='seat'?<>
   <path d="M75 279V161l47-49h400l45 48v119H418L348 204h-55l-72 75z" fill={plate} stroke={edge} strokeWidth="3" strokeLinejoin="round"/>
   <path d="M292 285l28-38 28 38" fill="none" stroke={edge} strokeWidth="2" strokeDasharray="5 6"/>
   <Pointer keyId="plate" x={202} y={155} lx={205} ly={106} selected={key}/>
   <Pointer keyId="throat" x={322} y={229} lx={320} ly={315} selected={key}/>
  </>:zone==='lock'?<>
   <path d="M142 301V120h355v181H402l-64-96h-35l-65 96z" fill={plate} stroke={edge} strokeWidth="3"/>
   <path d="M258 171l27-23 23 25-18 25-28 3z M336 168l25-24 24 24-7 32-27-4z" fill="#46617a" stroke={edge} strokeWidth="2"/>
   <path d="M267 188l28 3 M354 191l26 3" fill="none" stroke={gold} strokeOpacity=".6" strokeWidth="4"/>
   <Pointer keyId="jaw-fixed" x={281} y={158} lx={190} ly={105} selected={key}/>
   <Pointer keyId="jaw-locking" x={365} y={154} lx={454} ly={105} selected={key}/>
   <Pointer keyId="entry-face" x={283} y={192} lx={188} ly={242} selected={key}/>
   <Pointer keyId="rear-face" x={369} y={193} lx={454} ly={254} selected={key}/>
  </>:<>
   <path d="M134 148h359l36 30v28H129l-23-25z" fill={plate} stroke={edge} strokeWidth="3"/>
   <path d="M196 201v53H419v-56 M245 230h235" fill="none" stroke={edge} strokeWidth="4"/>
   <path d="M325 180v30l-18 34 M389 233l61 56h68" fill="none" stroke={gold} strokeOpacity=".6" strokeWidth="6"/>
   <path d="M212 224h43v27h-43z M219 224v27m21-27v27" fill={dark} stroke={edge} strokeWidth="2"/>
   <Pointer keyId="release" x={273} y={231} lx={195} ly={282} selected={key}/>
   <Pointer keyId="safety-latch" x={323} y={203} lx={312} ly={109} selected={key}/>
   <Pointer keyId="handle" x={452} y={288} lx={453} ly={322} selected={key}/>
   <Pointer keyId="locknuts" x={231} y={231} lx={115} ly={218} selected={key}/>
  </>}
  <text x="24" y="354" fill={edge} fontSize="13">Ориентиры без размеров · не схема регулировки и не инструкция</text>
 </svg>;
}
