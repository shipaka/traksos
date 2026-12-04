# Journal index and integrity

Status: implemented on feature branch; CI and field validation pending.

- Cache only inactive journal summaries keyed by filename, length and modification time. Reparse active session; prune removed files. Cache is in memory only, contains no raw payload and does not change file/export format.
- Reject malformed and decreasing timestamps and malformed terminal records; a truncated but otherwise valid record is still incomplete, never an ECU claim.
- Compute aggregate counters and median once per snapshot rather than on every UI access.
- Unit tests cover active-to-complete transition, explicit deletion and malformed timing evidence. Existing 1000-session/64 MiB limits and explicit deletion policy unchanged.
- No new vehicle commands, ECU compatibility or hardware verification. Performance gains require measurement on a populated device; first scan still reads the files.
