import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// Offline editorial triage. Neither input identifies a publishable card-to-image pair.
const [coveragePath,svgPath]=process.argv.slice(2);
if(!coveragePath||!svgPath) throw Error('Pass the offline editorial coverage JSON and SVG readability JSON');
const read=path=>JSON.parse(readFileSync(path,'utf8'));
const c=read(coveragePath),s=read(svgPath);
assert.equal(c.status,'offline-structural-audit');
assert.equal(c.publicationReady,0);
assert.equal(c.rightsAssessment,'not-run');
assert.equal(c.vehicleFitmentAssessment,'not-run');
assert.equal(c.packets,c.checked.length+c.blocked.length);
assert.equal(c.unambiguousCanonicalRecords,c.groups.reduce((n,x)=>n+x.records,0));
assert.deepEqual(s.widths,[288,358,760]);
assert.equal(s.thresholdCssPx,12);
assert.ok(s.assets>0&&s.assets<=c.localIllustrationFiles);
assert.equal(s.results.length,s.assets*s.widths.length);

const assets=new Map();
for(const row of s.results){
  assert.ok(s.widths.includes(row.width));
  const result=assets.get(row.name)??new Map();
  assert.ok(!result.has(row.width),'repeated result: '+row.name);
  result.set(row.width,row);
  assets.set(row.name,result);
}
assert.equal(assets.size,s.assets);
for(const result of assets.values())assert.ok(s.widths.every(width=>result.has(width)));
const requiresReview=row=>!!row.error||!row.textNodes||row.outsideViewBox>0||row.underThreshold>0;
const visual=Object.fromEntries(s.widths.map(width=>{
  const rows=s.results.filter(r=>r.width===width);const sizes=rows.map(r=>r.minCssFontPx).filter(Number.isFinite);
  return [width,{assets:rows.length,smallLabels:rows.filter(r=>r.underThreshold>0).length,
    outside:rows.filter(r=>r.outsideViewBox>0).length,unmeasurable:rows.filter(r=>r.error||!r.textNodes).length,
    minimum: sizes.length?Math.min(...sizes):null}];
}));
const ordered=[...assets].map(([asset,result])=>{
  const m=result.get(288),d=result.get(760);
  return {asset,priority:requiresReview(d)?'review-full-size-first':requiresReview(m)?'mobile-caption-and-enlarge':'editorial-review',
    mobileSmallest:m.minCssFontPx??null};
}).sort((a,b)=>(a.mobileSmallest??-1)-(b.mobileSmallest??-1)||a.asset.localeCompare(b.asset,'en'));

console.log(JSON.stringify({publicationReady:0,assessment:'separate inventory; no card-to-image equivalence',
  coverage:{packets:c.packets,cards:c.unambiguousCanonicalRecords,groups:c.groups.length,
    imageTextSections:c.unambiguousCanonicalRecords-c.sectionsNotBilingual.illustrations,
    localImageFiles:c.localIllustrationFiles,missing:c.sectionsNotBilingual,blocked:c.blocked.length,collisions:c.collisions.length},
  visual,firstVisualReview:ordered.slice(0,12),reviewQueue:ordered},null,2));
