package ru.traksos.minidiagnostic

enum class AutocomRecordedRoute(val kind: VehicleKind, val title: String) {
    TRUCK_PORT(VehicleKind.TRUCK, "Штатный диагностический порт грузовика"),
    TRAILER_FRONT(VehicleKind.TRAILER, "Передняя розетка ISO 7638"),
    TRAILER_SIDE(VehicleKind.TRAILER, "Боковой диагностический порт"),
    TRAILER_DIRECT(VehicleKind.TRAILER, "Сервисный порт блока"),
    TRUCK_UNKNOWN(VehicleKind.TRUCK, "Маршрут неизвестен"),
    TRAILER_UNKNOWN(VehicleKind.TRAILER, "Маршрут неизвестен")
}
enum class AutocomRecordedFormat(val title: String) {
    J1939_DM1("J1939 DM1"), J1939_DM2("J1939 DM2"), J1939_CAPTURE("J1939 запись CAN"), CAN_ENVELOPE_J1939("CAN-пакеты TrakSOS — J1939"), CAN_WINDOW_J1939("CAN-окно TrakSOS — J1939"), CAN_WINDOW_UDS("CAN-окно TrakSOS — UDS"), CAN_ENVELOPE_UDS("CAN-пакеты TrakSOS — UDS"), J1939_INVENTORY("J1939 — поиск адресов и NAME"),
    J1587("J1708/J1587"), UDS("Полный ответ UDS"), UDS_ISOTP("UDS — запись ISO-TP"), UDS_IDENTITY("UDS — идентификация ЭБУ"), KWP("Полный кадр KWP"), KWP_TRACE("KWP — запись последовательного обмена"), KWP_PASSIVE("K-line — пассивное окно RX"), CDP_ACTROS_MP3_ASCII("Actros MP3 · записанный ответ Autocom"), UNKNOWN("Неопределённый формат")
}
enum class AutocomRecordedOutcome { DECODED, PARTIAL, REJECTED, UNRECOGNIZED }
data class AutocomRecordedResult(val outcome: AutocomRecordedOutcome, val details: List<String>,
    val researchHints:List<MiniGapHint> = emptyList())

// Routes describe user-reported capture origin. These are allowed offline parsers,
// NOT ECU capabilities, wire protocols, adapter commands or electrical authorizations.
object AutocomRecordedRouter {
    // This format identifies the profile of an imported recording, never the active vehicle.
    fun canSaveToVehicleHistory(format: AutocomRecordedFormat) =
        format != AutocomRecordedFormat.CDP_ACTROS_MP3_ASCII

    fun captureContextLabel(format: AutocomRecordedFormat, vehicleLabel: String): String =
        if (canSaveToVehicleHistory(format)) vehicleLabel
        else "Mercedes Actros MP3 · импорт сохранённой записи"

    fun routes(kind: VehicleKind) = AutocomRecordedRoute.entries.filter { it.kind == kind }
    fun formats(route: AutocomRecordedRoute): List<AutocomRecordedFormat> = when(route) {
        AutocomRecordedRoute.TRUCK_PORT -> AutocomRecordedFormat.entries.toList()
        AutocomRecordedRoute.TRAILER_SIDE ->
            listOf(AutocomRecordedFormat.UDS, AutocomRecordedFormat.UDS_IDENTITY,
                AutocomRecordedFormat.UDS_ISOTP, AutocomRecordedFormat.CAN_ENVELOPE_UDS, AutocomRecordedFormat.CAN_WINDOW_UDS,
                AutocomRecordedFormat.KWP, AutocomRecordedFormat.KWP_TRACE, AutocomRecordedFormat.KWP_PASSIVE, AutocomRecordedFormat.UNKNOWN)
        AutocomRecordedRoute.TRAILER_FRONT, AutocomRecordedRoute.TRAILER_DIRECT ->
            listOf(AutocomRecordedFormat.UDS, AutocomRecordedFormat.UDS_IDENTITY,
                AutocomRecordedFormat.UDS_ISOTP, AutocomRecordedFormat.CAN_ENVELOPE_UDS, AutocomRecordedFormat.CAN_WINDOW_UDS) +
                (if(route==AutocomRecordedRoute.TRAILER_DIRECT) listOf(AutocomRecordedFormat.KWP, AutocomRecordedFormat.KWP_TRACE, AutocomRecordedFormat.KWP_PASSIVE) else emptyList()) +
                AutocomRecordedFormat.UNKNOWN
        AutocomRecordedRoute.TRUCK_UNKNOWN, AutocomRecordedRoute.TRAILER_UNKNOWN ->
            listOf(AutocomRecordedFormat.UNKNOWN)
    }
    fun review(kind: VehicleKind, route: AutocomRecordedRoute, format: AutocomRecordedFormat,
        input: String, source: String = ""): AutocomRecordedResult {
        fun rejected(reason: String) = AutocomRecordedResult(AutocomRecordedOutcome.REJECTED,listOf(reason))
        if (route.kind != kind || format !in formats(route)) return rejected("Маршрут и формат не согласованы")
        if (input.isBlank() || input.length > TruckOfflineReview.MAX_INPUT) return rejected("Неверный размер записи")
        if (format == AutocomRecordedFormat.CDP_ACTROS_MP3_ASCII) {
            Mp3RecordedFaultSeries.analyze(input)?.let {
                return AutocomRecordedResult(AutocomRecordedOutcome.DECODED, it)
            }
            Mp3RecordedParameters.analyze(input)?.let {
                return AutocomRecordedResult(AutocomRecordedOutcome.DECODED, it)
            }
            val r = CdpActrosMp3RecordedReply.parse(input)
                ?: return rejected("Нужны списки DTC с их подробными ответами или до пяти пар параметров одного блока Actros MP3. Неподтверждённый формат не означает пустую память ошибок.")
            return AutocomRecordedResult(AutocomRecordedOutcome.DECODED, listOf(
                if (r.codes.isEmpty()) r.block + " · в записанном ответе кодов ошибок нет"
                else r.block + " · коды из записи: " + r.codes.joinToString(", "),
                "Запись Actros MP3 не привязана к выбранной машине. Статус ошибок, шина и связь здесь не проверялись."
            ))
        }
        if (format == AutocomRecordedFormat.UNKNOWN) return AutocomRecordedResult(
            AutocomRecordedOutcome.UNRECOGNIZED,listOf("Формат не установлен; диагноз не определён"))
        if (format == AutocomRecordedFormat.CAN_WINDOW_J1939 || format == AutocomRecordedFormat.CAN_WINDOW_UDS)
            return MiniCaptureWindow.review(input,source,format==AutocomRecordedFormat.CAN_WINDOW_J1939)
        if (format == AutocomRecordedFormat.CAN_ENVELOPE_J1939 || format == AutocomRecordedFormat.CAN_ENVELOPE_UDS)
            return MiniCanEnvelope.review(input,source,format==AutocomRecordedFormat.CAN_ENVELOPE_J1939)
        if (format == AutocomRecordedFormat.J1939_INVENTORY) return TruckJ1939Inventory.review(input)
        if (format == AutocomRecordedFormat.UDS_IDENTITY) return MiniIdentityTrace.review(input,kind)
        if (format == AutocomRecordedFormat.UDS_ISOTP) return TruckIsoTpCapture.review(input,source)
        if (format == AutocomRecordedFormat.KWP_PASSIVE) return MiniKlinePassive.review(input)
        if (format == AutocomRecordedFormat.KWP_TRACE) return MiniKwpTrace.review(input,source)
        if (format == AutocomRecordedFormat.KWP) {
            val r = OfflineKwpReview.parse(input)
            return AutocomRecordedResult(if(r is OfflineKwpResult.Accepted) AutocomRecordedOutcome.PARTIAL
                else AutocomRecordedOutcome.REJECTED,listOf(OfflineKwpReview.reportText(r)))
        }
        if (format == AutocomRecordedFormat.UDS && kind == VehicleKind.TRAILER) {
            val r = OfflineCaptureReview.parse(input,false,0L)
            val outcome = when(r) {
                is CaptureResult.Rejected -> AutocomRecordedOutcome.REJECTED
                is CaptureResult.Negative, is CaptureResult.Count -> AutocomRecordedOutcome.PARTIAL
                is CaptureResult.Report -> AutocomRecordedOutcome.DECODED
            }
            val hints=when(r){
                is CaptureResult.Report -> MiniDiagnosticHints.bounded(r.records.mapNotNull{MiniDiagnosticHints.uds(it.raw.rawHex)})
                is CaptureResult.Negative -> MiniDiagnosticHints.nrc(r.reason)
                else -> emptyList()
            }
            return AutocomRecordedResult(outcome,listOf(OfflineCaptureReview.reportText(r)),hints)
        }
        val protocol = when(format) {
            AutocomRecordedFormat.J1939_DM1 -> TruckOfflineProtocol.DM1
            AutocomRecordedFormat.J1939_DM2 -> TruckOfflineProtocol.DM2
            AutocomRecordedFormat.J1939_CAPTURE -> TruckOfflineProtocol.CAN_CAPTURE
            AutocomRecordedFormat.J1587 -> TruckOfflineProtocol.J1587
            AutocomRecordedFormat.UDS -> TruckOfflineProtocol.UDS
            else -> return rejected("Неизвестный формат")
        }
        val r = TruckOfflineReview.decode(protocol,input,source)
        val outcome = when(r.outcome) {
            TruckReviewOutcome.INVALID -> AutocomRecordedOutcome.REJECTED
            TruckReviewOutcome.UNSUPPORTED, TruckReviewOutcome.NO_OBSERVATION -> AutocomRecordedOutcome.UNRECOGNIZED
            TruckReviewOutcome.PARTIAL, TruckReviewOutcome.COUNT_ONLY, TruckReviewOutcome.NEGATIVE -> AutocomRecordedOutcome.PARTIAL
            TruckReviewOutcome.RECORDS, TruckReviewOutcome.EMPTY_OBSERVATION -> AutocomRecordedOutcome.DECODED
        }
        return AutocomRecordedResult(outcome,r.details,r.researchHints)
    }
}
