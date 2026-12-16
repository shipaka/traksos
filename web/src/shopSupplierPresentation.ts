export type SupplierObservation={id:string;supplierCode:string;article:string;brand:string|null;warehouse:string|null;priceKopecks:number|null;observedAt:string;sourceNote:string;availability:'unknown'|'reported_available'|'reported_unavailable'};
export type PriceSeries={label:string;points:{id:string;time:number;price:number}[]};
export function supplierPriceSeries(rows:SupplierObservation[]):PriceSeries[]{
 const groups=new Map<string,PriceSeries>();
 for(const r of rows){
   const time=Date.parse(r.observedAt);
   if(r.priceKopecks===null||!Number.isSafeInteger(r.priceKopecks)||r.priceKopecks<=0||!Number.isFinite(time))continue;
   const key=JSON.stringify([r.supplierCode,r.article,r.brand,r.warehouse]);
   let group=groups.get(key);
   if(!group){group={label:[r.supplierCode,r.brand,r.article,r.warehouse??'склад не указан'].filter(Boolean).join(' · '),points:[]};groups.set(key,group);}
   group.points.push({id:r.id,time,price:r.priceKopecks});
 }
 return [...groups.values()].map(g=>({...g,points:g.points.sort((a,b)=>a.time-b.time||a.id.localeCompare(b.id))}));
}
export function plotPricePoints(points:PriceSeries['points'],width=280,height=70){
 if(!points.length)return [];
 const minTime=Math.min(...points.map(p=>p.time)),maxTime=Math.max(...points.map(p=>p.time));
 const min=Math.min(...points.map(p=>p.price)),max=Math.max(...points.map(p=>p.price));
 return points.map(p=>({x:maxTime===minTime?width/2:6+(p.time-minTime)/(maxTime-minTime)*(width-12),
 y:max===min?height/2:6+(max-p.price)/(max-min)*(height-12)}));
}
export function supplierDuration(minutes:number|null,samples:number){
 if(!samples||minutes===null||!Number.isFinite(minutes)||minutes<0)return 'Нет данных';
 return (minutes<60?Math.round(minutes)+' мин':(minutes/60).toLocaleString('ru-RU',{maximumFractionDigits:1})+' ч')+' · '+samples+' набл.';
}
