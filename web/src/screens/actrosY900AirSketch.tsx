const drawings={
 slow:['Плавное сцепление','y1 · замыкание','y2 · размыкание','Выжимной / B503'],
 fast:['Быстрое сцепление','y3 · замыкание','y4 · размыкание','Выжимной / B503'],
 splitter:['Делитель','y6 · выдвижение','y7 · втягивание','Цилиндр / b1'],
 gear:['Включение передачи','y8 · выдвижение','y9 · втягивание','Цилиндр / b2'],
 gate:['Выбор ряда','y10 · выдвижение','y11 · втягивание','Цилиндр / b3'],
 range:['Группа диапазонов','y12 · втягивание','y13 · выдвижение','Цилиндр / B504'],
 y5:['Тормоз вала · управление','y5 · команда','','К тормозу вала'],
 'shaft-brake':['Тормоз вала · внутри корпуса','','',''],
 sieve:['Входное сито Y900','','',''],
 protection:['Защита выжимного','','',''],
} as const;
type Key=keyof typeof drawings;
const prefix='actros-963-y900-air-';
export type ActrosY900AirSketchKey=`${typeof prefix}${Key}`;
export function isActrosY900AirSketch(x:unknown):x is ActrosY900AirSketchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.prototype.hasOwnProperty.call(drawings,x.slice(prefix.length));
}
const ink='#263b55',burn='#923f0e';
const blue={fill:'#deebf8',stroke:ink,strokeWidth:4,strokeLinejoin:'round' as const};
const gold={fill:'#ffe2ae',stroke:burn,strokeWidth:4,strokeLinejoin:'round' as const};
const font={fontFamily:'system-ui,sans-serif',fontWeight:650};
function Flow({d}:{d:string}){return <path d={d} fill="none" stroke={burn} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/>;}
function Valve({x,y}:{x:number;y:number}){
 return <g transform={`translate(${x} ${y})`}><rect x="0" y="0" width="93" height="42" rx="4" {...gold}/>
  <path d="M47 0v42m-35-20h24m-8-7 8 7-8 7m31-7h20m-10-10v20M-19 9H0v25h-19zm3 3 12 18" fill="none" stroke={ink} strokeWidth="3" strokeLinejoin="round"/>
 </g>;
}
function Piston({x,y,clutch=false}:{x:number;y:number;clutch?:boolean}){
 return <g transform={`translate(${x} ${y})`}><rect x="0" y="0" width="126" height="65" rx="9" {...blue}/>
  <path d="M65 3v60m0-31h82" fill="none" stroke={ink} strokeWidth="7"/>
  {clutch&&<><circle cx="142" cy="33" r="20" {...gold}/><circle cx="142" cy="33" r="9" fill="#f9fbfe" stroke={ink} strokeWidth="3"/></>}
 </g>;
}
export function ActrosY900AirSketch({kind}:{kind:ActrosY900AirSketchKey}){
 const k=kind.slice(prefix.length) as Key;
 const [name,first,second,load]=drawings[k];
 const paired=Boolean(second);
 return <svg viewBox="0 0 640 338" aria-label={name} role="img" data-actros-y900-air={kind} style={{width:'100%',height:'auto',display:'block'}}>
  <rect x="3" y="3" width="634" height="332" rx="18" fill="#f9fbfe" stroke="#b3c5d6" strokeWidth="2"/>
  <path d="M4 23 Q4 4 25 4 H615 Q636 4 636 23V55H4Z" fill="#18293e"/>
  <text x="23" y="37" fill="#fff" fontSize="21" {...font}>TRAKSOS · ACTROS 963</text>
  <text x="616" y="37" textAnchor="end" fill="#ffd394" fontSize="20" {...font}>Y900 / G5G</text>
  <text x="24" y="87" fill={ink} fontSize="25" {...font}>{name}</text>
  {paired&&<>
   <rect x="26" y="109" width="300" height="171" rx="17" stroke={ink} fill="#eef5fb" strokeWidth="3"/>
   <text x="43" y="138" fill={ink} fontSize="18" {...font}>Позиционер Y900</text>
   <Valve x={56} y={155}/><Valve x={56} y={220}/>
   <text x="161" y="183" fill={ink} fontSize="19" {...font}>{first}</text>
   <text x="161" y="247" fill={ink} fontSize="19" {...font}>{second}</text>
   <Flow d="M327 186h88m-11-8 11 8-11 8M327 226h88m-11-8 11 8-11 8"/>
   <Piston x={421} y={169} clutch={k==='slow'||k==='fast'}/>
   <text x="429" y="263" fill={ink} fontSize="20" {...font}>{load}</text>
  </>}
  {k==='y5'&&<>
   <rect x="39" y="123" width="237" height="128" rx="17" stroke={ink} fill="#eef5fb" strokeWidth="3"/>
   <text x="59" y="153" fill={ink} fontSize="21" {...font}>Y900</text><Valve x={74} y={175}/>
   <text x="175" y="201" fill={ink} fontSize="20" {...font}>{first}</text>
   <Flow d="M278 195h101m-12-9 12 9-12 9"/>
   <Piston x={386} y={162}/><path d="M542 164v62m10-62v62m10-62v62" stroke={ink} strokeWidth="4"/>
   <text x="384" y="260" fill={ink} fontSize="20" {...font}>{load}</text>
  </>}
  {k==='shaft-brake'&&<>
   <path {...blue} d="M103 131h391l48 35v65l-48 38H103z"/>
   <path d="M83 205h469m-201-61v119m19-119v119m19-119v119m19-119v119" stroke={ink} strokeWidth="5"/>
   <rect x="281" y="153" width="49" height="91" rx="9" {...gold}/>
   <Flow d="M63 147h115v43h89m-12-8 12 8-12 8"/>
   <text x="35" y="132" fill={burn} fontSize="19" {...font}>Воздух от y5</text>
   <text x="267" y="293" fill={ink} fontSize="19" {...font}>Поршень → пакет пластин</text>
  </>}
  {k==='sieve'&&<>
   <rect x="95" y="141" width="424" height="116" rx="15" {...blue}/>
   <path {...gold} d="M310 148l60 52-60 51-60-51z"/>
   <path d="M262 202h95m-81-13h66m-51-13h37m-52 40h66m-51 13h37" stroke={ink} strokeWidth="3"/>
   <Flow d="M69 200h155m-13-9 13 9-13 9m158-9h133m-14-9 14 9-14 9"/>
   <text x="121" y="178" fill={ink} fontSize="20" {...font}>Подача</text>
   <text x="380" y="178" fill={ink} fontSize="20" {...font}>Внутри Y900</text>
   <text x="282" y="286" fill={burn} fontSize="22" {...font}>Сито</text>
  </>}
  {k==='protection'&&<>
   <rect x="62" y="126" width="270" height="137" rx="18" {...blue}/>
   <text x="82" y="155" fill={ink} fontSize="20" {...font}>Внутри Y900</text>
   <Valve x={114} y={173}/>
   <text x="85" y="245" fill={ink} fontSize="20" {...font}>Защитный клапан</text>
   <Flow d="M334 194h91m-11-8 11 8-11 8"/>
   <Piston x={432} y={161} clutch/>
   <text x="438" y="256" fill={ink} fontSize="20" {...font}>Выжимной</text>
  </>}
  <text x="25" y="321" fill="#526477" fontSize="15" fontFamily="system-ui,sans-serif">Функциональная связь · не трасса и не вид гнёзд</text>
 </svg>;
}
