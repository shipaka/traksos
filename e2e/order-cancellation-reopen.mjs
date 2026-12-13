// Real React cancellation control, with an isolated synthetic transport.
// No server account, real order or payment is used.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const plugin={
  name:'synthetic-cancellation-transport',
  setup(p){
    p.onResolve({filter:/^\.\.\/(?:api\.ts|ui\.tsx)$/},args=>{
      if(!args.importer.endsWith('/web/src/screens/orderCancellation.tsx'))return;
      return {path:args.path,namespace:'cancel-fixture'};
    });
    p.onLoad({filter:/.*/,namespace:'cancel-fixture'},args=>({
      loader:'js',resolveDir:process.cwd(),
      contents:args.path.endsWith('api.ts')
        ? 'export const getToken=()=>null; export async function post(path,body){window.posts.push({path,body});return {ok:true};}'
        : 'export function useAction(){return {busy:false,run:async fn=>fn()};}'
    }));
  }
};
const bundle=await build({
  stdin:{contents:
    "import {createRoot} from 'react-dom/client';\n"+
    "import {Cancel} from './web/src/screens/orderCancellation.tsx';\n"+
    "window.posts=[];window.done=0;\n"+
    "createRoot(document.getElementById('root')).render(<Cancel id=\"synthetic-order\" status=\"accepted\" consult={location.hash==='#consult'} onDone={()=>window.done++}/>);",
    resolveDir:process.cwd(),loader:'tsx',sourcefile:'cancellation-harness.tsx'},
  bundle:true,platform:'browser',format:'iife',jsx:'automatic',write:false,plugins:[plugin]
});
const browser=await chromium.launch();
try{
  for(const width of [320,390,1440]){
    for(const kind of ['roadside','consult']){
      const ctx=await browser.newContext({viewport:{width,height:800}});
      try{
        const page=await ctx.newPage();
        const errors=[];page.on('pageerror',error=>errors.push(error.message));
        await page.goto('about:blank#'+kind);
        await page.setContent('<!doctype html><html lang="ru"><body><div id="root"></div></body></html>');
        await page.addScriptTag({content:bundle.outputFiles[0].text});
        const open=page.getByRole('button',{name:'Отменить заявку',exact:true});
        const confirm=page.getByRole('button',{name:'Отменить',exact:true});
        const dismiss=page.getByRole('button',{name:'Не отменять',exact:true});
        const first=page.getByRole('button',{name:'Долго ждать',exact:true});
        const second=page.getByRole('button',{name:'Ошибся с заявкой',exact:true});
        await open.click();
        assert.equal(await confirm.isDisabled(),true);
        await first.click();
        assert.equal(await confirm.isEnabled(),true);
        assert.equal(await first.getAttribute('aria-pressed'),'true');
        await dismiss.click();
        assert.equal(await open.evaluate(el=>el===document.activeElement),true,'Focus must return to cancellation trigger');
        await open.click();
        assert.equal(await confirm.isDisabled(),true,'Dismissed reason must not arm a new confirmation');
        assert.equal(await first.getAttribute('aria-pressed'),'false');
        assert.deepEqual(await page.evaluate(()=>window.posts),[]);
        assert.equal(await page.evaluate(()=>window.done),0);
        await second.click();
        await confirm.click();
        await page.waitForFunction(()=>window.done===1);
        assert.deepEqual(await page.evaluate(()=>window.posts),[
          {path:'/api/orders/synthetic-order/cancel',body:{reason:'Ошибся с заявкой'}}
        ]);
        assert.deepEqual(errors,[]);
      }finally{await ctx.close();}
    }
  }
  console.log('PASS cancellation reason resets on dismiss; explicit new confirmation posts only fresh reason');
}finally{await browser.close();}
