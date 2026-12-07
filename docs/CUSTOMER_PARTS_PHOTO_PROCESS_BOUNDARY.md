# P11-01 · Граница процесса JPEG (04.12.2026)

Изолированный дельта-этап к 523240fb. Worker и согласованные размеры/форматы не изменены. Linux detached spawn создаёт отдельную группу; при тайм-ауте, ошибке канала и превышении stdout завершается группа, а не только ведущий процесс. Слот остаётся занятым до close. Это не контейнерная изоляция: процесс, покинувший группу, остановка ядра, общесистемные лимиты, защита от скомпрометированного интерпретатора и корректный init/reaping требуют отдельного рассмотрения. Не менять production flags.

## Проверяемое локальное свидетельство
- Оригинальные worker af22d7ac и Python fixture f6212331 сверены git hash-object; повтор Python/Pillow 12.3.0: 10/10, 12.126 s.
- Старый runtime a818c3be: реальный регрессионный сценарий с дочерним процессом, удерживающим pipe, провалился (4038.889 ms против порога 3000 ms, timeout 200 ms).
- Новый runtime 0e6e2728 и test 7bef4afe сверены с GitHub; Node 22.16.0, Linux: 4/4 PASS, 1060.56 ms суммарно, сценарий выше 237.993 ms. Проверены общий лимит двух workers, освобождение слота, oversized output и невалидные маркеры. Тестовые shell fixtures не являются production executables.
- Команда: node --experimental-transform-types --test server/test/customerSuppliedPartsPhotoTransport.test.ts

Не выполнены: полноценный TypeScript typecheck, CI, production image, реальный сквозной Node→Pillow→PG→WebView, отдельный sandbox process/cgroup, нагрузка нескольких replicas, утверждение зависимостей/ключей. No activation. Переносить только новые дельты поверх актуального интеграционного кандидата, сохраняя исходные ветки.
