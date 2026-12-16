import {techBaseRepairSections} from './techBaseRepairSections.ts';
export function TechBaseRepairDetail({detail}:{detail:string}){
 const sections=techBaseRepairSections(detail);
 if(!sections)return <p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{detail}</p>;
 return <dl className="stack" aria-label="Подробности диагностики" style={{margin:0,overflowWrap:'anywhere'}}>
   {sections.map(s=><div key={s.label}><dt><strong>{s.label}</strong></dt><dd style={{margin:0}}>{s.value}</dd></div>)}
 </dl>;
}
