// Internal audit only. No DB, API, publication or diagnostic commands.
import {readFileSync} from 'node:fs';
import {HINO_WORKSHOP_REFERENCE_FILES,buildHinoWorkshopReferences} from '../domain/hinoWorkshopReferences.ts';
import {HINO_EQUIPMENT_FILES,buildHinoEquipmentReferences} from '../domain/hinoEquipmentReferences.ts';
import {auditHinoEvidence} from '../domain/hinoEvidenceAudit.ts';
const paths=[...new Set([...HINO_EQUIPMENT_FILES,...HINO_WORKSHOP_REFERENCE_FILES.map(f=>'server/data/dtc-candidates/'+f)])];
const files=new Map(paths.map(file=>[file,readFileSync(new URL('../../../'+file,import.meta.url),'utf8')]));
const workshop=buildHinoWorkshopReferences(new Map(HINO_WORKSHOP_REFERENCE_FILES.map(f=>[f,files.get('server/data/dtc-candidates/'+f)!])));
const equipment=buildHinoEquipmentReferences(files);
console.log(JSON.stringify(auditHinoEvidence(workshop,equipment),null,2));
