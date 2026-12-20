package ru.traksos.minidiagnostic

// Complete UDS 0x59/0x42 response only. Keep the 24-bit identifier opaque:
// format 02 and 04 do not imply the same code system or any OEM profile.
internal data class WwhTruckReport(
    val group:Int, val statusMask:Int, val severityMask:Int, val format:Int,
    val entries:List<Entry>
) {
    data class Entry(val severity:Int, val dtc:UdsDtcRecord)
    companion object {
        fun decode(data:ByteArray):WwhTruckReport? {
            fun u(i:Int)=data[i].toInt() and 255
            if(data.size !in 6..4095 || (data.size-6)%5!=0 ||
                u(0)!=0x59 || u(1)!=0x42 || (u(5)!=2 && u(5)!=4)) return null
            val rows=mutableListOf<Entry>()
            val seen=hashSetOf<Int>()
            for(i in 6 until data.size step 5) {
                val id=(u(i+1) shl 16) or (u(i+2) shl 8) or u(i+3)
                if(!seen.add(id) || (id==0 && u(i)==0 && u(i+4)==0)) return null
                rows.add(Entry(u(i),UdsDtcRecord(id,u(i+4),u(3))))
            }
            return WwhTruckReport(u(2),u(3),u(4),u(5),rows)
        }
    }
}
