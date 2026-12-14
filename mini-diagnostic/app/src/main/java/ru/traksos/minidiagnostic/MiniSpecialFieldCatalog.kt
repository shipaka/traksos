package ru.traksos.minidiagnostic

import java.net.URLEncoder
import org.json.JSONObject

internal data class MiniSpecialFieldRequest(val query:String,val make:String="",val model:String="",val year:String=""){
    fun encoded():String {
        require(query.isNotBlank()&&query==query.trim()&&query.length<=200)
        require(make==make.trim()&&model==model.trim()&&make.length<=100&&model.length<=100)
        require(listOf(query,make,model,year).none{v->v.any{it.isISOControl()}})
        require(miniSpecialFieldValidYear(year))
        fun enc(v:String)=URLEncoder.encode(v,"UTF-8")
        return listOf("query" to query,"make" to make,"model" to model,"year" to year)
            .filter{it.second.isNotEmpty()}.joinToString("&"){it.first+"="+enc(it.second)}
    }
}
internal fun miniSpecialFieldValidYear(year:String):Boolean =
    year.isEmpty()||(year.matches(Regex("[0-9]{4}"))&&year.toInt() in 1900..2100)

internal data class MiniSpecialFieldRow(
    val id:String,val make:String,val model:String,val buildMonth:String,val engine:String,
    val fuse:String,val ratingA:Int,val factoryLabel:String,val wireLabel:String,
    val consumers:List<String>,val powerNote:String,val wiringNote:String,val scopeNote:String,val sourceDate:String
)

internal object MiniSpecialFieldCatalog{
    // Reject unexpected publication/type, unbound responses and oversized fields.
    // Unknown full guidance remains inaccessible, not an offline fallback.
    fun parse(response:JSONObject,accountId:String):List<MiniSpecialFieldRow>{
        require(accountId.isNotBlank()&&response.opt("accountId")==accountId)
        require(response.opt("publication")=="basic_field_observations")
        val records=response.getJSONArray("records")
        require(records.length()<=100)
        return (0 until records.length()).map{i->
            val row=records.getJSONObject(i)
            fun str(key:String,max:Int=2000):String{
                val v=row.get(key)
                require(v is String&&v.isNotBlank()&&v.length<=max&&!v.any{it.isISOControl()})
                return v
            }
            require(str("category")=="special-equipment"&&str("subcategory")=="hdd")
            require(str("status")=="field_observation"&&row.opt("fullGuidanceAvailable")==false)
            val a=row.get("ratingA")
            require(a is Number&&a.toDouble() in 1.0..1000.0&&a.toDouble()==a.toInt().toDouble())
            val items=row.getJSONArray("consumers")
            require(items.length() in 1..100)
            val consumers=(0 until items.length()).map{j->
                val v=items.get(j)
                require(v is String&&v.isNotBlank()&&v.length<=300&&!v.any{it.isISOControl()})
                v
            }
            MiniSpecialFieldRow(str("id",160),str("make",100),str("model",100),str("observedBuildMonth",20),
                str("engine",200),str("fuse",100),a.toInt(),str("factoryLabel",200),str("wireLabel",200),
                consumers,str("powerNote"),str("wiringNote"),str("scopeNote"),str("sourceDate",20))
        }
    }
}
