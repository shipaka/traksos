-- One high-water mark per performer, no extra location history. Existing and
-- legacy clients have NULL until the first accepted timestamped sample.
alter table performer_profiles add column last_gps_capture_ms bigint
  check (last_gps_capture_ms > 0 and last_gps_capture_ms <= 9007199254740991);
