# Изолированная схема технических модулей
Основа a3f3a35e28593bfa93a3504a36bf7f4c0bf451bd. Четыре точных #345 SQL blob из 43dde1363b4f153ee66b2603500657da1cb761ca
в server/fixtures/fleet-technical, не в server/migrations. 16 существующих
candidate файлов из docs/sql, один общий порядок по FK, дополнительное
замыкание FK склад–каталог и задача/маркер–редакция ТО только на пустой схеме.
33 таблиц, 20 файлов DDL + FK closure. Manifest pinned Git blob hash;
bundle SHA256, transactional installation, advisory lock, exact DB guard.
Обычный migrate(), main, production и VPS не изменены. Включение только
non-production sandbox PG, имя traksos_fleet_fixture_*, отдельный nonce
из заранее созданного оператором public.fleet_fixture_guard с одной записью.
Не создавать guard автоматически и не использовать реальные данные.
Сначала штатная схема в отдельной одноразовой БД, затем вызов installer
из тестового harness с ожидаемым именем и nonce. Если есть часть таблиц,
ошибка без попытки восстановления. При повторе сверка digest и наличия
таблиц, трёх новых FK и триггера; это не полный аудит схемы/прав.
Проверка прав БД/append-only, источники legal epoch, session/task/repair
proof, фактическое заполнение fixture, запуск PG и проверка компиляции
ещё обязательны. Не передавать schemaVerified в app только по результату
этой ограниченной структурной проверки без подтверждения providers.
Три тестовых сценария написаны, не запускались.
