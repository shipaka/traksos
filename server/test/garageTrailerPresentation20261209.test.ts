import test from 'node:test';
import assert from 'node:assert/strict';
import {trailerMatches,trailerLabel,trailerDraft,trailerDraftChanged,validTrailerYear,occupiedByOther,archiveTrailerPrompt} from '../../web/src/screens/garageTrailerPresentation20261209.ts';
const a={id:'a',brand:'Schmitz',model:'S01',plate:'ПР 001',year:2010,truck_id:'truck',truck_label:'MAN TGS',archived_at:null};
test('separate trailer search by number, model and year',()=>{
 assert.equal(trailerMatches(a,'пр001'),true);assert.equal(trailerMatches(a,'SCHMITZ'),true);assert.equal(trailerMatches(a,'2010'),true);assert.equal(trailerMatches(a,'other'),false);
 assert.match(trailerLabel(a),/ПР 001/);
});
test('draft and year validation',()=>{
 const d=trailerDraft(a);assert.equal(trailerDraftChanged(d,{...d}),false);assert.equal(trailerDraftChanged(d,{...d,plate:'new'}),true);
 for(const y of ['','1960','2100'])assert.equal(validTrailerYear(y),true);
 for(const y of ['1959','2101','20','abcd'])assert.equal(validTrailerYear(y),false);
});
test('visible active coupling blocks only other trailers',()=>{
 assert.equal(occupiedByOther([a],'b','truck')?.id,'a');assert.equal(occupiedByOther([a],'a','truck'),undefined);assert.equal(occupiedByOther([a],'b',''),undefined);
 assert.equal(occupiedByOther([{...a,archived_at:'2026-12-01'}],'b','truck'),undefined);
});
test('archive warning identifies the current coupling without changing operation',()=>{
 assert.match(archiveTrailerPrompt(a),/MAN TGS.*будет завершена/);
 assert.doesNotMatch(archiveTrailerPrompt({...a,truck_id:null}),/сцепка/);
 assert.equal(archiveTrailerPrompt({...a,archived_at:'2026-12-01'}),'Восстановить карточку?');
});
