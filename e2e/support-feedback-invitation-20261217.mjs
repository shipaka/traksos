import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const root = process.cwd();
const promptFile = process.env.QA_FEEDBACK_SOURCE || resolve(root,'web/src/screens/feedbackPrompt.tsx');
const { outputFiles } = await build({
  stdin: { loader:'tsx', resolveDir:root, contents:`
    import React,{useState} from 'react';
    import {createRoot} from 'react-dom/client';
    import {FeedbackPrompt} from '${promptFile}';
    window.__visits=[];
    window.__epoch=1;
    function App(){
      const [page,setPage]=useState('techbase'),[epoch,setEpoch]=useState(1);
      window.__switch=(next,actor=epoch)=>{window.__epoch=actor;location.hash=next;setPage(next);setEpoch(actor);};
      return <FeedbackPrompt key={epoch+':'+page} page={page}/>;
    }
    location.hash='techbase';
    createRoot(document.getElementById('root')).render(<App/>);
  ` }, bundle:true, write:false, jsx:'automatic',
  nodePaths:process.env.QA_FEEDBACK_MODULES?[process.env.QA_FEEDBACK_MODULES]:[],
  plugins:[{name:'fixture-feedback-api',setup(b){
    b.onResolve({filter:/^\.\.\/api\.ts$/},()=>({path:'feedback-api',namespace:'feedback-stub'}));
    b.onLoad({filter:/.*/,namespace:'feedback-stub'},()=>({contents:`
      export const getSessionEpoch=()=>window.__epoch;
      export const getToken=()=>String(window.__epoch);
      export function post(path){return new Promise(resolve=>window.__visits.push({path,resolve,epoch:window.__epoch}));}
    `}));
  }}]
});
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const box='aside[aria-label="Обратная связь"]';
try{
  for(const [width,height] of [[390,844],[1440,900]]){
    const page=await browser.newPage({viewport:{width,height}});
    try{
      await page.clock.install({time:new Date('2026-12-17T09:00:00Z')});
      await page.setContent('<div id="root"></div>');
      await page.addScriptTag({content:outputFiles[0].text});
      await page.waitForFunction(()=>typeof window.__switch==='function');
      const jump=async (target,actor)=>{await page.evaluate(([p,a])=>window.__switch(p,a),[target,actor]);await page.clock.runFor(200);};
      const count=()=>page.evaluate(()=>window.__visits.length);
      const tick=()=>page.clock.runFor(8100);
      await tick();
      assert.equal(await count(),1);
      await jump('shop');
      await page.evaluate(()=>window.__visits[0].resolve({show:true}));
      await tick();
      assert.equal(await page.locator(box).count(),0,'no prompt on purchase route');
      await jump('help');
      await tick();
      assert.equal(await page.locator(box).count(),1,'one granted invitation survives leaving TechBase');
      assert.equal(await count(),1,'readback is reused rather than issuing another visit');
      assert.equal(await page.getByRole('link',{name:'Предложить улучшение'}).getAttribute('href'),'#/support/new?idea=1');
      await page.getByRole('button',{name:'Не сейчас'}).click();
      await jump('profile');
      await tick();
      assert.equal(await page.locator(box).count(),0,'no second invitation');
      assert.equal(await count(),1);
      await jump('techbase',2);
      await tick();
      assert.equal(await count(),2);
      await jump('help',3);
      await tick();
      assert.equal(await count(),3);
      await page.evaluate(()=>{window.__visits[1].resolve({show:true});window.__visits[2].resolve({show:false});});
      await tick();
      assert.equal(await page.locator(box).count(),0,'late response never crosses accounts');
      console.log('PASS invitation: TechBase → shop → help, same-session recovery & account isolation',width,height);
      // An already-dwelled quiet destination must receive a late grant via the
      // invitation event; the destination may not spend a second server visit.
      await jump('garage',4);
      await tick();
      assert.equal(await count(),4);
      await jump('help',4);
      await tick();
      assert.equal(await count(),4,'quiet destination joins the in-flight visit');
      assert.equal(await page.locator(box).count(),0,'no invitation until grant');
      await page.evaluate(()=>window.__visits[3].resolve({show:true}));
      await page.locator(box).waitFor();
      assert.equal(await page.locator(box).count(),1);
      await page.getByRole('button',{name:'Не сейчас'}).click();
      await jump('profile',4);
      await tick();
      assert.equal(await count(),4);
      assert.equal(await page.locator(box).count(),0,'dismissed grant not repeated');
      // Delayed grant while an order screen is active: do not show it there,
      // and require quiet-page dwell before the invitation can be displayed.
      await jump('garage',5);
      await tick();
      assert.equal(await count(),5);
      await jump('order',5);
      await page.evaluate(()=>window.__visits[4].resolve({show:true}));
      await tick();
      assert.equal(await page.locator(box).count(),0,'no prompt on active order section');
      assert.equal(await count(),5);
      await jump('help',5);
      assert.equal(await page.locator(box).count(),0,'quiet page has not dwelled');
      await tick();
      assert.equal(await page.locator(box).count(),1,'grant survives active order and waits for quiet dwell');
      assert.equal(await count(),5);
      await page.getByRole('button',{name:'Не сейчас'}).click();
      await jump('profile',5);
      await tick();
      assert.equal(await count(),5);
      assert.equal(await page.locator(box).count(),0);
      console.log('PASS invitation: delayed Garage grant on dwelled Help and deferred active-order grant',width,height);
    }finally{await page.close();}
  }
}finally{await browser.close();}
