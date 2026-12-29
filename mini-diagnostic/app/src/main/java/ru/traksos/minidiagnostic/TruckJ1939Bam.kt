package ru.traksos.minidiagnostic

// Offline CAN 2.0B capture only. Create a separate receiver for each physical bus/capture.
sealed interface TruckCaptureEvent {
    data class Complete(val report: TruckDm, val transport: String) : TruckCaptureEvent
    data class Incomplete(val sourceAddress: Int, val pgn: Int, val reason: String) : TruckCaptureEvent
}
class TruckJ1939Bam internal constructor(private val observer:MiniFreezeCapture?) {
    constructor():this(null)
    private data class Pending(val pgn: Int, val length: Int, val packets: Int,
        var next: Int, var lastMs: Long, val data: ByteArray)
    private val pending = mutableMapOf<Int, Pending>()
    private var lastTime: Long? = null

    // Capture timestamps must be nonnegative and monotonic; never mix different timebases.
    fun advance(atMs: Long): List<TruckCaptureEvent> {
        require(atMs >= 0 && (lastTime?.let { atMs >= it } ?: true))
        lastTime = atMs
        val expired = pending.filterValues { atMs - it.lastMs > 750 }
        expired.keys.forEach { pending.remove(it) }
        return expired.map { (source, p) ->
            TruckCaptureEvent.Incomplete(source, p.pgn, "TIMEOUT")
        }
    }

    // Finalize a finite capture; an unfinished transfer is never an empty fault list.
    fun finish(): List<TruckCaptureEvent> {
        val events = pending.map { (source, p) -> TruckCaptureEvent.Incomplete(source, p.pgn, "END_OF_CAPTURE") }
        pending.clear()
        lastTime = null
        return events
    }

    fun accept(id: Int, extended: Boolean, dataFrame: Boolean, payload: ByteArray, atMs: Long): List<TruckCaptureEvent> {
        val events = advance(atMs).toMutableList()
        if (!extended || !dataFrame || id !in 0..0x1FFFFFFF || payload.size > 8) return events
        val source = id and 255
        if (source > 253) return events
        val pf = (id ushr 16) and 255
        val ps = (id ushr 8) and 255
        val page = (id ushr 24) and 3
        val pgn = (page shl 16) or (pf shl 8) or (if (pf >= 240) ps else 0)
        fun fail(reason: String) {
            pending.remove(source)?.let { events.add(TruckCaptureEvent.Incomplete(source,it.pgn,reason)) }
        }
        fun complete(p: Int, bytes: ByteArray, transport: String) {
            if (observer != null) {
                observer.complete(source,p,bytes,transport)
                return
            }
            val report = TruckJ1939.decode(p,source,bytes)
            events.add(if (report == null) TruckCaptureEvent.Incomplete(source,p,"INVALID_DM")
                else TruckCaptureEvent.Complete(report,transport))
        }
        if (observer == null && (pgn == 65226 || pgn == 65227)) {
            complete(pgn,payload,"SINGLE")
            return events
        }
        if (ps != 255 || (pgn != 60416 && pgn != 60160)) return events
        val b = payload.map { it.toInt() and 255 }
        if (pgn == 60416) {
            // Any new global CM invalidates an older transfer from this same source.
            fail("REPLACED")
            if (b.size != 8 || b[0] != 32) return events
            val target = b[5] or (b[6] shl 8) or (b[7] shl 16)
            if (observer == null) {
                if (target != 65226 && target != 65227) return events
            } else if (!observer.start(source,target)) return events
            val length = b[1] or (b[2] shl 8)
            val packets = b[3]
            val validSize = if (observer == null) length in 10..1785 && (length-2)%4 == 0 else length in 9..1785
            if (!validSize ||
                packets != (length+6)/7 || b[4] != 255) {
                events.add(TruckCaptureEvent.Incomplete(source,target,"INVALID_ANNOUNCEMENT"))
            } else pending[source] = Pending(target,length,packets,1,atMs,ByteArray(length))
        } else {
            val p = pending[source] ?: return events
            if (b.size != 8 || b[0] != p.next) {
                fail("SEQUENCE_OR_LENGTH")
                return events
            }
            val offset = (p.next-1)*7
            val size = minOf(7,p.length-offset)
            if (b.drop(1+size).any { it != 255 }) {
                fail("INVALID_PADDING")
                return events
            }
            payload.copyInto(p.data,offset,1,1+size)
            p.lastMs = atMs
            if (p.next == p.packets) {
                pending.remove(source)
                complete(p.pgn,p.data,"BAM")
            } else p.next++
        }
        return events
    }
}
