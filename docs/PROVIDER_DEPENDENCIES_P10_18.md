# P10-18 — external dependency review (candidate)

Related: #353, #338, #335, #339, #337, #376.

## Boundary

The domain projection is not a second accounting ledger, a provider health check,
a live registry or a failover controller. A trusted server-side inventory adapter
must supply expected provider keys and verified metadata. No user request can
certify that evidence. The proposed freshness and expiry thresholds are policy
inputs, not approved defaults.

## Sources and next integration

- Existing config and provider adapters identify configured SMS, push, invoices,
  mock payments and optional AI. Configuration alone proves neither live health
  nor a valid contract. Infrastructure, telephony, parts and insurance need
  confirmed inventory sources; missing entries must remain explicit.
- Contract and recovery metadata need an authorized source, immutable evidence
  references and recorded review dates. Do not copy credentials, contract text
  or customer data into the review DTO.
- Actual expenses stay in #376 and the canonical finance source. Link exact
  accountingKey/serviceKey/currency scopes; a shared scope cannot be allocated
  to multiple providers or summed without an approved attribution rule.
- Recovery exercise evidence is historical and cannot certify present service
  availability. A recorded alternative is not authority to switch or spend.
  #335/#337 remain the source of recovery and financial reconciliation rules.

## Before enabling

Agree the inventory, criticality and ownership matrix, retention, thresholds,
access grants and source adapters. Integrate with existing owner workspace
rather than inventing another navigation section. Read-only server ACL must
deny preview/sandbox accounts, recheck current owner and scope grants, and
redact all evidence references. Test PostgreSQL reads, browser/Android and
exact CI. No automatic provider activation, failover or spending.

This branch contains only the domain projection and synthetic tests; it does not
change configured integrations, activate a new service, or deploy.
