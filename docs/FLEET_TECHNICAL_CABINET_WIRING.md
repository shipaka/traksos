# Кабинеты: условное подключение технического union
app.ts принимает исключительно server-side FleetTechnicalFixture dependency.
Допускается только non-production + SANDBOX_INSTANCE + PG + existing
explicit schemaVerified/registry composition. В обычной конфигурации
capability возвращает enabled:false без новых SQL запросов и routes не
монтируются. Реальная fixture dependency и schema не поставляются этим
коммитом. Не включать на основном сервере и не выдавать за production.
Capability: точная текущая сессия/пользователь/организация/membership,
живой SQL owner/mechanic, внешнее подтверждение legal epoch/feature;
пересечение доступных сервисов и разрешений. Не доверяет client org
selection. Scoped technical routes проверяют capability до и после
handler, audience и feature. Каждая служба обязана проверять собственные
исторические права и session fence под блокировками; проверка после
handler не откатывает уже совершившуюся запись. Calendar подключается
только для владельца с разрешением, повторная проверка scope результата.
В существующем Мой парк — сводка владельца, в гараже — рабочий стол
механика и история конкретного открытого ТС для владельца; календарь —
действия по capability. Никаких новых глобальных ролей, меню или CSS.
Проверка видимости/сессии/сети, приватный capability не хранится локально.
Финансовый переход к первичной операции пока не включён, legacy passport
и отдельный #383 workflow не изменены. 30/90/365 дней предложены как
варианты периода. Настройки напоминаний в рабочем столе и календаре;
при отдельном отсутствии reminders feature кнопка календарных настроек
скрыта. Технические строки календаря не выводятся без действующей
capability и точного organizationId ответа. Не заявляется готовая сборка:
реальные providers, schema activation на fixture, fresh transactional
session proofs и compile/CI/visual acceptance остаются. Три сценария
написаны, не запускались. main/VPS не затронуты.
