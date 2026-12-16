// Bot UI unit test: 30 expressions, safe classification, server/desktop/mobile shared component.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const result = await build({
  entryPoints: ['web/src/trakbotMascot.tsx'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  write: false,
  logLevel: 'silent',
  external: ['react', 'react/jsx-runtime'],
  loader: { '.css': 'empty' },
});
const code = result.outputFiles[0].text;
const mod = { exports: {} };
new Function('module', 'exports', 'require', code)(mod, mod.exports, require);
const { BOT_REACTIONS, TrakBotMascot, botReactionFor } = mod.exports;
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

assert.equal(BOT_REACTIONS.length, 30, 'there must be exactly 30 approved reaction variants');
assert.equal(new Set(BOT_REACTIONS.map((r) => r.id)).size, 30, 'reaction IDs must be unique');
assert(BOT_REACTIONS.every((r) => r.label && r.mark && r.face), 'all variants have a visible character pose');
assert.equal(botReactionFor('Немедленно остановитесь! Тормоза неисправны.'), 'stop');
assert.equal(botReactionFor('К сожалению, вы не записаны, запись не подтверждена.'), 'thinking');
assert.notEqual(botReactionFor('Работа не выполнена.'), 'done', 'negative status must not look successful');
assert.equal(botReactionFor('Привет! Что с машиной?'), 'hello');
assert.equal(botReactionFor('Ошибка P0420: нужна проверка'), 'diagnostic');
assert.equal(botReactionFor('Спасибо, очень помогли'), 'thanks');
assert.equal(botReactionFor('Все готово!'), 'done');

for (const r of BOT_REACTIONS) {
  const html = renderToStaticMarkup(React.createElement(TrakBotMascot, { reaction: r.id, size: 'small' }));
  assert(html.includes('trakbot-mascot-truck'), r.id + ': missing common mascot');
  assert(html.includes('data-reaction="' + r.id + '"'), r.id + ': wrong approved reaction frame');
  assert(/--trak-guide-frame:(?:0%|50%|100%) (?:0%|100%)/.test(html), r.id + ': missing approved model-02 frame coordinates');
  assert(html.includes('aria-hidden="true"'), r.id + ': illustration must stay decorative');
}
const sprite = await readFile('web/public/trakbot-approved-30.webp');
assert.equal(sprite.length, 4130, 'approved 30-frame sprite file size changed');
assert.equal(createHash('sha256').update(sprite).digest('hex'),
  'd986b5c42c2487dcb594ac67bbbf0288eb327670369b0bac2cfb141e3d295bda',
  'approved sprite must remain the exact owner-selected 30-pose variant, no redraw');
const greeting = await readFile('web/public/trakbot-approved-hello.webp');
assert.equal(greeting.length, 1540, 'the approved greeting is no longer the correct image');
assert.equal(createHash('sha256').update(greeting).digest('hex'),
  '41bc2764273d153b885b2b900ecf553d8a5b3f9f65ca4e83e765b8845d28c2fc',
  'approved greeting must come from the original technician mascot');
const atlas=await readFile('web/public/trakbot-model02-atlas.webp');
assert.equal(atlas.length,195976,'approved model 02 compressed artwork must be exact');
assert.equal(createHash('sha256').update(atlas).digest('hex'),'cb92541fe03b3794b0115fe8eaaf895fd31dc295950b0d4c7d5660df35141944');
assert.match(atlas.toString('ascii',0,16),/^RIFF....WEBPVP8X/s);
assert.equal(atlas[20]&16,16,'model 02 must retain a real WebP alpha channel');
const ambient=renderToStaticMarkup(React.createElement(TrakBotMascot,{reaction:'hello',ambient:true}));
assert(ambient.includes('trakbot-guide-mascot--ambient')&&ambient.includes('trakbot-guide-parking-mark'));
const motion=await readFile('web/src/trakbotGuideMascot.css','utf8');
for(const rule of ['prefers-reduced-motion:no-preference','trak-guide-return','trak-guide-wake','trak-guide-lights','trak-guide-depart','trak-guide-stow','trakbot-still'])assert(motion.includes(rule));
console.log('TrakBot: all 30 reaction IDs, approved model 02 alpha and reduced-motion variants OK');

const runtime=await build({entryPoints:['web/src/trakbotGuideMascot.tsx'],bundle:true,jsx:'automatic',
  platform:'node',format:'cjs',write:false,loader:{'.css':'empty'},plugins:[{name:'presence-clock',setup(b){
    b.onResolve({filter:/^react(?:\/jsx-runtime)?$/},a=>({path:a.path,namespace:'clock-test'}));
    b.onLoad({filter:/.*/,namespace:'clock-test'},a=>({contents:a.path==='react'
      ?'export const {useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore}=globalThis.__trakMotionTest;'
      :'export const jsx=(name,props)=>({name,...props}); export const jsxs=jsx; export const Fragment="fragment";'}));
  }}]});
let cursor=0,now=0,id=0,dirty=false,unmoving=false;
const hooks=[], effects=[], timers=new Map();
const effect=(fn,deps)=>{const index=cursor++,old=hooks[index];
  if(old&&deps.every((v,i)=>Object.is(v,old.deps[i])))return;
  effects.push(()=>{old?.cleanup?.();hooks[index]={deps,cleanup:fn()};});
};
globalThis.__trakMotionTest={
  useState(initial){const i=cursor++;if(!(i in hooks))hooks[i]=initial;return [hooks[i],value=>{
    if(!Object.is(hooks[i],value)){hooks[i]=value;dirty=true;}
  }];},
  useRef(initial){const i=cursor++;return hooks[i]??(hooks[i]={current:initial});},
  useEffect:effect,useLayoutEffect:effect,useSyncExternalStore:()=>!unmoving
};
const original={date:Date.now,set:globalThis.setTimeout,clear:globalThis.clearTimeout,window:globalThis.window,document:globalThis.document};
Date.now=()=>now;
globalThis.setTimeout=(fn,delay)=>{const timer=++id;timers.set(timer,{fn,at:now+delay});return timer;};
globalThis.clearTimeout=timer=>timers.delete(timer);
globalThis.window=new EventTarget();
globalThis.document=Object.assign(new EventTarget(),{hidden:false});
function advance(ms){const end=now+ms;for(;;){const x=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];
  if(!x||x[1].at>end)break;now=x[1].at;timers.delete(x[0]);x[1].fn();}now=end}
try{
 const executable={exports:{}};
 new Function('module','exports',runtime.outputFiles[0].text)(executable,executable.exports);
 const render=(props={ambient:true})=>{
   let view;
   do{dirty=false;cursor=0;view=executable.exports.TrakBotGuideMascot(props);effects.splice(0).forEach(fn=>fn());}while(dirty);
   return view;
 };
 const presence=()=>render()['data-presence'];
 assert.equal(presence(),'awake');
 advance(38_000);assert.equal(presence(),'asleep');
 window.dispatchEvent(new Event('pointerdown'));assert.equal(presence(),'waking');
 advance(640);assert.equal(presence(),'awake');
 advance(124_360);assert.equal(presence(),'leaving');
 advance(880);assert.equal(presence(),'parked');
 window.dispatchEvent(new Event('pointermove'));assert.equal(presence(),'returning');
 advance(820);assert.equal(presence(),'awake');
 document.hidden=true;document.dispatchEvent(new Event('visibilitychange'));advance(180_000);
 document.hidden=false;document.dispatchEvent(new Event('visibilitychange'));assert.equal(presence(),'returning');
 advance(820);assert.equal(presence(),'awake');
 for(const pose of ['point-left','point-right']){
   render({pose});assert(JSON.stringify(render({pose:'idle'})).includes('data-retract'));
   advance(360);assert(!JSON.stringify(render({pose:'idle'})).includes('data-retract'));
 }
 unmoving=true;
 assert.equal(presence(),'awake');advance(180_000);assert.equal(presence(),'awake');assert.equal(timers.size,0);
 render({pose:'point-left'});assert(!JSON.stringify(render({pose:'idle'})).includes('data-retract'));
 console.log('TrakBot: sleeps/wakes, leaves/returns, stows both arms, stays active without movement');
}finally{
 for(const hook of hooks)hook?.cleanup?.();
 Date.now=original.date;globalThis.setTimeout=original.set;globalThis.clearTimeout=original.clear;
 globalThis.window=original.window;globalThis.document=original.document;
 delete globalThis.__trakMotionTest;
}

const {existsSync}=await import('node:fs');
const {chromium}=await import('playwright');
// Developer machines can run logic without a browser. CI installs Chromium for
// the browser suite and also checks the actual computed animation/geometry here.
if(existsSync(chromium.executablePath())){
 const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 try{
  const bundle=await build({stdin:{sourcefile:'motion-fixture.tsx',loader:'tsx',resolveDir:process.cwd(),
   contents:`import React from 'react';import{createRoot}from'react-dom/client';
    import{TrakBotGuideMascot}from'./web/src/trakbotGuideMascot.tsx';
    import{applyTrakBotStill}from'./web/src/trakbotMotion.ts';
    const root=createRoot(document.getElementById('mascot'));
    window.show=(pose,ambient)=>root.render(<TrakBotGuideMascot pose={pose} ambient={ambient}/>);
    window.still=applyTrakBotStill;
    window.show('idle',true);`},bundle:true,jsx:'automatic',platform:'browser',format:'iife',write:false,
   loader:{'.css':'empty'},define:{'process.env.NODE_ENV':'"production"'}});
  for(const viewport of [{width:320,height:568},{width:1440,height:900}]){
   const page=await browser.newPage({viewport,reducedMotion:'no-preference'});
   await page.setContent('<button type="button" aria-label="ТракБот" id="mascot"></button>');
   await page.addStyleTag({content:motion.replace('/trakbot-model02-atlas.webp','data:image/webp;base64,'+atlas.toString('base64'))+
     ' .trakbot-guide-mascot{width:85px;height:85px}'});
   await page.clock.install();
   await page.addScriptTag({content:bundle.outputFiles[0].text});
   await page.locator('[data-presence=awake]').waitFor();
   const button=page.getByRole('button',{name:'ТракБот'});
   const original=await button.boundingBox();
   await page.clock.fastForward(38_000);
   await page.locator('[data-presence=asleep]').waitFor();
   await page.clock.fastForward(87_000);
   const leaving=page.locator('[data-presence=leaving]');
   await leaving.waitFor();
   assert.equal(await leaving.locator('.trakbot-guide-scene').evaluate(e=>getComputedStyle(e).animationName),'trak-guide-depart');
   assert.equal(await page.locator('.trakbot-guide-arm').count(),0);
   await page.clock.fastForward(880);
   await page.locator('[data-presence=parked]').waitFor();
   await page.mouse.move(110,110);
   const returning=page.locator('[data-presence=returning]');
   await returning.waitFor();
   assert.equal(await returning.locator('.trakbot-guide-scene').evaluate(e=>getComputedStyle(e).animationName),'trak-guide-return');
   assert.deepEqual(await button.boundingBox(),original,'launcher never moves away from its click target');
   await page.clock.fastForward(820);
   await page.evaluate(()=>window.show('point-right',false));
   await page.locator('[data-pose=point-right]').waitFor();
   await page.evaluate(()=>window.show('idle',false));
   const arm=page.locator('[data-retract=point-right]');
   await arm.waitFor();
   assert.equal(await arm.evaluate(e=>getComputedStyle(e).animationName),'trak-guide-stow');
   await page.clock.fastForward(360);
   assert.equal(await arm.count(),0);
   await page.evaluate(()=>{window.still(true);window.show('idle',true);});
   await page.clock.fastForward(130_000);
   assert.equal(await page.locator('.trakbot-guide-scene').evaluate(e=>getComputedStyle(e).animationName),'none');
   await button.focus();
   assert.equal(await button.evaluate(e=>document.activeElement===e),true);
   await page.close();
  }
  console.log('TrakBot: browser motion state and stable launcher at 320px and 1440px');
 }finally{await browser.close();}
}else if(process.env.REQUIRE_TRAKBOT_BROWSER==='1')throw new Error('Required TrakBot Chromium binary is missing');
else console.log('TrakBot Chromium check skipped: no installed browser binary');
