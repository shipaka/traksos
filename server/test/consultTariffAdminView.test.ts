import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeTariffReview,decisionKey,recordedDecision,grantKey} from '../../web/src/screens/consultTariffAdminView.ts';
const actorId='00000000-0000-4000-8000-000000000001',grant={actorId,sessionMarker:'s1',generation:'g1'};
const raw={kind:'review',review:{settingsAuditId:'101',pricingDigest:'a'.repeat(64),lastDecisionId:null},status:'unapproved',prices:[{specialty:'electric',total:95000}],canApprove:true,canRevoke:false};
test('exact review binds decision, session and full displayed price',()=>{
  const r=decodeTariffReview(raw)!;assert.ok(r);assert.ok(decisionKey(grant,r,'approve'));assert.equal(decisionKey(grant,r,'revoke'),null);
  assert.notEqual(decisionKey(grant,r,'approve'),decisionKey({...grant,generation:'g2'},r,'approve'));
  const next=decodeTariffReview({...raw,prices:[{specialty:'electric',total:96000}]})!;
  assert.notEqual(decisionKey(grant,r,'approve'),decisionKey(grant,next,'approve'));assert.equal(grantKey({...grant,actorId:'bad'}),null);
});
test('malformed, duplicate, foreign fields and contradictory status fail closed',()=>{
  for(const v of [{...raw,token:'secret'},{...raw,canRevoke:true},{...raw,prices:[...raw.prices,...raw.prices]},
    {...raw,prices:[{specialty:'electric',total:0}]},{...raw,status:'recorded'},{...raw,review:{...raw.review,settingsAuditId:'0'}}])assert.equal(decodeTariffReview(v),null);
});
test('recorded result requires exact decision and newer audit ID, not payment claim',()=>{
  const r=decodeTariffReview(raw)!;
  assert.equal(recordedDecision({kind:'recorded',decision:'approve',revision:'consult-audit:102'},r,'approve'),true);
  for(const v of [{kind:'unknown'},{kind:'recorded',decision:'revoke',revision:'consult-audit:102'},
    {kind:'recorded',decision:'approve',revision:'consult-audit:101'},{kind:'recorded',decision:'approve',revision:'consult-audit:102',paid:true}])assert.equal(recordedDecision(v,r,'approve'),false);
});
