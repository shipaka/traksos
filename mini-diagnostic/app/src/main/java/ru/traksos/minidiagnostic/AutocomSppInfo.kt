package ru.traksos.minidiagnostic

// Android's device type and UUID cache are advisory, not proof of an open SPP
// channel or of vehicle compatibility. Never expose a device name or MAC.
object AutocomSppInfo {
    const val SPP_UUID="00001101-0000-1000-8000-00805f9b34fb"
    fun describe(type:Int,uuids:List<String>?):String {
        val kind=when(type){
            1->"Classic"
            2->"LE"
            3->"Dual"
            else->"неизвестен"
        }
        val cache=when{
            uuids.isNullOrEmpty()->"кеш UUID пуст или недоступен"
            uuids.any{it.equals(SPP_UUID,ignoreCase=true)}->"SPP указан в кеше UUID"
            else->"SPP не указан в кеше UUID"
        }
        return "Тип Bluetooth: "+kind+"; "+cache+". Кеш не подтверждает доступность сервиса."
    }
    fun connected(elapsedMs:Long,info:String):String =
        "RFCOMM: результат открытия за "+elapsedMs.coerceAtLeast(0)+" мс. "+info
    fun failure(connected:Boolean,metadata:Boolean):String=when{
        !connected->"Не удалось открыть защищённый RFCOMM/SPP; команды не отправлялись. Проверьте сопряжение и отсутствие другого клиента."
        metadata->"Ошибка после открытия RFCOMM; запрос метаданных мог быть отправлен. Сокет закрыт."
        else->"Ошибка после открытия RFCOMM; команды не отправлялись. Сокет закрыт."
    }
}
