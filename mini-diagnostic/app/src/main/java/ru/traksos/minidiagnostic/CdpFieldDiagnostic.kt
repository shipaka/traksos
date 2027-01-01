package ru.traksos.minidiagnostic

// Observed VCI stages, never assertions about the physical CAN state.
internal enum class CdpFieldStage {
    IDENTITY_FAILED, RESET_UNCONFIRMED, INIT_NOT_ATTEMPTED,
    INIT_REJECTED, INIT_NO_REPLY, INIT_UNKNOWN_REPLY,
    READ_NOT_ATTEMPTED, READ_NO_REPLY, READ_NO_DATA, READ_INVALID, READ_ADAPTER_ERROR,
    DM1_CODES, DM1_ZERO_RECORD, DM1_PARTIAL
}
internal data class CdpFieldOutcome(val stage: CdpFieldStage, val closeAcknowledged: Boolean,
    val transportFailure: String?, val ecuCount: Int, val codeCount: Int = 0,
    val initReplyMs: Long? = null, val dm1ReplyMs: Long? = null, val detail: String? = null) {
    val event: String get() = "J1939_STAGE_" + stage.name
    fun message(): String = listOfNotNull(
        description(), detail,
        initReplyMs?.let { "Ответ на инициализацию за $it мс." },
        dm1ReplyMs?.let { "Ответ на DM1 за $it мс." }
    ).joinToString(" ")

    private fun description(): String = when(stage) {
        CdpFieldStage.IDENTITY_FAILED -> "Модель или версия адаптера не подтверждена; запросы ЭБУ не отправлялись."
        CdpFieldStage.RESET_UNCONFIRMED -> "Сброс адаптера не подтверждён."
        CdpFieldStage.INIT_NOT_ATTEMPTED -> "Инициализация сети не начата."
        CdpFieldStage.INIT_REJECTED -> "Autocom ответил *! на 65B. При открытии J1939 адаптер запрашивает DM1. Подходящий ответ не подтверждён. Отдельный запрос Mini не отправлялся. Проверьте протокол автомобиля и соответствие кабеля выбранному маршруту."
        CdpFieldStage.INIT_NO_REPLY -> "Ответ адаптера на инициализацию не получен; состояние CAN неизвестно."
        CdpFieldStage.INIT_UNKNOWN_REPLY -> "Неизвестный ответ на инициализацию; состояние CAN неизвестно."
        CdpFieldStage.READ_NOT_ATTEMPTED -> "Адаптер подтвердил инициализацию, но отдельное чтение DM1 не начато."
        CdpFieldStage.READ_NO_REPLY -> "Инициализация подтверждена; ответ на чтение DM1 не получен."
        CdpFieldStage.READ_NO_DATA -> "Инициализация подтверждена; DM1 без данных. Это не отсутствие ошибок."
        CdpFieldStage.READ_INVALID -> "Ответ DM1 не удалось однозначно разобрать. Исходные байты доступны в журнале."
        CdpFieldStage.READ_ADAPTER_ERROR -> "Адаптер вернул ошибку при чтении DM1. Список ошибок ЭБУ не получен."
        CdpFieldStage.DM1_CODES -> "DM1 · источников $ecuCount, записей с кодами $codeCount. Подробности ниже."
        CdpFieldStage.DM1_ZERO_RECORD -> "В ответах DM1 нет активных кодов. Проверено источников: $ecuCount. Другие блоки могут не отвечать."
        CdpFieldStage.DM1_PARTIAL -> "Неполные данные DM1. Источников $ecuCount, распознано записей с кодами $codeCount. Проверьте исходные ответы в журнале."
    }
}
internal object CdpFieldDiagnostic {
    fun classify(r: CdpJ1939BenchReport, route: CdpJ1939Route): CdpFieldOutcome {
        val ref = r.reference
        fun outcome(stage: CdpFieldStage, count: Int = 0, codes: Int = 0, detail: String? = null) =
            CdpFieldOutcome(stage, ref?.closeConfirmed == true, r.transportFailure, count, codes, r.initReplyMs, r.dm1ReplyMs, detail)
        if (ref == null) return outcome(CdpFieldStage.IDENTITY_FAILED)
        if (ref.failure == "RESET_UNCONFIRMED") return outcome(CdpFieldStage.RESET_UNCONFIRMED)
        if (ref.steps.firstOrNull()?.command == CdpJ1939Eobd.VERSION) {
            if (route != CdpJ1939Route.CAN_6_14_250 || !CdpJ1939Eobd.confirmed(ref.steps))
                return outcome(if(ref.steps.any{it.command==CdpJ1939Eobd.SEARCH})
                    CdpFieldStage.INIT_UNKNOWN_REPLY else CdpFieldStage.INIT_NOT_ATTEMPTED,
                    detail=CdpJ1939Eobd.explanation(ref))
        } else {
            val init = ref.steps.singleOrNull { it.command == route.initCommand }
                ?: return outcome(CdpFieldStage.INIT_NOT_ATTEMPTED)
            when(init.logicalReply) {
                "!" -> return outcome(CdpFieldStage.INIT_REJECTED)
                null -> return outcome(CdpFieldStage.INIT_NO_REPLY)
                "2" -> Unit
                else -> return outcome(CdpFieldStage.INIT_UNKNOWN_REPLY)
            }
        }
        return when(val reply = ref.results[CdpEmissionRead.DM1]) {
            is CdpJ1939Reply.Data -> {
                val codes = reply.ecus.sumOf { it.codes.size }
                val issue = dm1Issue(reply)
                val incomplete = !ref.closeConfirmed || ref.failure != null || r.transportFailure != null || issue != null
                val stage = when {
                    reply.ecus.isEmpty() -> CdpFieldStage.READ_NO_DATA
                    incomplete -> CdpFieldStage.DM1_PARTIAL
                    codes > 0 -> CdpFieldStage.DM1_CODES
                    else -> CdpFieldStage.DM1_ZERO_RECORD
                }
                val mainDetail = when {
                    ref.failure == "DM1_INCOMPLETE" -> "$issue Дальнейший опрос этой линии остановлен."
                    issue != null -> issue
                    !ref.closeConfirmed -> "Закрытие сеанса не подтверждено."
                    ref.failure=="READ_INVALID_OR_ADAPTER_ERROR" &&
                        ref.results[CdpEmissionRead.DM2]==CdpJ1939Reply.AdapterError &&
                        ref.steps.any{it.command==CdpJ1939Envelope.request(CdpEmissionRead.DM2) && it.logicalReply=="!"} ->
                        "Список DM1 получен. Адаптер отклонил DM2; память ранее активных ошибок не прочитана."
                    ref.failure != null -> "Список DM1 получен. Последующий опрос не завершён."
                    else -> null
                }
                val detail = listOfNotNull(mainDetail, storedMemoryDetail(ref, reply))
                    .joinToString(" ").takeIf { it.isNotBlank() }
                outcome(stage, reply.ecus.size, codes, detail)
            }
            CdpJ1939Reply.NoData -> outcome(CdpFieldStage.READ_NO_DATA)
            CdpJ1939Reply.AdapterError -> outcome(CdpFieldStage.READ_ADAPTER_ERROR)
            CdpJ1939Reply.Invalid -> outcome(CdpFieldStage.READ_INVALID)
            null -> outcome(if(ref.steps.any { it.command == CdpJ1939Envelope.request(CdpEmissionRead.DM1) })
                CdpFieldStage.READ_NO_REPLY else CdpFieldStage.READ_NOT_ATTEMPTED)
        }
    }
    // Stored memory coverage is a separate observation. Never convert a missing
    // DM2 segment/source into a zero DTC list, and never use this display detail
    // to change route selection, transport success or the permitted wire sequence.
    private fun storedMemoryDetail(ref: CdpJ1939ReferenceReport, dm1: CdpJ1939Reply.Data): String? {
        return when (val dm2 = ref.results[CdpEmissionRead.DM2]) {
            CdpJ1939Reply.NoData -> "DM2: нет данных; отсутствие ранее активных ошибок не подтверждено."
            CdpJ1939Reply.Invalid -> "DM2: ответ не разобран; память ранее активных ошибок не подтверждена."
            CdpJ1939Reply.AdapterError -> if (ref.steps.any {
                it.command == CdpJ1939Envelope.request(CdpEmissionRead.DM2) && it.logicalReply == "!"
            } && ref.failure == "READ_INVALID_OR_ADAPTER_ERROR" && ref.closeConfirmed) null
                else "DM2: ошибка адаптера; память ранее активных ошибок не прочитана."
            null -> if (ref.steps.any { it.command == CdpJ1939Envelope.request(CdpEmissionRead.DM2) })
                "DM2: подтверждённый ответ не получен; это не ноль ошибок." else null
            is CdpJ1939Reply.Data -> {
                val activeSources = dm1.ecus.map { it.source }.toSet()
                val storedSources = dm2.ecus.map { it.source }.toSet()
                val partialSources = dm2.ecus.filter {
                    it.unresolvedRecords != 0 || !completeRecords(it, CdpEmissionRead.DM2)
                }.map { it.source }.distinct().sorted()
                val gaps = buildList {
                    if (dm2.noDataSegments > 0) add("сегментов без данных: ${dm2.noDataSegments}")
                    if (dm2.ecus.isEmpty()) add("нет источников")
                    if (partialSources.isNotEmpty()) add("неполные записи SA " + partialSources.joinToString())
                    val missingStored = activeSources - storedSources
                    val missingActive = storedSources - activeSources
                    if (missingStored.isNotEmpty()) add("нет DM2 от SA " + missingStored.sorted().joinToString())
                    if (missingActive.isNotEmpty()) add("нет DM1 от SA " + missingActive.sorted().joinToString())
                }
                if (gaps.isEmpty()) null else
                    "DM2: покрытие неполное или отличается от DM1 (" + gaps.joinToString("; ") +
                        "). Полученные коды сохранены; отсутствие ошибок у остальных источников не подтверждено."
            }
        }
    }

    // Use the same evidence before follow-up requests and when reviewing a session.
    fun dm1Issue(reply: CdpJ1939Reply.Data): String? {
        if (reply.ecus.isEmpty()) return "Нет адресов источников."
        if (reply.noDataSegments != 0) return "Пропущено частей ответа DM1 · ${reply.noDataSegments}."
        for (ecu in reply.ecus) {
            val reason = when {
                ecu.bytes.size == 2 -> "получено только состояние ламп"
                ecu.unresolvedRecords != 0 -> "есть нераспознанные записи"
                completeRecords(ecu) -> continue
                ecu.bytes.size >= 6 && ecu.bytes.drop(2).take(4).all { it == 0 } &&
                    (0..6 step 2).any { ((ecu.bytes[0] shr it) and 3) == 1 } ->
                    "нулевая запись при включённой лампе"
                else -> "неоднозначное заполнение списка кодов"
            }
            return "SA ${ecu.source} · $reason."
        }
        return null
    }

    // A lamp-only reply, FF placeholder, or mixed padding must never turn
    // into an all-clear. Only one explicit zero record per source qualifies.
    fun completeRecords(ecu: CdpJ1939EcuReply, read: CdpEmissionRead = CdpEmissionRead.DM1): Boolean {
        val bytes = ecu.bytes
        val body = if (bytes.size == 8 && bytes.takeLast(2) == listOf(255,255))
            bytes.dropLast(2) else bytes
        if (body.size < 6) return false
        if (ecu.codes.isNotEmpty()) return body.size == 2 + 4 * ecu.codes.size
        // DM1 zero contradicts an ON lamp. DM2 lamps describe the current
        // state, not the previously active DTC list (same as native CAN).
        return body.size == 6 && body.drop(2).all { it == 0 } &&
            (read == CdpEmissionRead.DM2 || !J1939DtcRecordBits.hasOnLamp(body[0]))
    }

    fun allRejected(scan: CdpJ1939ScanReport): Boolean =
        scan.complete && scan.entries.isNotEmpty() && scan.entries.all {
            val result = classify(it.report,it.route)
            result.stage == CdpFieldStage.INIT_REJECTED &&
                result.closeAcknowledged && result.transportFailure == null
        }
}
