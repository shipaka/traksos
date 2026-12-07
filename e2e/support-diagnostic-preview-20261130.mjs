// Actual React preview, synthetic metadata only; no real support/account requests.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';

const sample={screen:'order_detail',platform:'web',buildSha:'a'.repeat(40),
  capturedAt:'2026-11-30T04:00:00.000Z',category:'network',
  requestId:'12345678-1234-4123-8123-123456789abc'};
const bundle=await build({
  stdin:{contents:`
    import React,{useState} from 'react';
    import {createRoot} from 'react-dom/client';
    import {flushSync} from 'react-dom';
    import {SupportDiagnosticPreview} from './web/src/screens/supportDiagnosticPreview.tsx';
    import {makeSupportDiagnosticDraft,supportDiagnosticPayload} from './web/src/screens/supportDiagnosticDraft.ts';
    function App(){
      const [draft,setDraft]=useState(()=>makeSupportDiagnosticDraft(${JSON.stringify(sample)}));
      const [approved,setApproved]=useState(null);
      const [disabled,setDisabled]=useState(false);
      window.__replace=raw=>flushSync(()=>setDraft(makeSupportDiagnosticDraft(raw)));
      window.__disable=value=>flushSync(()=>setDisabled(value));
      window.__reset=raw=>flushSync(()=>{setApproved(null);setDraft(makeSupportDiagnosticDraft(raw));});
      return <><SupportDiagnosticPreview draft={draft} approved={approved}
        onApprovalChange={setApproved} disabled={disabled}/>
        <output data-testid="payload">{JSON.stringify(supportDiagnosticPayload(draft,approved))}</output></>;
    }
    createRoot(document.getElementById('root')).render(<App/>);
  `,resolveDir:process.cwd(),sourcefile:'support-preview-entry.tsx',loader:'tsx'},
  bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
});
const browser=await chromium.launch();
try{
  for(const width of [390,1440]){
    const page=await browser.newPage({viewport:{width,height:844},locale:'ru-RU'});
    const requests=[],errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',async route=>{requests.push(route.request().url());await route.abort();});
    try{
      await page.setContent('<html lang="ru"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="root"></div></body></html>');
      await page.addScriptTag({content:bundle.outputFiles[0].text});
      const checkbox=page.getByRole('checkbox',{name:'Приложить указанные технические сведения'});
      const payload=page.getByTestId('payload');
      async function expectPayload(expected){
        await page.waitForFunction(expected=>document.querySelector('[data-testid=payload]')?.textContent===JSON.stringify(expected),expected);
        assert.deepEqual(JSON.parse(await payload.textContent()),expected);
      }
      await checkbox.waitFor();
      assert.equal(await checkbox.isChecked(),false);
      await expectPayload({consent:false});
      for(const text of ['Карточка заявки','Веб',sample.buildSha,sample.capturedAt,'Связь',sample.requestId]){
        await page.getByText(text,{exact:true}).waitFor();
      }
      await checkbox.check();await expectPayload({consent:true,...sample});
      await checkbox.uncheck();await expectPayload({consent:false});
      await checkbox.check();await expectPayload({consent:true,...sample});
      // Same values, new capture: old approval must not carry over.
      await page.evaluate(raw=>window.__replace(raw),sample);
      assert.equal(await checkbox.isChecked(),false);
      await expectPayload({consent:false});
      const {requestId,...without}=sample;
      await page.evaluate(raw=>window.__replace(raw),without);
      assert.equal(await page.getByText(requestId,{exact:true}).count(),0);
      await checkbox.check();await expectPayload({consent:true,...without});
      // Busy state disables consent editing; transport remains external.
      await page.evaluate(()=>window.__disable(true));
      assert.equal(await checkbox.isDisabled(),true);
      await page.evaluate(()=>window.__disable(false));
      await checkbox.uncheck();await expectPayload({consent:false});
      // Simulated account/ticket reset explicitly clears previous approval.
      await checkbox.check();
      await page.evaluate(raw=>window.__reset(raw),sample);
      assert.equal(await checkbox.isChecked(),false);
      await expectPayload({consent:false});
      await page.evaluate(raw=>window.__replace(raw),{...sample,url:'https://example.invalid/?token=synthetic-secret'});
      await page.getByText('Технические сведения недоступны. Обращение можно отправить без них.',{exact:true}).waitFor();
      assert.equal(await checkbox.count(),0);
      await expectPayload({consent:false});
      assert.equal((await page.locator('body').innerText()).includes('synthetic-secret'),false);
      assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
    }finally{await page.close();}
  }
}finally{await browser.close();}
console.log('Support diagnostic preview: desktop/mobile consent and privacy checks passed');
