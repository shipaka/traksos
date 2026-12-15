const entries={"29f3e3":["29F3E3","Y21 y1 / Y21a y1","Впуск заднего контура","rear","y1","КЗ на плюс","plus"],"29f3e4":["29F3E4","Y21 y1 / Y21a y1","Впуск заднего контура","rear","y1","КЗ на массу","ground"],"29f3e5":["29F3E5","Y21 y1 / Y21a y1","Впуск заднего контура","rear","y1","Обрыв","open"],"2af3e3":["2AF3E3","Y21 y2 / Y21a y2","Левая сторона ведущей оси","rear","y2","КЗ на плюс","plus"],"2af3e4":["2AF3E4","Y21 y2 / Y21a y2","Левая сторона ведущей оси","rear","y2","КЗ на массу","ground"],"2af3e5":["2AF3E5","Y21 y2 / Y21a y2","Левая сторона ведущей оси","rear","y2","Обрыв","open"],"2bf3e3":["2BF3E3","Y21 y3 / Y21a y3","Правая сторона ведущей оси","rear","y3","КЗ на плюс","plus"],"2bf3e4":["2BF3E4","Y21 y3 / Y21a y3","Правая сторона ведущей оси","rear","y3","КЗ на массу","ground"],"2bf3e5":["2BF3E5","Y21 y3 / Y21a y3","Правая сторона ведущей оси","rear","y3","Обрыв","open"],"33f3e3":["33F3E3","Y21a y4","Подъём дополнительной оси","lift","y4","КЗ на плюс","plus"],"33f3e4":["33F3E4","Y21a y4","Подъём дополнительной оси","lift","y4","КЗ на массу","ground"],"33f3e5":["33F3E5","Y21a y4","Подъём дополнительной оси","lift","y4","Обрыв","open"],"34f3e3":["34F3E3","Y21a y5","Опускание дополнительной оси","lift","y5","КЗ на плюс","plus"],"34f3e4":["34F3E4","Y21a y5","Опускание дополнительной оси","lift","y5","КЗ на массу","ground"],"34f3e5":["34F3E5","Y21a y5","Опускание дополнительной оси","lift","y5","Обрыв","open"],"3df3e3":["3DF3E3","Y20 y1","Впуск переднего контура","front","y1","КЗ на плюс","plus"],"3df3e4":["3DF3E4","Y20 y1","Впуск переднего контура","front","y1","КЗ на массу","ground"],"3df3e5":["3DF3E5","Y20 y1","Впуск переднего контура","front","y1","Обрыв","open"]} as const;
type Key=keyof typeof entries;
export type ActrosClcsValveDtcSketchKey=`actros-clcs-valve-dtc-${Key}`;
const prefix='actros-clcs-valve-dtc-';
export function isActrosClcsValveDtcSketch(x:unknown):x is ActrosClcsValveDtcSketchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.prototype.hasOwnProperty.call(entries,x.slice(prefix.length));
}
export function ActrosClcsValveDtcSketch({kind}:{kind:ActrosClcsValveDtcSketchKey}){
 const [code,target,task,mode,coil,event,icon]=entries[kind.slice(prefix.length) as Key];
 const alt=mode==='rear',open=icon==='open',gold='#ffd07e',ink='#acc8df';
 const body=(x:number,y:number,title:string,sub:string,w=158)=><g>
  <rect x={x} y={y} width={w} height="65" rx="9" fill="#243f55" stroke={ink} strokeWidth="2"/>
  <text x={x+w/2} y={y+27} fontSize="22" fontWeight="700">{title}</text><text x={x+w/2} y={y+49} fontSize="16">{sub}</text>
 </g>;
 return <svg viewBox="0 0 640 330" role="img" aria-label={code+' · '+target+' · '+event} data-clcs-valve-dtc={kind}>
  <rect x="1" y="1" width="638" height="328" rx="15" fill="#102337" stroke="#7193ac"/>
  <g fontFamily="system-ui,sans-serif" fill="#edf6fe" textAnchor="middle">
   <text x="320" y="36" fontSize="25" fontWeight="700">{code} · {event}</text>
   <text x="320" y="64" fontSize="18" fill={ink}>{task}</text>
   {body(23,126,'A26 CLCS','Записал код')}
   {alt?<>
    {body(451,88,'Y21 '+coil,'Двухосный')}
    {body(451,175,'Y21a '+coil,'Трёхосный')}
    <path d="M383 159v-38h68m-68 38v48h68" fill="none" stroke={ink} strokeWidth="3" strokeDasharray="8 6"/>
    <text x="409" y="171" fontSize="17" fill={gold}>или</text>
   </>:<>
    {body(451,126,target,mode==='lift'?'Подъёмная ось':'Передняя A1A')}
    <path d="M383 159h68" fill="none" stroke={ink} strokeWidth="3"/>
   </>}
   <path d={open?'M181 159h89m45 0h68':'M181 159h202'} fill="none" stroke={ink} strokeWidth="3"/>
   {open?<g fill={gold}><circle cx="270" cy="159" r="5"/><circle cx="315" cy="159" r="5"/></g>:<>
    <path d="M292 160v44" fill="none" stroke={gold} strokeWidth="4"/>
    {icon==='ground'?<path d="M272 204h40m-33 9h26m-20 9h14" fill="none" stroke={gold} strokeWidth="3"/>:
     <text x="292" y="232" fill={gold} fontSize="25">+</text>}
   </>}
   <text x="320" y="275" fontSize="18" fill={gold}>{alt?'Версию уточняют по маркировке':'Только указанная конфигурация'}</text>
   <text x="320" y="315" fontSize="15">TrakSOS · условная цепь, не распиновка</text>
  </g>
 </svg>;
}
