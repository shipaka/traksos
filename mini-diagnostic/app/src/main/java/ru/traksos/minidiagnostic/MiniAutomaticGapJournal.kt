package ru.traksos.minidiagnostic

// Parser evidence only; never export arbitrary input, VIN or ECU serial.
// A standard SPN/FMI label is not an exact manufacturer-specific diagnosis.
// Until the exact signed dictionary is available, retain candidate tokens.
internal object MiniAutomaticGapJournal {
    fun keys(kind:VehicleKind,route:AutocomRecordedRoute,format:AutocomRecordedFormat,
        origin:MiniCaptureOrigin,outcome:AutocomRecordedOutcome,hints:List<MiniGapHint>):List<MiniGapKey>{
        if(route.kind!=kind || format !in AutocomRecordedRouter.formats(route))return emptyList()
        val tokens=MiniGapQueue.batchKeys(kind,route,format,origin,hints)
        val reason=when(outcome){
            AutocomRecordedOutcome.REJECTED -> MiniGapReason.INVALID_CAPTURE
            AutocomRecordedOutcome.UNRECOGNIZED -> if(format==AutocomRecordedFormat.UNKNOWN)MiniGapReason.UNKNOWN_ECU else MiniGapReason.NO_OBSERVATION
            AutocomRecordedOutcome.PARTIAL -> if(tokens.any{it.reason==MiniGapReason.MEMORY_UNAVAILABLE})null else MiniGapReason.UNKNOWN_ECU
            AutocomRecordedOutcome.DECODED -> null
        }
        val marker=reason?.let{MiniGapKey(kind,route,format,origin,it,"","","","",MiniGapTokenKind.NONE,"")}
        return (tokens+listOfNotNull(marker)).distinct().filter(MiniGapQueue::valid)
    }
    fun truck(review:TruckReview):List<MiniGapKey>{
        val format=when(review.protocol){
            TruckOfflineProtocol.DM1 -> AutocomRecordedFormat.J1939_DM1
            TruckOfflineProtocol.DM2 -> AutocomRecordedFormat.J1939_DM2
            TruckOfflineProtocol.J1587 -> AutocomRecordedFormat.J1587
            TruckOfflineProtocol.UDS -> AutocomRecordedFormat.UDS
            TruckOfflineProtocol.CAN_CAPTURE -> AutocomRecordedFormat.J1939_CAPTURE
        }
        val outcome=when(review.outcome){
            TruckReviewOutcome.INVALID -> AutocomRecordedOutcome.REJECTED
            TruckReviewOutcome.NO_OBSERVATION,TruckReviewOutcome.UNSUPPORTED -> AutocomRecordedOutcome.UNRECOGNIZED
            TruckReviewOutcome.PARTIAL,TruckReviewOutcome.COUNT_ONLY,TruckReviewOutcome.NEGATIVE -> AutocomRecordedOutcome.PARTIAL
            TruckReviewOutcome.RECORDS,TruckReviewOutcome.EMPTY_OBSERVATION -> AutocomRecordedOutcome.DECODED
        }
        return keys(VehicleKind.TRUCK,AutocomRecordedRoute.TRUCK_PORT,format,MiniCaptureOrigin.UNKNOWN,outcome,review.researchHints)
    }
    fun message(keys:List<MiniGapKey>,saved:Boolean):String=when{
        keys.isEmpty() -> "Нет новых технических признаков для журнала"
        saved -> "Автоматически сохранено в журнале: "+keys.size+" технических признаков. Это не подтверждённые диагнозы."
        else -> "Не удалось записать технический журнал. Предыдущие записи сохранены; повторите сохранение."
    }
}
