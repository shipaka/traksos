package ru.traksos.minidiagnostic

// Conservative offline subset of J1939-21 CMDT. No bus I/O.
// One capture; independent sender/recipient pairs. Supports CTS holds and
// byte-identical retransmission at completed block boundaries only.
// Incomplete exchanges never become reports. No full timing conformance claim.
internal class TruckJ1939Cmdt {
    private data class Link(val sender: Int, val recipient: Int)
    private data class Pending(val pgn: Int, val length: Int, val packets: Int,
        val maxBlock: Int, val data: ByteArray, var last: Long,
        var next: Int = 1, var granted: Int = 0, var highest: Int = 0,
        var blockStart: Int = 1, var repeats: Int = 0, var held: Boolean = false)
    private val pending = linkedMapOf<Link, Pending>()
    private var lastTime = -1L
    private fun incomplete(link: Link, p: Pending, reason: String) =
        TruckCaptureEvent.Incomplete(link.sender, p.pgn, reason)
    fun advance(now: Long): List<TruckCaptureEvent> {
        require(now >= 0 && now >= lastTime)
        lastTime = now
        // Conservative offline capture-gap policy, not full J1939 timer conformance.
        val expired = pending.filterValues { now - it.last > (if (it.held) 1050L else 1250L) }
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
            if (p.next <= p.highest) {
                if ((0 until count).any { p.data[offset+it] != payload[1+it] }) {
                    fail(forward,"CMDT_RETRANSMIT_CONFLICT"); return events
                }
            } else {
                if (p.next != p.highest+1) {
                    fail(forward,"CMDT_SEQUENCE_OR_WINDOW"); return events
                }
                payload.copyInto(p.data,offset,1,1+count)
                p.highest = p.next
            }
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
                if (target != p.pgn || p.granted != 0 || b[3] != 255 || b[4] != 255) {
                    fail(reverse,"CMDT_UNSUPPORTED_OR_INVALID_CTS"); return events
                }
                if (b[1] == 0) {
                    // Hold has no data grant; only the reserved next-packet
                    // field (FF) is supported by this conservative decoder.
                    if (b[2] != 255 || p.highest == p.packets) {
                        fail(reverse,"CMDT_INVALID_HOLD"); return events
                    }
                    p.held = true; p.last = now
                    return events
                }
                val start = b[2]
                if (start !in p.blockStart..minOf(p.packets,p.next) ||
                    b[1] !in 1..minOf(p.maxBlock,p.packets-start+1)) {
                    fail(reverse,"CMDT_UNSUPPORTED_OR_INVALID_CTS"); return events
                }
                if (start <= p.highest) {
                    if (++p.repeats > 2) {
                        fail(reverse,"CMDT_RETRANSMIT_LIMIT"); return events
                    }
                }
                p.blockStart = start; p.next = start; p.granted = b[1]
                p.held = false; p.last = now
            }
            19 -> {
                val p = pending[reverse] ?: return events
                if (target != p.pgn || p.next != p.packets+1 || p.highest != p.packets || p.granted != 0 || p.held ||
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
