import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inventory,partition,parseIndex} from './test-server-shards.mjs';
import {fileURLToPath} from 'node:url';
test('all actual server test files are assigned once with no empty shard',()=>{
  const files=inventory(fileURLToPath(new URL('../server/test',import.meta.url)));
  assert.ok(files.length>=4);
  const shards=partition(files,4);
  assert.deepEqual(shards.flat().sort(),files);
  assert.equal(new Set(shards.flat()).size,files.length);
  assert.ok(Math.max(...shards.map(s=>s.length))-Math.min(...shards.map(s=>s.length))<=1);
  assert.deepEqual(partition([...files].reverse(),4),shards);
});
test('invalid inputs fail closed',()=>{
  for(const args of [[undefined,'4'],['4','4'],['-1','4'],['0','0'],['0','2.5']])
    assert.throws(()=>parseIndex(...args));
  assert.deepEqual(parseIndex('3','4'),[3,4]);
  assert.throws(()=>partition(['a','a'],2));
  assert.throws(()=>partition(['a'],2));
  assert.throws(()=>partition([],1));
});
