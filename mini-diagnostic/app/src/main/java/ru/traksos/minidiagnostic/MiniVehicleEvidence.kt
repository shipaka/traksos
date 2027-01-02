package ru.traksos.minidiagnostic

import android.content.Context
import java.security.MessageDigest

/** Local positive evidence only, scoped to a specific garage entry. No cross-car
 * fallback to a model, registration number, adapter or last connection. */
internal object MiniVehicleEvidence {
    private const val NAME="mini_seen_equipment_v1"
    private fun hash(vararg cells:String):String{
        val value=cells.joinToString(""){it.length.toString()+"#"+it}
        return MessageDigest.getInstance("SHA-256").digest(value.toByteArray()).joinToString(""){"%02x".format(it)}
    }
    fun key(card:MiniGarageCard?,account:String):String? {
        if(card==null || card.trailer || account.isBlank() || account!=card.owner)return null
        val v=card.vehicle
        if(v.id.isBlank())return null
        return hash(account)+"."+hash(v.id,v.brand,v.model,v.year?.toString().orEmpty())
    }
    fun observed(rows:List<MiniScanBlock>)=rows.filter{r->
        r.listRead && r.networkSystem==null && (r.id.startsWith("S6_") && miniEquipment(r.id)!=null ||
            r.id.startsWith("SCANIA500_") || r.id.startsWith("VOLVO_") || r.id.startsWith("SAE1587_"))
    }.mapTo(mutableSetOf()){it.id}

    private fun store(c:Context)=c.applicationContext.getSharedPreferences(NAME,Context.MODE_PRIVATE)
    @Synchronized fun prior(c:Context,card:MiniGarageCard?):Set<String>{
        val id=key(card,MiniPrivateHistory.account(c)) ?: return emptySet()
        return store(c).getStringSet(id,null)?.toSet().orEmpty()
    }
    @Synchronized fun record(c:Context,card:MiniGarageCard?,rows:List<MiniScanBlock>){
        val id=key(card,MiniPrivateHistory.account(c)) ?: return
        val added=observed(rows)
        if(added.isEmpty())return
        val p=store(c)
        val before=p.getStringSet(id,null).orEmpty()
        if(!before.containsAll(added))p.edit().putStringSet(id,before+added).apply()
    }
    @Synchronized fun forget(c:Context,account:String){
        if(account.isBlank())return
        val prefix=hash(account)+"."
        val p=store(c)
        val editor=p.edit()
        p.all.keys.filter{it.startsWith(prefix)}.forEach{editor.remove(it)}
        editor.apply()
    }
}
