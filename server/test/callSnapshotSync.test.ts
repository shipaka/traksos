import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCallSnapshotSync} from '../../web/src/callSnapshotSync.ts';

test('only the newest call snapshot may update the mounted account',()=>{
  let token='a';
  const sync=createCallSnapshotSync(()=>token==='a');
  const old=sync.begin();
  const fresh=sync.begin();
  assert.equal(sync.accepts(old),false);
  assert.equal(sync.accepts(fresh),true);
  sync.invalidate();
  assert.equal(sync.accepts(fresh),false);
  const afterEvent=sync.begin();
  assert.equal(sync.accepts(afterEvent),true);
  token='b';
  assert.equal(sync.current(),false);
  assert.equal(sync.accepts(afterEvent),false);
  sync.dispose();
  token='a';
  assert.equal(sync.accepts(sync.begin()),false);
});
