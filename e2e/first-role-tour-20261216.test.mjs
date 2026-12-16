import test from 'node:test';
import assert from 'node:assert/strict';
import {
  enrollFirstRoleTour, advanceFirstRoleTour, readFirstRoleTour, setFirstRoleTourMenu, firstRoleTourRequiredHere, firstRoleTourTopicCounts, markFirstRoleTourTopic,
} from '../web/src/screens/firstRoleTour.ts';

const store=new Map();
globalThis.localStorage={
  getItem:key=>store.get(key)??null,
  setItem:(key,value)=>store.set(key,value),
};

test('only a new customer account from SMS registration can be enrolled',()=>{
  enrollFirstRoleTour('register',{id:'already',inserted:false},['client']);
  enrollFirstRoleTour('login',{id:'login',inserted:true},['client']);
  enrollFirstRoleTour('reset',{id:'reset',inserted:true},['client']);
  enrollFirstRoleTour('activate',{id:'activation',inserted:true},['client']);
  enrollFirstRoleTour('join',{id:'partner',inserted:true},['master']);
  enrollFirstRoleTour('register',{id:'unconfirmed'},['client']);
  for(const id of ['already','login','reset','activation','partner','unconfirmed']){
    assert.equal(readFirstRoleTour(id),null);
  }
  enrollFirstRoleTour('help',{id:'driver',inserted:true},['driver']);
  assert.deepEqual(readFirstRoleTour('driver'),{step:0,completed:false,showMenu:true});
  assert.equal(readFirstRoleTour('other'),null);
});

test('step survives fresh module instance, cannot be skipped, and completion unlocks the settings',async()=>{
  enrollFirstRoleTour('register',{id:'customer',inserted:true},['client']);
  setFirstRoleTourMenu('customer',false);
  assert.equal(readFirstRoleTour('customer').showMenu,true);
  advanceFirstRoleTour('customer',3,'next');
  assert.equal(readFirstRoleTour('customer').step,0);
  advanceFirstRoleTour('customer',0,'next');
  assert.equal(readFirstRoleTour('customer').step,0,'cannot advance without opening each control');
  markFirstRoleTourTopic('customer',0,0);
  advanceFirstRoleTour('customer',0,'next');
  assert.equal(readFirstRoleTour('customer').step,0);
  for(let i=1;i<firstRoleTourTopicCounts[0];i++)markFirstRoleTourTopic('customer',0,i);
  advanceFirstRoleTour('customer',0,'next');
  const reload=await import('../web/src/screens/firstRoleTour.ts?reload');
  assert.equal(reload.readFirstRoleTour('customer').step,1);
  reload.advanceFirstRoleTour('customer',1,'back');
  for(let i=0;i<4;i++){
    for(let n=0;n<firstRoleTourTopicCounts[i];n++)reload.markFirstRoleTourTopic('customer',i,n);
    reload.advanceFirstRoleTour('customer',i,'next');
  }
  assert.deepEqual(readFirstRoleTour('customer'),{step:3,completed:true,showMenu:true});
  setFirstRoleTourMenu('customer',false);
  assert.equal(reload.readFirstRoleTour('customer').showMenu,false);
  enrollFirstRoleTour('register',{id:'customer',inserted:true},['client']);
  assert.deepEqual(reload.readFirstRoleTour('customer'),{step:3,completed:true,showMenu:false});
  assert.equal(readFirstRoleTour('driver').step,0);
});

test('required tour gates regular destinations but never emergency or legal screens',()=>{
  for(const section of [undefined,'shop','garage','techbase','trakbot'])
    assert.equal(firstRoleTourRequiredHere(true,section),true);
  for(const section of ['sos','new','orders','support','help','rules','privacy','offer','profile','menu'])
    assert.equal(firstRoleTourRequiredHere(true,section),false);
  assert.equal(firstRoleTourRequiredHere(false,'shop'),false);
});
