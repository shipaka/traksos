# P12-11 / T8 — Booking-state HTTP contract

Extends the existing T5 registrar without mounting it in the main app. With the registrar enabled, booking read remains separately off unless bookingRead.enabled is explicitly true and a real disclosure policy is supplied. Configuration validation occurs before route registration.

- GET /api/sto-employee-time/booking-state?stationId=UUID&employeeId=UUID&bookingId=UUID
- Exactly three lower-case canonical UUIDs; reject repeated, missing, unrelated and query credential fields. Authenticated bearer only. Existing shared durable actor/global budget uses the separate time-read operation. Session rechecked before spending budget and after projection. Existing router emits no-store JSON; upstream logs must redact scope IDs and bearer.
- T6 reader and T7 authority are used directly: same employee transaction lock, current canonical actor/assignment/owner, explicit historical and employee revision disclosure policy, bounded complete history and grant window, second authority fence before releasing transaction. Response exact scope and minimal state, closed duration, active start, lifecycle dates, correction count and revision; no other booking details or raw events.
- This is not permission to write or modify invoices. No response if missing rights, expired grant/session or invalid stream. Do not reinterpret a failed request as an empty booking. Final session check after transaction is not atomic with network delivery; scope revocation may race delivery, requiring integration tests and client invalidation.
- Still required: reviewed active schema/privileges and lock order, real independent disclosure provider and durable request budget, verified target provider for existing T5 commands, explicit deployment configuration, app mount, UI/Android, and full CI. No default allow policy or production activation.
- Seven new synthetic route cases written, not executed or typechecked.
