import type {Db} from '../db/index.ts';
import {OrderLocationQuoteStore} from './orderLocationQuoteStore.ts';
import {calculateCanonicalLocationTariff} from './orderLocationCanonicalTariff.ts';
import {createLocationPolicies} from './orderLocationPolicies.ts';
import {OrderLocationProposalStore,type LocationIssueScope,type LocationIssueCommand} from './orderLocationProposalStore.ts';
import {OrderLocationDecisionStore,type LocationDecisionScope} from './orderLocationDecisionStore.ts';
import {OrderLocationReadStore} from './orderLocationReadStore.ts';
import type {LocationDecisionCommand} from '../domain/orderLocationDecisionHistory.ts';

/** Explicit internal construction only; no HTTP mount or default enable.
 * Preparation and issuance are distinct transactions, so retrying issuance
 * revalidates the original immutable quote instead of minting another one.
 * Full financial proof and canonical apply writer are intentionally absent. */
export function createOrderLocationWorkflow(db:Db,enabled=false){
  const quotes=new OrderLocationQuoteStore(db,calculateCanonicalLocationTariff,enabled);
  const policies=createLocationPolicies(quotes.read);
  const proposals=new OrderLocationProposalStore(db,policies.issue,enabled);
  const decisions=new OrderLocationDecisionStore(db,policies.decision,enabled);
  const current=new OrderLocationReadStore(db,policies.decision,enabled);
  return Object.freeze({
    prepare:(s:LocationIssueScope,c:LocationIssueCommand)=>quotes.prepare(s,c),
    issue:(s:LocationIssueScope,c:LocationIssueCommand)=>proposals.issue(s,c),
    record:(s:LocationDecisionScope,c:LocationDecisionCommand)=>decisions.record(s,c),
    read:(s:LocationIssueScope)=>current.read(s),
    applyAvailable:false as const,
  });
}
