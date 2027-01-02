package ru.traksos.minidiagnostic

/** Direct entries reuse the selected SAE confirmation dialog and its route guards. */
internal enum class MiniIdentityReadEntry(
    val profile:ExtraSnapshot,
    val title:String,
    val purpose:String
) {
    IDENTITY(ExtraSnapshot.IDENTITY,"Идентификация ЭБУ J1939",
        "Артикул, тип и изготовитель ЭБУ, марка и модель компонента, число полей ПО. "+
        "По сетевому имени NAME покажем код изготовителя и функцию контроллера. "+
        "Ответ на этот запрос подтверждает только связь. Само имя в журнал не записывается."),
    CALIBRATION(ExtraSnapshot.CALIBRATION,"Калибровки ЭБУ · ID и CVN J1939",
        "Идентификаторы калибровок и контрольные значения CVN установленного ПО. Это чтение сведений ЭБУ, без записи прошивки."),
    READINESS(ExtraSnapshot.READINESS,"Готовность диагностики J1939",
        "Счётчики ошибок, пробег и время с лампой MIL и после очистки, время после запуска, прогревы и готовность проверок текущего цикла. Обозначение OBD не подтверждает полноту опроса машины.");

    companion object {
        const val scopeNote="Сначала читаются активные ошибки DM1, затем выбранные сведения. Ответы всей сети разделены по адресам; выбранная система не ограничивает запрос одним блоком. Поддержку конкретной машиной и адаптером ещё нужно проверить."

        fun forProfile(profile:ExtraSnapshot?)=entries.singleOrNull{it.profile==profile}
        fun available(selection:MiniSelectedRead?)=MiniSelectedSae.offer(selection)!=null

        // This exception belongs only to the About ECU page. It does not
        // relax the result guards of the scan, history or other feature pages.
        fun ownsResult(current:MiniSelectedRead?,recorded:MiniSelectedRead?,
            alias:String,recordedAlias:String,liveVehicle:MiniSelectedRead?,liveAlias:String,
            mode:String,profile:ExtraSnapshot?,generic:Boolean,recordedSession:Long?,liveSession:Long):Boolean =
            current!=null && current==recorded && current==liveVehicle &&
                alias.trim()==recordedAlias && alias.trim()==liveAlias &&
                mode=="j1939pilot" && forProfile(profile)!=null && !generic &&
                recordedSession!=null && recordedSession>0L && recordedSession==liveSession
    }
}
