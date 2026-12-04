# CAB-07: перенос дефектных ведомостей и аналитики пробега на текущую цепочку

04.12.2026. Журнал #522, профильные #438/#439. Источник #433 `a2edc49d01ea6db786e5b25256eebdf89a4f0617`. База `dcc863639ae4a7b5727b08b435a6ac8d60c55872` (последовательность #517 → #529 → #531 → #533). Старый #433: 6/6 check runs success на собственном HEAD, после изменения main конфликтует. Не считать старые проверки доказательством нового пакета.

Перенесены без изменения все 31 исходный файл #433, кроме общего UI_STAGED_INVENTORY.json, в который добавлены пять точных hash-bound записей без потери текущих 50. Исходные модули: дефектные ведомости, версии, фото, разграничение организаций, аналитика стоимости ремонта на км, тесты, три миграции, документация. Ни один старый файл текущей базы не заменяется, кроме дополнения реестра.

## Границы и остающиеся задачи
- CAB-07.1: источник сохранён и включён в кандидат; fresh CI PostgreSQL, Web, Android и сквозной merge требуются. #433/#382/#383 закрывать только после доказанного переноса в main.
- CAB-07.2: технический grant #345 не равен доступу к дефектам. Нужен отдельный явный scope-bound capability и адаптер с транзакционным guard; никакой автоматической выдачи разрешения.
- CAB-07.3: org_id ведомости неизменяем; нет подтверждённого writer с каноническим периодом владения и отдельными полномочиями записи/подтверждения. Старые legacy записи не переносить и не выдавать механику.
- CAB-07.4: фото требуют отдельного ACL, privacy/retention, проверок защищённого хранения; не включать старый owner route как обход.
- CAB-07.5: стоимость ремонта на км не запускать без подтверждённых источников расходов и пробега, периодов владения и финансового ACL. Не считать расчёт банковским отчётом.
- CAB-07.6: ТО и внутренние задания остаются открытыми. История обращений #533 не является актом ремонта.

Нет mount новых API, UI, production флагов, backfill, деплоя, изменений Mini Diagnostic. Миграции попадают в тестируемый кандидат; production только после отдельной приёмки.

## CAB-07.2 — кандидат отдельного права чтения
Добавлена отдельная пустая таблица разрешений, id текущего технического grant, явные выдача/отзыв владельцем и аудит. Реальный адаптер держит существующие блокировки организации/ТС/аккаунтов/назначения/права, проверяет однозначность владельца; история не раньше нового права. Повторное закрепление или повторная выдача права не возвращают прежние записи. Тест использует реальный PostgreSQL и синтетические ведомости. HTTP/UI не подключены до решения CAB-07.3/4 и приёмки privacy. Не выдавать это за активный кабинет.

## CAB-CI-01: integration candidate after #517 merge
Exact #529 CI run 47377727231, platform-full job 145197788025: 1798 TAP ok lines, zero not-ok lines observed, exit 124 at 10-minute hard test timeout. Browser suite not reached. The required proof job failed because platform-full failed. Increase only the bounded server suite budget to 15 min (step 17, job 50); do not suppress exit codes or omit tests. New candidate covers #529/#531/#533/#534/#535 and preserves every earlier file. Main dd90ead has identical tree to merged #517 head 89d3cedc, confirmed before integration. Actual test count and passing state require fresh CI. Separate platform #527 and maintenance #445 must be reconciled, not overwritten. #445 already contains owner-confirmed maintenance/inspection dates, reminder calendar and ownership invalidation; no duplicate maintenance schema.

## CAB-07.3 — staged organization writer storage and immutable period
Internal writer candidate with separate edit/confirm authority, persisted exact period binding and irreversible invalidation on vehicle transfer/deletion or owner membership termination. Reuses existing domain snapshots; scoped actor/period idempotency, append-only revisions, audit, no legacy record conversion. Mechanic cannot confirm, may revise only own draft; photo IDs rejected until independent photo authority. The injected authority must actually verify legal ownership and grant edit/confirmation under the canonical locks; fixture tests prove persistence, not the live provider. No route, UI or production activation. Before enabling, bind read adapter to the exact period as well; establish verified provisioning and independent mechanic edit authority, photo/privacy and acceptance. No duplicate of #445 maintenance calendar.

## CAB-07.3 — единая граница чтения и записи
Разрешение чтения теперь привязано к точному независимо предоставленному периоду ТС; старые разрешения без периода не действуют, новый период требует явной новой выдачи. Чтение и редактирование не возвращают unbound/legacy записи или данные истёкшего периода даже при том же владельце и организации. Тесты расширены на отзыв, повторное предоставление периода, запрет unbound записей и запрет выдачи без периода. Независимая юридическая проверка/провайдер и UI остаются блокерами; без автоматической активации.

## CAB-07.3 CI fix
CI screenshot job 145221097467 and 200-user job 145220991269 failed on a fresh PostgreSQL instance because migrations are sorted lexically and the writer referenced fleet_defect_read_permissions before creation. Rename the unreleased writer migration after the existing merged read-permission migration, preserving exact SQL bytes. Do not rename the merged migration or suppress errors. Fresh CI required; no production migration was run by this work.
