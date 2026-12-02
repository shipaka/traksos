import type {Db} from '../db/index.ts';
import type {TariffAdminHttpDeps} from '../http/consultTariffAdminRoutes.ts';
import {createConsultTariffAdminIngress,type ConsultTariffAdminIngressPolicy} from '../http/consultTariffAdminIngress.ts';
import {ConsultSpecialtyTariffApproval} from './consultSpecialtyTariffApproval.ts';
import {ConsultTariffConfirmation} from './consultTariffConfirmation.ts';
import {createConsultTariffAdminAdmission,type ConsultTariffAdminAdmissionPolicy} from './consultTariffAdminAdmission.ts';
import {approvedConsultTariffFromSettings,consultTariffApprovalConfig,type ConsultTariffApprovalConfig} from './consultSpecialtyApprovedTariff.ts';

type Providers=Readonly<{db:Db;auth:TariffAdminHttpDeps['auth']}>;
type Settings=Readonly<{enabled?:boolean;production:boolean;sandbox:boolean;
  /** Explicit release gates, not claims that this module can verify deployment. */
  auditAndGrantPrivilegesReady:boolean;ingressAndLogRedactionReady:boolean;persistentAdmissionReady:boolean;
  tariff:ConsultTariffApprovalConfig;confirmationTtlSeconds:number;admission:ConsultTariffAdminAdmissionPolicy;
  ingress:ConsultTariffAdminIngressPolicy}>;
/** Candidate composition only. No router registration and no SQL at construction.
 * One immutable config and the same T instance serve Q redemption and V issue.
 * Actual ingress, admission schema and deployment gates are mandatory external work. */
export function composeConsultTariffAdmin(p:Providers,c:Settings){
  if(c.enabled!==true||c.production!==true||c.sandbox!==false||p.db.driver!=='pg'||
    c.auditAndGrantPrivilegesReady!==true||c.ingressAndLogRedactionReady!==true||c.persistentAdmissionReady!==true||
    typeof p.auth?.authenticate!=='function'||
    !c.tariff||!consultTariffApprovalConfig(c.tariff)||!Number.isInteger(c.confirmationTtlSeconds)||
    c.confirmationTtlSeconds<15||c.confirmationTtlSeconds>120)return null;
  const tariff=Object.freeze({enabled:true,specialties:Object.freeze([...c.tariff.specialties]),approvers:Object.freeze([...c.tariff.approvers])});
  const reserve=createConsultTariffAdminAdmission(p.db,tariff.approvers,c.admission,true);
  const secureRequest=createConsultTariffAdminIngress(c.ingress);
  if(!reserve||!secureRequest)return null;
  const confirmation=new ConsultTariffConfirmation(p.db,{enabled:true,approvers:tariff.approvers,ttlSeconds:c.confirmationTtlSeconds});
  const service=new ConsultSpecialtyTariffApproval(p.db,tariff,true,confirmation);
  const deps:TariffAdminHttpDeps=Object.freeze({
    auth:p.auth,service,confirmation,
    reserve,
    secureRequest
  });
  return Object.freeze({deps,preflight:secureRequest.preflight,approvedTariff:approvedConsultTariffFromSettings(tariff)});
}
