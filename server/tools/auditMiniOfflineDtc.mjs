// Usage (server/): MINI_DTC_AUDIT_DATABASE_URL=... node --import tsx tools/auditMiniOfflineDtc.mjs 'kind=truck&make=Example&model=T1&year=2013&variant=V1'
// Use a read-only PostgreSQL credential against a staging snapshot. No keys or published text are emitted.
// Repeat the argument (up to 25 exact scopes). Omit generation to select an empty generation only.
import {createDb} from '../src/db/index.ts';
import {readPublishedDtc, OfflineDtcSourceOverflow} from '../src/domain/sharedDtcCatalog.ts';
import {buildMiniOfflineDtcPack, parseMiniOfflineDtcScope} from '../src/domain/miniOfflineDtcPack.ts';

async function main(){
  const url=process.env.MINI_DTC_AUDIT_DATABASE_URL;
  const args=process.argv.slice(2);
  if(!url||!args.length||args.length>25){
    console.error('Укажите отдельный URL PostgreSQL и от 1 до 25 точных комплектаций.');
    process.exitCode=2;
    return;
  }
  let scopes;
  try { scopes=args.map(raw=>parseMiniOfflineDtcScope(new URLSearchParams(raw))); }
  catch { console.error('Некорректная комплектация.'); process.exitCode=2; return; }
  const db=await createDb(url);
  try{
    if(db.driver!=='pg')throw new Error('Expected PostgreSQL');
    const findings=await db.tx(async q=>{
      await q.exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      await q.exec("SET LOCAL statement_timeout = '5s'");
      const entries=[];
      for(const scope of scopes){
        try {
          const rows=await readPublishedDtc(q,['driver'],{audience:'driver',vehicle:scope,exactOfflineVehicle:true});
          const pack=buildMiniOfflineDtcPack(rows,scope,'00000000-0000-0000-0000-000000000000',Date.now());
          entries.push({scope,status:'eligible',records:pack.records.length,bytes:Buffer.byteLength(JSON.stringify(pack),'utf8')});
        } catch(e) {
          if(e instanceof OfflineDtcSourceOverflow || e?.status===409) entries.push({scope,status:'too_large'});
          else if(e?.status===404) entries.push({scope,status:'no_eligible_labels'});
          else throw e;
        }
      }
      return entries;
    });
    console.log(JSON.stringify(findings,null,2));
  } finally { await db.close(); }
}

main().catch(()=>{console.error('Не удалось проверить покрытие на указанном снимке PostgreSQL.');process.exitCode=2;});
