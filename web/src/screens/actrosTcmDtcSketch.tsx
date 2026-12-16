const entries={"00f5e3":["00F5E3","B500","Питание B500","КЗ на плюс","plus","Sensor Power","a5-tcm"],"00f5e4":["00F5E4","B500","Питание B500","КЗ на массу","ground","Sensor Power","a5-tcm"],"01f5e3":["01F5E3","Y900 b1/b2/b3","Общее питание датчиков","КЗ на плюс","plus","Sensor Power","y900-positioner"],"01f5e4":["01F5E4","Y900 b1/b2/b3","Общее питание датчиков","КЗ на массу","ground","Sensor Power","y900-positioner"],"02f5e3":["02F5E3","B503 b1/b2","Питание двух каналов","КЗ на плюс","plus","Sensor Power","a5-tcm"],"02f5e4":["02F5E4","B503 b1/b2","Питание двух каналов","КЗ на массу","ground","Sensor Power","a5-tcm"],"09f5e3":["09F5E3","B505","Сигнал температуры масла","Обрыв или КЗ на плюс","openplus","Signal","b505-oil-temperature"],"09f5e4":["09F5E4","B505","Сигнал температуры масла","КЗ на массу","ground","Signal","b505-oil-temperature"],"09f5eb":["09F5EB","B505","Сигнал температуры масла","Недостоверный сигнал","invalid","Signal","b505-oil-temperature"],"09f5f2":["09F5F2","B505","Сигнал температуры масла","Низкое напряжение сигнала","low","Signal","b505-oil-temperature"],"09f2e5":["09F2E5","Клемма 30A","Постоянное питание · ветвь A","Обрыв","open","TCM Power","a5-tcm"],"0af2e5":["0AF2E5","Клемма 30B","Постоянное питание · ветвь B","Обрыв","open","TCM Power","a5-tcm"],"0bf2e5":["0BF2E5","Клемма 31A","Масса · ветвь A","Обрыв","open","TCM Power","a5-tcm"],"0cf2e5":["0CF2E5","Клемма 31B","Масса · ветвь B","Обрыв","open","TCM Power","a5-tcm"],"0df2e3":["0DF2E3","Клемма 30","Постоянное питание","Повышенное напряжение","high","TCM Power","a5-tcm"],"0df2e4":["0DF2E4","Клемма 30","Постоянное питание","Пониженное напряжение","low","TCM Power","a5-tcm"],"0ef2e3":["0EF2E3","Клемма 15","Питание при включении","Повышенное напряжение","high","TCM Power","a5-tcm"],"0ef2e4":["0EF2E4","Клемма 15","Питание при включении","Пониженное напряжение","low","TCM Power","a5-tcm"]} as const;
type Key=keyof typeof entries;
export type ActrosTcmDtcSketchKey=`actros-tcm-dtc-${Key}`;
const prefix='actros-tcm-dtc-';
export function isActrosTcmDtcSketch(x:unknown):x is ActrosTcmDtcSketchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.prototype.hasOwnProperty.call(entries,x.slice(prefix.length));
}
export function actrosTcmNodeKey(code:string){
 return Object.prototype.hasOwnProperty.call(entries,code)?entries[code as Key][6]:null;
}
export function ActrosTcmDtcSketch({kind}:{kind:ActrosTcmDtcSketchKey}){
 const [code,target,task,event,icon,group]=entries[kind.slice(prefix.length) as Key];
 const supply=group==='TCM Power',signal=group==='Signal',toECU=supply||signal;
 const open=icon==='open'||icon==='openplus',voltage=icon==='high'||icon==='low',short=icon==='plus'||icon==='ground'||icon==='openplus';
 const ink='#abc8df',amber='#ffd782';
 const block=(x:number,title:string,sub:string,w:number)=><g>
   <rect x={x} y="100" width={w} height="77" rx="9" fill="#243f55" stroke={ink} strokeWidth="2"/>
   <text x={x+w/2} y="131" fontSize="22" fontWeight="700">{title}</text><text x={x+w/2} y="155" fontSize="15">{sub}</text>
 </g>;
 return <svg viewBox="0 0 640 314" role="img" aria-label={code+' · '+target+' · '+event} data-actros-tcm-dtc={kind}>
  <rect x="1" y="1" width="638" height="312" rx="15" fill="#102337" stroke="#7193ac"/>
  <g fontFamily="system-ui,sans-serif" fill="#edf6fe" textAnchor="middle">
   <text x="320" y="37" fontSize="25" fontWeight="700">{code} · {event}</text>
   <text x="320" y="64" fontSize="17" fill={ink}>{task}</text>
   {block(20,toECU?target:'A5 · TCM',toECU?(supply?'Цепь блока':'Источник сигнала'):'Записал код',194)}
   {block(426,toECU?'A5 · TCM':target,toECU?'Записал код':'Заданная группа',194)}
   <path d={open?'M214 140h76m60 0h76':'M214 140h212'} stroke={ink} strokeWidth="3" fill="none"/>
   {open&&<g fill={amber}><circle cx="290" cy="140" r="5"/><circle cx="350" cy="140" r="5"/></g>}
   {short&&<>
    <path d={open?'M320 163v38':'M320 140v61'} stroke={amber} strokeWidth="3" strokeDasharray={open?'4 5':undefined}/>
    {icon==='ground'?<path d="M302 201h36m-29 8h22m-17 8h12" stroke={amber} strokeWidth="3"/>:
     <text x="320" y="225" fontSize="26" fill={amber}>+</text>}
    {open&&<text x="375" y="197" fontSize="17" fill={amber}>или</text>}
   </>}
   {voltage&&<path d={icon==='low'?'M320 158v43m-10-10 10 10 10-10':'M320 201v-43m-10 10 10-10 10 10'} stroke={amber} strokeWidth="4" fill="none"/>}
   {icon==='invalid'&&<text x="320" y="203" fontSize="26" fill={amber}>?</text>}
   <text x="320" y="264" fontSize="17" fill={amber}>{signal?'Не показание температуры масла':supply?'Не номер контакта и не диагноз АКБ':'Код не определяет отказ отдельного узла'}</text>
   <text x="320" y="298" fontSize="14">TrakSOS · условная цепь, не распиновка</text>
  </g>
 </svg>;
}
