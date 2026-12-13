import { readFileSync } from "node:fs";
function verify(index,archive,prev,graphic){
 const lines=index.trim().split(/\n/);
 const fail=(condition,why)=>{if(!condition)throw Error(why)};
 fail(lines.shift()==="fc\tspn\tfmi_options\tgroup\tsection_print_page","header");
 const expectedPages=[272,278,294,304,318,328,338,347,349,357,365], groups=new Set(), forward=new Map(), reverse=new Map();
 lines.forEach((line,i)=>{
  const [fc,spn,fmis,group,page,...rest]=line.split("\t");
  fail(!rest.length&&/^\d+$/.test(fc)&&/^\d+$/.test(spn)&&/^\d+(,\d+)*$/.test(fmis)&&Number(page)===expectedPages[i],"row");
  groups.add(group);fail(!forward.has(fc),"duplicate FC"); const exact=fmis.split(",");
  fail(exact.every((f,j)=>+f>=0&&+f<=31&&(!j||+f>+exact[j-1])),"FMI range/order");
  forward.set(fc,exact.map(f=>spn+":"+f));
  for(const f of exact){const key=spn+":"+f;fail(!reverse.has(key),"duplicate SPN/FMI");reverse.set(key,fc);}
 });
 fail(lines.length===11&&groups.size===6&&reverse.size===149,"counts");
 const full=[...reverse].map(([pair,fc])=>fc+":"+pair), archiveSet=new Set(archive);
 fail(archiveSet.size===149&&full.every(x=>archiveSet.has(x)),"archived edition parity");
 const prior=new Set(prev);fail(prior.size===239&&[...reverse.keys()].every(x=>!prior.has(x)),"prior overlap");
 let lookups=0;
 for(const [fc,pairs] of forward)for(const p of pairs){fail(reverse.get(p)===fc,"forward lookup");fail(forward.get(reverse.get(p)).includes(p),"reverse lookup");lookups+=2;}
 fail(!reverse.has("37:21")&&!reverse.has("177:1"),"false exact match");
 fail(/<svg[^>]*viewBox="0 0 288 366"/.test(graphic)&&[...groups].every(g=>graphic.includes('data-group="'+g+'"')),"graphic");
 return {families:lines.length,pairs:reverse.size,groupCount:groups.size,lookups,combined:prior.size+reverse.size};
}
const read=name=>readFileSync(new URL(name,import.meta.url),"utf8");
const archive=read("archive-proof.tsv").trim().split("\n").slice(1).map(row=>row.replaceAll("\t",":"));
const prev=["168:0","168:1","168:4","168:17","168:18","444:0","444:1","444:4","444:17","444:18","158:2","639:2","639:8","639:9","639:14","639:19","639:31","1231:9","1231:14","1321:3","1321:4","1321:5","1321:7","1321:12","3651:2","3651:9","3651:10","3651:11","3651:13","3651:19","3651:31","3654:2","3654:9","3654:10","3654:11","3654:13","3654:19","3654:31","15250:13","20870:9","20870:13","20870:14","20870:19","20874:9","20874:13","20874:14","20874:19","595:13","595:19","5604:9","5604:13","5604:19","5605:13","5605:19","751:2","751:9","751:11","751:12","751:13","751:14","751:19","3652:14","11756:9","11756:10","11756:11","11756:13","11756:31","2911:9","2911:11","2911:12","2911:13","2911:14","2911:19","2913:9","2913:13","2913:19","1121:13","1121:19","15264:13","15264:19","3653:2","3653:9","3653:10","3653:11","3653:13","3653:19","3653:31","3656:2","3656:9","3656:10","3656:11","3656:13","3656:19","3656:31","752:2","752:3","752:4","752:5","752:8","752:12","752:13","752:14","4050:9","4050:13","4050:19","630:13","630:14","630:31","561:13","561:19","562:13","562:19","563:9","563:13","563:19","577:9","577:13","577:19","2912:9","2912:13","2912:19","70:9","70:13","70:19","521:13","521:19","2917:13","2918:9","2918:13","2918:19","1088:9","1088:13","1088:19","597:9","597:13","597:14","597:19","116:9","116:13","116:14","116:19","118:9","118:13","118:18","118:19","8484:9","8484:13","8484:19","603:9","603:13","603:19","91:9","91:13","91:19","29:9","29:13","29:19","559:13","559:19","559:20","117:9","117:13","117:18","117:19","904:9","904:13","904:19","190:9","190:13","190:19","723:9","723:13","723:19","1846:12","1846:13","1846:19","518:11","518:12","518:14","188:1","188:9","188:13","188:19","6395:13","10294:13","10294:14","2432:13","2432:19","512:13","512:19","7828:12","7828:13","7828:19","7830:9","7830:13","7830:19","1483:12","1483:13","1483:19","905:13","905:19","906:13","906:19","907:13","907:19","908:13","908:19","1571:12","629:0","629:1","629:8","629:9","629:10","629:11","629:12","629:13","629:14","629:18","629:19","629:20","629:21","609:9","609:12","609:19","628:2","628:11","628:12","628:13","628:14","628:31","127:1","127:3","127:4","127:5","127:6","127:13","127:18","127:20","127:21"];
console.log(verify(read("index.tsv"),archive,prev,read("lookup.svg")));
