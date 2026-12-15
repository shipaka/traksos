const valveIds={
 y20:'actros-963-clcs-part-y20',y21:'actros-963-clcs-part-y21',y21a:'actros-963-clcs-part-y21a',
} as const;
const valveLabels={
 y20:'Y20 · передняя ось',y21:'Y21 · двухосная машина',y21a:'Y21a · трёхосная машина',
} as const;
const families=[
 ['29','Впуск заднего контура',['y21','y21a'],'Y21 или Y21a: сверяйте маркировку и компоновку.'],
 ['2a','Левая сторона ведущей оси',['y21','y21a'],'Y21 или Y21a: сверяйте маркировку и компоновку.'],
 ['2b','Правая сторона ведущей оси',['y21','y21a'],'Y21 или Y21a: сверяйте маркировку и компоновку.'],
 ['33','Подъём дополнительной оси',['y21a'],'Только при наличии соответствующего подъёмного моста.'],
 ['34','Опускание дополнительной оси',['y21a'],'Только при наличии соответствующего подъёмного моста.'],
 ['3d','Впуск переднего контура',['y20'],'Только передняя пневмоподвеска A1A.'],
] as const;
const events=[['3','КЗ на плюс'],['4','КЗ на массу'],['5','Обрыв']] as const;
const prefix='actros-963-clcs-valve-dtc-';
const references=families.flatMap(([family,group,valves,scope])=>events.map(([tail,event])=>{
 const key=family+'f3e'+tail;
 return {id:prefix+key,code:key.toUpperCase(),group,valves,scope,event};
}));
type ExactMaterial={id:string;version:string;audience:'driver'|'master'};
const supported=(m:ExactMaterial)=>m.audience==='master'&&m.version==='r1';

export function actrosClcsValveTargets(m:ExactMaterial){
 const row=supported(m)?references.find(r=>r.id===m.id):undefined;
 return row?.valves.map(key=>({id:valveIds[key],label:valveLabels[key]}))??[];
}

export function actrosClcsValveCodes(m:ExactMaterial){
 if(!supported(m))return [];
 return references.filter(row=>row.valves.some(key=>valveIds[key]===m.id));
}
