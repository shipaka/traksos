export type FrameSketch='actros-963-ebs-front-modulator'|'actros-963-ebs-rear-modulator'|'actros-9634-eapu-knorr';
export function isActrosFrameSketch(x:unknown):x is FrameSketch{
 return x==='actros-963-ebs-front-modulator'||x==='actros-963-ebs-rear-modulator'||x==='actros-9634-eapu-knorr';
}
const frame='#789ab9', accent='#ffd267', fill='#193449', light='#e9f2fb';
function Rails(){
 return <><path d="M37 67H323 M37 147H323" stroke={frame} strokeWidth="9" strokeLinecap="round"/>
   <text x="39" y="46" fill={light} fontSize="13">перед автомобиля ←</text>
   <text x="322" y="46" textAnchor="end" fill={light} fontSize="13">вид сверху</text></>;
}
function Mark({x=176,y=107}:{x?:number;y?:number}){
 return <><rect x={x-17} y={y-10} width="34" height="20" rx="5" fill="#79571a" stroke={accent} strokeWidth="2"/>
 <circle cx={x} cy={y} r="3" fill={accent}/></>;
}
function Plan({variant}:{variant:'front'|'wabco'|'knorr'|'eapu'}){
 const rear=variant==='wabco'||variant==='knorr', eapu=variant==='eapu', knorr=variant==='knorr';
 const name=variant==='front'?'A20 / A20a':eapu?'EAPU 6.17':knorr?'A21a Knorr':'A21 Wabco';
 return <svg viewBox="0 0 360 207" role="img" aria-label={name+': ориентир на раме'} style={{display:'block',width:'100%',maxWidth:480,height:'auto'}}>
  <rect x="1" y="1" width="358" height="205" rx="12" fill="#122235" stroke="#41607b"/>
  <Rails/>
  {!rear?<text x="179" y="181" textAnchor="middle" fill={light} fontSize="13">ориентир: район топливного бака</text>:null}
  {!eapu?<path d="M176 68V146" stroke={frame} strokeWidth="6" strokeLinecap="round"/>:null}
  {rear&&!knorr?<><path d="M177 55V158" fill="none" stroke="#7ea7b8" strokeWidth="1.5" strokeDasharray="4 4"/>
   <rect x="166" y="49" width="22" height="13" rx="3" fill={fill} stroke={frame}/>
   <rect x="166" y="152" width="22" height="13" rx="3" fill={fill} stroke={frame}/>
   <text x="180" y="182" textAnchor="middle" fill={light} fontSize="13">зона над ведущей осью</text></>:null}
  {rear&&knorr?<><circle cx="176" cy="107" r="32" fill={fill} stroke={frame} strokeDasharray="4 3"/>
    <text x="180" y="181" textAnchor="middle" fill={light} fontSize="13">под седельно-сцепным устройством</text></>:null}
  {eapu?<><Mark x={152} y={134}/><text x="40" y="114" fill={light} fontSize="13">левый лонжерон</text></>:<Mark/>}
  <text x={eapu?172:190} y={eapu?127:91} fill={accent} fontSize="14" fontWeight="700">{name}</text>
 </svg>;
}
export function Actros963FrameEquipmentSketch({kind}:{kind:FrameSketch}){
 const front=kind==='actros-963-ebs-front-modulator', eapu=kind==='actros-9634-eapu-knorr';
 return <div className="stack" data-actros-frame-sketch={kind} aria-label="Физические ориентиры на раме">
  <strong>{front?'Передний модулятор · поперечина':eapu?'6.17 Knorr · внутренний край рамы':'Задний модулятор · два заводских примера'}</strong>
  <p className="note">{front?'Примеры 963.0 Wabco Z1H и 963.4 Knorr Z1G; центральный кронштейн.':
    eapu?'Только пример 963.4 B1D mid Knorr; не Haldex, не B1C/B1E.':'963.0 Wabco Z1H и 963.4 Knorr Z1G. По обозначению не подтверждаем взаимозаменяемость.'} Условно, не в масштабе.</p>
  {front?<Plan variant="front"/>:eapu?<Plan variant="eapu"/>:<><Plan variant="wabco"/><Plan variant="knorr"/></>}
  <p className="note">Зона поиска, не точка крепления, не распиновка и не схема пневмолиний. {front||eapu?'Рисунок не определяет, с какой стороны установлен бак.':''}</p>
 </div>;
}
