package ru.traksos.minidiagnostic

// Navistar IK0800080, IK0800374. Model years only bound the pilot.
// https://static.nhtsa.gov/odi/tsbs/2021/MC-10202883-0001.pdf#page=2
internal class MiniInternationalTypeOne private constructor(v:MiniSelectedRead):MiniNinePinRead(v){
    override val vehicleCheck="США/Канада, дизель. По схеме шасси штатный чёрный 9-контактный Type I с J1939 250 кбит/с на C/D. Зелёный и 6-контактный разъёмы исключены."
    override val cableCheck="До подключения проверены питание, полярность и масса. Пассивный переходник CDP+ соединяет C с 6 и D с 14 без перемычек на другие линии."
    override val refusal="INTL_TYPE1_NOT_CONFIRMED"
    override val routes=listOf(CdpJ1939Route.CAN_6_14_250)
    override fun events()=listOf("INTL_TYPE1_CD_614_250_VERIFIED")

    companion object {
        fun offer(v:MiniSelectedRead,configured:Boolean):MiniInternationalTypeOne? {
            if(configured || v.system!=null || v.make!="International")return null
            val years=when(v.model){
                "7400","7600","9900i" -> 2006..2015
                "9200i" -> 2006..2008
                else -> return null
            }
            if(v.year !in years || v.addressedProfiles().isNotEmpty())return null
            return MiniInternationalTypeOne(v)
        }
    }
}
