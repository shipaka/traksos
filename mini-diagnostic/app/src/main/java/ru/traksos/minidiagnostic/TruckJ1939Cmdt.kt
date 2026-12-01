package ru.traksos.minidiagnostic

// Conservative offline subset of J1939-21 CMDT. No bus I/O.
// One capture; independent sender/recipient pairs. Retransmission and zero-CTS
// pause are deliberately unsupported; incomplete exchanges never become reports.
internal class TruckJ1939Cmdt {
    private data class Link(val sender: Int, val recipient: Int)
    private data class Pending(val pgn: Int, val length: Int, val packets: Int,
        val maxBlock: Int, val data: ByteArray, var last: Long,
        var next: Int = 1, var granted: Int = 0)
    private val pending = linkedMapOf<Link, Pending>()
    private var lastTime = -1L
    private fun incomplete(link: Link, p: Pending, reason: String) =
        TruckCaptureEvent.Incomplete(link.sender, p.pgn, reason)
    fun advance(now: Long): List<TruckCaptureEvent> {
        require(now >= 0 && now >= lastTime)
        lastTime = now
        // Conservative offline capture-gap policy, not full J1939 timer conformance.
        val expired = pending.filterValues { now - it.last > 1250L }
        expired.keys.forEach { pending.remove(it) }
        return expired.map { (link,p) -> incomplete(link,p,"CMDT_CAPTURE_GAP") }
    }
    fun finish(): List<TruckCaptureEvent> {
        val events = pending.map { (link,p) -> incomplete(link,p,"CMDT_END_OF_CAPTURE") }
        pending.clear()
        lastTime = -1
        return events
    }
    fun accept(id: Int, extended: Boolean, dataFrame: Boolean, payload: ByteArray, now: Long): List<TruckCaptureEvent> {
        val events = advance(now).toMutableList()
        if (!extended || !dataFrame || id !in 0..0x1FFFFFFF || (id ushr 24 and 3) != 0) return events
        val source = id and 255
        val dest = id ushr 8 and 255
        val pf = id ushr 16 and 255
        if (source > 253 || dest > 253 || source == dest || pf !in listOf(0xEC,0xEB)) return events
        val forward = Link(source,dest)
        val reverse = Link(dest,source)
        val b = payload.map { it.toInt() and 255 }
        fun fail(link: Link, reason: String) {
            pending.remove(link)?.let { events.add(incomplete(link,it,reason)) }
        }
        if (pf == 0xEB) {
            val p = pending[forward] ?: return events
            if (b.size != 8 || p.granted <= 0 || p.next > p.packets || b[0] != p.next) {
                fail(forward,"CMDT_SEQUENCE_OR_WINDOW"); return events
            }
            val offset = (p.next-1)*7
            val count = minOf(7,p.length-offset)
            if (b.drop(1+count).any { it != 255 }) {
                fail(forward,"CMDT_PADDING"); return events
            }
            payload.copyInto(p.data,offset,1,1+count)
            p.next++
            p.granted--
            p.last = now
            return events
        }
        if (b.size != 8) {
            fail(forward,"CMDT_CONTROL_LENGTH"); fail(reverse,"CMDT_CONTROL_LENGTH")
            return events
        }
        val target = b[5] or (b[6] shl 8) or (b[7] shl 16)
        when (b[0]) {
            16 -> {
                fail(forward,"CMDT_REPLACED")
                if (target !in listOf(65226,65227)) return events
                val size = b[1] or (b[2] shl 8)
                val packets = b[3]
                if (size !in 10..1785 || (size-2)%4 != 0 || packets != (size+6)/7 || b[4] == 0)
                    events.add(TruckCaptureEvent.Incomplete(source,target,"CMDT_INVALID_RTS"))
                else if (pending.size >= 64)
                    events.add(TruckCaptureEvent.Incomplete(source,target,"CMDT_LIMIT"))
                else pending[forward] = Pending(target,size,packets,b[4],ByteArray(size),now)
            }
            17 -> {
                val p = pending[reverse] ?: return events
                if (target != p.pgn || p.granted != 0 || b[1] !in 1..minOf(p.maxBlock,p.packets-p.next+1) ||
                    b[2] != p.next || b[3] != 255 || b[4] != 255) {
                    fail(reverse,"CMDT_UNSUPPORTED_OR_INVALID_CTS"); return events
                }
                p.granted = b[1]; p.last = now
            }
            19 -> {
                val p = pending[reverse] ?: return events
                if (target != p.pgn || p.next != p.packets+1 || p.granted != 0 ||
                    (b[1] or (b[2] shl 8)) != p.length || b[3] != p.packets || b[4] != 255) {
                    fail(reverse,"CMDT_INVALID_ACK"); return events
                }
                pending.remove(reverse)
                val dm = TruckJ1939.decode(p.pgn,reverse.sender,p.data)
                events.add(if (dm == null) incomplete(reverse,p,"CMDT_INVALID_DM")
                    else TruckCaptureEvent.Complete(dm,"RTS/CTS"))
            }
            255 -> {
                if (pending[forward]?.pgn == target) fail(forward,"CMDT_ABORT")
                if (pending[reverse]?.pgn == target) fail(reverse,"CMDT_ABORT")
            }
        }
        return events
    }
}
