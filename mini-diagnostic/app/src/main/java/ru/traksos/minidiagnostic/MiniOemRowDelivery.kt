package ru.traksos.minidiagnostic

/** One read owns one queue. The worker only offers immutable observations;
 * draining and delivery belong to the owning UI thread. Closing atomically
 * captures or discards pending observations and rejects all later offers. */
internal class MiniOemRowDelivery {
    data class Update(val row:MiniScanBlock,val note:String)
    private val pending=linkedMapOf<String,Update>()
    private var closed=false

    @Synchronized fun offer(row:MiniScanBlock,note:String):Boolean {
        if(closed)return false
        // Keep only the latest observation of each block, in update order.
        pending.remove(row.id)
        pending[row.id]=Update(row.copy(codes=row.codes.toList(),faultSpns=row.faultSpns.toSet()),note)
        return true
    }

    @Synchronized fun drain():List<Update> {
        if(closed)return emptyList()
        return pending.values.toList().also{pending.clear()}
    }

    @Synchronized fun close(preserve:Boolean):List<Update> {
        if(closed)return emptyList()
        closed=true
        val result=if(preserve)pending.values.toList() else emptyList()
        pending.clear()
        return result
    }

    companion object {
        /** UI delivery has no transport ownership. One broken callback must
         * not prevent delivery of another observation or escape stop(). */
        fun deliver(updates:List<Update>,receive:(MiniScanBlock,String)->Unit):Boolean {
            var delivered=true
            for(update in updates){
                try { receive(update.row,update.note) }
                catch(_:Exception){delivered=false}
            }
            return delivered
        }
    }
}
