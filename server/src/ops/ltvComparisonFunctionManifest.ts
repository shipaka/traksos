// Exact candidate Q/R/S function bodies extracted from pinned Git blobs.
// No runtime data. Refresh only through independent code/release review.
export const ltvComparisonFunctionManifest = [
  {
    "name": "read_ltv_comparison_pin",
    "signature": "ltv_security.read_ltv_comparison_pin(jsonb,text)",
    "argNames": [
      "p_scope",
      "p_digest"
    ],
    "resultType": "jsonb",
    "language": "sql",
    "body": "\n select jsonb_build_object('scope',scope,'observationDigest',observation_digest,\n 'generation',generation::text,'validUntilMs',valid_until_ms,'reviewRevision',review_revision,\n 'reviewDigest',review_digest,'reviewCount',review_count,'inventoryRevision',inventory_revision,\n 'inventoryDigest',inventory_digest,'memberCount',member_count,'revenueCount',revenue_count,'costCount',cost_count)\n from ltv_security.current_ltv_comparison\n where scope_id=p_scope->>'scopeId' and scope=p_scope and observation_digest=p_digest\n",
    "source": "docs/sql/ltv_comparison_read_candidate.sql",
    "sourceBlob": "04f275b8774b84822c625cd55fdf43a5060408af"
  },
  {
    "name": "read_ltv_comparison_reviews",
    "signature": "ltv_security.read_ltv_comparison_reviews(jsonb,text,text,integer)",
    "argNames": [
      "p_scope",
      "p_digest",
      "p_revision",
      "p_limit"
    ],
    "resultType": "jsonb",
    "language": "sql",
    "body": "\n select review_rows from ltv_security.current_ltv_comparison\n where scope_id=p_scope->>'scopeId' and scope=p_scope and observation_digest=p_digest\n and review_revision=p_revision and p_limit between 1 and 2001 and review_count<p_limit\n",
    "source": "docs/sql/ltv_comparison_read_candidate.sql",
    "sourceBlob": "04f275b8774b84822c625cd55fdf43a5060408af"
  },
  {
    "name": "read_ltv_comparison_inventory",
    "signature": "ltv_security.read_ltv_comparison_inventory(jsonb,text,text,integer,integer,integer)",
    "argNames": [
      "p_scope",
      "p_digest",
      "p_revision",
      "p_members",
      "p_revenue",
      "p_costs"
    ],
    "resultType": "jsonb",
    "language": "sql",
    "body": "\n select inventory from ltv_security.current_ltv_comparison\n where scope_id=p_scope->>'scopeId' and scope=p_scope and observation_digest=p_digest\n and inventory_revision=p_revision and p_members between 1 and 5001 and p_revenue between 1 and 20001\n and p_costs between 1 and 20001 and p_revenue+p_costs<=20002\n and member_count<p_members and revenue_count<p_revenue and cost_count<p_costs\n",
    "source": "docs/sql/ltv_comparison_read_candidate.sql",
    "sourceBlob": "04f275b8774b84822c625cd55fdf43a5060408af"
  },
  {
    "name": "next_ltv_comparison_generation",
    "signature": "ltv_security.next_ltv_comparison_generation(text,bigint)",
    "argNames": [
      "p_scope_id",
      "p_expected"
    ],
    "resultType": "bigint",
    "language": "plpgsql",
    "body": "\ndeclare previous_generation bigint;\nbegin\n  if p_scope_id is null or p_scope_id !~ '^[A-Za-z0-9_.:-]{1,128}$'\n    or p_expected is null or p_expected<0\n    or current_setting('transaction_isolation')<>'read committed' or pg_is_in_recovery()\n  then raise exception 'invalid comparison transaction'; end if;\n  perform pg_advisory_xact_lock(hashtextextended('ltv-comparison-v1:'||p_scope_id,0));\n  select coalesce(max(generation),0) into previous_generation\n    from ltv_security.ltv_comparison_events where scope_id=p_scope_id;\n  if previous_generation<>p_expected then\n    raise exception 'stale comparison generation' using errcode='40001';\n  end if;\n  if previous_generation=9223372036854775807 then raise exception 'comparison generation exhausted'; end if;\n  return previous_generation+1;\nend;\n",
    "source": "docs/sql/ltv_comparison_writer_candidate.sql",
    "sourceBlob": "9c61d1632fa94fe7669cdec5fd3de5cd20f12437"
  },
  {
    "name": "select_ltv_comparison",
    "signature": "ltv_security.select_ltv_comparison(text,bigint,text,text)",
    "argNames": [
      "p_scope_id",
      "p_expected",
      "p_bundle_id",
      "p_selection_ref"
    ],
    "resultType": "bigint",
    "language": "plpgsql",
    "body": "\ndeclare next_generation bigint;\ndeclare a ltv_security.ltv_comparison_attestations%rowtype;\nbegin\n  if p_bundle_id is null or p_bundle_id !~ '^[A-Za-z0-9_.:-]{1,128}$'\n    or p_selection_ref is null or p_selection_ref !~ '^[A-Za-z0-9_.:-]{1,128}$'\n  then raise exception 'invalid comparison selection'; end if;\n  next_generation:=ltv_security.next_ltv_comparison_generation(p_scope_id,p_expected);\n  select att.* into a from ltv_security.ltv_comparison_attestations att\n    join ltv_security.ltv_comparison_bundles b on b.bundle_id=att.bundle_id and b.scope_id=att.scope_id\n    where att.bundle_id=p_bundle_id and att.scope_id=p_scope_id\n      and att.reviewed_at<=clock_timestamp()\n      and att.valid_until_ms>floor(extract(epoch from clock_timestamp())*1000)\n      and jsonb_array_length(b.review_rows)=att.review_count\n      and jsonb_array_length(b.inventory->'members')=att.member_count\n      and jsonb_array_length(b.inventory->'revenue')=att.revenue_count\n      and jsonb_array_length(b.inventory->'costs')=att.cost_count\n      and not exists(select 1 from ltv_security.ltv_comparison_attestation_revocations r where r.bundle_id=att.bundle_id)\n      and not exists(select 1 from ltv_security.ltv_comparison_events e where e.bundle_id=att.bundle_id);\n  if not found then raise exception 'comparison bundle not selectable'; end if;\n  insert into ltv_security.ltv_comparison_events(scope_id,generation,bundle_id,review_ref,\n    review_digest,inventory_digest,review_count,member_count,revenue_count,cost_count,valid_until_ms)\n  values(p_scope_id,next_generation,a.bundle_id,p_selection_ref,a.review_digest,a.inventory_digest,\n    a.review_count,a.member_count,a.revenue_count,a.cost_count,a.valid_until_ms);\n  return next_generation;\nend;\n",
    "source": "docs/sql/ltv_comparison_writer_candidate.sql",
    "sourceBlob": "9c61d1632fa94fe7669cdec5fd3de5cd20f12437"
  },
  {
    "name": "stop_ltv_comparison",
    "signature": "ltv_security.stop_ltv_comparison(text,bigint,text)",
    "argNames": [
      "p_scope_id",
      "p_expected",
      "p_stop_ref"
    ],
    "resultType": "bigint",
    "language": "plpgsql",
    "body": "\ndeclare next_generation bigint;\nbegin\n  if p_stop_ref is null or p_stop_ref !~ '^[A-Za-z0-9_.:-]{1,128}$'\n  then raise exception 'invalid comparison stop'; end if;\n  next_generation:=ltv_security.next_ltv_comparison_generation(p_scope_id,p_expected);\n  insert into ltv_security.ltv_comparison_events(scope_id,generation,review_ref)\n  values(p_scope_id,next_generation,p_stop_ref);\n  return next_generation;\nend;\n",
    "source": "docs/sql/ltv_comparison_writer_candidate.sql",
    "sourceBlob": "9c61d1632fa94fe7669cdec5fd3de5cd20f12437"
  },
  {
    "name": "lock_ltv_comparison_ingress",
    "signature": "ltv_security.lock_ltv_comparison_ingress(text)",
    "argNames": [
      "p_scope_id"
    ],
    "resultType": "void",
    "language": "plpgsql",
    "body": "\nbegin\n  if p_scope_id is null or p_scope_id !~ '^[A-Za-z0-9_.:-]{1,128}$'\n    or current_setting('transaction_isolation')<>'read committed' or pg_is_in_recovery()\n  then raise exception 'invalid comparison transaction'; end if;\n  perform pg_advisory_xact_lock(hashtextextended('ltv-comparison-v1:'||p_scope_id,0));\nend;\n",
    "source": "docs/sql/ltv_comparison_ingress_candidate.sql",
    "sourceBlob": "d550e459575163e95dc1e4da71b5c64d6a59dd68"
  },
  {
    "name": "publish_ltv_comparison_bundle",
    "signature": "ltv_security.publish_ltv_comparison_bundle(text,text,jsonb,text,text,text,jsonb,jsonb)",
    "argNames": [
      "p_scope_id",
      "p_bundle_id",
      "p_scope",
      "p_digest",
      "p_review_revision",
      "p_inventory_revision",
      "p_reviews",
      "p_inventory"
    ],
    "resultType": "void",
    "language": "plpgsql",
    "body": "\nbegin\n  perform ltv_security.lock_ltv_comparison_ingress(p_scope_id);\n  if p_scope is null or jsonb_typeof(p_scope)<>'object'\n    or (p_scope->>'scopeId') is distinct from p_scope_id\n    or p_bundle_id is null or p_bundle_id !~ '^[A-Za-z0-9_.:-]{1,128}$'\n    or p_digest is null or p_digest !~ '^[0-9a-f]{64}$'\n    or p_review_revision is null or p_review_revision !~ '^[A-Za-z0-9_.:-]{1,128}$'\n    or p_inventory_revision is null or p_inventory_revision !~ '^[A-Za-z0-9_.:-]{1,128}$'\n    or p_reviews is null or jsonb_typeof(p_reviews)<>'array'\n    or p_inventory is null or jsonb_typeof(p_inventory)<>'object'\n    or (p_inventory->'scope') is distinct from p_scope\n    or (p_inventory->>'revision') is distinct from p_inventory_revision\n  then raise exception 'invalid comparison package'; end if;\n  -- Q enforces size, array and row limits. No replacement or silent retry.\n  insert into ltv_security.ltv_comparison_bundles(bundle_id,scope_id,scope,observation_digest,\n    review_revision,inventory_revision,review_rows,inventory)\n  values(p_bundle_id,p_scope_id,p_scope,p_digest,p_review_revision,p_inventory_revision,p_reviews,p_inventory);\nend;\n",
    "source": "docs/sql/ltv_comparison_ingress_candidate.sql",
    "sourceBlob": "d550e459575163e95dc1e4da71b5c64d6a59dd68"
  },
  {
    "name": "attest_ltv_comparison_bundle",
    "signature": "ltv_security.attest_ltv_comparison_bundle(text,text,text,text,text,bigint)",
    "argNames": [
      "p_scope_id",
      "p_bundle_id",
      "p_ref",
      "p_review_digest",
      "p_inventory_digest",
      "p_valid_until_ms"
    ],
    "resultType": "void",
    "language": "plpgsql",
    "body": "\ndeclare b ltv_security.ltv_comparison_bundles%rowtype;\ndeclare reviewed timestamptz;\nbegin\n  perform ltv_security.lock_ltv_comparison_ingress(p_scope_id);\n  if p_bundle_id is null or p_bundle_id !~ '^[A-Za-z0-9_.:-]{1,128}$'\n    or p_ref is null or p_ref !~ '^[A-Za-z0-9_.:-]{1,128}$'\n    or p_review_digest is null or p_review_digest !~ '^[0-9a-f]{64}$'\n    or p_inventory_digest is null or p_inventory_digest !~ '^[0-9a-f]{64}$'\n  then raise exception 'invalid comparison attestation'; end if;\n  select * into b from ltv_security.ltv_comparison_bundles\n    where bundle_id=p_bundle_id and scope_id=p_scope_id;\n  if not found then raise exception 'comparison package unavailable'; end if;\n  reviewed:=clock_timestamp();\n  if p_valid_until_ms is null or p_valid_until_ms<=floor(extract(epoch from reviewed)*1000)\n    or p_valid_until_ms>8640000000000000\n  then raise exception 'invalid comparison expiry'; end if;\n  insert into ltv_security.ltv_comparison_attestations(bundle_id,scope_id,attestation_ref,\n    review_digest,inventory_digest,review_count,member_count,revenue_count,cost_count,valid_until_ms,reviewed_at)\n  values(b.bundle_id,b.scope_id,p_ref,p_review_digest,p_inventory_digest,\n    jsonb_array_length(b.review_rows),jsonb_array_length(b.inventory->'members'),\n    jsonb_array_length(b.inventory->'revenue'),jsonb_array_length(b.inventory->'costs'),\n    p_valid_until_ms,reviewed);\nend;\n",
    "source": "docs/sql/ltv_comparison_ingress_candidate.sql",
    "sourceBlob": "d550e459575163e95dc1e4da71b5c64d6a59dd68"
  },
  {
    "name": "revoke_ltv_comparison_bundle",
    "signature": "ltv_security.revoke_ltv_comparison_bundle(text,text,text)",
    "argNames": [
      "p_scope_id",
      "p_bundle_id",
      "p_ref"
    ],
    "resultType": "boolean",
    "language": "plpgsql",
    "body": "\ndeclare prior text;\nbegin\n  perform ltv_security.lock_ltv_comparison_ingress(p_scope_id);\n  if p_bundle_id is null or p_bundle_id !~ '^[A-Za-z0-9_.:-]{1,128}$'\n    or p_ref is null or p_ref !~ '^[A-Za-z0-9_.:-]{1,128}$'\n  then raise exception 'invalid comparison revocation'; end if;\n  if not exists(select 1 from ltv_security.ltv_comparison_attestations\n      where bundle_id=p_bundle_id and scope_id=p_scope_id)\n  then raise exception 'comparison attestation unavailable'; end if;\n  select revocation_ref into prior from ltv_security.ltv_comparison_attestation_revocations\n    where bundle_id=p_bundle_id;\n  if found then\n    if prior=p_ref then return false; end if;\n    raise exception 'comparison already revoked';\n  end if;\n  insert into ltv_security.ltv_comparison_attestation_revocations(bundle_id,revocation_ref,revoked_at)\n  values(p_bundle_id,p_ref,clock_timestamp());\n  return true;\nend;\n",
    "source": "docs/sql/ltv_comparison_ingress_candidate.sql",
    "sourceBlob": "d550e459575163e95dc1e4da71b5c64d6a59dd68"
  }
] as const;
