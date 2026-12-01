// Pinned canonical scripts, in dependency order. NOT production migrations.
export const technicalFixtureScripts=[
  {
    "path": "server/fixtures/fleet-technical/20261129_fleet_organization_foundation.sql",
    "gitBlob": "e225852b6285226193b4e7bab5c37a5e46634646"
  },
  {
    "path": "server/fixtures/fleet-technical/20261129_fleet_organization_invitations.sql",
    "gitBlob": "78edd21cc8ff5112007383d220840f1f52b7b869"
  },
  {
    "path": "server/fixtures/fleet-technical/20261129_fleet_organization_vehicle_scope.sql",
    "gitBlob": "002d2e9678afdff4b90db416f93851aeb6348ec2"
  },
  {
    "path": "server/fixtures/fleet-technical/20261129_fleet_organization_vehicle_scope_invalidation.sql",
    "gitBlob": "bcd03d592e3c8222f0cfc24e8fd0f36bf374d0a6"
  },
  {
    "path": "docs/sql/fleet_defect_registry_candidate.sql",
    "gitBlob": "2dc21958191d4398c9cdbd7d0539e719d87e97b4"
  },
  {
    "path": "docs/sql/fleet_defect_photos_candidate.sql",
    "gitBlob": "5653be5ee153ac997f116d71537959bcaffb9d99"
  },
  {
    "path": "docs/sql/fleet_inspection_sheet_candidate.sql",
    "gitBlob": "50ba33a82321910e5a4171cfeed22128d42521ae"
  },
  {
    "path": "docs/sql/fleet_own_catalog_candidate.sql",
    "gitBlob": "a64cee40eb783855ab85ce9dc8dc5b444c7e1f81"
  },
  {
    "path": "docs/sql/fleet_own_stock_candidate.sql",
    "gitBlob": "971b146cae616827289a25b643ef0e0390e999d2"
  },
  {
    "path": "docs/sql/fleet_sheet_demand_candidate.sql",
    "gitBlob": "a1f8405de0b73954946caf2f251fb84de2d163b2"
  },
  {
    "path": "docs/sql/fleet_procurement_candidate.sql",
    "gitBlob": "641456c1e2d9394d940c57159e888a23e2439201"
  },
  {
    "path": "docs/sql/fleet_internal_repair_candidate.sql",
    "gitBlob": "d6788155b83b397450a8305b2c81e23becf6517d"
  },
  {
    "path": "docs/sql/fleet_internal_repair_labor_candidate.sql",
    "gitBlob": "c0a1fb112c33093ed8d233091ecaa59f44c98c15"
  },
  {
    "path": "docs/sql/fleet_readiness_observation_candidate.sql",
    "gitBlob": "42a5ddc33712c1cc7ded72d10c13e6df0116e4be"
  },
  {
    "path": "docs/sql/fleet_reporting_units_candidate.sql",
    "gitBlob": "995bad6a5c1326b0f361d2670793909232ffc332"
  },
  {
    "path": "docs/sql/fleet_component_candidate.sql",
    "gitBlob": "0bb680558c2977f3f11d29e548a69af7378709bc"
  },
  {
    "path": "docs/sql/component_service_registry_candidate.sql",
    "gitBlob": "e0ec0e5732778ec70be0ea631e9da151daa1a6d2"
  },
  {
    "path": "docs/sql/component_service_tasks_candidate.sql",
    "gitBlob": "ab1453858446f6f66c27b2330c118d9796621381"
  },
  {
    "path": "docs/sql/component_reminder_marks_candidate.sql",
    "gitBlob": "641941b3a8b688e0664b20ed927b733128c23d35"
  },
  {
    "path": "docs/sql/component_reminder_preferences_candidate.sql",
    "gitBlob": "8855dc68935f0988c42d3074d254ce070c3713f3"
  }
] as const;
export const technicalFixtureTables=[
  "fleet_organizations",
  "fleet_organization_legal_profiles",
  "fleet_organization_memberships",
  "fleet_organization_invitations",
  "fleet_organization_vehicle_scopes",
  "fleet_defects",
  "fleet_defect_events",
  "fleet_defect_photos",
  "fleet_inspection_sheets",
  "fleet_inspection_sheet_revisions",
  "fleet_own_catalog",
  "fleet_own_stock_streams",
  "fleet_own_stock_events",
  "fleet_sheet_demand_refs",
  "fleet_sheet_part_matches",
  "fleet_procurement_requests",
  "fleet_procurement_events",
  "fleet_procurement_receipt_links",
  "fleet_internal_repairs",
  "fleet_internal_repair_events",
  "fleet_internal_repair_material_links",
  "fleet_internal_repair_labor_links",
  "fleet_readiness_observations",
  "fleet_readiness_observation_events",
  "fleet_reporting_unit_events",
  "fleet_component_streams",
  "fleet_component_identities",
  "fleet_component_events",
  "fleet_component_service_revisions",
  "fleet_component_task_events",
  "fleet_component_reminder_marks",
  "fleet_component_reminder_preferences",
  "fleet_component_reminder_runs"
] as const;
export const technicalFixtureClosure="-- Only for a fresh empty fixture after all candidate DDL. No live backfill.\nalter table fleet_own_stock_streams add constraint fixture_stock_catalog_fk\n  foreign key(organization_id,sku_id) references fleet_own_catalog(organization_id,sku_id);\nalter table fleet_component_task_events add constraint fixture_task_service_revision_fk\n  foreign key(organization_id,vehicle_id,component_id,installation_event_id,policy_revision_id)\n  references fleet_component_service_revisions(organization_id,vehicle_id,component_id,installation_event_id,revision_id);\nalter table fleet_component_reminder_marks add constraint fixture_reminder_service_revision_fk\n  foreign key(organization_id,vehicle_id,component_id,installation_event_id,policy_revision_id)\n  references fleet_component_service_revisions(organization_id,vehicle_id,component_id,installation_event_id,revision_id);\n";
