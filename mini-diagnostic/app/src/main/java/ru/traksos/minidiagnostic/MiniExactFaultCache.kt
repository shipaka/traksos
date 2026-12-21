package ru.traksos.minidiagnostic

import android.content.Context
// This scope is declared by the user; the import cannot attest the physical truck or ECU.
internal data class MiniExactFaultScope(
    val vehicle:MiniDtcQuery,
    val protocol:String,
    val ecu:String,
) {
    fun valid()=vehicle.valid()&&vehicle.filterVehicle&&!vehicle.bySpn&&vehicle.year.isNotBlank()&&
        vehicle.value==vehicle.value.trim()&&protocol in setOf("J1939","UDS")&&
        ecu.length in 1..120&&ecu==ecu.trim()&&ecu.none{it.isISOControl()}

    fun select(results:MiniDtcResults):MiniDtcLink? {
        if(!valid()||results.hasMore||results.total!=results.items.size)return null
        return results.items.filter{
            it.protocol==protocol&&it.ecu==ecu&&it.code==vehicle.value
        }.singleOrNull()?.links?.singleOrNull()
    }

}

internal data class MiniImportedFaultCode(val protocol:String,val code:String) {
    companion object {
        private val pair=Regex("SPN ([0-9]{1,6}) / FMI ([0-9]{1,2})")
        private val uds=Regex("[0-9A-F]{6}")
        fun fromDisplay(protocol:TruckOfflineProtocol?,label:String):MiniImportedFaultCode?=when(protocol){
            TruckOfflineProtocol.DM1,TruckOfflineProtocol.DM2 ->
                pair.matchEntire(label)?.destructured?.let{(a,b)->
                    val spn=a.toInt();val fmi=b.toInt()
                    if(spn in 0..524287&&fmi in 0..31)MiniImportedFaultCode("J1939","$spn:$fmi") else null
                }
            TruckOfflineProtocol.UDS -> label.takeIf{uds.matches(it)}?.let{MiniImportedFaultCode("UDS",it)}
            else -> null
        }
    }
}

// Migration only: no extended TechBase card content is persisted.
internal object MiniExactFaultCache {
    fun clear(c:Context){
        c.applicationContext.getSharedPreferences("mini_exact_techbase_cache_v1",Context.MODE_PRIVATE)
            .edit().clear().apply()
    }
}
