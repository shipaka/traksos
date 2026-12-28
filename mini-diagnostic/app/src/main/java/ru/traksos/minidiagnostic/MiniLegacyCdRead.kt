package ru.traksos.minidiagnostic

/** Only black Type I and the listed electrical architectures. J is ignition,
 * not a second CAN line on these diagrams. Never reuse a dual-line lead. */
internal class MiniLegacyCdRead private constructor(v:MiniSelectedRead,build:String):MiniNinePinRead(v){
    override val vehicleCheck="По схеме шасси подтверждены "+build+" и штатный чёрный Type I на 9 контактов с диагностическим J1939 250 кбит/с на C/D. Исключены 6-pin, зелёный, OBD13 и отдельная линия Cummins."
    override val cableCheck="До подключения проверены A (масса), B (плюс), напряжение и совместимость CDP+. Пассивный переходник C→6, D→14. J — плюс зажигания. H/J изолированы, другие линии не соединены."
    override val refusal="LEGACY_CD_NOT_CONFIRMED"
    override val routes=listOf(CdpJ1939Route.CAN_6_14_250)
    override fun events()=listOf("LEGACY_CD_614_250_VERIFIED")

    companion object {
        // Volvo VN Gen 2, Fig. 8. 2013+ ISO/OBD and green Cummins excluded.
        // https://www.hhrvresource.com/sites/default/files/dfiles/PV776-20177347_ElectricalGeneral_V2_1105.pdf#page=17
        // https://www.volvotrucks.us/volvo-premium-tech-tool/media/fragments/obd-changes-for-2016.pdf
        // Mack Body Builder Instructions 7.2017 Fig. 31 p.54: export engines only.
        // https://www.macktrucks.com/media/files/parts-and-service/support/body-builders/manuals/heavy-duty/2022/mack-section-3-vecu4-04.pdf#page=67
        fun offer(v:MiniSelectedRead):MiniLegacyCdRead? {
            if(v.system!=null)return null
            val build=when(v.make){
                "Volvo" -> if(v.model in listOf("VNL","VNM") && v.year in 2006..2012)
                    "США/Канада, VN Version 2, двигатель Volvo, провода 406C/407C" else return null
                "Mack" -> if(v.year==2017)when(v.model){
                    "Granite" -> "экспортное исполнение GU, двигатель Mack, VECU4"
                    "Titan" -> "экспортное исполнение TD, двигатель Mack, VECU4"
                    else -> return null
                } else return null
                else -> return null
            }
            return if(v.addressedProfiles().isEmpty())MiniLegacyCdRead(v,build) else null
        }
    }
}
