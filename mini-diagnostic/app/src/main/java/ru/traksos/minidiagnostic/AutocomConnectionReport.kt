package ru.traksos.minidiagnostic

// Advisory Android cache only: no service discovery, identity or connection claims.
internal enum class AutocomSppCache { UNKNOWN, EMPTY, PRESENT, ABSENT }
internal enum class AutocomDeviceType { UNKNOWN, CLASSIC, LE, DUAL }
internal object AutocomConnectionReport {
    private const val SPP_UUID="00001101-0000-1000-8000-00805f9b34fb"
    fun type(androidType:Int?)=when(androidType){
        1->AutocomDeviceType.CLASSIC
        2->AutocomDeviceType.LE
        3->AutocomDeviceType.DUAL
        else->AutocomDeviceType.UNKNOWN
    }
    fun cache(uuids:List<String>?)=when{
        uuids==null->AutocomSppCache.UNKNOWN
        uuids.isEmpty()->AutocomSppCache.EMPTY
        uuids.any{it.equals(SPP_UUID,ignoreCase=true)}->AutocomSppCache.PRESENT
        else->AutocomSppCache.ABSENT
    }
    fun phaseForSelection(phase:MiniSppPhase,matchesSelected:Boolean):MiniSppPhase =
        if(matchesSelected)phase else MiniSppPhase.IDLE

    private fun phoneStage(health:MiniBluetoothHealth,selected:Boolean):String=when(health){
        MiniBluetoothHealth.OFF->"Bluetooth выключен."
        MiniBluetoothHealth.PERMISSION_REQUIRED->"Нет доступа к ближайшим устройствам."
        MiniBluetoothHealth.UNSUPPORTED->"Bluetooth Classic недоступен."
        MiniBluetoothHealth.PAIRING_LOST->"Сопряжение потеряно."
        MiniBluetoothHealth.UNKNOWN->"Состояние Bluetooth не подтверждено."
        MiniBluetoothHealth.READY->if(selected)"Адаптер выбран в Android." else "Выберите сопряжённый Autocom."
    }

    private fun adapterStage(health:MiniBluetoothHealth,phase:MiniSppPhase,selected:Boolean):String=when{
        health!=MiniBluetoothHealth.READY||!selected->"Открытый канал не подтверждён."
        phase==MiniSppPhase.CONNECTED->"Bluetooth-канал SPP открыт."
        phase==MiniSppPhase.CONNECTING->"Mini открывает Bluetooth-канал."
        phase==MiniSppPhase.FAILED->"Bluetooth-канал не открылся или оборвался."
        else->"Bluetooth-канал ещё не проверен."
    }

    // Accept only structured state; never concatenate a raw journal, device
    // name, address, UUID list, serial, response, or exception message.
    fun render(health:MiniBluetoothHealth,phase:MiniSppPhase,selected:Boolean,
        manual:Boolean,type:AutocomDeviceType,cache:AutocomSppCache,
        outcome:MiniBenchOutcome?,retryAttempt:Int,journalCount:Int):String =
        listOf("TrakSOS · Autocom · снимок состояния v1",
            "Bluetooth: "+health.name,
            "Состояние владельца SPP: "+phase.name,
            "Устройство выбрано: "+if(selected)"да" else "нет",
            "Выбор: "+when{!selected->"нет";manual->"ручной";else->"автоматический"},
            "Тип Bluetooth: "+type.name,
            "SPP в кеше UUID: "+cache.name,
            "Последняя проверка интерфейса: "+(outcome?.name?:"NOT_OBSERVED"),
            "Попыток автоматического переподключения: "+retryAttempt.coerceIn(0,3),
            "Локальных сеансов: "+journalCount.coerceAtLeast(0),
            "Кеш UUID не подтверждает доступность сервиса.",
            "Связь с ЭБУ: не подтверждена этим отчётом."
        ).plus(listOf(
            "",
            "1. Телефон: "+phoneStage(health,selected),
            "2. Autocom: "+adapterStage(health,phase,selected),
            "3. Блок автомобиля: этим отчётом не проверяется."
        )).joinToString("\n")
}
