import {test} from 'node:test';
import assert from 'node:assert/strict';
import {garageTrailerMatches} from '../../web/src/screens/garageTrailerLookup20261217.ts';

const row={brand:'Schmitz',model:'S01',plate:'РТ 0842 78',year:2015};
test('garage trailer matches year and plate ignoring plate-only separators',()=>{
  for(const s of ['2015','рт084278','РТ-0842-78','Schmitz S01','','0842 78'])assert.ok(garageTrailerMatches(row,s),s);
  for(const s of ['2016','201','---','SchmitzR','РТ-0843-78'])assert.equal(garageTrailerMatches(row,s),false,s);
  assert.equal(garageTrailerMatches({...row,year:null},'2015'),false);
});
test('recognized complete plates, but not free text, match keyboard scripts',()=>{
  const v={...row,plate:'А 123 ВС 78'};
  assert.ok(garageTrailerMatches(v,'A123BC78'));
  assert.equal(garageTrailerMatches(v,'A123BC'),false);
  assert.equal(garageTrailerMatches(row,'PT084278'),false);
});
