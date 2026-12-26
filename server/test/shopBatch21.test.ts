import {test} from 'node:test';
import assert from 'node:assert/strict';
import {archivePage} from '../src/services/shopArchive.ts';
import {modelSearch} from '../src/services/shopModels.ts';
import {reviewHint} from '../src/services/shopReview.ts';

// The runtime index, model hints and review hints are three distinct data paths.
test('passenger and bus-only model labels do not resolve in the commercial index',()=>{
  for(const q of ['Isuzu Trooper UBS13','Isuzu Trooper UBS69','Volvo B10M Mk2',
    'IVECO BUS MIDYS','Mercedes-Benz Citaro Euro 3','MAN LION’S COACH']){
    assert.equal(modelSearch(q),undefined,q);
  }
  for(const q of ['Isuzu NPR','Volvo FH12','Mercedes-Benz AXOR','Iveco Eurocargo']){
    assert.ok(modelSearch(q),q);
  }
});

test('the same Trooper/NPR shared filter is not removed with passenger fitments',()=>{
  const part=archivePage('all','BF7534',0,24).rows.find(p=>p.brand==='Baldwin');
  assert.equal(part?.article,'BF7534');
  const npr=modelSearch('Isuzu NPR');
  assert.ok(npr);
  assert.ok((JSON.parse(npr.ids) as string[][]).some(r=>r[1]==='Baldwin'&&r[2]==='BF7534'));
  // The archived mixed catalogue has no surviving truck evidence for this SKU.
  assert.ok(!archivePage('all','BD7160',0,24).rows.some(p=>p.brand==='Baldwin'));
});

test('review hints for deleted passenger groups do not return while truck hints survive',()=>{
  const excluded=reviewHint({brand:'Isuzu',series:'Trooper UBS13',category:'filtration',article:'8943142633'},{year:1988,engine:'G200Z'});
  assert.deepEqual(excluded.details,[]);
  const retained=reviewHint({brand:'Isuzu',series:'NPR',category:'filtration',article:'25165075'},{year:2013,engine:'GM V8 6.0L'});
  assert.ok(retained.details.length);
});

test('commercial exact reserve is intact; previously excluded passenger reserve is not reopened',()=>{
  for(const [brand,n] of [['DAF','0002451'],['Iveco','10005011'],['Scania','102088'],
    ['Volvo','1062547'],['Renault','5001863904'],['Mercedes-Benz','0004301215']]){
    assert.ok(archivePage('all',n,0,24).rows.some(p=>p.brand===brand&&p.article===n),brand+' '+n);
  }
  for(const [brand,n] of [['Volvo','11003672'],['Renault','0001395136'],['Mercedes-Benz','A0001440718']]){
    assert.ok(!archivePage('all',n,0,24).rows.some(p=>p.brand===brand),brand+' '+n);
  }
});
