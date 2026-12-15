const entries={"b27":["front","B27"],"s22":["seat","S22"],"y20":["tank","Y20"],"y21":["fifth","Y21"],"y21a":["drive","Y21a"],"limit05":["limits","0,5 бар"],"limit8":["limits","8,0 бар"],"y12":["damper","Y12"],"y13":["damper","Y13"],"y14":["damper","Y14"],"y15":["damper","Y15"],"y16":["damper","Y16"],"y17":["damper","Y17"],"y18":["damper","Y18"],"y19":["damper","Y19"]} as const;
type Key=keyof typeof entries;
export type ActrosClcsPartSketchKey=`actros-clcs-part-${Key}`;
const prefix='actros-clcs-part-';
export function isActrosClcsPartSketch(x:unknown):x is ActrosClcsPartSketchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.prototype.hasOwnProperty.call(entries,x.slice(prefix.length));
}
export function ActrosClcsPartSketch({kind}:{kind:ActrosClcsPartSketchKey}){
 const key=kind.slice(prefix.length) as Key;
 const [art,marker]=entries[key];
 const color='#fbd083',line='#a2bed4';
 const num=art==='damper'?Number(marker.slice(1)):0;
 const variant=art==='limits'?'У подъёмной задней оси':art==='damper'?(num<16?'Передняя группа':'Задняя группа'):'Ранний Actros BM963';
 const text=art==='front'?'Датчик положения передней оси':art==='seat'?'Пульт у водительского сиденья':art==='limits'?'Ограничитель 30.03':art==='damper'?'Клапан амортизатора · S1F':art==='tank'?'Передний клапанный блок':art==='fifth'?'Клапанный блок под седлом':'Клапанный блок перед ведущей осью';
 const point=art==='front'?[320,198]:art==='tank'?[404,157]:art==='fifth'?[320,136]:art==='drive'?[320,153]:art==='limits'?[213,153]:[320,150];
 let [x,y]=point;
 if(art==='damper'){x=num%2?463:176;y=212;}
 if(art==='seat'){x=187;y=177;}
 const axes=art==='front'?['Передняя ось','Поперечина позади оси']:art==='tank'?['Передняя ось','Бак · справа']:art==='fifth'?['Седло над кронштейном','Ведущая ось']:art==='drive'?['Поперечина перед осью','Ведущая ось']:['Поперечина задней группы','Подъёмная ось'];
 return <svg viewBox="0 0 640 345" role="img" aria-label={marker+' · '+text} data-actros-clcs-part-sketch={kind}>
  <rect x="1" y="1" width="638" height="343" rx="15" fill="#102337" stroke="#7193ac"/>
  <g fontFamily="system-ui,sans-serif" fill="#edf6fe" textAnchor="middle">
   <text x="320" y="33" fontSize="23" fontWeight="700">{text}</text>
   <text x="320" y="58" fontSize="16" fill={line}>{variant}</text>
   {art==='seat'?<>
    <path d="M248 114h129v99H248zM238 93h146v32H238z" fill="#2f546d" stroke={line} strokeWidth="3" strokeLinejoin="round"/>
    <path d="M211 115v118h204V115m-140 24v54m72-54v54" fill="none" stroke="#718fa5" strokeWidth="3"/>
    <rect x="170" y="162" width="37" height="45" rx="7" fill="#654720" stroke={color} strokeWidth="3"/>
    <text x="320" y="254" fontSize="17">Держатель с наружной стороны</text>
   </>:art==='damper'?<>
    <path d="M100 149h438" stroke={line} strokeWidth="13" strokeLinecap="round"/>
    <path d="M146 98h60v119h-60zm288 0h60v119h-60z" fill="#284960" stroke={line} strokeWidth="3"/>
    <path d="M176 111v87m288-87v87" stroke="#7ea5c0" strokeWidth="9" strokeLinecap="round"/>
    <rect x="127" y="187" width="97" height="37" rx="10" fill="#193246" stroke={line} strokeWidth="2"/>
    <rect x="415" y="187" width="96" height="37" rx="10" fill="#193246" stroke={line} strokeWidth="2"/>
    <text x="176" y="249" fontSize="17">Лево по ходу</text><text x="464" y="249" fontSize="17">Право по ходу</text>
    <text x="320" y="281" fontSize="17" fill={color}>{['1-я передняя','2-я передняя','1-я задняя','2-я задняя'][(num-12)>>1]} ось · низ амортизатора</text>
   </>:<>
    <path d="M210 89v152m220-152v152" stroke="#7798b2" strokeWidth="15" strokeLinecap="round"/>
    <path d={art==='front'?'M167 144h306 M210 198h220':art==='tank'?'M167 122h306 M210 194h220':'M167 216h306 M210 153h220'} stroke={line} strokeWidth="8" strokeLinecap="round"/>
    {art==='tank'&&<rect x="436" y="142" width="71" height="55" rx="10" fill="#2f546d" stroke={line} strokeWidth="2"/>}
    {art==='fifth'&&<path d="M263 124q8-30 57-30t57 30v32H263z" fill="#2f546d" stroke={line} strokeWidth="3"/>}
    {art==='limits'&&<path d="M183 162h66m-63 25h66" stroke="#ffd387" strokeWidth="3" strokeDasharray="5 6"/>}
    {art==='front'&&<path d="M320 190v-38" stroke={color} strokeWidth="3" strokeDasharray="5 5"/>}
    <path d="M99 143V96m-8 9 8-9 8 9" fill="none" stroke={line} strokeWidth="2"/>
    <text x="99" y="163" fontSize="16">Перед</text>
    <text x="320" y="270" fontSize="16">{axes[0]} · {axes[1]}</text>
   </>}
   <circle cx={x} cy={y} r={art==='limits'?17:13} fill="#67451f" stroke={color} strokeWidth="4"/>
   <circle cx={x} cy={y} r="4" fill="#fbe4b8"/>
   <text x="320" y="310" fontSize="21" fontWeight="700" fill={color}>{marker}</text>
   <text x="320" y="331" fontSize="13">TrakSOS · условный ориентир, не монтажная схема</text>
  </g>
 </svg>;
}
