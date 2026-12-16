import test from 'node:test';
import assert from 'node:assert/strict';
import { combineTrakBotPartReferences,confirmedTechBaseParts,createTrakBotPartPlan } from '../src/domain/trakbotPartLookup.ts';
import type { TechDocument } from '../src/domain/techbase.ts';
const base: TechDocument={
 id:'fixture',title:'Датчик скорости',audience:'driver',kind:'truck',vehicleMake:'Scania',componentMake:'Test',
 models:['R440'],system:'Коробка',type:'parts',language:'RU',source:'fixture',access:'open',applicability:'model',
 warning:'Fixture',reviewedOn:'2026-12-16',modelYearFrom:2014,modelYearTo:2016,
 illustratedMaterial:{status:'approved',caption:'fixture',path:['a','b','c'],part:{manufacturer:'Test',article:'A-001',fit:'confirmed'}},
};
const input={query:'датчик скорсти на сканию',make:'Scania',model:'R440'};
const plan=createTrakBotPartPlan(input);
test('tolerant name search; exact truck and bounded year, with no nearby substitutions',()=>{
 assert.equal(plan.clarify,null);
 assert.equal(confirmedTechBaseParts([base],plan,2015)[0]?.article,'A-001');
 for(const y of [undefined,2013,2017]) assert.deepEqual(confirmedTechBaseParts([base],plan,y),[]);
 assert.deepEqual(confirmedTechBaseParts([base],createTrakBotPartPlan({...input,model:'R44'}),2015),[]);
});
test('unverified fit, protected material and non-model sources are never returned',()=>{
 const bad:TechDocument[]=[{...base,audience:'master'},{...base,access:'portal'},{...base,applicability:'vin'},
   {...base,illustratedMaterial:{...base.illustratedMaterial!,part:{manufacturer:'Test',article:'A-001',fit:'unverified'}}}];
 assert.deepEqual(confirmedTechBaseParts(bad,plan,2015),[]);
});
test('identifiers and mixed or ambiguous requests are clarified without search',()=>{
 for(const item of [{query:'артикул WDB9634031L123456'}, {...input,model:'abc@example.test'},
     {...input,make:'Volvo'},{query:'датчик давления'},{query:'ха ха'}, {query:'датчик скорости Volvo Scania'}])
   assert.ok(createTrakBotPartPlan(item).clarify,item.query);
 assert.equal(createTrakBotPartPlan({query:'a-001'}).intent.kind,'article');
});
test('exact number keeps all manufacturers but never promotes reference-only to fitment',()=>{
 const rows=combineTrakBotPartReferences(confirmedTechBaseParts([base],plan,2015),
   [{article:'A-001',brand:'Test',name:'Дубликат'},{article:'A-001',brand:'Another',name:'Справка'},
    {article:'A-0019',brand:'Ref',name:'Похожий номер'},{article:'A-001',brand:'http://example.test',name:'hidden'}],'a-001');
 assert.equal(rows.length,2);
 assert.equal(rows[0]?.referenceOnly,false);
 assert.equal(rows[1]?.referenceOnly,true);
 assert.equal(rows[1]?.make,'');
 assert.ok(rows.every(r=>!('price'in r)&&!('stock'in r)));
});
