package ru.traksos.minidiagnostic

import android.content.Context

internal data class MiniLastVehicle(val kind:VehicleKind,val maker:String,val model:String,val localAlias:String,val year:Int?=null)
internal object MiniLastVehiclePolicy{
    fun valid(value:MiniLastVehicle,truck:Map<String,List<String>>,trailer:Map<String,List<String>>):Boolean{
        if(value.year!=null && (value.kind!=VehicleKind.TRUCK || value.year !in TruckReadChoice.years))return false
        val models=if(value.kind==VehicleKind.TRUCK)truck else trailer
        if(value.maker.isBlank()||value.model.isBlank()||value.model !in models[value.maker].orEmpty())return false
        if(value.localAlias.length>48||value.localAlias.any{it.isISOControl()||it=='|'})return false
        return value.kind==VehicleKind.TRUCK||value.localAlias.isEmpty()
    }
    fun valid(value:MiniLastVehicle)=valid(value,TruckCatalog.candidates.associate{it.maker to it.families},
        MiniTrailerModelCatalog.makes.associate{it.maker to it.models})
}
internal class MiniLastVehicleStore(context:Context){
    private val prefs=context.applicationContext.getSharedPreferences("mini_last_vehicle_v1",Context.MODE_PRIVATE)
    fun read():MiniLastVehicle?=runCatching{
        val kind=VehicleKind.entries.firstOrNull{it.name==prefs.getString("kind",null)}?:return null
        MiniLastVehicle(kind,prefs.getString("maker","").orEmpty(),prefs.getString("model","").orEmpty(),
            prefs.getString("alias","").orEmpty(),if(prefs.contains("year"))prefs.getInt("year",0) else null).takeIf{MiniLastVehiclePolicy.valid(it)}
    }.getOrNull()
    fun save(value:MiniLastVehicle):Boolean{
        if(!MiniLastVehiclePolicy.valid(value))return false
        return prefs.edit().putString("kind",value.kind.name).putString("maker",value.maker)
            .putString("model",value.model).putString("alias",value.localAlias)
            .apply{if(value.year==null)remove("year") else putInt("year",value.year)}.commit()
    }
    fun clear():Boolean=prefs.edit().clear().commit()
}
