import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const root=new URL('../../../',import.meta.url);
const manifest=JSON.parse(readFileSync(new URL('manifest.json',import.meta.url),'utf8'));
assert.equal(manifest.sources.length,14);
assert.equal(manifest.files.length,61);
assert.equal(new Set(manifest.files.map(x=>x[0])).size,manifest.files.length);
for (const [path,sha] of manifest.files) {
 const bytes=readFileSync(new URL(path,root));
 assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),sha,path);
}
const rows=path=>readFileSync(new URL('docs/editorial/endurant-xd-hd-acceptance-20261212/'+path,root),'utf8').trimEnd().split('\n').slice(1).map(l=>l.split('\t'));
const cases=rows('acceptance.tsv'),diff=rows('edition-differences.tsv');
assert.equal(cases.length,18); assert.equal(diff.length,173);
assert.ok(diff.every(r=>['Endurant HD','Endurant XD'].includes(r[0])));
assert.equal(new Set(diff.map(r=>r.slice(0,4).join('|'))).size,173);
assert.equal(diff.filter(r=>r[6]==='held-index-chapter-disagreement').length,4);
for (const [path,args] of manifest.runs) {
 execFileSync(path.endsWith('.py')?'python3':process.execPath,[path,...args],{cwd:fileURLToPath(root),stdio:'inherit'});
 console.log('PASS source '+path);
}
console.log('PASS batch: 14 source PRs, 13 source scripts, structural gates for comparison, exact Git blobs');
