// #394: local operator export only. No HTTP endpoint or public APK download yet.
import { writeFile, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createDb } from '../db/index.ts';
import { config } from '../config.ts';
import { readPublishedDtc, buildDriverDtcSnapshot } from '../domain/sharedDtcCatalog.ts';
async function main() {
  const destination = process.argv[2];
  if (!destination) throw new Error('Usage: tsx src/ops/exportSharedDtc.ts <output.json>');
  const db = await createDb(config.databaseUrl);
  const temporary = destination + '.' + randomUUID() + '.tmp';
  try {
    const records = await readPublishedDtc(db,['driver']);
    const snapshot = buildDriverDtcSnapshot(records);
    await writeFile(temporary,JSON.stringify(snapshot)+'\n',{flag:'wx',mode:0o600});
    await rename(temporary,destination);
    console.log('Driver DTC snapshot: '+records.length+' records, SHA-256 '+snapshot.sha256);
  } finally {
    await rm(temporary,{force:true});
    await db.close();
  }
}
main().catch(e=>{ console.error(e); process.exitCode=1; });
