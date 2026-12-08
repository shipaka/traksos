// Real React hooks, isolated deferred callbacks, no HTTP/account mutations.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const plugin={
  name:'synthetic-ui-hook-dependencies',
  setup(p){
    p.onResolve({filter:/^\.\/(?:api\.ts|dict\.ts|screens\/offers\.tsx)$/},args=>{
      if(!args.importer.endsWith('/web/src/ui.tsx'))return;
      return {path:args.path,namespace:'hook-fixture'};
    });
    p.onLoad({filter:/.*/,namespace:'hook-fixture'},args=>({
      loader:'js',resolveDir:process.cwd(),
      contents:args.path==='./api.ts'
        ? 'export class ApiError extends Error{};export const onEvent=()=>()=>{};'
        : args.path==='./dict.ts'
        ? 'export const BRANDS=[],MODELS={},YEARS=[];'
        : 'export function reportApiError(){window.reported++;}'
    }));
  }
};
const bundle=await build({
  stdin:{contents:
    "import {useState} from 'react';\n"+
    "import {createRoot} from 'react-dom/client';\n"+
    "import {useAction,useLoad,ToastProvider} from './web/src/ui.tsx';\n"+
    "window.actions=[];window.loads=[];window.results=[];window.reported=0;\n"+
    "const deferred=(list,scope)=>new Promise((resolve,reject)=>list.push({scope,resolve,reject}));\n"+
    "function Fixture({scope}){const {run,busy}=useAction();const {data,error,reload}=useLoad(()=>deferred(window.loads,scope),[scope]);window.reload=reload;window.launch=()=>run(()=>deferred(window.actions,scope),'saved').then(value=>window.results.push(value??null));return <><span id='busy'>{String(busy)}</span><span id='data'>{data??''}</span><span id='error'>{error??''}</span></>;}\n"+
    "function Harness(){const [scope,setScope]=useState('A');window.setScope=setScope;return scope==='off'?null:<ToastProvider><Fixture scope={scope}/></ToastProvider>;}\n"+
    "createRoot(document.getElementById('root')).render(<Harness/>);",
    resolveDir:process.cwd(),loader:'tsx',sourcefile:'ui-hooks-harness.tsx'},
  bundle:true,platform:'browser',format:'iife',jsx:'automatic',write:false,plugins:[plugin]
});
const browser=await chromium.launch();
try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.setContent('<!doctype html><html><body><div id="root"></div></body></html>');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  await page.waitForFunction(()=>window.loads.length===1);
  // Same JavaScript turn: a second invocation must not reach the callback.
  await page.evaluate(()=>{void window.launch();void window.launch();});
  assert.equal(await page.evaluate(()=>window.actions.length),1);
  await page.waitForFunction(()=>document.querySelector('#busy').textContent==='true');
  await page.evaluate(()=>window.actions[0].resolve('first'));
  await page.waitForFunction(()=>window.results.length===2&&document.querySelector('#busy').textContent==='false');
  assert.deepEqual(await page.evaluate(()=>window.results.sort((a,b)=>a===null?-1:b===null?1:0)),[null,'first']);
  // Failure unlocks the control for an explicit new attempt, never auto-retries.
  await page.evaluate(()=>{void window.launch();});
  await page.waitForFunction(()=>window.actions.length===2);
  await page.evaluate(()=>window.actions[1].reject(new Error('synthetic failure')));
  await page.waitForFunction(()=>window.results.length===3&&document.querySelector('#busy').textContent==='false');
  assert.equal(await page.evaluate(()=>window.reported),1);
  assert.equal(await page.evaluate(()=>window.actions.length),2);
  await page.evaluate(()=>{void window.launch();});
  await page.waitForFunction(()=>window.actions.length===3);
  await page.evaluate(()=>window.actions[2].resolve('retry'));
  await page.waitForFunction(()=>window.results.includes('retry'));

  // Late success must not overwrite a newer successful read.
  await page.evaluate(()=>{void window.reload();});
  await page.waitForFunction(()=>window.loads.length===2);
  await page.evaluate(()=>window.loads[1].resolve('new'));
  await page.waitForFunction(()=>document.querySelector('#data').textContent==='new');
  await page.evaluate(()=>window.loads[0].resolve('old'));
  const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await settle();
  assert.equal(await page.locator('#data').textContent(),'new');
  // Dependency switch clears data; previous request error must be ignored.
  await page.evaluate(()=>{void window.reload();window.setScope('B');});
  await page.waitForFunction(()=>window.loads.length===4&&window.loads[3].scope==='B');
  assert.equal(await page.locator('#data').textContent(),'');
  await page.evaluate(()=>window.loads[3].resolve('scope B'));
  await page.waitForFunction(()=>document.querySelector('#data').textContent==='scope B');
  await page.evaluate(()=>window.loads[2].reject(new Error('old error')));
  await settle();
  assert.equal(await page.locator('#error').textContent(),'');
  // A real latest error remains visible; dependency change clears it.
  await page.evaluate(()=>{void window.reload();});
  await page.waitForFunction(()=>window.loads.length===5);
  await page.evaluate(()=>window.loads[4].reject(new Error('latest error')));
  await page.waitForFunction(()=>document.querySelector('#error').textContent==='latest error');
  await page.evaluate(()=>window.setScope('C'));
  await page.waitForFunction(()=>window.loads.length===6&&window.loads[5].scope==='C');
  assert.equal(await page.locator('#error').textContent(),'');
  assert.equal(await page.locator('#data').textContent(),'');
  await page.evaluate(()=>window.setScope('off'));
  await page.locator('#data').waitFor({state:'detached'});
  await page.evaluate(()=>{window.loads[5].resolve('after unmount');void window.reload();});
  await settle();
  assert.equal(await page.evaluate(()=>window.loads.length),6);
  assert.deepEqual(errors,[]);
  console.log('PASS actual UI hooks: single-flight, explicit retry, newest load, dependency change and unmount');
}finally{await browser.close();}
