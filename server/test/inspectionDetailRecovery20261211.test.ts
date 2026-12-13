import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectionTermsAccepted} from '../../web/src/screens/inspectionDetailRecovery20261211.ts';

const row=(audience:string,accepted=true)=>({audience,accepted,current:{id:'edition-'+audience,audience}});
test('inspection requires current inspection and privacy consent, not insurer consent',()=>{
  assert.equal(inspectionTermsAccepted([row('inspection'),row('privacy'),row('insurer',false)],'inspection'),true);
  assert.equal(inspectionTermsAccepted([row('insurer'),row('privacy')],'inspection'),false);
  assert.equal(inspectionTermsAccepted([row('insurer'),row('privacy')],'insurer'),true);
  assert.equal(inspectionTermsAccepted([row('inspection'),row('privacy',false)],'inspection'),false);
});
test('missing, malformed and ambiguous consent status fails closed',()=>{
  assert.equal(inspectionTermsAccepted(null,'inspection'),false);
  assert.equal(inspectionTermsAccepted([row('inspection')],'inspection'),false);
  assert.equal(inspectionTermsAccepted([row('inspection'),row('inspection'),row('privacy')],'inspection'),false);
  assert.equal(inspectionTermsAccepted([row('inspection'),{...row('privacy'),current:{id:'x',audience:'insurer'}}],'inspection'),false);
  assert.equal(inspectionTermsAccepted([row('inspection'),{audience:'privacy',accepted:true,current:null}],'inspection'),true);
});
