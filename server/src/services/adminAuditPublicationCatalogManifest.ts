// Pinned to reviewed candidate docs/sql/admin_audit_publication.sql at
// 83483c21b9853a0b4bb150afe9f84d4f4165b93f. No live grants or deployment.
export const publicationFunctions=[
  {name:'admin_audit_publication_approval_guard',args:'',digest:'cb9129f3591967a33cf69161a5df7bd1659bc1fcc7f999406f6fa4342f60d640',owner:'guardOwner',caller:null,output:null},
  {name:'admin_audit_register_publication',args:'text,uuid,bigint,name,text,text,jsonb,jsonb,bigint',digest:'90358720caf5c3d5d1891b097bd0bca9007439f1a36f707243765918ba703af9',owner:'registerOwner',caller:'approver',output:'approved_generation'},
  {name:'admin_audit_revoke_publication',args:'text,uuid,bigint',digest:'7b438308419538caff96667cda58eef6ef89187b165947c8f2afe7730292a7c3',owner:'revokeOwner',caller:'approver',output:'revoked_generation'},
  {name:'admin_audit_publish_disabled',args:'text,uuid,bigint,text,text,jsonb,jsonb,bigint',digest:'9e1afc96e94e2481c4f1c5f3478a1f635ba1ead94bf57634034ad51ba830cfa6',owner:'publishOwner',caller:'publisher',output:'generation'},
  {name:'admin_audit_publication_current',args:'text,uuid,bigint,text,text,jsonb,jsonb,bigint',digest:'0a8a88dbb00594fee7343a414a25703674150fb704943bbbeaee1803a94cadb5',owner:'readOwner',caller:'publisher',output:'matches'}
] as const;
export const publicationRoleKinds=['auditor','publisher','approver','registerOwner','revokeOwner',
  'publishOwner','readOwner','guardOwner','tableOwner','runtime'] as const;
export type PublicationRoleKind=typeof publicationRoleKinds[number];
export type PublicationRoles=Record<PublicationRoleKind,string>;

const binding={login_name:'name',login_oid:'oid',deployment:'text',owner_id:'uuid',enabled:'bool'} as const;
export const publicationTables={
  admin_audit_publisher_binding:binding,
  admin_audit_publication_approver_binding:binding,
  admin_audit_publication_approval:{deployment:'text',expected_generation:'int8',owner_id:'uuid',key_id:'text',
    fingerprint:'text',window:'jsonb',attestation:'jsonb',expires_ms:'int8',approver_name:'name',approver_oid:'oid',
    publisher_name:'name',publisher_oid:'oid',revoked:'bool'}
} as const;
export const publicationColumns=Object.entries(publicationTables).flatMap(([table_name,columns])=>
  Object.entries(columns).map(([column_name,type_name])=>({table_name,column_name,type_name,
    has_default:column_name==='enabled'||column_name==='revoked'})));
const key=(table_name:string,kind:string,columns:string[],ref_table:string|null=null,ref_columns:string[]|null=null)=>
  ({table_name,kind,columns,ref_table,ref_columns});
const bindingKeys=(t:string)=>[key(t,'p',['login_name']),key(t,'u',['login_oid']),
  key(t,'f',['deployment'],'admin_audit_control',['deployment'])];
export const publicationKeys=[
  ...bindingKeys('admin_audit_publisher_binding'),...bindingKeys('admin_audit_publication_approver_binding'),
  key('admin_audit_publication_approval','p',['deployment','expected_generation']),
  key('admin_audit_publication_approval','f',['deployment'],'admin_audit_control',['deployment']),
  key('admin_audit_publication_approval','f',['deployment','key_id'],'admin_audit_trusted_key',['deployment','key_id'])
];
export const publicationCheckCounts=[
  {table_name:'admin_audit_publisher_binding',n:0},{table_name:'admin_audit_publication_approver_binding',n:0},
  {table_name:'admin_audit_publication_approval',n:6}
];
export const publicationGuards=[
  {name:'admin_audit_publication_approval_guard_row',signature:'public.admin_audit_publication_approval_guard()',type:27},
  {name:'admin_audit_publication_approval_no_truncate',signature:'public.admin_audit_control_receipt_immutable()',type:34}
] as const;

// Column grants for nonlogin function owners. Row locks need UPDATE on at
// least one column, even where the candidate function only reads/locks rows.
// These are an explicit candidate policy, not grants applied to a database.
const bindingCols=Object.keys(binding);
const approvalCols=Object.keys(publicationTables.admin_audit_publication_approval);
const controlCols=['deployment','owner_id','generation','enabled','key_id','window','attestation'];
const keyCols=['deployment','key_id','fingerprint','enabled'];
const bindingNames=['admin_audit_publisher_binding','admin_audit_publication_approver_binding'];
type Grant={role_kind:PublicationRoleKind;table_name:string;column_name:string;privilege:'SELECT'|'INSERT'|'UPDATE'};
const grants:Grant[]=[];
const allow=(role_kind:PublicationRoleKind,table_name:string,columns:readonly string[],privilege:Grant['privilege'])=>{
  for(const column_name of columns)grants.push({role_kind,table_name,column_name,privilege});
};
for(const kind of ['registerOwner','publishOwner','readOwner'] as const){
  for(const t of bindingNames)allow(kind,t,bindingCols,'SELECT');
  allow(kind,'admin_audit_control',controlCols,'SELECT');
  allow(kind,'admin_audit_trusted_key',keyCols,'SELECT');
}
for(const t of bindingNames)allow('registerOwner',t,['enabled'],'UPDATE');
allow('registerOwner','admin_audit_control',['generation'],'UPDATE');
allow('registerOwner','admin_audit_trusted_key',['enabled'],'UPDATE');
allow('registerOwner','admin_audit_publication_approval',approvalCols.filter(c=>c!=='revoked'),'INSERT');
allow('registerOwner','admin_audit_publication_approval',['deployment','expected_generation'],'SELECT');
for(const t of bindingNames)allow('revokeOwner',t,bindingCols,'SELECT');
allow('revokeOwner','admin_audit_publication_approver_binding',['enabled'],'UPDATE');
allow('revokeOwner','admin_audit_publication_approval',
  ['deployment','owner_id','expected_generation','approver_name','approver_oid','revoked'],'SELECT');
allow('revokeOwner','admin_audit_publication_approval',['revoked'],'UPDATE');
for(const t of bindingNames)allow('publishOwner',t,['enabled'],'UPDATE');
allow('publishOwner','admin_audit_control',['generation','window','attestation'],'UPDATE');
allow('publishOwner','admin_audit_trusted_key',['enabled'],'UPDATE');
allow('publishOwner','admin_audit_publication_approval',approvalCols,'SELECT');
allow('publishOwner','admin_audit_publication_approval',['revoked'],'UPDATE');
allow('readOwner','admin_audit_publication_approval',approvalCols,'SELECT');
// Runtime can read the prior control/key tables, not new publication tables.
allow('runtime','admin_audit_control',controlCols,'SELECT');
allow('runtime','admin_audit_trusted_key',keyCols,'SELECT');
export const publicationColumnGrants:readonly Grant[]=grants;
