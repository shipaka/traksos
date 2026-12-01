package ru.traksos.minidiagnostic

// Each bulk-IN USB packet has two FTDI status bytes. Request only one
// endpoint-sized packet per read, avoiding ambiguous packet boundaries.
data class FtdiPacket(val payload:ByteArray,val lineErrors:Int)
object AutocomFtdiPacket {
    fun decode(bytes:ByteArray,count:Int,maxPacket:Int):FtdiPacket? {
        if(maxPacket !in listOf(64,512)||count !in 2..maxPacket||count>bytes.size)return null
        val errors=(bytes[1].toInt() and 0x1E)
        return FtdiPacket(bytes.copyOfRange(2,count),errors)
    }
}
