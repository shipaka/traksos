package ru.traksos.minidiagnostic

/** UI thread only. Created by an explicit vehicle selection, never by restoration or discovery. */
internal class MiniManualChoice(private val chosen:MiniSelectedRead) {
    private var pending=true

    fun consume(current:MiniSelectedRead?,ready:Boolean):Boolean {
        if(!pending)return false
        pending=false
        return ready && current==chosen && chosen.system==null
    }
}

/** A suggestion is never passed to the driver until the operator explicitly
 * selects the exact model. A stale dialog cannot change another vehicle. */
internal class MiniVariantChoice private constructor(
    private val source:MiniSelectedRead,val exact:MiniSelectedRead,val description:String
){
    fun confirm(current:MiniSelectedRead?,ready:Boolean):MiniSelectedRead? =
        exact.takeIf{ready && source==current}

    companion object {
        fun offer(vehicle:MiniSelectedRead,configured:Boolean):MiniVariantChoice? {
            if(configured || vehicle.system!=null || vehicle.addressedProfiles().isNotEmpty())return null
            val brand=TruckCatalog.candidates.singleOrNull{it.maker==vehicle.make} ?: return null
            val mp3=vehicle.make=="Mercedes-Benz" && vehicle.year in AddressedVehicle.mp3Years &&
                vehicle.model in listOf("Actros","Actros 3")
            val name=if(mp3)"Actros MP3" else MiniReadModels.exactLabel(vehicle) ?: return null
            val exact=MiniSelectedRead.truck(VehicleKind.TRUCK,brand,name,vehicle.year,null) ?: return null
            val description=if(mp3){
                if(exact.addressedProfiles().none{it.canReadList})return null
                "Actros MP3, ${vehicle.year} год. Штатное подключение Autocom CDP+."
            }else{
                val option=MiniDocumentedRoute.offer(vehicle) ?: return null
                if(MiniReadModels.routes(exact)!=listOf(option.line))return null
                vehicle.model+" · "+vehicle.year+"\n"+option.variant+
                    "\nШтатный 16-контактный разъём OBD13, Autocom CDP+ без переходника."
            }
            return MiniVariantChoice(vehicle,exact,description)
        }
    }
}
