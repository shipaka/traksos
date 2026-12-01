package ru.traksos.minidiagnostic

enum class UsbVciCandidate { DOCUMENTED_CDP, GENERIC_FTDI, OTHER }
data class UsbBulkShape(val incoming:Int,val outgoing:Int)
object AutocomUsbIdentity {
    // Public CDP+ capture, not an authenticated hardware identifier.
    fun classify(vid:Int,pid:Int):UsbVciCandidate=when{
        vid==0x0403&&pid==0xD6DA->UsbVciCandidate.DOCUMENTED_CDP
        vid==0x0403->UsbVciCandidate.GENERIC_FTDI
        else->UsbVciCandidate.OTHER
    }
    fun hasCandidatePipe(interfaces:List<UsbBulkShape>):Boolean =
        interfaces.any{it.incoming==1&&it.outgoing==1}
    fun hex(value:Int):String=value.toString(16).uppercase(java.util.Locale.ROOT).padStart(4,'0')
}
