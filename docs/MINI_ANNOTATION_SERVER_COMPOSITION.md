# P12-15 S — серверная композиция Mini Diagnostic

Изолированное продолжение R ef4ad16a. Существующий registrar пяти маршрутов теперь имеет конкретный composition helper и resolver действующей Mini subscription. Это кандидат на подключение, не изменение действующей конфигурации.

- Один канонический запрос по SHA-256 действующего ключа к mini_subscriptions + users, максимум две строки, ровно одна действующая запись. Исключаются удалённые, ожидающие удаления, preview, driver и неактивные аккаунты. На каждой транзакционной проверке точный ownerId/accountId сверяется повторно под существующими locks; preflight не выдаёт право.
- Пять действий append/upload/history/read/revoke требуют отдельного независимого разрешения на конкретный reportId, scope, owner/account и текущий authorityEpoch. Общий код проверки владения не является общим разрешением. Неверное действие, scope, epoch или смена аккаунта не проходят. Не выдавать synthetic grant; реальные источники организации и monotonic epoch ещё обязательны.
- Upload preflight до image processing проверяет отдельно upload permission, точную association/digest под report lock, повторный grant. После обработки ingest проверяет всё снова. Append связывает существующий protected photo evidence adapter. History/read/revoke получают отдельное разрешение и не получают флаг canAnnotate.
- Composition включается только при явно положительных pilotEnabled, subscriptionsEnabled, schemaReady, non-sandbox, PG и НЕ production, валидном keyVersion. Host должен явно вызвать registrar. Никакой регистрации из импорта. Текущий shared app.ts не изменён. Rate limiter, approved processor и keyring должны быть реально предоставлены; schemaReady — доверенный callback, не самостоятельная проверка наличия таблиц.
- Пять mock regression сценариев написаны, не запускались: resolver/ambiguity, disabled gates, независимые разрешения, account mismatch, upload recheck. Реальные PG/HTTP и concurrent revoke/expiry/locks, ingress raw JSON, trusted epoch/grant source, actual rate/processor/key custody, DDL/privacy/retention/disposal, mounting/Android и CI остаются обязательными.
- Main обновился до c2aae64e (#443). Эта ветка продолжает зафиксированную основу f68f4d05; перед интеграцией перенести точный накопленный delta на новый main. Не переносить обратно устаревшие unrelated файлы.

Нет активных миграций, production enablement, main/PR/VPS/manual CI.
