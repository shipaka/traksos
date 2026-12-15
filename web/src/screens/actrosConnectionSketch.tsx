const shapes={
 "bumper":["ebox","bump","Группа бампера",["X12.18"]],
 "front":["ebox","front","Передняя часть",["X13.18","X21.18"]],
 "engine":["ebox","engine","Переходы к двигателю",["X23.18","X31.18","X32.18","X42.18","X51.18","X62.18"]],
 "longitudinal":["ebox","longitudinal","Переходы к лонжеронам",["X33.18","X41.18","X43.18","X52.18","X53.18","X54.18","X61.18"]],
 "crossmember":["ebox","crossmember","Переход к поперечине",["X34.18"]],
 "body":["ebox","body","Кузовная группа",["X72.18","X73.18"]],
 "x100-16":["dash","diagnostic","Под панелью приборов",["X100.16"]],
 "x102-15":["trailer","trailer15","Соединения с прицепом",["X102.15"]],
 "x103-7":["trailer","trailer7","Соединения с прицепом",["X103.7"]],
 "x135-3":["dash","dash24","Приборная панель",["X135.3"]],
 "x137-3":["foot","foot12","Верхняя из показанной пары",["X137.3"]],
 "x150-3":["storage","storage","Левый вещевой отсек",["X150.3"]],
 "x168-3":["foot","foot24","Нижняя из показанной пары",["X168.3"]],
 "x171-2":["foot","footconnector","Соединение под облицовкой",["X171.2"]]
} as const;
type Key=keyof typeof shapes;
export type ActrosConnectionSketch=`actros-connect-${Key}`;
const prefix='actros-connect-';
export function isActrosConnectionSketch(value:unknown):value is ActrosConnectionSketch{
 return typeof value==='string'&&value.startsWith(prefix)&&Object.prototype.hasOwnProperty.call(shapes,value.slice(prefix.length));
}
export function isActrosConnectionFunctional(value:unknown){
 return isActrosConnectionSketch(value)&&shapes[value.slice(prefix.length) as Key][0]==='ebox';
}
export function ActrosConnectionSketch({kind}:{kind:ActrosConnectionSketch}){
 const [shape,which,heading,ids]=shapes[kind.slice(prefix.length) as Key];
 const point=shape==='ebox'?[171,151]:shape==='trailer'?[which==='trailer15'?270:380,167]:
 shape==='storage'?[134,168]:which==='diagnostic'?[203,183]:which==='dash24'?[274,122]:
 which==='foot12'?[300,141]:which==='foot24'?[300,182]:[391,210];
 const [x,y]=point;
 return <svg viewBox="0 0 640 290" role="img" aria-label={heading+': '+ids.join(', ')} data-actros-connection-sketch={kind}>
   <rect x="1" y="1" width="638" height="288" rx="18" fill="#102337" stroke="#7999b3"/>
   <g fontFamily="system-ui,sans-serif" fill="#edf6fe" textAnchor="middle">
    <text x="320" y="32" fontSize="24">{heading}</text>
    {shape==='ebox'?<>
     <path d="M66 189v-60l33-52q10-14 40-14h102l52 48v78z" fill="#203d55" stroke="#8daec6" strokeWidth="3"/>
     <path d="M105 105l24-26h104l29 29z" fill="#4a7087"/>
     <rect x="128" y="127" width="86" height="46" rx="8" fill="#122d42" stroke="#97b7ca"/>
     <circle cx="117" cy="199" r="20" fill="#23374a" stroke="#a2c2d7"/><circle cx="247" cy="199" r="20" fill="#23374a" stroke="#a2c2d7"/>
     <text x="173" y="242" fontSize="17">Электроотсек кабины</text>
     <path d="M208 150h105" stroke="#94b7cd" strokeWidth="2" strokeDasharray="9 5"/>
     <rect x="320" y="71" width="283" height="157" rx="12" fill="#19384e" stroke="#6b8da6"/>
     {ids.map((label,i)=><text key={label} x={i%2===0?398:525} y={108+Math.floor(i/2)*34} fontSize="21">{label}</text>)}
    </>:shape==='trailer'?<>
     <path d="M137 211v-95l39-52h216l58 46v74h101v27z" fill="#203f55" stroke="#9bb6c9" strokeWidth="3"/>
     <path d="M151 146h310" stroke="#8ca9bf" strokeWidth="3"/>
     <rect x="224" y="151" width="206" height="32" rx="10" fill="#31556c"/>
     <circle cx="270" cy="167" r="12" fill="#527189"/><circle cx="380" cy="167" r="12" fill="#527189"/>
     <text x="322" y="240" fontSize="18">Группа соединений за кабиной</text>
    </>:<>
     <path d="M94 221v-84q0-60 46-60h332q48 0 48 60v84z" fill="#24445a" stroke="#93b3c9" strokeWidth="3"/>
     <path d="M112 130h391 M114 220h383" stroke="#91b3c7" strokeWidth="3"/>
     {shape==='storage'?<><rect x="107" y="140" width="151" height="58" rx="12" fill="#153148"/><path d="M199 143v52" stroke="#567991" strokeWidth="3"/></>:
     <><circle cx="177" cy="128" r="32" fill="#122e43" stroke="#a2bfd1" strokeWidth="4"/>
      <rect x="283" y="130" width="34" height="65" rx="10" fill="#173347"/>
      <circle cx="300" cy="141" r="8" fill="#4d7085"/><circle cx="300" cy="182" r="8" fill="#4d7085"/></>}
     <text x="320" y="247" fontSize="18">{ids[0]}</text>
    </>}
    <circle cx={x} cy={y} r={shape==='foot'?11:16} fill="#86591d" stroke="#ffcf73" strokeWidth="3"/>
    <circle cx={x} cy={y} r="4" fill="#ffdead"/>
    <text x="320" y="273" fontSize="16" fill="#ffcf73">TrakSOS · условная зона, не распиновка</text>
   </g>
 </svg>;
}
