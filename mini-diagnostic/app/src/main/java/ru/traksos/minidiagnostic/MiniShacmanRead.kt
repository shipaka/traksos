package ru.traksos.minidiagnostic

/** Candidate labels refer to the adapter end. Never infer polarity from a pair number.
 * No entry authorises a request without the vehicle and cable check. */
internal object MiniShacmanRead {
    private val low=CdpJ1939Route.CAN_6_14_250
    private val high=CdpJ1939Route.CAN_6_14_500
    private val gearbox=CdpJ1939Route.CAN_3_11_500
    private const val check=" До подключения проверьте по схеме шасси и кабеля питание, массы, полярность H/L, назначение сети и скорость. При расхождении не подключайте. Опрос DM1 экспериментальный. Молчание не означает отсутствие ошибок."
    // Factory launch years. Bound automatic selection without relaxing any manual line restriction.
    // https://www.shacman.com/about/our-story
    fun inGeneration(v:MiniSelectedRead) = v.make!="Shacman" || when(v.model){
        "F3000" -> v.year >= 2009
        "X5000" -> v.year >= 2019
        "X6000" -> v.year >= 2020
        else -> true
    }
    fun offer(v:MiniSelectedRead):MiniSelectedSae.Offer? {
        if(v.make!="Shacman" || v.system!=null)return null
        return when(v.model){
            // F3000 manual p.73, Cummins China-V ISM. No documented adapter output.
            "F3000" -> MiniSelectedSae.Offer(CdpJ1939Route.entries.toList(),
                "Только Cummins ISM China V, проверочный разъём двигателя J1939. Исключите J1708. Укажите один фактический выход переходника на CDP+ и подтверждённую скорость. 11/12 не равно 12/13."+check,"SHACMAN_ISM")
            // Single field report 2023. No inference from the telematics speed.
            "X3000","SX32586V384","SX32586V385","SX33186V366" -> if(v.year==2023)MiniSelectedSae.Offer(listOf(low,high),
                (if(v.model=="X3000")"Только Weichai " else "Только X3000 Weichai WP12.430E50, ")+
                "Bosch EDC17CV44. Сверьте маркировку ЭБУ. Только подтверждённый J1939 двигателя на 1H/9L через отдельный изолированный переходник на 6H/14L CDP+. Прямой кабель для этой пары не подходит. Скорость по схеме ЭБУ, при неизвестной скорости или 1 Мбит/с отмените. Не меняйте проводку машины."+check,"SHACMAN_X3") else null
            // X5000 manual II pp.344-345. D_CAN via GW, not C_CAN.
            "X5000" -> MiniSelectedSae.Offer(listOf(high),
                "Только исполнение с D_CAN через шлюз, 6H/14L, 500 кбит/с и прямым кабелем. Отдельно подтвердите сервисный J1939 через шлюз. При доступе только по UDS этот опрос не подходит. Сеть шасси 250 сюда не относится. 12/13 не подключать как 11/12."+check,"SHACMAN_X5")
            // X6000 Basic Electrical Harness Positions I.3. Cummins uses a
            // different physical lead. Never combine that lead with direct OBD.
            "X6000" -> MiniSelectedSae.Offer(listOf(high,gearbox,low),
                "Прямой кабель: 6/14 — шлюз, 3/11 — КПП, обе 500 кбит/с. Для Cummins отдельно: только через изолированный переходник с 2/10 на 6/14 CDP+ при 250. На прямом кабеле 250 не выбирать. Резерв Weichai 1/9 на 1 Мбит/с не поддерживается."+check,"SHACMAN_X6")
            else -> null
        }
    }
    fun compatible(scope:String,lines:Collection<CdpJ1939Route>)=when(scope){
        "SHACMAN_ISM","SHACMAN_X3" -> lines.size==1
        "SHACMAN_X6" -> low !in lines || lines.size==1
        else -> true
    }
}
