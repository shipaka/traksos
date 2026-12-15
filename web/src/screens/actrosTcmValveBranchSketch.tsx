const branches={
 '00':['Цепь отдельного клапана',['y8']],
 '01':['Общая ветвь питания',['y7','y8','y10','y13']],
 '02':['Общая ветвь питания',['y6','y9','y12']],
 '03':['Общая ветвь питания',['y5','y11']],
 '04':['Медленное сцепление',['y1','y2']],
 '05':['Быстрое сцепление',['y3','y4']],
 '08':['Медленное размыкание',['y2']],
 '09':['Быстрое размыкание',['y4']],
 '0a':['Медленное замыкание',['y1']],
 '0b':['Быстрое замыкание',['y3']],
 '0c':['Выдвижение диапазонов',['y13']],
 '0d':['Втягивание диапазонов',['y12']],
 '0e':['Выдвижение делителя',['y6']],
 '0f':['Втягивание делителя',['y7']],
 '10':['Тормоз промежуточного вала',['y5']],
 '11':['Выдвижение цилиндра передачи',['y8']],
 '12':['Втягивание цилиндра передачи',['y9']],
 '13':['Выдвижение цилиндра ряда',['y10']],
 '14':['Втягивание цилиндра ряда',['y11']],
} as const;
type Key=keyof typeof branches;
const prefix='actros-963-tcm-valve-branch-';
export type ActrosTcmValveBranchKey=`${typeof prefix}${Key}`;
export function isActrosTcmValveBranch(x:unknown):x is ActrosTcmValveBranchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.prototype.hasOwnProperty.call(branches,x.slice(prefix.length));
}
const color='#263b55',amber='#923f0e';
const txt={fontFamily:'system-ui,sans-serif',fontWeight:650};
export function ActrosTcmValveBranchSketch({kind}:{kind:ActrosTcmValveBranchKey}){
 const key=kind.slice(prefix.length) as Key,[title,valves]=branches[key];
 const individual=!/^0[0-5]$/.test(key);
 return <svg viewBox="0 0 640 338" aria-label={title+': '+valves.join(', ')} role="img" data-actros-tcm-valve-branch={kind} style={{width:'100%',height:'auto',display:'block'}}>
  <rect x="3" y="3" width="634" height="332" rx="18" fill="#f9fbfe" stroke="#b3c5d6" strokeWidth="2"/>
  <path d="M4 23 Q4 4 25 4 H615 Q636 4 636 23V55H4Z" fill="#18293e"/>
  <text x="23" y="37" fill="#fff" fontSize="21" {...txt}>TRAKSOS · ACTROS 963</text>
  <text x="617" y="37" fill="#ffd394" fontSize="20" textAnchor="end" {...txt}>A5 / Y900</text>
  <text x="23" y="90" fill={color} fontSize="26" {...txt}>{title}</text>
  <rect x="28" y="170" width="137" height="62" rx="10" fill="#deebf8" stroke={color} strokeWidth="4"/>
  <text x="54" y="210" fill={color} fontSize="24" {...txt}>A5 · TCM</text>
  <path d="M165 201h80" fill="none" stroke={amber} strokeWidth="4"/>
  <rect x="244" y="111" width="362" height="182" rx="17" fill="#eef5fb" stroke={color} strokeWidth="4"/>
  <text x="263" y="143" fill={color} fontSize="20" {...txt}>{individual?'Y900 · отдельный клапан':'Y900 · клапаны группы '+key}</text>
  <path d={`M244 201h48m0 ${valves.length===1?0:-65}v${valves.length===1?0:130}`} stroke={amber} strokeWidth="4" fill="none"/>
  {valves.map((v,i)=>{
    const y=valves.length===1?201:153+i*96/(valves.length-1);
    return <g key={v}><path d={`M293 ${y}h82`} stroke={amber} strokeWidth="4"/>
     <rect x="375" y={y-10} width="67" height="21" rx="3" fill="#ffe2ae" stroke={amber} strokeWidth="3"/>
     <path d={`M384 ${y+6}q7-15 14 0t14 0t14 0`} fill="none" stroke={color} strokeWidth="2"/>
     <text x="460" y={y+8} fill={color} fontSize="22" {...txt}>{v}</text>
    </g>;
  })}
  {individual&&<>
   <path d="M518 201h33v33m-8-9 8 9 8-9" fill="none" stroke={amber} strokeWidth="3" strokeDasharray="5 6"/>
   <rect x="521" y="235" width="57" height="23" rx="4" fill="none" stroke={color} strokeWidth="3"/>
   <path d="M549 237v19m0-10h41" fill="none" stroke={color} strokeWidth="4"/>
   <text x="266" y="258" fill={color} fontSize="18" {...txt}>Назначение клапана, не порт</text>
  </>}
  <text x="22" y="322"  fill="#526477" fontFamily="system-ui,sans-serif" fontSize="15">Показана группа, не порядок выводов и не трасса проводов</text>
 </svg>;
}
