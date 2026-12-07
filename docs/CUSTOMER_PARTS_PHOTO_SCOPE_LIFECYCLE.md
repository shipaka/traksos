# P11-01 · Фото деталей: неизменяемая область доступа и повтор запроса (04.12.2026)

Изолированный дельта-этап к 5c47d411. Worker/process transport и SQL не изменены. В upload входные bytes и actor копируются до первого await; валидированный результат authority копируется глубоко. До/после decode сравнивается точная привязка заказа, клиента, ТС, actor, роль, assignment и обе capabilities, даже если provider ошибочно сохранил scopeEpoch. При расхождении — отказ, включая duplicate receipt. Результат decoder также копируется перед последующими await. Для file actor snapshot и проверка формы authority предотвращают незаметное использование изменённого объекта. Это дополнительная защита, не замена каноническому необратимому scope provider и общим DB locks.

## Регрессии
6 новых тестов на существующий service с in-memory Queryable/Db doubles: точный retry и конфликт при том же requestId, повтор на лимите 24 без новой записи, криптографический roundtrip, смена ТС/назначения/роли в decode при прежнем epoch, изменение caller-owned bytes/actor, неправильная форма proof, доступ после attachment и отказ после его удаления/отзыва evidence, повреждённый ciphertext. JPEG marker fixtures синтетические; действительный JPEG проверяется отдельным Python suite. Исправлен один существующий тест: сравнение HttpError.code вместо локализованного текста.

```sh
node --experimental-transform-types --test server/test/customerSuppliedPartsPhotoLifecycle.test.ts server/test/customerSuppliedPartsPhotos.test.ts
```

**CODED / STAGED, NOT TESTED.** В локальном окружении нет установленных зависимостей репозитория (zod) и PostgreSQL. Не выдавать mock tests за подтверждение транзакций, lock isolation, конкурентных uploads или production rollout. Сравнение sanitized hash, как и прежде, предполагает одинаковый encoder output при повторе: смена версии Pillow может вернуть conflict, а не silently create duplicate. Реальный worker + PG + HTTP + browser/Android, schema/retention/key custody, canonical authority, CI и интеграция остаются обязательными. Дополнительный transient input buffer в пределах существующего 8MB service cap; HTTP cap unchanged. No activation. Переносить только новые дельты поверх актуального интеграционного кандидата. Не сливать отдельно исходную ветку, не включать активные миграции.
