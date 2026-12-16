const positions={
 6:['К7',476,110],9:['К1',250,156],19:['К2',476,207],26:['К8',476,254],
 37:['F11',319,280],63:['F12',335,327],
 71:['X19',388,102],72:['X20',388,143],73:['X24',388,184],74:['X21',388,225],75:['X22',388,266],76:['X23',388,307],
} as const;
type Point=keyof typeof positions;
const prefix='maz-5440-s-power-';
export type Maz5440SLowerPowerKey=`maz-5440-s-power-${Point}`;
export function isMaz5440SLowerPowerSketch(v:unknown):v is Maz5440SLowerPowerKey{
 return typeof v==='string'&&v.startsWith(prefix)&&Object.hasOwn(positions,v.slice(prefix.length));
}
const bg='#122336',metal='#263c51',line='#7598b6',light='#eaf4ff',gold='#ffd276',active='#61491f';
const studs=[71,72,73,74,75,76] as const;
const relays=[1,2,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,25,26] as const;
const relayCoordinate=(p:number):[number,number]=>{
 if(p===1)return [100,110];if(p===2)return [175,110];if(p===4)return [325,110];if(p===5)return [402,110];if(p===6)return [476,110];
 if(p===25||p===26)return [p===25?402:476,254];
 return [100+(p>=14?p-14:p-7)*75,p>=14?207:156];
};
const apertures=[...Array.from({length:25},(_,i)=>27+i),...Array.from({length:15},(_,i)=>53+i)];
export function Maz5440SLowerPowerSketch({kind}:{kind:Maz5440SLowerPowerKey}){
 const pos=Number(kind.slice(prefix.length)) as Point,[code]=positions[pos],isStud=pos>=71;
 return <svg viewBox="0 0 640 386" role="img" aria-label={isStud?'Правая колонка силовых выводов МАЗ':'Реле и вставки питания МАЗ'} data-maz-s-power={kind}>
  <rect x="2" y="2" width="636" height="382" rx="18" fill={bg}/>
  <text x="25" y="32" fill={light} fontSize="22" fontWeight="700">{isStud?'Выводы нижнего БКА':'Реле и вставки нижнего БКА'}</text>
  <text x="615" y="31" textAnchor="end" fill={gold} fontSize="13">TRAKSOS</text>
  <text x="25" y="57" fill={gold} fontSize="14">МАЗ-5440С5/С9 · {code} · поз. {pos}</text>
  {isStud?<g>
   <path d="M56 94H360V342H56Z" fill={metal} stroke={line} strokeWidth="2"/>
   <rect x="325" y="82" width="102" height="255" rx="12" fill={metal} stroke={line} strokeWidth="2"/>
   <text x="75" y="122" fill={light} fontSize="14">Край платы БКА</text>
   <g fill={bg} stroke={line} strokeWidth="2">
    {[154,207,260].map(y=><g key={y}><rect x="88" y={y} width="72" height="37" rx="6"/><rect x="189" y={y} width="72" height="37" rx="6"/></g>)}
    <rect x="79" y="313" width="207" height="19" rx="4"/>
   </g>
   <text x="75" y="306" fill={line} fontSize="12">Со стороны нижнего ряда колодок</text>
   {studs.map((key,i)=>{
    const y=108+i*40,selected=key===pos;
    return <g key={key} data-position={key} data-selected={selected||undefined}>
     {selected&&<rect x="351" y={y-17} width="75" height="34" rx="9" fill={active} stroke={gold} strokeWidth="2" data-tech-zoom-target="true"/>}
     <circle cx="388" cy={y} r="11" fill={selected?gold:line} stroke={bg} strokeWidth="2"/>
     <path d={`M383 ${y-3}h10m-10 6h10`} stroke={bg} strokeWidth="1.5"/>
     <text x="446" y={y+5} fill={selected?gold:light} fontSize="16">{positions[key][0]} · поз. {key}</text>
    </g>;
   })}
  </g>:<g>
   <rect x="42" y="78" width="549" height="268" rx="14" fill={metal} stroke={line} strokeWidth="2"/>
   <rect x="64" y="123" width="19" height="170" rx="4" fill={bg} stroke={line}/>
   {[0,1,2,3,4,5].map(i=><circle key={i} cx="573" cy={96+i*43} r="5" fill={line}/>)}
   {relays.map(key=>{
    const [x,y]=relayCoordinate(key),selected=key===pos;
    return <g key={key} data-position={key} data-selected={selected||undefined}>
     <rect x={x-13} y={y-14} width={key===2?101:55} height="32" rx="5" fill={selected?active:bg} stroke={selected?gold:line} strokeWidth={selected?3:1} data-tech-zoom-target={selected||undefined}/>
     <text x={x+10} y={y+8} fill={selected?gold:line} textAnchor="middle" fontSize="14">{selected?code:key}</text>
    </g>;
   })}
   {apertures.map(key=>{
    const lower=key>=53,i=lower?key-53:key-27,x=88+i*16+Math.floor(i/5)*8,y=lower?311:266;
    const selected=key===pos;
    return <g key={key} data-position={key} data-selected={selected||undefined}>
     <rect x={x} y={y} width="12" height="26" rx="2" fill={selected?active:bg} stroke={selected?gold:line} strokeWidth={selected?3:1} data-tech-zoom-target={selected||undefined}/>
     {selected&&<text x={x+8} y={y-4} textAnchor="middle" fill={gold} fontSize="13">{code}</text>}
    </g>;
   })}
   {[68,69,70].map((p,i)=><g key={p}><rect x={364+i*64} y="312" width="48" height="23" rx="4" fill={bg} stroke={line}/><text x={388+i*64} y="328" textAnchor="middle" fill={line} fontSize="12">{p}</text></g>)}
  </g>}
  <text x="25" y="371" fill={light} fontSize="14">Ориентиры и заводские позиции · не схема проводки</text>
 </svg>;
}
