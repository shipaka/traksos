const codes=['b600','b602','b604','b606','b607','b608','b610','b611','b617','b621','b622','b638'] as const;
type Code=typeof codes[number];
export type Om471Sketch=`om471-${Code}`;
export function isOm471Sketch(x:unknown):x is Om471Sketch{
 return typeof x==='string'&&x.startsWith('om471-')&&(codes as readonly string[]).includes(x.slice(6));
}
const labels:Record<Code,string>={
 b600:'Картер ГРМ: зона с левой стороны',
 b602:'Рядом с модулем топливного фильтра',
 b604:'Картер под насосом охлаждения',
 b606:'Передняя часть правого коллектора ОЖ',
 b607:'На модуле масло/ОЖ под насосом',
 b608:'Труба наддува слева двигателя',
 b610:'Центр турбокомпрессора · M5Z',
 b611:'Впуск после воздушного фильтра · M5Z',
 b617:'Корпус наддувочного воздуха',
 b621:'Передняя часть трубы EGR',
 b622:'Передний конец топливной рампы',
 b638:'На модуле топливного фильтра',
};
const base='#24445b',line='#99b8cf',mark='#ffc861',ink='#eef6ff';
function Tag({x,y,code}:{x:number;y:number;code:Code}){
 return <><circle cx={x} cy={y} r="11" fill="#79571a" stroke={mark} strokeWidth="2"/>
   <circle cx={x} cy={y} r="2" fill={mark}/><text x={x+16} y={y-10} fill={mark} fontSize="16" fontWeight="bold">{code.toUpperCase()}</text></>;
}
export function ActrosOm471SensorSketch({kind}:{kind:Om471Sketch}){
 const c=kind.slice(6) as Code;
 return <svg viewBox="0 0 360 170" role="img" aria-label={labels[c]}
  data-om471-placement={kind} style={{display:'block',width:'100%',maxWidth:510,height:'auto'}}>
  <rect x="1" y="1" width="358" height="168" rx="13" fill="#11253a" stroke="#4b6783"/>
  <text x="18" y="25" fill={ink} fontSize="15" fontWeight="bold">OM471.9 · {c.toUpperCase()}{c==='b610'||c==='b611'?' · M5Z Euro VI':''}</text>
  <g stroke={line} strokeWidth="3" fill={base}>
   {c==='b600'&&<><path d="M92 55h124l34 26v43l-32 19H92l-32-25V78z"/><circle cx="142" cy="102" r="32" fill="#182f44"/><path d="M110 101h64m-32-32v64" strokeWidth="2"/></>}
   {(c==='b602'||c==='b638')&&<><path d="M75 106h133v30H75z"/><path d="M90 69q26-16 51 0v41q-26 14-51 0zm58 0q25-16 49 0v41q-24 14-49 0z"/></>}
   {(c==='b604'||c==='b607')&&<><path d="M74 107h159v31H74z"/><circle cx="142" cy="76" r="28"/><circle cx="142" cy="76" r="13" fill="#183044"/><path d="M176 97h45v38h-45z"/></>}
   {c==='b606'&&<><path d="M70 87q36-29 85-22h77v24h-70q-38-4-70 23z"/><path d="M151 89v32m35-32v32m35-32v32" fill="none"/></>}
   {c==='b608'&&<><path d="M80 120v-47q0-12 19-12h114v25H106v34z"/><ellipse cx="213" cy="74" rx="10" ry="13" fill="#173448"/></>}
   {c==='b610'&&<><path d="M88 64q42-27 79 3h54v36h-51q-31 31-69 7-26-16-13-46z"/><circle cx="132" cy="88" r="22" fill="#173448"/><path d="M139 67v44m-27-23h41" fill="none"/></>}
   {c==='b611'&&<><path d="M63 75h62v50H63z"/><path d="M125 97h74q15 0 24-11" fill="none" strokeWidth="14"/><circle cx="243" cy="85" r="25"/></>}
   {c==='b617'&&<><path d="M75 64h156l17 22-15 25H75z"/><path d="M94 111v22m33-22v22m33-22v22m33-22v22m34-22v22" fill="none" strokeWidth="6"/></>}
   {c==='b621'&&<><path d="M62 105h138q25 0 26-28" fill="none" strokeWidth="22"/><path d="M147 104v-28h29v28" fill="none"/></>}
   {c==='b622'&&<><path d="M73 87h148m-117 0v32m34-32v32m34-32v32m34-32v32" fill="none" strokeWidth="10" strokeLinecap="round"/></>}
  </g>
  {c==='b600'?<Tag x={192} y={101} code={c}/>:c==='b602'?<Tag x={210} y={118} code={c}/>:c==='b638'?<Tag x={155} y={106} code={c}/>:c==='b604'?<Tag x={122} y={120} code={c}/>:c==='b607'?<Tag x={199} y={116} code={c}/>:c==='b606'?<Tag x={89} y={98} code={c}/>:c==='b608'?<Tag x={160} y={73} code={c}/>:c==='b610'?<Tag x={142} y={88} code={c}/>:c==='b611'?<Tag x={171} y={97} code={c}/>:c==='b617'?<Tag x={177} y={86} code={c}/>:c==='b621'?<Tag x={161} y={74} code={c}/>:<Tag x={78} y={86} code={c}/>}
  <text x="18" y="155" fill={ink} fontSize="13">{labels[c]}</text>
 </svg>;
}
