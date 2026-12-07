package ru.traksos.minidiagnostic

data class UsbEndpointDescriptor(val address:Int,val type:Int,val maxPacket:Int)
data class UsbInterfaceDescriptor(val id:Int,val alternate:Int,val kind:Int,val endpoints:List<UsbEndpointDescriptor>)

// Descriptor report only. Never selects an endpoint or authorizes transfers.
object AutocomUsbTopology {
    fun render(interfaces:List<UsbInterfaceDescriptor>):String{
        val rows=mutableListOf("USB topology (descriptor only)")
        interfaces.take(32).forEach { i ->
            rows.add("IF "+i.id+" alt "+i.alternate+" class 0x"+hex(i.kind))
            i.endpoints.take(32).forEach{e->
                val direction=if(e.address and 0x80!=0)"IN" else "OUT"
                val kind=when(e.type){0->"control";1->"isochronous";2->"bulk";3->"interrupt";else->"unknown"}
                rows.add("  EP 0x"+hex(e.address)+" "+direction+" "+kind+" maxPacket="+e.maxPacket)
            }
            if(i.endpoints.size>32)rows.add("  endpoints truncated")
        }
        if(interfaces.size>32)rows.add("interfaces truncated")
        return rows.joinToString("\n")
    }
    private fun hex(n:Int)=n.toString(16).uppercase(java.util.Locale.ROOT).padStart(2,'0')
}
