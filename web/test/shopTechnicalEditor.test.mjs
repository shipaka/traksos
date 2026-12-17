import {test} from 'node:test';
import assert from 'node:assert/strict';
import {technicalDraft,serializeTechnicalDraft} from '../src/shopTechnicalEditor.ts';
const empty=()=>technicalDraft(null,'Каталог производителя');
test('unknowns remain omitted and decimal dimensions stay numeric',()=>{
 const form={...empty(),voltages:'12; 24',contactCount:'7',lengthMm:'12,5',excludedItems:'Ответный разъём\nУплотнение'};
 assert.deepEqual(serializeTechnicalDraft(form),{attributes:{voltages:[12,24],contactCount:7,lengthMm:12.5,excludedItems:['Ответный разъём','Уплотнение']},sourceNote:'Каталог производителя'});
});
test('existing facts roundtrip without altering identity',()=>{
 const attributes={voltages:[24],contactCount:7,connection:'connector',side:'right',lengthMm:12.5,standard:'ISO 7638',includedItems:['Крепление'],excludedItems:['Разъём']};
 assert.deepEqual(serializeTechnicalDraft(technicalDraft(attributes,'Документ')).attributes,attributes);
});
test('invalid inputs and conflicting completeness are rejected',()=>{
 for(const patch of [{voltages:'24;24'},{contactCount:'0'},{contactCount:'1.5'},{lengthMm:'1e2'},{connection:'invented'},{includedItems:'Резинка',excludedItems:'резинка'},{sourceNote:'  ',contactCount:'7'}])assert.throws(()=>serializeTechnicalDraft({...empty(),...patch}));
 assert.throws(()=>serializeTechnicalDraft(empty()));
 assert.deepEqual(serializeTechnicalDraft(empty(),true),{attributes:null,sourceNote:'Каталог производителя'});
});
