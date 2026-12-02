// Actual browser API module; synthetic sockets, tickets and timers only.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';
import { chromium, devices } from 'playwright';

const origin = 'https://realtime-client.test';
const source = await readFile(new URL('../web/src/api.ts', import.meta.url), 'utf8');
const { code } = await transform(source, {
  loader: 'ts', format: 'esm', target: 'chrome69', define: { __API_URL__: '""' },
});
const browser = await chromium.launch();

async function scenario(name, run) {
  const ctx = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' });
  try {
    await ctx.route('**/*', route => {
      const url = route.request().url();
      if (url === origin + '/') return route.fulfill({ contentType:'text/html', body:'<!doctype html>' });
      if (url === origin + '/api-module.js') return route.fulfill({ contentType:'text/javascript', body:code });
      return route.abort();
    });
    const page = await ctx.newPage();
    await page.goto(origin + '/');
    await page.evaluate(async () => {
      const nativeTimeout = window.setTimeout.bind(window);
      let online = true, timerId = 0;
      const timers = new Map(), sockets = [], requests = [], events = [];
      Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>online});
      window.setTimeout = (fn, delay) => {
        const id=++timerId; timers.set(id,{fn,delay}); return id;
      };
      window.clearTimeout = id => timers.delete(id);
      Math.random=()=>0.5;
      class FakeSocket {
        constructor(url){this.url=url;this.readyState=0;sockets.push(this);}
        close(){this.readyState=2;}
        open(){this.readyState=1;this.onopen?.({});}
        message(value){this.onmessage?.({data:JSON.stringify(value)});}
        closed(){this.readyState=3;this.onclose?.({});}
      }
      window.WebSocket=FakeSocket;
      window.fetch=(url,init)=>new Promise(resolve=>requests.push({url,init,resolve}));
      const api=await import('/api-module.js');
      api.setToken('synthetic-A');
      api.onEvent(e=>events.push(e.type));
      const tick=()=>new Promise(resolve=>nativeTimeout(resolve,0));
      const until=async predicate=>{
        for(let i=0;i<100;i++){if(predicate())return;await tick();}
        throw new Error('synthetic state not reached');
      };
      window.h={
        api,requests,sockets,events,timers,tick,until,
        network(value){online=value;window.dispatchEvent(new Event(value?'online':'offline'));},
        async ticket(index, value='x'.repeat(43)){
          requests[index].resolve(new Response(JSON.stringify({ticket:value}),{status:200}));
          await tick();await tick();
        },
        retry(){return [...timers.entries()].find(([,t])=>t.delay<30_000 || t.delay>30_000);},
        fire(id){const t=timers.get(id);if(!t)throw new Error('missing timer');timers.delete(id);t.fn();},
      };
    });
    await run(page);
    console.log('PASS', name);
  } finally { await ctx.close(); }
}

try {
  await scenario('offline invalidates unresolved ticket even after same-token online', async page=>{
    const result=await page.evaluate(async()=>{
      const h=window.h;
      h.api.connectWs();await h.until(()=>h.requests.length===1);
      h.network(false);h.network(true);
      await h.until(()=>h.requests.length===2);
      await h.ticket(1);await h.until(()=>h.sockets.length===1);
      h.sockets[0].open();
      await h.ticket(0);
      return {sockets:h.sockets.length,events:h.events,requests:h.requests.length};
    });
    assert.deepEqual(result,{sockets:1,events:['connection_restored'],requests:2});
  });
  await scenario('old socket open/message/close cannot affect replacement with same bearer', async page=>{
    const result=await page.evaluate(async()=>{
      const h=window.h;
      h.api.connectWs();await h.ticket(0);await h.until(()=>h.sockets.length===1);
      const old=h.sockets[0];old.open();h.network(false);h.network(true);
      await h.until(()=>h.requests.length===2);
      await h.ticket(1);await h.until(()=>h.sockets.length===2);
      const current=h.sockets[1];current.open();old.open();old.message({type:'old'});
      old.closed();current.message({type:'current'});
      return {events:h.events,timers:h.timers.size,requests:h.requests.length,current:current.readyState};
    });
    assert.deepEqual(result,{events:['connection_restored','connection_restored','current'],timers:0,requests:2,current:1});
  });
  await scenario('same-generation replacement also fences the previous socket identity',async page=>{
    const result=await page.evaluate(async()=>{
      const h=window.h;
      h.api.connectWs();await h.ticket(0);await h.until(()=>h.sockets.length===1);
      const old=h.sockets[0];old.open();old.close();
      h.api.connectWs();await h.until(()=>h.requests.length===2);
      await h.ticket(1);await h.until(()=>h.sockets.length===2);
      const current=h.sockets[1];current.open();old.open();old.message({type:'old'});
      old.closed();current.message({type:'current'});
      return {events:h.events,timers:h.timers.size,current:current.readyState};
    });
    assert.deepEqual(result,{events:['connection_restored','connection_restored','current'],timers:0,current:1});
  });
  await scenario('listener logout stops delivery to subsequent listeners',async page=>{
    const result=await page.evaluate(async()=>{
      const h=window.h, seen=[];
      h.api.onEvent(e=>{if(e.type==='private')h.api.setToken(null);});
      h.api.onEvent(e=>seen.push(e.type));
      h.api.connectWs();await h.ticket(0);await h.until(()=>h.sockets.length===1);
      h.sockets[0].open();h.sockets[0].message({type:'private'});
      return {seen,token:h.api.getToken()};
    });
    assert.deepEqual(result,{seen:['connection_restored'],token:null});
  });
  await scenario('old retry callback cannot clear the new generation retry timer',async page=>{
    const result=await page.evaluate(async()=>{
      const h=window.h;
      h.api.connectWs();await h.ticket(0);await h.until(()=>h.sockets.length===1);
      h.sockets[0].closed();
      const [,old]=h.retry();
      h.network(false);h.network(true);await h.until(()=>h.requests.length===2);
      await h.ticket(1);await h.until(()=>h.sockets.length===2);
      h.sockets[1].closed();
      const [freshId]=h.retry();old.fn();
      const retained=h.timers.has(freshId);
      h.fire(freshId);await h.until(()=>h.requests.length===3);
      return {retained,requests:h.requests.length};
    });
    assert.deepEqual(result,{retained:true,requests:3});
  });
  await scenario('short-lived successful upgrades preserve increasing bounded backoff',async page=>{
    const result=await page.evaluate(async()=>{
      const h=window.h, delays=[];
      h.api.connectWs();
      for(let i=0;i<8;i++){
        await h.until(()=>h.requests.length===i+1);await h.ticket(i);
        await h.until(()=>h.sockets.length===i+1);
        h.sockets[i].open();h.sockets[i].closed();
        const [id,t]=h.retry();delays.push(t.delay);
        // Repeated UI connection calls cannot bypass a pending retry.
        h.api.connectWs();if(h.requests.length!==i+1)throw Error('bypassed backoff');
        if(i!==7)h.fire(id);
      }
      return delays;
    });
    assert.deepEqual(result,[875,1750,3500,7000,14000,28000,28000,28000]);
  });
  await scenario('malformed ticket never creates socket and requests retry',async page=>{
    const result=await page.evaluate(async()=>{
      const h=window.h;h.api.connectWs();await h.ticket(0,'invalid');
      await h.until(()=>Boolean(h.retry()));
      return {sockets:h.sockets.length,delay:h.retry()[1].delay};
    });
    assert.deepEqual(result,{sockets:0,delay:875});
  });

  await scenario('managed scope change pauses delivery before the next confirmed profile',async page=>{
    const result=await page.evaluate(async()=>{
      const h=window.h;
      h.api.setRealtimeProfileScope('scope-a');h.api.connectWs();
      await h.ticket(0);await h.until(()=>h.sockets.length===1);
      const old=h.sockets[0];old.open();
      h.api.setRealtimeProfileScope(null);
      old.open();old.message({type:'old'});old.closed();
      h.api.connectWs();await h.tick();
      const paused=h.requests.length;
      h.api.setRealtimeProfileScope('scope-b');h.api.connectWs();
      await h.until(()=>h.requests.length===2);
      await h.ticket(1);await h.until(()=>h.sockets.length===2);
      h.sockets[1].open();h.sockets[1].message({type:'current'});
      return {paused,events:h.events,requests:h.requests.length};
    });
    assert.deepEqual(result,{paused:1,events:['connection_restored','connection_restored','current'],requests:2});
  });
  await scenario('managed offline recovery requires fresh confirmation even with same bearer',async page=>{
    const result=await page.evaluate(async()=>{
      const h=window.h;
      h.api.setRealtimeProfileScope('scope-a');h.api.connectWs();
      const epoch=h.api.getRealtimeProfileEpoch();
      h.network(false);h.network(true);await h.tick();
      await h.ticket(0);await h.tick();
      const paused={requests:h.requests.length,sockets:h.sockets.length};
      const nextEpoch=h.api.getRealtimeProfileEpoch();
      h.api.setRealtimeProfileScope('scope-a');h.api.connectWs();
      await h.until(()=>h.requests.length===2);
      await h.ticket(1);await h.until(()=>h.sockets.length===1);
      return {paused,advanced:nextEpoch>epoch,requests:h.requests.length,sockets:h.sockets.length};
    });
    assert.deepEqual(result,{paused:{requests:1,sockets:0},advanced:true,requests:2,sockets:1});
  });
  await scenario('managed same-bearer ABA requires a new profile and rejects old socket',async page=>{
    const result=await page.evaluate(async()=>{
      const h=window.h;
      h.api.setRealtimeProfileScope('scope-a');h.api.connectWs();
      await h.ticket(0);await h.until(()=>h.sockets.length===1);
      const old=h.sockets[0];old.open();
      const epoch=h.api.getRealtimeProfileEpoch();
      h.api.setToken('synthetic-B');h.api.setToken('synthetic-A');
      h.api.connectWs();old.open();old.message({type:'old'});old.closed();
      await h.tick();
      const paused=h.requests.length;
      h.api.setRealtimeProfileScope('scope-a');h.api.connectWs();
      await h.until(()=>h.requests.length===2);
      await h.ticket(1);await h.until(()=>h.sockets.length===2);
      h.sockets[1].open();
      return {paused,advanced:h.api.getRealtimeProfileEpoch()===epoch+2,events:h.events};
    });
    assert.deepEqual(result,{paused:1,advanced:true,events:['connection_restored','connection_restored']});
  });
} finally { await browser.close(); }
