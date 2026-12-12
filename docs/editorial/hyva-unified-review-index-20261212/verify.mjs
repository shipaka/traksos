import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
const x=JSON.parse(readFileSync(new URL('./index.json',import.meta.url)));
const directory=process.argv[2];
assert.ok(directory,'Pass a local directory with the four exact JSON snapshots named <PR>.json.');
assert.equal(x.status,'editorial_pointer_no_import');
const expected={},held={},heldRef={},families=new Set;
for(const block of x.blocks){
  const file=readFileSync(join(directory,block.pr+'.json'));
  const hash=createHash('sha1').update('blob '+file.length+'\0').update(file).digest('hex');
  assert.equal(hash,block.blob,'Exact source blob required for #'+block.pr);
  const input=JSON.parse(file),rows=input.rows??input.parts;
  assert.equal(rows.length,block.count);
  for(const a of rows){
    assert.match(a.part,/^[A-Z0-9]{6,14}$/);
    assert.ok(!Object.hasOwn(expected,a.part),'Duplicate Hyva part '+a.part);
    const family=a.family??a.group;
    expected[a.part]={block:block.key,family,page:a.page??a.source_pdf_page};
    families.add(block.key+'/'+family);
  }
  for(const a of input.held??input.hold_identity??[])held[a.part]=block.key;
  for(const a of input.hold??[])heldRef[a.printed_reference]={block:block.key,carrier:a.from,nearby:a.nearby_catalogue_number};
}
assert.equal(Object.keys(expected).length,333);assert.equal(families.size,57);
assert.deepEqual(x.parts,expected);
assert.deepEqual(x.held_identity,held);
assert.deepEqual(x.held_reference,heldRef);
function pointer(raw){
  if(typeof raw!=='string')return null;
  const k=raw.trim();
  if(!/^[A-Za-z0-9]{6,14}$/.test(k))return null;
  const part=k.toUpperCase();
  if(Object.hasOwn(held,part)||Object.hasOwn(heldRef,part))return null;
  const a=Object.hasOwn(x.parts,part)?x.parts[part]:null;
  if(!a)return null;
  const pack=x.blocks.find(t=>t.key===a.block);
  const tail=['Гидравлика кузова','Hyva',a.block,a.family,part];
  return {source:pack.link,page:a.page,web:['ТехБаза','Компоненты',...tail],mini:['Справочники','Узлы',...tail]};
}
for(const [part,a] of Object.entries(x.parts)){
  const found=pointer(part);assert(found);assert.equal(found.page,a.page);
  assert.deepEqual(pointer(' '+part.toLowerCase()+' '),found);
  assert.equal(found.web.at(-1),part);assert.equal(found.mini.at(-1),part);
  assert.equal(found.web.at(-2),a.family);assert.equal(found.mini.at(-2),a.family);
}
for(const id of [...Object.keys(held),...Object.keys(heldRef)])assert.equal(pointer(id),null);
for(const q of ['14750644','14750644Н',14750644,'132600','013326','01332610/01331605','SPN 100','VIN1234',' 013326 10 ','__proto__'])assert.equal(pointer(q),null);
assert.ok(pointer('01332610'));assert.ok(pointer('01332635'));assert.ok(pointer('01332630'));
assert.equal(pointer('01331630'),null);
console.log('PASS 4 blobs, 333 identities, 57 category paths, 666 surface routes, '+Object.keys(held).length+' held IDs and '+Object.keys(heldRef).length+' held reference.');
