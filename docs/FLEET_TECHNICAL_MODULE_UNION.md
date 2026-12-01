# Интеграционная ветка технических модулей автопарка

Основа: 9d39d0bfa4b7655ea196bd038bb7032dcfd41414.
Выборочный перенос точных Git blob из следующих веток; не merge их общего прошлого.

- history: 8ac866f6b479c4b0424bea0bd3f37ed434c8e7e5
- passport: 1d1b86dc0ca72f3677f5ab0d959dd1f7ea0619d0
- cost: 47b0e35daaffa91a516c0d530c0bdb744335dcd1
- calendar: 88bd8ad34f73d2d5b145de606963cb17b4416f18

Сохранена более новая реализация componentServiceTaskStore в рабочем столе. Старый вариант из календаря не перенесён. Ручные даты в существующем clientCalendar требуют явного manualMaintenanceEnabled=true; componentSource также опционален. Не меняются app.ts, garage/fleet navigation, основные миграции, роли или настройки платежей. AppGate тесты из другой композиции не перенесены.

## Перенесённые файлы

- `docs/FLEET_COMPONENT_CALENDAR.md` — calendar
- `docs/FLEET_COMPONENT_PASSPORT_PANEL.md` — passport
- `docs/FLEET_COMPONENT_REMINDER_INBOX.md` — calendar
- `docs/FLEET_COMPONENT_REPLACEMENT_HISTORY.md` — history
- `docs/FLEET_COMPONENT_SERVICE_CYCLES.md` — history
- `docs/FLEET_COMPONENT_SERVICE_PLAN.md` — history
- `docs/FLEET_COMPONENT_SERVICE_TASKS.md` — calendar
- `docs/FLEET_COST_VEHICLE_ANALYTICS.md` — cost
- `docs/FLEET_HISTORY_FINANCIAL_CARD.md` — passport
- `docs/FLEET_HISTORY_POSTING_DETAILS.md` — history
- `docs/FLEET_UNIFIED_TECHNICAL_HISTORY_UI.md` — passport
- `docs/FLEET_UNIFIED_TECHNICAL_HISTORY.md` — history
- `docs/sql/component_reminder_marks_candidate.sql` — calendar
- `server/src/domain/componentMaintenanceCalendar.ts` — calendar
- `server/src/domain/componentReminderPolicy.ts` — calendar
- `server/src/domain/fleetComponentReplacementHistory.ts` — history
- `server/src/domain/fleetComponentServiceCycles.ts` — history
- `server/src/domain/fleetComponentServicePlan.ts` — history
- `server/src/domain/fleetCostComparison.ts` — cost
- `server/src/domain/fleetCostDistance.ts` — cost
- `server/src/domain/fleetDueDate.ts` — calendar
- `server/src/domain/vehicleHistoryPostingDetails.ts` — history
- `server/src/domain/vehicleTechnicalHistory.ts` — history
- `server/src/http/fleetComponentReplacementRoutes.ts` — history
- `server/src/http/fleetCostRoutes.ts` — cost
- `server/src/http/fleetMaintenanceRoutes.ts` — calendar
- `server/src/http/vehicleMaintenancePassportRoutes.ts` — passport
- `server/src/http/vehicleTechnicalHistoryRoutes.ts` — history
- `server/src/services/clientCalendar.ts` — calendar, guard default-off
- `server/src/services/componentMaintenanceCalendar.ts` — calendar
- `server/src/services/componentReminderInbox.ts` — calendar
- `server/src/services/fleetComponentReplacementReport.ts` — history
- `server/src/services/fleetComponentServiceReport.ts` — history
- `server/src/services/fleetCostCapability.ts` — cost
- `server/src/services/fleetCostOrderLedgerSource.ts` — cost
- `server/src/services/fleetCostReport.ts` — cost
- `server/src/services/fleetCostWorkshopSource.ts` — cost
- `server/src/services/fleetMaintenanceCalendar.ts` — calendar
- `server/src/services/fleetMaintenanceDates.ts` — calendar
- `server/src/services/fleetMaintenanceReminders.ts` — calendar
- `server/src/services/vehicleHistoryPostingDetails.ts` — history
- `server/src/services/vehicleMaintenancePassport.ts` — passport
- `server/src/services/vehicleMaintenancePassportCapability.ts` — passport
- `server/src/services/vehicleTechnicalHistoryReport.ts` — history
- `server/test/componentMaintenanceCalendar.test.ts` — calendar
- `server/test/componentReminderInbox.test.ts` — calendar
- `server/test/componentServiceTask.test.ts` — calendar
- `server/test/fleetComponentReplacementHistory.test.ts` — history
- `server/test/fleetComponentReplacementView.test.ts` — passport
- `server/test/fleetComponentServiceCycles.test.ts` — history
- `server/test/fleetComponentServicePlan.test.ts` — history
- `server/test/fleetCostCapability.test.ts` — cost
- `server/test/fleetCostCapabilityView.test.ts` — cost
- `server/test/fleetCostComparison.test.ts` — cost
- `server/test/fleetCostDistance.test.ts` — cost
- `server/test/fleetCostObservedDelta.test.ts` — cost
- `server/test/fleetCostOrderLedgerSource.test.ts` — cost
- `server/test/fleetCostOwnerScope.test.ts` — cost
- `server/test/fleetCostReport.test.ts` — cost
- `server/test/fleetCostReportView.test.ts` — cost
- `server/test/fleetCostRoutes.test.ts` — cost
- `server/test/fleetCostSelection.test.ts` — cost
- `server/test/fleetCostVehicleAnalytics.test.ts` — cost
- `server/test/fleetCostWorkflowScope.test.ts` — cost
- `server/test/fleetCostWorkshopSource.test.ts` — cost
- `server/test/fleetDueDate.test.ts` — calendar
- `server/test/fleetMaintenanceCalendar.test.ts` — calendar
- `server/test/fleetMaintenanceDates.test.ts` — calendar
- `server/test/fleetMaintenanceReminders.test.ts` — calendar
- `server/test/fleetMaintenanceRoutes.test.ts` — calendar
- `server/test/vehicleHistoryPostingDetails.test.ts` — history
- `server/test/vehicleHistoryPostingView.test.ts` — passport
- `server/test/vehicleMaintenancePassport.test.ts` — passport
- `server/test/vehicleMaintenancePassportCapability.test.ts` — passport
- `server/test/vehicleMaintenancePassportCapabilityView.test.ts` — passport
- `server/test/vehicleMaintenancePassportRoutes.test.ts` — passport
- `server/test/vehicleMaintenancePassportView.test.ts` — passport
- `server/test/vehicleTechnicalHistory.test.ts` — history
- `server/test/vehicleTechnicalHistoryView.test.ts` — passport
- `web/src/screens/clientCalendar.tsx` — calendar
- `web/src/screens/componentMaintenanceCalendarView.ts` — calendar
- `web/src/screens/fleetComponentReplacementPanel.tsx` — passport
- `web/src/screens/fleetComponentReplacementView.ts` — passport
- `web/src/screens/fleetCostBoundWorkflow.tsx` — cost
- `web/src/screens/fleetCostCapabilityView.ts` — cost
- `web/src/screens/fleetCostObservedDelta.ts` — cost
- `web/src/screens/fleetCostOwnerScope.ts` — cost
- `web/src/screens/fleetCostReportPanel.tsx` — cost
- `web/src/screens/fleetCostReportView.ts` — cost
- `web/src/screens/fleetCostSelection.ts` — cost
- `web/src/screens/fleetCostSelectionForm.tsx` — cost
- `web/src/screens/fleetCostVehicleAnalytics.ts` — cost
- `web/src/screens/fleetCostVehicleAnalyticsPanel.tsx` — cost
- `web/src/screens/fleetCostWorkflow.tsx` — cost
- `web/src/screens/fleetCostWorkflowScope.ts` — cost
- `web/src/screens/vehicleHistoryFinancialCard.tsx` — passport
- `web/src/screens/vehicleHistoryPostingView.ts` — passport
- `web/src/screens/vehicleMaintenancePassportBoundPanel.tsx` — passport
- `web/src/screens/vehicleMaintenancePassportCapabilityView.ts` — passport
- `web/src/screens/vehicleMaintenancePassportPanel.tsx` — passport
- `web/src/screens/vehicleMaintenancePassportView.ts` — passport
- `web/src/screens/vehicleTechnicalHistoryPanel.tsx` — passport
- `web/src/screens/vehicleTechnicalHistoryView.ts` — passport

Файлы объединены на уровне дерева, но не заявляются как проверенный production build. Реальные исторические полномочия, источники данных, миграции, регистрация маршрутов, UI capabilities и CI должны быть подключены отдельно. CI вручную не запускался. main/VPS не изменены.

## Связь канонического плана с календарём

Выделен общий readComponentServicePlanInSnapshot из существующего сервиса. CanonicalComponentCalendarSource использует его и существующую SQL-проекцию текущего состава #345 в одном переданном Queryable. Требуется явный источник выбора организации, проверка юридического периода/доступа и полные подтверждённые политики/циклы. Нет повторного расчёта сроков, вложенных транзакций или чтения чужого ТС. Неизвестный поток не считается отсутствием ТО; UUID редакции не подменяются. Лимит 100 ТС по умолчанию (настройка до 500) предложен для последующей оптимизации пакетного чтения; превышение даёт недоступность. Проверка verifyCurrent внутри существующего snapshot не доказывает свежую авторизацию после его закрытия. Реальные authority/DDL, fresh session fence и передача источника в app остаются обязательными перед включением. Четыре новых тестовых сценария написаны, не выполнены; typecheck не запускался.
