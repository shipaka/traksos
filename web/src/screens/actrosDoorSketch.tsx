const entries={"a16":["door","A16"],"a17":["door","A17"],"a28":["door","A28"],"a29":["door","A29"],"m3":["door","M3"],"m4":["door","M4"],"mirror":["mirror","M9 / M10"],"heater":["mirror","R904 / R905"],"exit":["lights","E27 / E28"],"lin9":["signals","LIN 9"],"can2":["signals","CAN 2"],"f8f":["feedback","F8F"]} as const;
type Code=keyof typeof entries;
const prefix='actros-cab-door-';
export type ActrosDoorSketchKey=`${typeof prefix}${Code}`;
export function isActrosDoorSketch(x:unknown):x is ActrosDoorSketchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.hasOwn(entries,x.slice(prefix.length));
}
export function isActrosDoorFunctional(x:unknown){
 return isActrosDoorSketch(x)&&entries[x.slice(prefix.length) as Code][0]!=='door';
}
export function ActrosDoorSketch({kind}:{kind:ActrosDoorSketchKey}){
 const key=kind.slice(prefix.length) as Code,[art,label]=entries[key],driver=['a16','a28','m3'].includes(key);
 const ink='#b8d5ea',accent='#ffd278',pale='#edf7ff',sub='#28435b',glass='#1a364e';
 const marker=(x:number,y:number,short:string,pick:boolean,w=100)=><g>
  <rect x={x-w/2} y={y-17} width={w} height="32" rx="6" fill={pick?'#68502d':sub} stroke={pick?accent:ink} strokeWidth={pick?3:1.6}/>
  <text x={x} y={y+5} fontSize={short.length>11?13:17} fontWeight={pick?700:500}>{short}</text>
 </g>;
 const door=(x:number,y:number,s:number)=> <g transform={`translate(${x} ${y}) scale(${s})`} stroke={ink} fill={sub} strokeWidth={3/s}>
  <path d="M37 20h180q18 5 19 29v135q-2 17-28 17H20V70z"/>
  <path d="M43 32h171q7 1 7 11v56H27z" fill={glass}/>
  <path d="M27 109h194 M51 132h95m-71 42h114" stroke="#7996ad" fill="none"/>
  <path d="M179 117h25" strokeWidth={5/s}/>
 </g>;
 const edge=(x:number,y:number,a:number,b:number,hot=false)=><path d={`M${x} ${y}L${a} ${b}`} stroke={hot?accent:ink} strokeWidth={hot?4:2.5} fill="none" strokeDasharray={hot?undefined:'6 5'}/>;
 return <svg viewBox="0 0 640 330" role="img" aria-label={'Actros BM963 · '+label} data-actros-cab-door={kind}>
  <rect x="1" y="1" width="638" height="328" rx="16" fill="#102337" stroke="#7193ac"/>
  <g fontFamily="system-ui,sans-serif" fill={pale} textAnchor="middle">
   <text x="320" y="37" fontSize="27" fontWeight="700">{label}</text>
   <text x="320" y="65" fontSize="15" fill={ink}>{art==='door'?(driver?'Дверь водителя · условный вид изнутри':'Дверь пассажира · условный вид изнутри'):'Функциональная карта · не изображение крепежа'}</text>
   {art==='door'&&<>
    {door(141,77,1)}
    <path d="M158 117h-49m0 0 11-8m-11 8 11 8" stroke={accent} fill="none" strokeWidth="3"/>
    <text x="121" y="142" fontSize="13">Перед</text>
    {key==='a28'||key==='a29'?<><circle cx="288" cy="188" r="13" fill="#534427" stroke={accent} strokeWidth="3"/>{edge(302,187,426,149,true)}{marker(478,149,label,true)}</>:
      key==='m3'||key==='m4'?<><circle cx="211" cy="209" r="13" fill="#534427" stroke={accent} strokeWidth="3"/>{edge(224,211,425,236,true)}{marker(478,236,label,true)}</>:
        <><rect x="181" y="190" width="148" height="76" rx="11" fill="none" stroke={accent} strokeWidth="3" strokeDasharray="7 6"/>{edge(330,226,425,223,true)}{marker(478,224,label,true)}</>}
   </>}
   {(art==='mirror'||art==='lights')&&<>
    {door(40,88,.87)}{door(388,88,.87)}
    {art==='mirror'?<>
      <rect x="45" y="133" width="26" height="44" rx="6" stroke={accent} fill={glass} strokeWidth="3"/>
      <rect x="390" y="133" width="26" height="44" rx="6" stroke={accent} fill={glass} strokeWidth="3"/>
      {marker(145,274,key==='mirror'?'M9':'R904',true,105)}
      {marker(491,274,key==='mirror'?'M10':'R905',true,105)}
    </>:<>
      {marker(146,274,'E27',true,100)}{marker(490,274,'E28',true,100)}
    </>}
    <text x="145" y="299" fontSize="15" fill={ink}>Дверь водителя</text><text x="490" y="299" fontSize="15" fill={ink}>Дверь пассажира</text>
   </>}
   {(art==='signals'||art==='feedback')&&<>
    {marker(111,171,key==='lin9'?'A28':key==='can2'?'A16 · DCMD':'M3 или M4',false,120)}
    {marker(511,171,key==='lin9'?'A16 · DCMD':key==='can2'?'A17 · DCMP':'A16 или A17',false,138)}
    {edge(173,171,439,171,true)}
    <text x="305" y="147" fontSize="20" fill={accent}>{key==='lin9'?'LIN 9':key==='can2'?'CAN 2 салона':'Положение стекла'}</text>
    <text x="320" y="250" fontSize="18">{key==='f8f'?'Обратная связь только для F8F':'Обмен данными, не силовая цепь'}</text>
   </>}
   <text x="320" y="320" fontSize="14" fill={ink}>TrakSOS · ориентир, не монтажная схема</text>
  </g>
 </svg>;
}
