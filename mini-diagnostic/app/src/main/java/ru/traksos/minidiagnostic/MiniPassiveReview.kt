package ru.traksos.minidiagnostic

// Review a verified passive observation only after independent connector and
// protocol selection. No storage, upload, automatic ECU identity or commands.
internal object MiniPassiveReview {
    fun review(window:MiniPassiveWindow,route:AutocomRecordedRoute,
        format:AutocomRecordedFormat,source:String=""):AutocomRecordedResult{
        fun reject(reason:String)=AutocomRecordedResult(AutocomRecordedOutcome.REJECTED,listOf(reason))
        val compatible=when(window.path){
            MiniPassivePath.ISO11992->route in listOf(AutocomRecordedRoute.TRAILER_FRONT,AutocomRecordedRoute.TRAILER_DIRECT)
            MiniPassivePath.ISO11898->route in listOf(AutocomRecordedRoute.TRUCK_PORT,AutocomRecordedRoute.TRAILER_DIRECT)
            MiniPassivePath.KLINE->route in listOf(AutocomRecordedRoute.TRUCK_PORT,AutocomRecordedRoute.TRAILER_SIDE,AutocomRecordedRoute.TRAILER_DIRECT)
        }
        if(!compatible)return reject("Выбранный разъём не согласован с интерфейсом окна")
        val allowed=when(window.path){
            MiniPassivePath.ISO11992->emptyList()
            MiniPassivePath.ISO11898->listOf(AutocomRecordedFormat.CAN_WINDOW_J1939,AutocomRecordedFormat.CAN_WINDOW_UDS)
            MiniPassivePath.KLINE->listOf(AutocomRecordedFormat.KWP_PASSIVE)
        }
        val inspection=MiniCaptureInspection.inspect(route.kind,route,window.text)
        if(!inspection.valid)return reject("Контейнер не прошёл проверку")
        if(window.count==0)return AutocomRecordedResult(AutocomRecordedOutcome.UNRECOGNIZED,
            listOf("Окно без наблюдений; отсутствие ошибок не установлено"))
        if(format !in allowed||format !in inspection.candidates)return reject("Для интерфейса и выбранного формата нет подтверждённого офлайн-разбора")
        val result=AutocomRecordedRouter.review(route.kind,route,format,window.text,source)
        return result.copy(details=listOf("Пассивное окно: только наблюдение; протокол и разъём указаны вручную.")+result.details,
            researchHints=emptyList())
    }
}
