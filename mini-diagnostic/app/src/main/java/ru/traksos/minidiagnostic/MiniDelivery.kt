package ru.traksos.minidiagnostic

import java.io.IOException
import java.util.UUID

/** A list may only survive a temporary network failure inside the same linked session. */
internal class MiniGarageMemory {
    private data class Snapshot(val owner:String,val at:Long,val rows:List<MiniGarageCard>)
    private val byKind=mutableMapOf<VehicleKind,Snapshot>()
    private val pending=mutableMapOf<VehicleKind,Any>()
    @Synchronized fun begin(kind:VehicleKind)=Any().also{pending[kind]=it}
    @Synchronized fun update(owner:String,kind:VehicleKind,token:Any,now:Long,rows:List<MiniGarageVehicle>):List<MiniGarageCard>{
        if(pending[kind]!==token)return emptyList()
        val cards=rows.map{MiniGarageCard(owner,kind==VehicleKind.TRAILER,it)}
        byKind[kind]=Snapshot(owner,now,cards)
        pending.remove(kind)
        return cards
    }
    @Synchronized fun cached(owner:String,kind:VehicleKind,now:Long):List<MiniGarageCard>{
        val snap=byKind[kind]?:return emptyList()
        return if(snap.owner==owner && now-snap.at in 0L..1_800_000L)snap.rows else emptyList()
    }
    @Synchronized fun failure(owner:String,kind:VehicleKind,token:Any,now:Long,failure:Throwable):List<MiniGarageCard>{
        if(pending[kind]!==token)return emptyList()
        pending.remove(kind)
        val transient=failure is IOException || (failure is MiniPrivateHistory.MiniHttpFailure &&
            (failure.status in 500..599 || failure.status in setOf(408,429)))
        if(!transient)byKind.remove(kind)
        return cached(owner,kind,now)
    }
    @Synchronized fun clear(){byKind.clear();pending.clear()}
}
internal data class MiniGaragePage(val rows:List<MiniGarageCard>,val offline:Boolean)

/** A saved plan is independent of the plate. An explicit garage bookmark
 * remembers only an opaque reference and a revision of the model description. */
internal data class MiniFavorite(val saved:String,val plan:MiniDriverPlan,val bound:Boolean,val card:MiniGarageCard?)
private fun garageRef(card:MiniGarageCard):String{
    val v=card.vehicle
    val ref=listOf(card.owner,card.trailer,v.id,miniMakeKey(v.brand),v.model.trim().lowercase(),v.year)
        .joinToString("\u0000")
    return UUID.nameUUIDFromBytes(ref.toByteArray(Charsets.UTF_8)).toString()
}
internal fun miniBookmarkKey(plan:MiniDriverPlan,card:MiniGarageCard?):String{
    val plain=miniShortKey(plan)
    return if(card==null)plain else "g2:"+garageRef(card)+":"+plain
}
internal fun miniFavoritePlan(key:String)=if(key.startsWith("g2:"))key.drop(3).substringAfter(':',"") else key
internal fun miniResolveFavorites(keys:Set<String>,plans:List<MiniDriverPlan>,cards:List<MiniGarageCard>,owner:String):List<MiniFavorite>{
    val index=plans.groupBy(::miniShortKey)
    val references=cards.filter{it.owner==owner && owner.isNotBlank()}.groupBy(::garageRef)
    return keys.mapNotNull{key->
        val plan=index[miniFavoritePlan(key)]?.singleOrNull()?:return@mapNotNull null
        val linked=key.startsWith("g2:")
        val card=if(!linked)null else references[key.drop(3).substringBefore(':')]?.singleOrNull()
            ?.takeIf{miniMatches(it,plan)&&miniBookmarkKey(plan,it)==key}
        MiniFavorite(key,plan,linked,card)
    }.sortedWith(compareBy({it.card==null},{it.plan.title},{it.card?.label},{it.saved}))
}

/** Every attempt has a fresh collection. Screen state can contain restored history. */
internal class MiniAttemptRows {
    private var observed=emptyList<MiniScanBlock>()
    fun observe(rows:List<MiniScanBlock>){observed=MiniProtocolSearch.merge(observed,rows)}
    fun finish(final:List<MiniScanBlock>,interrupted:Boolean):List<MiniScanBlock>{
        val rows=MiniProtocolSearch.merge(observed,final)
        return if(!interrupted)rows else rows.map{row->
            if(row.refused || row.linkOnly)row else row.interruptedList()
        }
    }
}

/** A payload rejection affects that entry alone. Auth, throttling and outages
 * stop the batch. The next batch rotates around retained failures. */
internal fun miniRecordRejected(status:Int)=status in setOf(400,409,413,422)
internal fun <T> miniDeliveryBatch(items:List<T>,after:String?,limit:Int,id:(T)->String):List<T>{
    if(items.isEmpty() || limit<=0)return emptyList()
    val start=if(after==null)0 else items.indexOfFirst{id(it)==after}+1
    return List(minOf(limit,items.size)){items[(start+it)%items.size]}
}
