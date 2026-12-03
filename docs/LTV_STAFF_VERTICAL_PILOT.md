# P12-20 / #439 — крупный пакет AF–AN

Изолированная ветка, не PR #444. Основа AE ea768d7d0e082ade7da645937aca76daff174952
и точный #444 815a67f463797987af861c52438ec157fc83af54 (оба исходника сохранены,
9 путей перенесены без конфликта, включая существующую миграцию #444).
Main на начало f68f4d05fc6e9093bd3dba35b1afb2c2a2b25939.

| Этап | Результат |
|---|---|
| AF | Reconcile существующего кадрового кабинета, без нового реестра |
| AG | Явная disposable PG конфигурация, точное имя БД, короткий run marker |
| AH | Изолированный SQL lifetime budget, 30 чтений/actor и 80/run |
| AI | Отдельная реальная композиция с canonical auth, assignment, grant и published store |
| AJ | Реальный createApp mount, только explicit option; production/sandbox выключены |
| AK | До парсинга: canonical path, loopback, framing, 1KiB, строгие literal JSON keys |
| AL | Серверный profile hint и существующая вкладка аналитика в staff workspace |
| AM | Реальный loopback HTTP/PG сценарий и негативные проверки ingress/budget |
| AN | Release handoff, без изменения действующих PR, main и VPS |

## Что реально подключено в исходниках
В createApp допускается только явный ltvStaffPilot:{runId}, дополнительно
platformStaffPilotEnabled и development/non-sandbox PG. Обычный production
entrypoint не передаёт опцию, production composition не ослаблена.
Серверные GET capability и POST report работают через реальные существующие
auth, financial grant + binding, published release и расчёт LTV, не mock.
Границы: database traksos_ltv_staff_http_test, точный random run ID, marker
сроком не более часа, только loopback, точные pilot scope и release ID.
Права не выдаются по profile hint. В #444 WebView/React analyst Workspace
вставлена прежняя панель LTV только при активном назначении, успешном
чтении базового отчёта, явном серверном hint; отдельный grant всё равно
обязателен. Сброс по смене сессии, назначению, WS, offline, родительскому
epoch, срокам. Периодическое обновление родителя каждые 20 секунд может
прервать просмотр/загрузку, это консервативное поведение пилота.
Другие роли не получают эту вкладку; нет публичной роли/оплаты/кампаний.

## Как проверять
Только специально созданная пустая локальная БД, никакой обычной
TEST_DATABASE_URL. Отдельный оператор запускает из server:
LTV_STAFF_HTTP_TEST_DATABASE_URL=postgres://localhost/traksos_ltv_staff_http_test
node --import tsx --test test/ltvStaffVerticalHttp.test.ts
(переменная и команда одной строкой). URL должен указывать на локальный
PostgreSQL с разрешённым созданием схем; без query options. Не использовать
существующую БД, даже с таким именем. Fixture проверяет пустой public и
отсутствие ltv_security, не делает DROP/RESET, устанавливает candidate SQL
только туда, создаёт синтетические approvals, grant и release. После теста
marker выключается; для повторного прогона оператор создаёт свежую пустую
БД. Без переменной real HTTP тест пропускается. Не запускать на VPS.
Сценарий проверяет off, обычную регистрацию/назначение, независимый grant,
отсутствие публикации, реальные source rows, bound POST, no-store, запрет
чужого UUID/должности, отсутствие admin, дубликат JSON, отзыв, ABA и повторный
grant, отмену финансового разрешения, выключение marker. Mock сценарии
дополняют проверки framing, readiness и бюджета. Ничего не запускалось.

## Ограничения
Пилотный budget не утверждён для production, не является общей политикой
P11-20; marker и имя БД не доказательство физической идентичности/restore
или банковского происхождения. Loopback не заменяет запрет публикации
порта через прокси; fixture server слушает только 127.0.0.1. Нет production
грантов/политики, настоящего финансового источника, утверждённого disclosure,
проверки целостности всей release schema, транзакционных гонок между
финальным recheck и ответом, лимитов proxy/body deadline или browser/APK
приёмки. No automatic release. Реальные deployment approval, роли БД,
защищённые comparison/receipt lanes, общий бюджет, точный current main
и статус #444 обязательны до объединения. Не переносить AE и AF–AN дважды;
согласовать shared hunks app.ts/main.tsx с другими интеграторами.
Статус CODED / PILOT ROOT AND EXISTING UI WIRED IN SOURCE, NOT VERIFIED,
NOT MERGED, NOT DEPLOYED. Новый SQL остаётся docs/sql, #444 исходный DDL
только в этой ветке. CI и ручной прогон отсутствуют.
