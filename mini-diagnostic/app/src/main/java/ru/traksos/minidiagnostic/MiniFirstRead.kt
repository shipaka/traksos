package ru.traksos.minidiagnostic

/**
 * Only the explicit direct J1939 equipment variant is eligible. A wiring card
 * is not a DTC trace. Never turn a bare model, year or telematics row into TX.
 * CAN1, 6 H / 14 L, 250 kbit/s on the vehicle's J1962 connector:
 * https://sftp.fmsvega.com/CanDatabase/Trucks/KAMAZ/KAMAZ_6511_2007-/KAMAZ_6511_2007-_CAN-manual_v1.0.pdf pp.1,3 (65111 inside)
 * https://sftp.fmsvega.com/CanDatabase/Trucks/KAMAZ/КАМАЗ_Компас_5/КАМАЗ_Компас_5_CAN-manual_v1.0.pdf pp.1,2
 * Scanmatik 2 §6.6.1 distinguishes other connectors and the second network.
 * The ranges limit the picker, not proof for every year or engine.
 */
internal object MiniFirstRead {
    private const val MAKE="КамАЗ"
    private const val SUFFIX=" · штатный OBD J1939 напрямую"
    private val ranges=mapOf("65111" to 2012..2026,"Компас 5" to 2023..2026)
    private fun entry(make:String?,model:String?)=if(make!=MAKE)null else
        ranges.entries.singleOrNull{model==it.key+SUFFIX}
    fun years(make:String?,model:String?)=entry(make,model)?.value
    fun expand(t:TruckCandidate):TruckCandidate {
        if(t.maker!=MAKE)return t
        val extra=ranges.keys.filter{it in t.families}.map{it+SUFFIX}
        return t.copy(families=(t.families+extra).distinct())
    }
    fun matches(v:MiniSelectedRead):Boolean {
        if(v.system!=null)return false
        val range=years(v.make,v.model) ?: return false
        return v.year in range
    }
    fun hasVariant(v:MiniSelectedRead):Boolean = v.system==null && v.make==MAKE &&
        ranges[v.model]?.contains(v.year)==true
}
