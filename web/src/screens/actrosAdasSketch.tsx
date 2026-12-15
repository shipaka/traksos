const entries={"a15":["front","Радар A15"],"a53":["cabin","Блок A53"],"a72":["glass","Камера A72"],"b44":["pedal","Датчик B44"],"b50":["audio","Динамик B50"],"b51-b52":["audio","B51 / B52"],"radar-can":["radar-link","CAN 12"],"video":["video-link","Видеолиния"],"lane":["audio","Полоса"],"distance":["process","Дистанция"],"aba2":["process","ABA2"],"overview":["network","Сеть ADAS"]} as const;
type Code=keyof typeof entries;
const prefix='actros-adas-reference-';
export type ActrosAdasSketchKey=`${typeof prefix}${Code}`;
export function isActrosAdasSketch(x:unknown):x is ActrosAdasSketchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.hasOwn(entries,x.slice(prefix.length));
}
export function isActrosAdasFunctional(x:unknown){
 return isActrosAdasSketch(x)&&!['front','cabin','glass','pedal'].includes(entries[x.slice(prefix.length) as Code][0]);
}
export function ActrosAdasSketch({kind}:{kind:ActrosAdasSketchKey}){
 const key=kind.slice(prefix.length) as Code,[art,label]=entries[key];
 const ink='#b8d5ea',accent='#ffd278',pale='#edf7ff',sub='#28435b',glass='#1a364e';
 const marker=(x:number,y:number,short:string,pick:boolean,w=100)=><g>
  <rect x={x-w/2} y={y-17} width={w} height="32" rx="6" fill={pick?'#68502d':sub} stroke={pick?accent:ink} strokeWidth={pick?3:1.6}/>
  <text x={x} y={y+5} fontSize={short.length>11?13:17} fontWeight={pick?700:500}>{short}</text>
 </g>;
 const truck=<g stroke={ink} fill={sub} strokeWidth="3">
   <path d="M170 264v-31l13-87q4-25 34-28h206q30 3 34 28l13 87v31z"/>
   <path d="M196 151q1-19 21-19h206q20 0 21 19l11 65H185z" fill={glass}/>
   <path d="M193 229h254m-244 9h234m-240 10h246"/>
   <rect x="177" y="238" width="31" height="14" rx="3"/><rect x="432" y="238" width="31" height="14" rx="3"/>
   <path d="M167 164h-17v34h25m298-34h17v34h-25" fill="none"/>
 </g>;
 const edge=(x:number,y:number,a:number,b:number,hot=false)=><path d={`M${x} ${y}L${a} ${b}`} stroke={hot?accent:ink} strokeWidth={hot?4:2.5} fill="none" strokeDasharray={hot?undefined:'6 5'}/>;
 return <svg viewBox="0 0 640 330" role="img" aria-label={'Actros BM963 · '+label} data-actros-adas={kind}>
  <rect x="1" y="1" width="638" height="328" rx="16" fill="#102337" stroke="#7193ac"/>
  <g fontFamily="system-ui,sans-serif" fill={pale} textAnchor="middle">
   <text x="320" y="37" fontSize="27" fontWeight="700">{label}</text>
   <text x="320" y="65" fontSize="15" fill={ink}>{art==='front'||art==='glass'?'Перед кабины · ориентир':art==='cabin'||art==='pedal'?'Салон · пример компоновки':'Роли узлов и сигналы · не топология жгута'}</text>
   {(art==='front'||art==='glass')&&<>
    {truck}
    {art==='front'?<>
      <rect x="298" y="247" width="44" height="12" rx="3" stroke={accent} fill="#493b30" strokeWidth="3"/>
      {edge(342,251,487,252,true)}{marker(531,252,'A15',true,68)}
      <text x="320" y="289" fontSize="15">Бампер, под центральной крышкой</text>
    </>:<>
      <circle cx="320" cy="158" r="13" stroke={accent} fill="#493b30" strokeWidth="3"/>
      {edge(330,151,480,134,true)}{marker(518,134,'A72',true,72)}
      <text x="320" y="286" fontSize="15">Изнутри, в средней зоне лобового стекла</text>
    </>}
   </>}
   {(art==='cabin'||art==='pedal')&&<>
    <path d="M111 238v-93q0-30 30-30h358q30 0 30 30v93zm200-119v117" fill={sub} stroke={ink} strokeWidth="3"/>
    <path d="M130 139h380m-356 18h102m131 0h98" stroke="#64829a" strokeWidth="3"/>
    <ellipse cx="198" cy="173" rx="49" ry="17" stroke={ink} fill={glass} strokeWidth="3"/>
    <path d="M198 178l-14 40m30-13 9 23m18-23 9 23" stroke={ink} fill="none" strokeWidth="5"/>
    <text x="199" y="262" fontSize="16">Зона водителя</text><text x="432" y="262" fontSize="16">Зона пассажира</text>
    {art==='cabin'?<>{marker(439,194,'A53',true)}<text x="439" y="222" fontSize="15" fill={ink}>Электронный отсек</text></>:
      <>{edge(258,222,336,222,true)}{marker(377,222,'B44',true,80)}</>}
   </>}
   {art==='audio'&&<>
    {marker(105,155,key==='b50'?'A15':'A72',false,80)}
    {marker(283,155,'A53 · VRDU',false,118)}
    {marker(502,112,'A1 · дисплей',false,141)}
    {marker(502,205,key==='b50'?'B50':'B51 / B52',true,141)}
    {edge(145,155,224,155,true)}{edge(343,151,431,114)}{edge(343,162,431,202,true)}
    <path d="m435 240 13 0 13-9v28l-13-9h-13zm35-4q14 9 0 18m10-26q22 15 0 29" fill="none" stroke={accent} strokeWidth="2.5"/>
    <text x="300" y="278" fontSize="16">Схема предупреждения, не место динамика</text>
   </>}
   {['radar-link','video-link','network','process'].includes(art)&&<>
    {marker(112,126,'A15 · RDF',art==='radar-link',113)}
    {art!=='process'&&marker(112,218,'A72 · SPA',art==='video-link',113)}
    {marker(339,170,'A53 · VRDU',art==='network',125)}
    {edge(169,127,276,161,art!=='video-link')}{art!=='process'&&edge(169,217,276,181,art==='video-link'||art==='network')}
    <text x="205" y="114" fontSize="15" fill={ink}>CAN 12</text>
    {art!=='process'&&<text x="213" y="246" fontSize="15" fill={ink}>Видеолиния</text>}
    {marker(525,170,key==='aba2'?'Тормозная система':key==='distance'?'Дистанция':'Другие ЭБУ',art==='process',162)}
    {edge(402,170,445,170,art==='process')}
    <text x="360" y="279" fontSize="17" fill={accent}>{key==='distance'?'Не заменяет ABA2':key==='aba2'?'Не заменяет водителя':'Разные каналы, не взаимозаменяемы'}</text>
   </>}
   <text x="320" y="314" fontSize="14" fill={ink}>TrakSOS · ориентир, не монтаж и не настройка</text>
  </g>
 </svg>;
}
