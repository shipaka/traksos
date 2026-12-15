const shapes={
 "a10b":["cab","passenger","A10b · WABCO"],
 "a10c":["cab","passenger","A10c · Knorr"],
 "b17":["cab","driver","B17 · WABCO"],
 "b17a":["cab","driver","B17a · Knorr"],
 "b1":["axle","front-left","B1 · износ колодок"],
 "b2":["axle","front-right","B2 · износ колодок"],
 "b7":["axle","rear-left","B7 · износ колодок"],
 "b8":["axle","rear-right","B8 · износ колодок"],
 "y1":["axle","valve-left","Y1 · ABS"],
 "y2":["axle","valve-right","Y2 · ABS"],
 "y6":["frame","rail-left","Y6 · WABCO"],
 "y6a":["frame","cross-left","Y6a · Knorr"],
 "b30":["frame","cross-right","B30 · выключатель"]
} as const;
type Key=keyof typeof shapes;
export type ActrosEbsComponentSketch=`actros-ebs-component-${Key}`;
const prefix='actros-ebs-component-';
export function isActrosEbsComponentSketch(x:unknown):x is ActrosEbsComponentSketch{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.prototype.hasOwnProperty.call(shapes,x.slice(prefix.length));
}
const point={passenger:[406,123],driver:[234,108],
 'front-left':[116,112],'front-right':[524,112],'rear-left':[116,246],'rear-right':[524,246],
 'valve-left':[168,91],'valve-right':[472,91],'rail-left':[226,239],
 'cross-left':[264,167],'cross-right':[376,167]} as const;
export function ActrosEbsComponentSketch({kind}:{kind:ActrosEbsComponentSketch}){
 const [group,position,label]=shapes[kind.slice(prefix.length) as Key];
 const [x,y]=point[position];
 return <svg viewBox="0 0 640 328" role="img" aria-label={'Ориентир '+label} data-ebs-component-sketch={kind}>
  <rect x="1" y="1" width="638" height="326" rx="18" fill="#102337" stroke="#688ca7"/>
  <g fill="#eaf4fd" fontFamily="system-ui,sans-serif" textAnchor="middle">
   <text x="320" y="31" fontSize="23" fontWeight="700">{label}</text>
   <text x="320" y="58" fontSize="17">↑ Перед. Вид сверху</text>
   <text x="83" y="52" fontSize="16">Слева</text><text x="557" y="52" fontSize="16">Справа</text>
   {group==='cab'?<>
    <path d="M167 111q12-43 64-43h178q51 0 64 43v129q0 26-28 26H195q-28 0-28-26z" fill="#173648" stroke="#8eb0c8" strokeWidth="3"/>
    <path d="M184 126h272" stroke="#8eb0c8" strokeWidth="4"/>
    <rect x="204" y="177" width="65" height="53" rx="18" fill="#33576d"/>
    <rect x="371" y="177" width="65" height="53" rx="18" fill="#33576d"/>
    <circle cx="235" cy="155" r="15" fill="none" stroke="#9bb6c9" strokeWidth="3"/>
    <text x="235" y="251" fontSize="16">Водитель</text><text x="405" y="251" fontSize="16">Пассажир</text>
   </>:<>
    <path d="M206 78v201 M434 78v201" stroke="#6b96ad" strokeWidth="11"/>
    <path d="M118 112h404 M118 246h404" stroke="#9bb6c9" strokeWidth="7"/>
    <g fill="#2c5369" stroke="#97b1c6" strokeWidth="2">
     <rect x="69" y="85" width="39" height="56" rx="10"/><rect x="532" y="85" width="39" height="56" rx="10"/>
     <rect x="69" y="218" width="39" height="56" rx="10"/><rect x="532" y="218" width="39" height="56" rx="10"/>
    </g>
    {group==='frame'?<>
     <path d="M206 167h228" stroke="#9bb6c9" strokeWidth="11"/>
     <path d="M285 165a36 30 0 1 1 70 0l-24 18h-22z" fill="#31556a" stroke="#c3d6e4" strokeWidth="2"/>
     <text x="320" y="134" fontSize="16">Седло</text><text x="320" y="207" fontSize="16">Трубчатая поперечина</text>
    </>:<>
     <text x="320" y="101" fontSize="16">Передняя ось</text><text x="320" y="234" fontSize="16">Первая задняя ось</text>
    </>}
   </>}
   <circle cx={x} cy={y} r="18" stroke="#ffd277" strokeWidth="3" fill="#75511c" fillOpacity=".85"/>
   <circle cx={x} cy={y} r="5" fill="#ffe2a0"/>
   <text x="320" y="307" fontSize="17" fill="#ffd277">Подсвечена зона, не точное крепление · TrakSOS</text>
  </g>
 </svg>;
}
