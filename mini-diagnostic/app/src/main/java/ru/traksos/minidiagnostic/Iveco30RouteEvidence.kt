package ru.traksos.minidiagnostic

// Physical vehicle-side pins are not CDP+ connector pins. These are reference
// candidates from the Eurocargo Tector documentation, not a live TX allowlist.
internal object Iveco30RouteEvidence {
    const val ENGINE_K = 2
    const val ABS_K = 4
    const val IMMOBILIZER_K = 12
    const val CAN_H = 21
    const val CAN_L = 22

    // A published cable map places vehicle CAN 21/22 on CDP+ 11/12.
    // Other cables differ. Never select a relay or send a command from this.
    const val CANDIDATE_CDP_CAN_H = 11
    const val CANDIDATE_CDP_CAN_L = 12

    enum class InitOutcome { NOT_ATTEMPTED, ACK, ADAPTER_NEGATIVE, NO_REPLY, OTHER_REPLY }

    fun classify(report: CdpJ1939ReferenceReport, route: CdpJ1939Route): InitOutcome {
        val step = report.steps.singleOrNull { it.command == route.initCommand }
            ?: return InitOutcome.NOT_ATTEMPTED
        return when (step.logicalReply) {
            "2" -> InitOutcome.ACK
            "!" -> InitOutcome.ADAPTER_NEGATIVE
            null -> InitOutcome.NO_REPLY
            else -> InitOutcome.OTHER_REPLY
        }
    }

    fun failureLines(report: CdpJ1939ReferenceReport, route: CdpJ1939Route): List<String> {
        if (classify(report, route) != InitOutcome.ADAPTER_NEGATIVE) return emptyList()
        return listOf(
            "Autocom ответил *! на инициализацию. Это не таймаут Bluetooth.",
            "Причина отказа инициализации не установлена. Ответ самого ЭБУ не подтверждён. Проверьте соответствие протокола и переходника; не повторяйте тот же маршрут без новых данных.",
            "Для Iveco Eurocargo с 30-pin: K-Line двигателя — контакт 2; CAN автомобиля 21/22. У ряда переходников CAN выведен на CDP+ 11/12. Разводка конкретного кабеля и команды K-Line пока не подтверждены."
        )
    }
}
