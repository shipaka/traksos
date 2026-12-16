// Conceptual maps do not imply a cable route, bus pairing, or physical positions.
const marks={
 "01ffff":["A2 · CGW","A7 · SCA","CAN · нет обмена","can","01FFFF"],
 "0fffff":["A2 · CGW","A26 · CLCS","CAN · нет обмена","can","0FFFFF"],
 "10ffff":["A2 · CGW","A18 · EAPU","CAN · нет обмена","can","10FFFF"],
 "1dffff":["A2 · CGW","A60 · ACM","CAN · нет обмена","can","1DFFFF"],
 "27ffff":["A2 · CGW","A8 · SCH","CAN · нет обмена","can","27FFFF"],
 "10f7e5":["A1 · ICUC","Клемма 15","Обрыв цепи","circuit","10F7E5"],
 "2e0002":["A1 · ICUC","A18 · EAPU","Оба канала","two","2E0002"],
 "2e001f":["A1 · ICUC","A18 · EAPU","Один из двух","one","2E001F"],
 "580603":["A1 · ICUC","B18 · путь/скорость","Высокое питание B18","circuit","580603"],
 "580604":["A1 · ICUC","B18 · путь/скорость","Низкое питание B18","circuit","580604"],
 "d20402":["A1 · ICUC","A18 · EAPU","Сбой соединения LIN","lin","D20402"],
} as const;
type Key=keyof typeof marks;
export type ActrosCabDtcSketch=`actros-cab-dtc-${Key}`;
const prefix='actros-cab-dtc-';
export function isActrosCabDtcSketch(value:unknown):value is ActrosCabDtcSketch{
 return typeof value==='string'&&value.startsWith(prefix)&&Object.prototype.hasOwnProperty.call(marks,value.slice(prefix.length));
}
export function ActrosCabDtcSketch({kind}:{kind:ActrosCabDtcSketch}){
 const [reporter,target,event,net,code]=marks[kind.slice(prefix.length) as Key];
 const double=net==='two'||net==='one';
 const lines=double?[104,129]:[116];
 return <svg viewBox="0 0 640 224" role="img" aria-label={`Связь по коду ${code}: ${reporter} и ${target}`} data-cab-dtc-sketch={kind}>
  <rect x="1" y="1" width="638" height="222" rx="16" fill="#102337" stroke="#7999b3"/>
  <g fill="#eaf4fd" fontFamily="system-ui,sans-serif" textAnchor="middle">
   <text x="320" y="36" fontSize="24">{code} · {event}</text>
   <rect x="25" y="73" width="174" height="89" rx="12" fill="#23425a" stroke="#8eb0c8"/>
   <rect x="429" y="73" width="186" height="89" rx="12" fill="#23425a" stroke="#8eb0c8"/>
   <text x="112" y="112" fontSize="25">{reporter}</text><text x="112" y="139" fontSize="16">записал код</text>
   <text x="522" y="112" fontSize="22">{target}</text><text x="522" y="139" fontSize="16">относится к нему</text>
   {lines.map(y=><g key={y}><path d={`M200 ${y} H429`} fill="none" stroke="#abc2d7" strokeWidth="3" strokeDasharray={net==='circuit'?'0':'8 5'}/></g>)}
   {net==='one'?<><circle cx="314" cy="116" r="15" fill="#142a3d" stroke="#ffc878"/><text x="314" y="123" fontSize="20" fill="#ffc878">?</text></>:
    lines.map(y=><path key={y} d={`M307 ${y-7} l14 14 m0 -14 l-14 14`} stroke="#ffc878" strokeWidth="3" fill="none"/>)}
   <text x="320" y="198" fontSize="18">{net==='one'?'Точный канал не определён':'Условная связь, не трасса проводки'}</text>
  </g>
 </svg>;
}
