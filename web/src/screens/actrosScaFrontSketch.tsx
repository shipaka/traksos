const entries={"f6f1e3":["F6F1E3","L","low","КЗ на плюс",["headlamps"]],"f6f1e4":["F6F1E4","L","low","КЗ на массу",["headlamps"]],"f6f1e5":["F6F1E5","L","low","Обрыв",["headlamps"]],"f8f1e3":["F8F1E3","R","low","КЗ на плюс",["headlamps"]],"f8f1e4":["F8F1E4","R","low","КЗ на массу",["headlamps"]],"f8f1e5":["F8F1E5","R","low","Обрыв",["headlamps"]],"f7f1e4":["F7F1E4","L","high","КЗ на массу",["headlamps"]],"f7f1f5":["F7F1F5","L","high","Обрыв",["headlamps"]],"f9f1e4":["F9F1E4","R","high","КЗ на массу",["headlamps"]],"f9f1f5":["F9F1F5","R","high","Обрыв",["headlamps"]],"fcf1e4":["FCF1E4","L","fog","КЗ на массу",["fog-drl"]],"fcf1f5":["FCF1F5","L","fog","Обрыв",["fog-drl"]],"fdf1e4":["FDF1E4","R","fog","КЗ на массу",["fog-drl"]],"fdf1f5":["FDF1F5","R","fog","Обрыв",["fog-drl"]],"fef1e5":["FEF1E5","L","drl","Обрыв",["headlamps","fog-drl"]],"fff1e5":["FFF1E5","R","drl","Обрыв",["headlamps","fog-drl"]]} as const;
type Code=keyof typeof entries;
const prefix='actros-sca-front-dtc-';
export type ActrosScaFrontSketchKey=`${typeof prefix}${Code}`;
export function isActrosScaFrontSketch(x:unknown):x is ActrosScaFrontSketchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.hasOwn(entries,x.slice(prefix.length));
}
export function actrosScaFrontReference(id:string){
 const key=id.startsWith(prefix)?id.slice(prefix.length):'';
 return Object.hasOwn(entries,key)?entries[key as Code][4]:null;
}
export function ActrosScaFrontSketch({kind}:{kind:ActrosScaFrontSketchKey}){
 const [code,side,group,event]=entries[kind.slice(prefix.length) as Code];
 const x=side==='L'?453:187,main=group==='low'||group==='high',drl=group==='drl';
 const sideText=side==='L'?'ЛЕВАЯ':'ПРАВАЯ',y=group==='fog'?238:group==='high'?192:184;
 const body='#243f55',ink='#b7d5eb',gold='#ffd27b';
 const lamp=(at:number)=> <g stroke={ink} strokeWidth="2" fill="#192b3e">
  <rect x={at-36} y="163" width="72" height="43" rx="8"/>
  <rect x={at-22} y="228" width="44" height="21" rx="5"/>
  <path d={`M${at-24} 193h48`} fill="none" stroke="#7996ad"/>
 </g>;
 const mark=(yy:number)=> <circle cx={x} cy={yy} r="12" stroke={gold} strokeWidth="3" fill="#534427"/>;
 return <svg viewBox="0 0 640 330" role="img" aria-label={code+' · '+sideText+' · '+event} data-actros-sca-front={kind}>
  <rect x="1" y="1" width="638" height="328" rx="16" fill="#102337" stroke="#7193ac"/>
  <g fontFamily="system-ui,sans-serif" fill="#eef7ff" textAnchor="middle">
   <text x="320" y="37" fontSize="26" fontWeight="700">{code} · {event}</text>
   <text x="320" y="66" fontSize="18" fill={gold}>{sideText} СТОРОНА ПО ХОДУ ДВИЖЕНИЯ</text>
   <path d="M143 252v-91l14-51q8-17 31-20h264q23 3 31 20l14 51v91z" fill={body} stroke={ink} strokeWidth="3"/>
   <path d="M187 109h266l14 50H173z" fill="#1a344b" stroke={ink} strokeWidth="2"/>
   <path d="M235 176h170m-173 15h177m-180 15h182m-184 16h186" stroke="#6c8ba4" strokeWidth="3"/>
   {lamp(187)}{lamp(453)}
   {mark(y)}{drl&&<>{mark(238)}<path d={`M${x} 199v24`} stroke={gold} strokeWidth="2" strokeDasharray="4 4"/><text x={side==='L'?526:113} y="214" fontSize="15" fill={gold}>или</text></>}
   <text x="187" y="278" fontSize="15" fill={ink}>Правая по ходу</text><text x="453" y="278" fontSize="15" fill={ink}>Левая по ходу</text>
   <text x="320" y="300" fontSize="15" fill={gold}>{drl?'ДХО: один из вариантов, не оба сразу':main?'Цепь основной фары · A7 SCA':'Цепь противотуманной фары · A7 SCA'}</text>
   <text x="320" y="318" fontSize="13">TrakSOS · ориентир цепи, не трасса проводки</text>
  </g>
 </svg>;
}
