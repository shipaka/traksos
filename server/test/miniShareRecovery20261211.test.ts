import test from 'node:test';
import assert from 'node:assert/strict';
import {miniKeyIsVisible,miniShareInputRejected,retainMiniSharedSnapshot} from '../../web/src/screens/miniShareRecovery20261211.ts';
test('only explicit input rejection unlocks the editor without readback',()=>{
 for(const code of [400,422])assert.equal(miniShareInputRejected(code),true);
 for(const code of [0,401,403,409,500,503])assert.equal(miniShareInputRejected(code),false);
});
test('shared snapshot is retained only on a temporary server failure',()=>{
 for(const code of [500,502,503,504])assert.equal(retainMiniSharedSnapshot(code),true);
 for(const code of [0,200,401,403,404,409,422])assert.equal(retainMiniSharedSnapshot(code),false);
});
test('issued key is visible only with freshly confirmed active subscription and key',()=>{
 const active={active:true,hasKey:true};
 assert.equal(miniKeyIsVisible(active,true,false,false),true);
 for(const sub of [null,{active:false,hasKey:true},{active:true,hasKey:false}])assert.equal(miniKeyIsVisible(sub,true,false,false),false);
 assert.equal(miniKeyIsVisible(active,false,false,false),false);
 assert.equal(miniKeyIsVisible(active,true,true,false),false);
 assert.equal(miniKeyIsVisible(active,true,false,true),false);
});
