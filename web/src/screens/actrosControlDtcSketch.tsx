const entries={"11f7e3":["11F7E3","A26 · CLCS","XR-NV2","Общее питание","КЗ на плюс","plus"],"11f7e4":["11F7E4","A26 · CLCS","XR-NV2","Общее питание","КЗ на массу","ground"],"11f7e5":["11F7E5","A26 · CLCS","XR-NV2","Общее питание","Обрыв","open"],"13f7e3":["13F7E3","A26 · CLCS","B27","Датчик передней оси","КЗ на плюс","plus"],"13f7e4":["13F7E4","A26 · CLCS","B27","Датчик передней оси","КЗ на массу","ground"],"13f7e5":["13F7E5","A26 · CLCS","B27","Датчик передней оси","Обрыв","open"],"13f7e9":["13F7E9","A26 · CLCS","B24/B25","Пара ведущей оси","Недостоверность пары","pair"],"a80000":["A80000","A11 · RCM","Клемма 30","Постоянное питание","Повышенное напряжение","high"],"a80001":["A80001","A11 · RCM","Клемма 30","Постоянное питание","Пониженное напряжение","low"],"bf000a":["BF000A","A11 · RCM","A5 TCM","Источник сообщения","Нет сообщения","timeout"],"ec0b0a":["EC0B0A","A11 · RCM","A3 CPC","Источник сообщения","Нет сообщения","timeout"],"ee0b0a":["EE0B0A","A11 · RCM","A4 MCM","Источник сообщения","Нет сообщения","timeout"]} as const;
type Key=keyof typeof entries;
export type ActrosControlDtcSketchKey=`actros-control-dtc-${Key}`;
const prefix='actros-control-dtc-';
export function isActrosControlDtcSketch(x:unknown):x is ActrosControlDtcSketchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.prototype.hasOwnProperty.call(entries,x.slice(prefix.length));
}
export function ActrosControlDtcSketch({kind}:{kind:ActrosControlDtcSketchKey}){
 const [code,block,target,tag,event,mode]=entries[kind.slice(prefix.length) as Key];
 const clcs=block==='A26 · CLCS',timeout=mode==='timeout',pair=mode==='pair',open=mode==='open';
 const supply=mode==='high'||mode==='low',stroke='#a7c4da',amber='#ffd075';
 const box=(x:number,y:number,title:string,sub:string,w=155)=><g>
  <rect x={x} y={y} width={w} height="65" rx="9" fill="#26465d" stroke={stroke} strokeWidth="2"/>
  <text x={x+w/2} y={y+27} fontSize="22" fontWeight="700">{title}</text><text x={x+w/2} y={y+49} fontSize="14">{sub}</text>
 </g>;
 return <svg viewBox="0 0 640 290" role="img" aria-label={code+' · '+block+' · '+target+' · '+event} data-actros-control-dtc-sketch={kind}>
  <rect x="1" y="1" width="638" height="288" rx="15" fill="#102337" stroke="#7193ac"/>
  <g fontFamily="system-ui,sans-serif" fill="#edf6fe" textAnchor="middle">
   <text x="320" y="33" fontSize="24" fontWeight="700">{code} · {event}</text>
   {pair?<>
    {box(22,108,block,'Записал код')}
    <path d="M177 140h102v-50h135M279 140v50h135" fill="none" stroke={stroke} strokeWidth="3" strokeDasharray="9 5"/>
    {box(414,57,'B24','Слева по ходу',195)}{box(414,157,'B25','Справа по ходу',195)}
    <text x="276" y="232" fontSize="17" fill={amber}>Сторону код не определяет</text>
   </>:timeout?<>
    {box(24,104,target,'Источник сообщения')}{box(461,104,block,'Ожидал сообщение')}
    <path d="M179 136h274m-12-8 12 8-12 8" stroke={stroke} strokeWidth="3" strokeDasharray="9 6" fill="none"/>
    <rect x="259" y="89" width="123" height="31" rx="7" fill="#684822" stroke={amber}/>
    <text x="320" y="110" fontSize="15" fill={amber}>Сообщение CAN</text>
    <text x="320" y="207" fontSize="18" fill={amber}>Таймаут не доказывает обрыв шины</text>
   </>:supply?<>
    {box(24,104,target,tag)}{box(461,104,block,'Записал код')}
    <path d="M179 136h274m-12-8 12 8-12 8" stroke={stroke} strokeWidth="3" fill="none"/>
    <path d={mode==='high'?'M320 192v-41m-10 10 10-10 10 10':'M320 151v41m-10-10 10 10 10-10'} stroke={amber} strokeWidth="4" fill="none"/>
    <text x="320" y="221" fontSize="18" fill={amber}>Порог напряжения не подтверждён</text>
   </>:<>
    {box(24,104,block,'Записал код')}{box(461,104,target,tag)}
    <text x="320" y="103" fontSize="16">Цепь питания датчиков</text>
    <path d={open?'M179 136h116m50 0h116':'M179 136h282'} stroke={stroke} strokeWidth="3" fill="none"/>
    {open?<g fill={amber}><circle cx="295" cy="136" r="5"/><circle cx="345" cy="136" r="5"/></g>:<>
      <path d="M320 137v42" stroke={amber} strokeWidth="3"/>
      {mode==='ground'?<path d="M303 179h34m-27 8h20m-16 7h12" stroke={amber} strokeWidth="3"/>:<text x="320" y="200" fontSize="25" fill={amber}>+</text>}
    </>}
    <text x="320" y="231" fontSize="17" fill={amber}>{clcs&&target==='XR-NV2'?'Общая ветвь, не один датчик':'Только при наличии B27'}</text>
   </>}
   <text x="320" y="277" fontSize="14">TrakSOS · функция связи, не распиновка</text>
  </g>
 </svg>;
}
