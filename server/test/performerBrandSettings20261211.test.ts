import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sameSettingsDraft,partitionBrands,filterBrandNames,changeBrandSelection,optionalNumericReset} from '../../web/src/screens/performerBrandSettings20261211.ts';
test('unchanged settings ignore order but preserve changed prices and levels',()=>{
  const a={form:{brands:{DAF:'good',MAN:'best'},specialties:['diag','electric'],kmRate:100},extras:{stock:['B','A']}};
  const b={extras:{stock:['A','B']},form:{kmRate:100,specialties:['electric','diag'],brands:{MAN:'best',DAF:'good'}}};
  assert.ok(sameSettingsDraft(a,b));
  assert.ok(!sameSettingsDraft(a,{...b,form:{...b.form,kmRate:101}}));
  assert.ok(!sameSettingsDraft(a,{...b,form:{...b.form,brands:{MAN:'best',DAF:'best'}}}));
});
test('legacy brands are visible and not silently removed',()=>{
  const saved={Scania:'good','Прочие':'best',Old:'good'};
  assert.deepEqual(partitionBrands(['DAF','Scania'],saved),{selected:['Scania'],legacy:['Прочие','Old']});
  assert.deepEqual(changeBrandSelection(saved,new Map(),'DAF',true),{...saved,DAF:'good'});
  assert.deepEqual(changeBrandSelection(saved,new Map(),'Прочие',false),{Scania:'good',Old:'good'});
});
test('brand search does not change the selected record',()=>{
  const saved={Scania:'best',MAN:'good'};
  assert.deepEqual(filterBrandNames(['Scania','MAN','КАМАЗ'],' sca '),['Scania']);
  assert.deepEqual(filterBrandNames(['Scania','MAN','КАМАЗ'],'кам'),['КАМАЗ']);
  assert.deepEqual(filterBrandNames(['Scania','MAN'],'zz'),[]);
  assert.deepEqual(partitionBrands(['Scania','MAN'],saved).selected,['Scania','MAN']);
});
test('removing and reselecting a brand remembers the edited level within the draft',()=>{
  const memory=new Map<string,string>();
  const original={Scania:'best',DAF:'good'};
  const removed=changeBrandSelection(original,memory,'Scania',false);
  assert.deepEqual(removed,{DAF:'good'});
  assert.deepEqual(changeBrandSelection(removed,memory,'Scania',true),original);
  assert.equal(changeBrandSelection(removed,memory,'MAN',true).MAN,'good');
  assert.equal(changeBrandSelection(removed,new Map(),'Scania',true).Scania,'good');
});

test('optional numeric reset distinguishes absence, zero and explicit clearing',()=>{
  assert.equal(optionalNumericReset(undefined),undefined);
  assert.equal(optionalNumericReset(null),undefined);
  assert.equal(optionalNumericReset(''),null);
  assert.equal(optionalNumericReset(0),0);
  assert.equal(optionalNumericReset('900'),900);
});
