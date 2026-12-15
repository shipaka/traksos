const captions={body:'B3H · у выходного фланца',manifolds:'Коллекторы подачи и возврата',relief:'Клапан 4 · управление насосом','valve-block':'Клапанный блок 5',actuator:'Привод 6 и шток',pump:'Насос возврата 11',seal:'Уплотнение 14 и линии подпора',tray:'Лоток 21 · на корпусе',shaft:'Вал 15 · привод от КПП',chamber:'Рабочая камера · ротор и статор'} as const;
type Key=keyof typeof captions;
const prefix='actros-963-b3h-node-';
export type ActrosRetarderNodeSketchKey=`${typeof prefix}${Key}`;
export function isActrosRetarderNodeSketch(x:unknown):x is ActrosRetarderNodeSketchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.prototype.hasOwnProperty.call(captions,x.slice(prefix.length));
}
export function isActrosRetarderNodeFunctional(x:unknown):boolean{
 return isActrosRetarderNodeSketch(x)&&x!==prefix+'body'&&x!==prefix+'tray';
}
const ink='#263b55',warm='#923f0e';
const blue={fill:'#deebf8',stroke:ink,strokeWidth:4,strokeLinejoin:'round' as const};
const gold={fill:'#ffe2ae',stroke:warm,strokeWidth:4,strokeLinejoin:'round' as const};
const font={fontFamily:'system-ui,sans-serif',fontWeight:650};
const common={fill:ink,fontSize:19,...font};
function Flow({d}:{d:string}){return <path d={d} fill="none" stroke={warm} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/>;}
function Housing(){return <path {...blue} d="M183 138h225l52 37v70l-52 36H183l-47-35v-71z"/>;}
function Ring({cx=318,cy=210,r=45}:{cx?:number;cy?:number;r?:number}){
 return <g><circle cx={cx} cy={cy} r={r} {...blue}/><circle cx={cx} cy={cy} r={r*.62} fill="#f9fbfe" stroke={ink} strokeWidth="3"/><circle cx={cx} cy={cy} r={r*.18} fill={ink}/></g>;
}
function Piston({x,y}:{x:number;y:number}){
 return <g transform={`translate(${x} ${y})`}><rect x="0" y="0" width="147" height="66" rx="8" {...blue}/><path d="M75 5v56m0-28h110" stroke={ink} strokeWidth="7" fill="none"/><rect x="64" y="13" width="20" height="40" rx="4" {...gold}/></g>;
}
export function ActrosRetarderNodeSketch({kind}:{kind:ActrosRetarderNodeSketchKey}){
 const k=kind.slice(prefix.length) as Key;
 return <svg viewBox="0 0 640 338" aria-label={captions[k]} role="img" data-actros-b3h-node={kind} style={{width:'100%',height:'auto',display:'block'}}>
  <rect x="3" y="3" width="634" height="332" rx="18" fill="#f9fbfe" stroke="#b3c5d6" strokeWidth="2"/>
  <path d="M4 23 Q4 4 25 4 H615 Q636 4 636 23V55H4Z" fill="#18293e"/>
  <text x="23" y="37" fill="#fff" fontSize="21" {...font}>TRAKSOS · ACTROS 963</text>
  <text x="614" y="37" textAnchor="end" fill="#ffd394" fontSize="20" {...font}>B3H</text>
  <text x="23" y="87" fill={ink} fontSize="24" {...font}>{captions[k]}</text>
  {k==='body'&&<>
   <path {...blue} d="M143 124h92l48 35h117l39 22h54v60h-54l-39 22H283l-48 24h-92z"/>
   <path d="M181 131v148m53-143v138m63-108v89m41-89v89m41-89v89M493 204h64m0-11v37" stroke={ink} strokeWidth="4"/>
   <rect x="437" y="232" width="75" height="46" rx="8" {...gold}/>
   <path d="M513 253h53" stroke={warm} strokeWidth="3"/>
   <text x="570" y="260" fill={warm} fontSize="21" {...font}>B3H</text>
   <path d="M130 208H46m13-10-13 10 13 10" stroke={ink} strokeWidth="3" fill="none"/>
   <text x="40" y="182" {...common}>Перед</text><text x="508" y="177" {...common}>Фланец</text>
  </>}
  {k==='manifolds'&&<>
   <Housing/><Ring/>
   <Flow d="M47 186h135m-12-9 12 9-12 9M459 227h127m-12-9 12 9-12 9"/>
   <text x="42" y="167" {...common}>2 · подача</text><text x="475" y="266" {...common}>3 · возврат</text>
  </>}
  {k==='relief'&&<>
   <rect x="76" y="137" width="118" height="64" rx="10" {...blue}/><text x="103" y="177" {...common}>A11</text>
   <Flow d="M196 170h66m-11-8 11 8-11 8m115-8h88m-11-8 11 8-11 8"/>
   <rect x="266" y="138" width="95" height="64" rx="7" {...gold}/>
   <path d="M280 170h64m-29-24v48m-14-35 15 11-15 11" stroke={ink} strokeWidth="3" fill="none"/>
   <Ring cx={504} cy={170} r={39}/><text x="253" y="241" {...common}>Клапан 4</text><text x="456" y="241" {...common}>Насос 11</text>
  </>}
  {k==='valve-block'&&<>
   <rect x="114" y="121" width="411" height="153" rx="16" {...blue}/>
   <Piston x={134} y={153}/>
   <rect x="320" y="145" width="73" height="87" rx="8" {...gold}/>
   <rect x="413" y="145" width="80" height="87" rx="8" {...gold}/>
   <path d="M319 188h176m-140-26v56m96-56v56" stroke={ink} strokeWidth="4"/>
   <text x="144" y="245" {...common}>Привод 6</text><text x="340" y="251" {...common}>7</text><text x="437" y="251" {...common}>10</text>
  </>}
  {k==='actuator'&&<>
   <Flow d="M44 174h99m-12-8 12 8-12 8"/>
   <Piston x={145} y={150}/>
   <path d="M335 183h55m0-15v32" stroke={ink} strokeWidth="4" fill="none"/>
   <rect x="395" y="146" width="168" height="67" rx="10" {...blue}/>
   <text x="41" y="147" {...common}>Воздух</text><text x="169" y="249" {...common}>Привод 6</text><text x="428" y="187" {...common}>Клапаны 7/10</text>
  </>}
  {k==='pump'&&<>
   <path {...blue} d="M51 137h156v81H51zM443 137h146v81H443z"/>
   <Ring cx={324} cy={175} r={49}/>
   <Flow d="M210 175h63m-12-9 12 9-12 9m115-9h65m-13-9 13 9-13 9"/>
   <text x="65" y="172" {...common}>Рабочая</text><text x="65" y="196" {...common}>камера</text><text x="455" y="183" {...common}>Контур ОЖ</text>
   <text x="267" y="256" {...common}>Насос 11</text>
  </>}
  {k==='seal'&&<>
   <path {...blue} d="M48 154H217v99H48zM360 154h219v99H360z"/>
   <path d="M217 181h143m-143 42h143" stroke={ink} strokeWidth="6"/>
   <rect x="266" y="164" width="32" height="77" rx="8" {...gold}/>
   <Flow d="M201 132h80v28m-8-12 8 12 8-12m12 96v28h109m-12-9 12 9-12 9"/>
   <text x="114" y="129" {...common}>16 · подача</text><text x="422" y="276" {...common}>20 · возврат</text>
   <text x="72" y="209" {...common}>Сторона КПП</text><text x="401" y="209" {...common}>Камера</text>
  </>}
  {k==='tray'&&<>
   <Housing/><Ring r={28}/>
   <path {...gold} d="M234 251q84 18 153 0l-14 40h-123z"/>
   <path d="M384 270h99" stroke={warm} strokeWidth="3"/><text x="489" y="278" {...common}>Лоток 21</text>
  </>}
  {k==='shaft'&&<>
   <path {...blue} d="M51 120h186l37 33v92l-37 34H51z"/>
   <Ring cx={282} cy={197} r={39}/><Ring cx={372} cy={197} r={40}/>
   <Flow d="M416 197h123m-14-10 14 10-14 10"/>
   <text x="71" y="192" {...common}>Выход КПП</text>
   <text x="245" y="261" {...common}>Зубчатая пара</text><text x="479" y="245" {...common}>Вал 15</text>
  </>}
  {k==='chamber'&&<>
   <Ring cx={212} cy={198} r={69}/><Ring cx={420} cy={198} r={69}/>
   <Flow d="M267 160h101m-12-9 12 9-12 9M369 239H268m12-9-12 9 12 9"/>
   <text x="148" y="294" {...common}>Ротор 17</text><text x="374" y="294" {...common}>Статор 18</text>
  </>}
  <text x="25" y="322" fill="#526477" fontFamily="system-ui,sans-serif" fontSize="15">{isActrosRetarderNodeFunctional(kind)?'Функциональная связь · не трасса трубок':'Авторский ориентир · вид условный'}</text>
 </svg>;
}
