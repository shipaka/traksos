import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createAutokontinentReader} from '../src/services/autokontinent.ts';
import {createOriginalLookup,retail} from '../src/services/shopOriginals.ts';

const oe={id:'local',category:'light',article:'001-023',brand:'MAN',price:210000,active:true,inStock:false};
const cross={partId:'2',brand:'DT',article:'3.12345',name:'Фонарь',cost:100000};
test('OE request accepts priced crosses even when the original has no offers',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'shop-oe-'));
  try{
    const auth=join(dir,'fixture');
    await writeFile(auth,'Authorization: Basic dGVzdDp0ZXN0',{mode:0o600});
    const seen:string[]=[];
    const lookup=createOriginalLookup(createAutokontinentReader(auth,async input=>{
      const url=new URL(String(input));
      seen.push(url.search);
      const offer={part_id:2,brand_name:'DT',part_code:'3.12345',part_name:'Фонарь',
        price:1000,quantity:'2',warehouse_id:10,package:1,currency_name:'RUB'};
      return Response.json(url.pathname.endsWith('part.json')?
        [{part_id:1,part_code:'001023',brand_name:'MAN'},{part_id:3,part_code:'001023',brand_name:'Volvo'}]:
        [offer,{...offer,price:2000},{...offer,price:0},{...offer,quantity:'0',price:100},
          {...offer,price:80,package:2},{...offer,price:1,currency_name:'USD'}]);
    }));
    assert.deepEqual((await lookup([])).quotes,[]);
    const {quotes,failed}=await lookup([oe,oe]);
    assert.deepEqual(seen,['?part_code=001-023','?part_id=1&show_cross=true']);
    assert.equal(failed,false);
    assert.deepEqual(quotes,[{brand:'DT',article:'3.12345',name:'Фонарь',category:'light',price:120000,
      oeArticle:oe.article,oeBrand:'MAN',original:false,productId:null}]);
    assert.equal(retail(10003),12004);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('never send ambiguous matches to price search and retry temporary errors',async()=>{
  let calls=0;
  const seed={brand:'MAN',article:'001023',partId:'1',description:null};
  const lookup=createOriginalLookup({search:async()=>++calls===1?[seed,seed]:[seed],withCrosses:async()=>{
    if(calls===2)throw new Error('test');
    return [cross,{...cross,brand:'MAN',article:'001023',partId:'1'}];
  }},()=>calls*31000);
  assert.deepEqual((await lookup([oe])).quotes,[]);
  // Different number formatting is the same cache entry.
  assert.deepEqual((await lookup([{...oe,article:'001023'}])).quotes,[]);
  calls=1;
  const retry=createOriginalLookup({search:async()=>[seed],withCrosses:async()=>{
    if(++calls===2)throw new Error('test');
    return [cross,{...cross,brand:'MAN',article:'001023',partId:'1'}];
  }});
  assert.equal((await retry([oe])).failed,true);
  const page=await retry([oe]);
  assert.equal(page.quotes[0].productId,oe.id);
  assert.equal(page.quotes[0].price,210000);
  assert.equal(page.quotes[1].price,120000);
});

test('priced quotes bind to an exact catalog category as well as brand and article',async()=>{
  const second={...oe,id:'other-seed',category:'electric',article:'001024',active:false,price:0};
  const localLight={...oe,id:'light-cross',brand:cross.brand,article:cross.article,price:160000};
  const localElectric={...localLight,id:'electric-cross',category:'electric',price:180000};
  const unrelated={...localLight,id:'unrelated-cross',category:'fuel',price:220000};
  const lookup=createOriginalLookup({
    search:async n=>[{brand:'MAN',article:n,partId:n==='001-023'?'1':'3',description:null}],
    withCrosses:async()=>[cross],
  });
  const {quotes}=await lookup([oe,second],async()=>[localLight,localElectric,unrelated]);
  assert.deepEqual(quotes.map(q=>[q.category,q.productId,q.price]),[
    ['light','light-cross',160000],['electric','electric-cross',180000],
  ]);
});


test('ambiguous duplicate local SKU is not presented as an exact purchasable quote',async()=>{
  const local={...oe,id:'one',brand:cross.brand,article:cross.article,price:160000};
  const lookup=createOriginalLookup({
    search:async n=>[{brand:'MAN',article:n,partId:'1',description:null}],withCrosses:async()=>[cross],
  });
  const {quotes}=await lookup([oe],async()=>[local,{...local,id:'two',price:170000}]);
  assert.equal(quotes.length,1);
  assert.equal(quotes[0].productId,null);
  assert.equal(quotes[0].price,120000);
});
