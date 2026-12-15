import {useId} from 'react';

// Original overview built from functional zones; not a tracing of the service illustration.
const points={
 'edc7':[303,217,'ЭБУ EDC7'],
 'hp-pump':[179,139,'ТНВД'],
 'rail':[375,172,'Топливная рампа'],
 'coolant':[135,117,'Температура ОЖ'],
 'boost':[457,110,'Температура и давление наддува'],
 'oil':[193,233,'Давление масла'],
 'fuel-low':[430,228,'Датчик топлива · низкое давление'],
 'fuel-high':[315,146,'Датчик топлива · высокое давление'],
 'pump-speed':[157,214,'Частота вала ТНВД'],
 'crank-speed':[527,177,'Частота вращения коленвала'],
 'fuel-filters':[477,244,'Топливные фильтры'],
 'sensor-harness':[253,251,'Жгут датчиков'],
 'injector-harness':[333,251,'Жгут инжекторов'],
 'ecu-feed':[284,250,'Разъём питания ЭСУ'],
 'fan-speed':[92,177,'Датчик в муфте вентилятора'],
 'air-heat-relay':[278,126,'Реле подогрева воздуха'],
 'engine-brake':[237,129,'Клапан моторного тормоза'],
} as const;
const prefix='maz-v9-engine-';
export type MazV9EngineSketch=`maz-v9-engine-${keyof typeof points}`;
export function isMazV9EngineSketch(value:unknown):value is MazV9EngineSketch{
 return typeof value==='string'&&value.startsWith(prefix)&&Object.prototype.hasOwnProperty.call(points,value.slice(prefix.length));
}
export function MazV9EngineSketch({kind}:{kind:MazV9EngineSketch}){
 const [x,y,node]=points[kind.slice(prefix.length) as keyof typeof points];
 const title=useId(),desc=useId();
 return <svg width="100%" viewBox="0 0 640 345" role="img" aria-labelledby={title} aria-describedby={desc}
    data-maz-v9-engine={kind} style={{display:'block',maxWidth:'720px',height:'auto',marginInline:'auto',borderRadius:12}}>
  <title id={title}>ЯМЗ-651.10 · {node}</title>
  <desc id={desc}>Условный боковой вид: вентилятор слева, маховик справа. Янтарным отмечена область узла, не точка крепления.</desc>
  <rect width="640" height="345" rx="12" fill="#101b29"/>
  <g fontFamily="system-ui,sans-serif" fill="#eef5fc">
   <text x="24" y="34" fontWeight="760" fontSize="21">МАЗ-5440В9 · ЯМЗ-651.10</text>
   <text x="616" y="33" textAnchor="end" fill="#ffc773" fontSize="13">TRAKSOS</text>
   <text x="24" y="58" fill="#a9c5d5" fontSize="15">Боковая проекция двигателя · ориентиры</text>
   <path d="M56 272h520" stroke="#7195ac" strokeDasharray="5 6" fill="none"/>
   <path d="M121 133h359l30 28v73l-32 31H167l-33-30-13-41z" fill="#263e50" stroke="#7899b0" strokeWidth="2"/>
   <path d="M140 112h336l14 21H132z" fill="#375567" stroke="#7899b0" strokeWidth="2"/>
   <path d="M158 155h308M158 176h308M181 198h272" stroke="#7195ac" fill="none"/>
   <path d="M96 124v106m-8-99 18 42m-18 50 18-40" stroke="#a9c5d5" fill="none" strokeWidth="4" strokeLinecap="round"/>
   <circle cx="97" cy="177" r="13" fill="#375567" stroke="#a9c5d5" strokeWidth="2"/>
   <path d="M507 149q41 0 41 34v44q0 24-37 25l-11-18v-64z" fill="#375567" stroke="#7899b0" strokeWidth="2"/>
   <rect x="273" y="200" width="56" height="38" rx="5" fill="#102130" stroke="#9ab6c9"/>
   <path d="M457 221h20v35h-20zM479 221h20v35h-20z" fill="#1b2e3c" stroke="#9ab6c9"/>
   <rect x="171" y="131" width="27" height="31" rx="4" fill="#375567" stroke="#9ab6c9"/>
   <g data-reference-node={kind}>
    <circle cx={x} cy={y} r="15" fill="#ffcc72" fillOpacity=".25" stroke="#ffcc72" strokeWidth="3" strokeDasharray="4 2"/>
    <circle cx={x} cy={y} r="5" fill="#ffcc72"/>
   </g>
   <text x="30" y="300" fill="#bbcfde" fontSize="15">Вентилятор</text>
   <text x="610" y="300" fill="#bbcfde" fontSize="15" textAnchor="end">Маховик</text>
   <text x="320" y="326" fill="#ffd388" fontWeight="740" fontSize="16" textAnchor="middle">{node}</text>
  </g>
 </svg>;
}
