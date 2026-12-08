// Offline-only independent diagnostic interoperability inventory. No device I/O.
import {readFileSync,statSync} from "node:fs";
import {createHash} from "node:crypto";
function parseHex(input) {
  if(typeof input!=="string"||input.length>16*1024*1024)throw Error("HEX input limit");
  let base=0,eof=false,total=0; const records=[];
  for(const [i,raw] of input.split(/\r?\n/).entries()){
    const s=raw.trim(); if(!s)continue;
    const err=m=>{throw Error("HEX line "+(i+1)+": "+m)};
    if(eof)err("data after EOF");
    if(!/^:[0-9a-fA-F]+$/.test(s)||s.length<11||s.length%2!==1)err("invalid record");
    const a=Uint8Array.from(s.slice(1).match(/../g),x=>parseInt(x,16));
    if(a.length!==a[0]+5||a.reduce((x,y)=>x+y,0)%256!==0)err("length/checksum");
    const n=a[0],off=a[1]*256+a[2],type=a[3],data=a.slice(4,-1);
    if(type===0){
      if(off+n>65536||base+off+n>0x100000000)err("address overflow");
      total+=n;if(total>4*1024*1024)err("data limit");
      if(n)records.push({address:base+off,data});
    }else{
      const expected={1:0,2:2,3:4,4:2,5:4}[type];
      if(expected===undefined||off!==0||n!==expected)err("unsupported/malformed record");
      if(type===1)eof=true;
      if(type===2||type===4)base=(data[0]*256+data[1])*(type===2?16:65536);
    }
  }
  if(!eof||!records.length)throw Error("missing EOF or data");
  records.sort((a,b)=>a.address-b.address);
  const groups=[];
  for(const r of records){
    let g=groups[groups.length-1];
    if(g&&r.address<g.end)throw Error("overlapping records");
    if(!g||r.address!==g.end){g={address:r.address,end:r.address,parts:[]};groups.push(g)}
    g.parts.push(r.data);g.end+=r.data.length;
  }
  return groups.map(g=>{const data=new Uint8Array(g.end-g.address);let pos=0;for(const p of g.parts){data.set(p,pos);pos+=p.length}return {address:g.address,data}});
}
function scan(segments,mapped=true){
  const found=[];let truncated=false;
  const re=/\*(?:66[8a]|60[5689abc]|65[0-2b]|6d[abc]|1939)(?:[A-Za-z0-9_&+# .%-]{0,156})|(?:J1939|J1587|J1708|ISO27145|ISO11992|LEOBD29|ArbId error|Wrong cable|Invalid argument|Invalid command|No response to ECU init)/gi;
  const add=(s,address,step,encoding)=>{
    for(const m of s.matchAll(re)){
      if(found.length>=1024){truncated=true;break}
      found.push({address:address+m.index*step,encoding,text:m[0].trimEnd(),literalPointers:[]});
    }
  };
  for(const seg of segments){
    for(const step of [1,2])for(let phase=0;phase<step;phase++){
      const parts=[];let part="";
      for(let i=phase;i+step<=seg.data.length;i+=step){
        const b=seg.data[i];part+=b>=32&&b<=126&&(step===1||seg.data[i+1]===0)?String.fromCharCode(b):"\0";
        if(part.length>=8192){parts.push(part);part=""}
      }
      parts.push(part);add(parts.join(""),seg.address+phase,step,step===1?"ASCII":"UTF16LE");
    }
  }
  if(mapped){
    const byAddress=new Map();
    for(const x of found){if(!byAddress.has(x.address))byAddress.set(x.address,[]);byAddress.get(x.address).push(x)}
    for(const seg of segments){
      const dv=new DataView(seg.data.buffer,seg.data.byteOffset,seg.data.byteLength);
      for(let i=(4-seg.address%4)%4;i+4<=seg.data.length;i+=4){
        for(const x of byAddress.get(dv.getUint32(i,true))||[]){
          if(x.literalPointers.length<32)x.literalPointers.push(seg.address+i);
          else x.pointerListTruncated=true;
        }
      }
    }
  }
  return {addressKind:mapped?"Intel HEX load address":"raw file offset",segments:segments.length,bytes:segments.reduce((n,x)=>n+x.data.length,0),truncated,findings:found,warning:"Static string/literal candidates only; not instruction references, verified commands, routing, or authorization to transmit."};
}
function selfTest(){
  const rec=(t,off,data)=>{const a=[data.length,off>>8,off&255,t,...data];a.push((-a.reduce((x,y)=>x+y,0))&255);return ":"+a.map(x=>x.toString(16).padStart(2,"0")).join("")};
  const eof=rec(1,0,[]),ext=rec(4,0,[8,0]),seg=rec(2,0,[0x12,0x34]);
  const asc=s=>Array.from(s,x=>x.charCodeAt(0));
  const check=(v,m)=>{if(!v)throw Error(m)};
  const bad=(f,m)=>{let ok=false;try{f()}catch{ok=true}check(ok,m)};
  const lines=[ext,rec(0,0x100,asc("*66A_1_250")),rec(0,0x10a,asc("_EXAMPLE\0")),rec(0,0x200,[0,1,0,8]),eof];
  let p=parseHex(lines.join("\n"));let out=scan(p);
  check(p.length===2,"sparse and adjacent merge");
  check(out.findings.some(x=>x.text==="*66A_1_250_EXAMPLE"&&x.address===0x08000100&&x.literalPointers.includes(0x08000200)),"string and pointer");
  check(parseHex([seg,rec(0,1,[3]),eof].join("\n"))[0].address===0x12341,"segment address");
  bad(()=>parseHex(lines.slice(0,-1).join("\n")),"EOF");
  bad(()=>parseHex([...lines,rec(0,0,[1])].join("\n")),"after EOF");
  bad(()=>parseHex([ext,rec(0,0,[1]),rec(0,0,[1]),eof].join("\n")),"overlap");
  bad(()=>parseHex([ext,":010000000100",eof].join("\n")),"checksum");
  bad(()=>parseHex([ext,rec(6,0,[]),eof].join("\n")),"record type");
  bad(()=>parseHex([ext,rec(0,65535,[1,2]),eof].join("\n")),"overflow");
  const raw=Uint8Array.from([255,...asc("J1939").flatMap(x=>[x,0]),0]);
  out=scan([{address:0,data:raw}],false);
  check(out.findings.some(x=>x.encoding==="UTF16LE"&&x.address===1&&x.text==="J1939"&&x.literalPointers.length===0),"UTF16LE odd offset");
  check(!scan(parseHex([ext,rec(0,0,asc("J19")),rec(0,5,asc("39")),eof].join("\n"))).findings.length,"no string across hole");
  check(scan([{address:0,data:Uint8Array.from(asc("J1939\0".repeat(1025)))}],false).truncated,"bounded findings");
  return 12;
}
try {
 const [mode,path,...rest]=process.argv.slice(2);
 if(mode==="--self-test"&&!path){console.log("PASS: "+selfTest()+" synthetic checks");}
 else {
  if(!["--hex","--raw"].includes(mode)||!path||rest.length)throw Error("usage: node autocom_static_inventory.mjs --hex FILE.hex | --raw FILE.dll | --self-test");
  const limit=mode==="--hex"?16*1024*1024:4*1024*1024;
  const st=statSync(path);if(!st.isFile()||st.size>limit)throw Error("invalid file or size limit");
  const bytes=readFileSync(path);if(bytes.length>limit)throw Error("size limit");
  const segments=mode==="--hex"?parseHex(bytes.toString("utf8")):[{address:0,data:bytes}];
  const result=scan(segments,mode==="--hex");result.sha256=createHash("sha256").update(bytes).digest("hex");
  console.log(JSON.stringify(result,null,2));
 }
} catch(e){console.error(e.message);process.exitCode=1;}
