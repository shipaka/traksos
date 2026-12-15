const shapes={
 "02f2e3":["02F2E3","A8 · SCH","E3e5","КЗ на плюс","plus"],
 "02f2e4":["02F2E4","A8 · SCH","E3e5","КЗ на массу","ground"],
 "02f2e5":["02F2E5","A8 · SCH","E3e5","Обрыв","open"],
 "05f2e3":["05F2E3","A8 · SCH","E4e5","КЗ на плюс","plus"],
 "05f2e4":["05F2E4","A8 · SCH","E4e5","КЗ на массу","ground"],
 "05f2e5":["05F2E5","A8 · SCH","E4e5","Обрыв","open"],
 "00f0e3":["00F0E3","A12b · HVAC","B929","КЗ на массу","ground"],
 "00f0e4":["00F0E4","A12b · HVAC","B929","Обрыв или КЗ на плюс","ambplus"],
 "06f0e3":["06F0E3","A12b · HVAC","B33","КЗ сигнала на массу","ground"],
 "06f0e4":["06F0E4","A12b · HVAC","B33","Обрыв или КЗ на плюс","ambplus"],
 "12f0e2":["12F0E2","A12b · HVAC","M901","Обрыв или КЗ на массу","ambground"],
 "12f0e3":["12F0E3","A12b · HVAC","M901","КЗ на плюс","plus"]
} as const;
type Key=keyof typeof shapes;
export type ActrosBodyDtcSketch=`actros-body-dtc-${Key}`;
const prefix='actros-body-dtc-';
export function isActrosBodyDtcSketch(x:unknown):x is ActrosBodyDtcSketch{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.prototype.hasOwnProperty.call(shapes,x.slice(prefix.length));
}
export function ActrosBodyDtcSketch({kind}:{kind:ActrosBodyDtcSketch}){
 const [code,ecu,target,event,mode]=shapes[kind.slice(prefix.length) as Key];
 const ambiguous=mode==='ambplus'||mode==='ambground';
 const open=mode==='open'||ambiguous;
 const ground=mode==='ground'||mode==='ambground';
 return <svg viewBox="0 0 640 258" role="img" aria-label={code+' · '+ecu+' · '+target+' · '+event} data-actros-body-dtc-sketch={kind}>
  <rect x="1" y="1" width="638" height="256" rx="18" fill="#102337" stroke="#7999b3"/>
  <g fontFamily="system-ui,sans-serif" fill="#edf6fe" textAnchor="middle">
   <text x="320" y="37" fontSize="23" fontWeight="700">{code} · {event}</text>
   <rect x="28" y="76" width="163" height="95" rx="13" fill="#284c66" stroke="#9bb6c9" strokeWidth="2"/>
   <rect x="449" y="76" width="163" height="95" rx="13" fill="#284c66" stroke="#9bb6c9" strokeWidth="2"/>
   <text x="109" y="116" fontSize="23">{ecu}</text><text x="109" y="145" fontSize="17">записал код</text>
   <text x="530" y="116" fontSize="23">{target}</text><text x="530" y="145" fontSize="17">проверяемая цепь</text>
   <path d={open?'M191 125 H295 M345 125 H449':'M191 125 H449'} fill="none" stroke="#a4bdcf" strokeWidth="4"/>
   {open&&<><circle cx="296" cy="125" r="6" fill="#ffd47b"/><circle cx="345" cy="125" r="6" fill="#ffd47b"/></>}
   {(!open||ambiguous)&&<><path d={open?'M319 139 V168':'M319 125 V168'} stroke="#ffd47b" strokeWidth="3" strokeDasharray={ambiguous?'4 5':undefined}/>
    {ground?<path d="M302 171H336 M308 178H330 M314 185H324" stroke="#ffd47b" strokeWidth="3"/>:
     <text x="319" y="193" fontSize="24" fill="#ffd47b">+</text>}</>}
   {ambiguous&&<text x="399" y="179" fontSize="15" fill="#ffd47b">или</text>}
   <text x="320" y="229" fontSize="18">Условный признак, не местоположение повреждения</text>
  </g>
 </svg>;
}
