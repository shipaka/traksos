package ru.traksos.minidiagnostic

import org.json.JSONObject

internal data class MiniDtcQuery(val bySpn:Boolean=true,val value:String="",val fmi:String="",
    val filterVehicle:Boolean=false,val kind:String="truck",val make:String="",val model:String="",val year:String="") {
    fun selectFormat(bySpn:Boolean):MiniDtcQuery =
        if(this.bySpn==bySpn)this else copy(bySpn=bySpn,value="",fmi="")
    private fun validNumber(text:String,max:Int,maxLength:Int)=text.length in 1..maxLength&&
        text.all{it in '0'..'9'}&&(text.toIntOrNull()?:-1) in 0..max
    fun codeInputValid():Boolean=if(bySpn)validNumber(value.trim(),524287,6) else checkedText(value,120)
    fun fmiInputValid():Boolean=fmi.isBlank()||validNumber(fmi.trim(),31,2)
    fun yearInputValid():Boolean=year.isBlank()||year.length==4&&year.all{it in '0'..'9'}&&(year.toIntOrNull()?:0) in 1900..2100
    fun valid():Boolean =
        codeInputValid()&&(!bySpn||fmiInputValid())&&
        (!filterVehicle||(kind=="truck"||kind=="trailer")&&checkedText(make,120)&&checkedText(model,120)&&yearInputValid())

    fun fields():Map<String,String> = buildMap{
        require(valid())
        if(bySpn){
            put("spn",value.trim().toInt().toString())
            if(fmi.isNotBlank())put("fmi",fmi.trim().toInt().toString())
        }else put("code",value.trim())
        if(filterVehicle){
            put("kind",kind);put("make",make.trim());put("model",model.trim())
            if(year.isNotBlank())put("year",year)
        }
    }
}
// Keep invalid overflow visible and invalid. Never convert a pasted value
// into a different valid identifier by taking just the allowed prefix.
internal fun miniDtcRetainInvalidInput(raw:String):String =
    if(raw.length<=256)raw else raw.take(255)+"…"
private fun checkedText(text:String,max:Int)=text.isNotBlank()&&text.length<=max&&text.none{it.isISOControl()}
internal data class MiniDtcLink(val id:String,val version:String,val title:String)
internal data class MiniDtcCandidate(val protocol:String,val make:String,val ecu:String,val code:String,val title:String,val links:List<MiniDtcLink>)
internal data class MiniDtcResults(val items:List<MiniDtcCandidate>,val hasMore:Boolean,val total:Int)
private fun JSONObject.text(key:String,max:Int)=getString(key).also{require(checkedText(it,max))}
internal fun readMiniDtcResults(data:JSONObject):MiniDtcResults{
    val items=data.getJSONArray("records")
    require(items.length()<=50)
    val rows=(0 until items.length()).map{i->
        val r=items.getJSONObject(i)
        val materials=r.getJSONArray("materials")
        require(materials.length()<=200)
        val links=(0 until materials.length()).map{j->
            val m=materials.getJSONObject(j)
            val id=m.getString("id");val version=m.getString("version")
            require(Regex("[a-z0-9][a-z0-9-]{0,95}").matches(id)&&version=="r1")
            MiniDtcLink(id,version,m.text("label",350))
        }
        MiniDtcCandidate(r.text("protocol",40),r.text("make",120),r.getString("ecu").also{require(it.length<=120&&it.none{ch->ch.isISOControl()})},
            r.text("code",120),r.getString("title").trim().ifEmpty{"Расшифровка не указана"}.also{require(checkedText(it,500))},links)
    }
    return MiniDtcResults(rows,data.getBoolean("hasMore"),data.getInt("total").also{require(it>=rows.size)})
}

/** A declared history report is not an ECU identification. Preserve the typed code
 * and its selected truck context, but never turn it into a material grant. */
internal data class MiniDtcHistorySeed(val query:MiniDtcQuery,val accountId:String,val contextLine:String)

internal fun miniDtcHistorySeed(raw:String,protocol:String,vehicleScope:String,make:String,model:String,
    accountId:String,contextLine:String):MiniDtcHistorySeed? {
    if(protocol!="J1939"||vehicleScope!="vehicleId"||!checkedText(accountId,120)||
        !checkedText(make,120)||!checkedText(model,120)||!checkedText(contextLine,360))return null
    val pair=Regex("J1939:(0|[1-9][0-9]{0,5}):(0|[1-9][0-9]?)").matchEntire(raw)?:return null
    val query=MiniDtcQuery(bySpn=true,value=pair.groupValues[1],fmi=pair.groupValues[2],
        filterVehicle=true,kind="truck",make=make,model=model)
    return if(query.valid())MiniDtcHistorySeed(query,accountId,contextLine)else null
}

// Candidate history scope is tied to the same linked account for the lifetime
// of the view; a changed credential cannot re-use the old seed.
internal fun miniDtcHistoryScopeCurrent(seed:MiniDtcHistorySeed?,currentAccount:String?,invalidated:Boolean)=
    seed==null||(!invalidated&&currentAccount==seed.accountId)

// Even if future editorial data supplies a link, declared history is not a
// grant to open it. The standalone catalog retains its existing behavior.
internal fun miniDtcVisibleLinks(seed:MiniDtcHistorySeed?,item:MiniDtcCandidate)=
    if(seed==null)item.links else emptyList()
