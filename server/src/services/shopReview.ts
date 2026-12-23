import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';

type Rule=[string,string,string,string,string,string,string,number,number];
type Profile={year?:number|null;engine?:string|null};
type Candidate={brand:string;series:string;category:string;article:string};
let hints:Map<string,Rule[]>|undefined;
const key=(make:string,model:string,category:string,number:string)=>JSON.stringify([make,model,category,number]);
function rules(p:Candidate){
  if(!hints){
    const map=new Map<string,Rule[]>();
    const data=readFileSync(new URL('../shop-data/review.json.gz',import.meta.url));
    for(const row of JSON.parse(gunzipSync(data,{maxOutputLength:12_000_000}).toString()) as Rule[]){
      const id=key(row[0],row[1],row[2],row[3]);
      if(!map.has(id))map.set(id,[]);
      map.get(id)!.push(row);
    }
    hints=map;
  }
  return hints.get(key(p.brand,p.series,p.category,p.article))??[];
}
const code=(s:string)=>s.toUpperCase().replace(/\s/g,'');
export function reviewHint(part:Candidate,vehicle:Profile){
  const year=vehicle.year||0,engine=code(vehicle.engine||'');
  // Evaluate each row independently. Never combine one row's year with another's engine.
  const variants=rules(part).map(([,series,,,motor,dates,unit,start,end])=>{
    const same=!!engine&&/\d/.test(engine)&&motor.split(',').some(m=>code(m)===engine);
    const outside=!!(year&&start&&(year*100+12<start||year*100+1>end));
    const whole=!!(start&&year&&year*100+1>=start&&year*100+12<=end);
    const rank=outside?-1:(same?2:0)+(whole?1:0);
    const detail=[series,unit,motor,dates,year&&start&&!outside&&!whole?'Сверьте месяц выпуска':''].filter(Boolean).join(' · ');
    return {rank,detail};
  }).sort((a,b)=>b.rank-a.rank);
  const rank=variants[0]?.rank??0;
  const details=[...new Set(variants.map(x=>x.detail))];
  const status=rank<0?'Год вне указанных периодов':rank===3?'Совпали двигатель и год':
    rank===2?'Совпал код двигателя':rank===1?'Год в диапазоне, сверьте двигатель':'Сверьте комплектацию';
  return {rank,status,details};
}
