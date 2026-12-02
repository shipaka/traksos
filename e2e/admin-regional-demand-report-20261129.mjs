// Standalone synthetic browser regression; no API, credentials or production data.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const bundle=await build({
  stdin:{contents:`
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import {flushSync} from 'react-dom';
    import {AdminRegionalDemandReport} from './web/src/screens/adminRegionalDemandReport.tsx';
    const root=createRoot(document.getElementById('root'));
    window.renderReport=report=>flushSync(()=>root.render(<AdminRegionalDemandReport report={report}/>));
  `,resolveDir:process.cwd(),loader:'tsx'},
  bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
});
const zero={total:0,dispatched:0,awaitingOwner:0,cancelled:0,completed:0,other:0,
  absence:{not_connected:0,temporarily_unavailable:0,no_response:0,offers_withdrawn:0,unknown:0}};
const report={coverage:'partial',asOf:'2026-01-02T03:00:00Z',region:'spb',zone:'spb',service:'electric',pointId:'synthetic',
  demand:{day:{counts:zero,reason:'stored_creation_cohort_only'},night:{counts:null,reason:'cohort_limit'}},
  supply:{scope:'fixed_point_all_hours',history:{expectedBuckets:3,observedBuckets:0,unavailableBuckets:1,missingBuckets:2,zeroNearbyBuckets:0,minNearby:null,maxNearby:null,meanNearby:null}},
  review:{day:{state:'below_review_threshold',recordedAbsences:0},night:{state:'unavailable',recordedAbsences:null},
    pointHistory:{state:'insufficient_samples',incomplete:true},regionalAdequacy:'not_assessed',regionalShortage:'not_confirmed'},
  configuration:{scopeId:'synthetic',radiusKm:30,cadenceSeconds:3600,brand:null,groupTrip:false,cargo:null,maxLocationAgeMs:600000,cashDebtLimit:300000,
    review:{minRecordedAbsences:2,minObservedBuckets:2,minZeroNearbyBuckets:1}}};
const browser=await chromium.launch();
try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<html lang="ru"><body><div id="root"></div></body></html>');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  await page.evaluate(r=>window.renderReport(r),report);
  const day=page.getByRole('region',{name:'Дневные заявки'});
  const night=page.getByRole('region',{name:'Ночные заявки'});
  const point=page.getByRole('region',{name:'Наблюдения контрольной точки'});
  assert.match(await day.innerText(),/Создано заявок: 0/);
  assert.match(await day.innerText(),/не доказывает отсутствие спроса/);
  assert.match(await night.innerText(),/Сократите период/);
  assert.doesNotMatch(await night.innerText(),/Создано заявок: 0/);
  assert.match(await point.innerText(),/Пропущено интервалов: 2/);
  assert.match(await point.innerText(),/Нет измерений численности рядом/);
  assert.doesNotMatch(await point.innerText(),/Минимум рядом: 0/);
  assert.match(await page.getByRole('status').innerText(),/Дефицит в регионе не подтверждён/);
  const observed=structuredClone(report);
  observed.supply.history={expectedBuckets:3,observedBuckets:3,unavailableBuckets:0,missingBuckets:0,zeroNearbyBuckets:3,minNearby:0,maxNearby:0,meanNearby:0};
  observed.review.pointHistory={state:'review_zero_point_samples',incomplete:false};
  await page.evaluate(r=>window.renderReport(r),observed);
  assert.match(await point.innerText(),/Минимум рядом: 0/);
  assert.match(await point.innerText(),/Проверить наблюдения/);
  assert.match(await page.getByRole('status').innerText(),/достаточность исполнителей не оценена/);
  observed.supply.history=null;
  await page.evaluate(r=>window.renderReport(r),observed);
  assert.match(await point.innerText(),/История точки недоступна/);
  assert.doesNotMatch(await point.innerText(),/Минимум рядом/);
  assert.deepEqual(errors,[]);
  console.log('Regional report: synthetic missing/zero/review display checks passed');
}finally{await browser.close();}
