import {z} from 'zod';
const label=(max:number)=>z.string().trim().min(1).max(max);
const size=z.number().finite().positive().max(100000);
export const shopTechnicalAttributes=z.object({
 // Missing values are unknown. A named connector is not proof of fitment.
 voltages:z.array(z.number().finite().positive().max(1000)).min(1).max(8).optional(),
 contactCount:z.number().int().min(1).max(256).optional(),
 connection:z.enum(['connector','bare_wires','screw_terminals','other']).optional(),
 connectorType:label(120).optional(),
 standard:label(100).optional(),
 side:z.enum(['left','right','both','center','not_applicable']).optional(),
 lengthMm:size.optional(),widthMm:size.optional(),heightMm:size.optional(),
 mounting:label(200).optional(),
 mountingPitchMm:size.optional(),
 includedItems:z.array(label(100)).min(1).max(20).optional(),
 excludedItems:z.array(label(100)).min(1).max(20).optional(),
 matingConnector:label(150).optional(),
 notes:label(500).optional(),
}).strict().refine(v=>Object.keys(v).length>0,'Укажите хотя бы одну известную характеристику')
.refine(v=>!v.voltages||new Set(v.voltages).size===v.voltages.length,'Не повторяйте напряжение')
.refine(v=>{
 const included=new Set((v.includedItems??[]).map(x=>x.toLowerCase()));
 return !(v.excludedItems??[]).some(x=>included.has(x.toLowerCase()));
},'Одна деталь не может одновременно входить и не входить в комплект');
export type ShopTechnicalAttributes=z.infer<typeof shopTechnicalAttributes>;

export const shopTechnicalFilter=z.object({
 voltage:z.number().finite().positive().max(1000).optional(),
 contactCount:z.number().int().min(1).max(256).optional(),
 connection:z.enum(['connector','bare_wires','screw_terminals','other']).optional(),
 side:z.enum(['left','right','both','center','not_applicable']).optional(),
}).strict();
export type ShopTechnicalFilter=z.infer<typeof shopTechnicalFilter>;
export function technicalFilterPredicate(filter:ShopTechnicalFilter,params:unknown[]){
 const attributes:Record<string,unknown>={};
 if(filter.voltage!==undefined)attributes.voltages=[filter.voltage];
 for(const k of ['contactCount','connection','side'] as const)if(filter[k]!==undefined)attributes[k]=filter[k];
 if(!Object.keys(attributes).length)return null;
 params.push(JSON.stringify(attributes));
 return `exists(select 1 from shop_product_technical_specs technical where technical.product_id=shop_products.id and technical.attributes @> $${params.length}::jsonb)`;
}
