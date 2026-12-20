package ru.traksos.minidiagnostic

/** Caller-associated, already recorded messages from ONE known J1708 bus.
 *  MID is a source/target label, not a physical ECU identity.
 *  No request construction, retry, timing inference, transport or authorization.
 */
sealed interface LegacyOperationEvidence {
    data class TableObserved(val sourceMid:Int,val records:Int,
        val addressedRequest:Boolean):LegacyOperationEvidence
    data class CountClearAcknowledged(val sourceMid:Int,val allClearableCounts:Boolean):LegacyOperationEvidence
    data class Rejected(val reason:String):LegacyOperationEvidence
}
object TruckJ1587OperationEvidence {
    private fun checked(frame:ByteArray):List<Int>? {
        if(frame.size !in 3..21) return null
        val b=frame.map{it.toInt() and 255}
        return b.takeIf{it[0]>=128 && (it.sum() and 255)==0}
    }

    fun observe(request:ByteArray,replies:List<ByteArray>):LegacyOperationEvidence {
        fun reject(reason:String)=LegacyOperationEvidence.Rejected(reason)
        val q=checked(request)?:return reject("INVALID_REQUEST_FRAME")
        if(q[1]==0 || q[1]==128) {
            val addressed=q[1]==128
            if(q.size!=(if(addressed) 5 else 4) || q[2]!=194)
                return reject("NOT_PID194_REQUEST")
            if(addressed && q[3]<128) return reject("INVALID_TARGET_MID")
            if(replies.isEmpty()) return reject("NO_RESPONSE")
            val table=if(replies.size==1) TruckJ1587.decode(replies[0])
                else TruckJ1587.decodeSections(replies)
            if(table !is LegacyTruckCapture.Table) return reject("INVALID_OR_INCOMPLETE_TABLE")
            if(addressed && q[3]!=table.mid) return reject("RESPONSE_MID_MISMATCH")
            // In broadcast case, the table is only a recorded source
            // observation; it need not have been caused by this request.
            return LegacyOperationEvidence.TableObserved(table.mid,table.codes.size,addressed)
        }
        if(q[1]!=195 || q.size!=7 || q[2]!=3) return reject("NOT_PID195_REQUEST")
        if(q[3]<128) return reject("INVALID_TARGET_MID")
        val action=q[5] ushr 6
        if(action!=1 && action!=2) return reject("NOT_COUNT_CLEAR_ACTION")
        if(action==1 && (q[5] and 0x20)==0) return reject("EXPANDED_CODE_UNRESOLVED")
        if(replies.size!=1) return reject("NO_SINGLE_ACK")
        val a=checked(replies[0])?:return reject("INVALID_ACK_FRAME")
        if(a[0]!=q[3]) return reject("RESPONSE_MID_MISMATCH")
        // Conservatively accept only the two-data-byte standalone clear
        // acknowledgement. Other lengths/forms remain unresolved.
        if(a.size!=6 || a[1]!=196 || a[2]!=2) return reject("NOT_STANDALONE_COUNT_ACK")
        if((a[4] ushr 6)!=action) return reject("ACK_ACTION_MISMATCH")
        if(action==1 && (a[3]!=q[4] || a[4]!=q[5])) return reject("ACK_CODE_MISMATCH")
        // Action 2 ignores the requested code identifier; no inference
        // about active faults, permanent memory or whether counts were zero.
        return LegacyOperationEvidence.CountClearAcknowledged(a[0],action==2)
    }
}
