import type {Db,Queryable} from '../db/index.ts';
import type {SettingsService} from './settings.ts';
import {compareTariffCandidate} from '../domain/structuredTariffAudit.ts';
import {ECONOMIC_AUDIENCES,compareOfferBinding,type StoredOffer} from '../domain/tariffOfferBinding.ts';
import {verifyTariffReference,type TariffReferenceTrust} from '../domain/signedTariffReference.ts';

// Server-internal, intentionally not mounted. The caller must enforce live admin
// authorization and provide trust/material from an independent deployment source.
export class TariffReferenceAuditService {
  constructor(private db:Db,private settings:SettingsService,private now:()=>Date=()=>new Date()){}
  async report(envelope:unknown,trust:TariffReferenceTrust|null){
    const read=async(q:Queryable,consistency:'repeatable_read'|'advisory_non_atomic')=>{
      const at=this.now();
      const verified=verifyTariffReference(envelope,trust,at);
      if(verified.status!=='verified')return {referenceStatus:verified.status,comparison:null,consistency};
      const current=await this.settings.readUncached(q);
      const comparison=compareTariffCandidate(current,verified.reference,at);
      const offerBindings=[];
      for(const audience of ECONOMIC_AUDIENCES){
        const row=await q.one<StoredOffer>(
          'select id, audience, version, effective_at, published_at, body, url, summary from offers where audience=$1 and effective_at <= $2 order by effective_at desc, published_at desc limit 1',
          [audience,at]);
        offerBindings.push(compareOfferBinding(audience,row,verified.offerBindings?.find(x=>x.audience===audience)));
      }
      const bindingStatus=offerBindings.some(x=>x.status==='different')?'different':offerBindings.every(x=>x.status==='matching_stored_record'&&x.externalContent==='not_referenced')?'matching_stored_records':'incomplete';
      return {
        referenceStatus:verified.status,
        approvalRef:verified.reference.approvalRef,
        effectiveAt:verified.reference.effectiveAt,
        expiresAt:verified.expiresAt,
        digest:verified.digest,
        asOf:at.toISOString(),consistency,comparison,offerBindings,bindingStatus,
        taxCoverage:'not_assessed' as const,
        // A signature proves integrity under the configured key, not legal validity.
        legalValidity:'not_assessed' as const,
      };
    };
    if(this.db.driver!=='pg')return read(this.db,'advisory_non_atomic');
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read, read only');
      return read(q,'repeatable_read');
    });
  }
}
