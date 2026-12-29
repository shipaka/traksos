package ru.traksos.minidiagnostic

/** CDP's *01 is the reply slot. The observed 09 02 header contains a
 * length of 0x11. Some firmwares use 01 as the single record count.
 * Do not turn the choice of vehicle or a VIN into permission for OEM TX. */
internal object MiniObdIdentity {
    const val request="*608 02 09 02"

    fun advertised(bytes:List<Int>?)=bytes!=null && bytes.size==7 &&
        bytes.take(3)==listOf(1,0x49,0) && bytes.all{it in 0..255} &&
        bytes.drop(3).any{it!=255} && (bytes[3] and 0x40) != 0

    fun manufacturer(bytes:List<Int>?):String? {
        if(bytes==null || bytes.size!=21 || bytes.take(3)!=listOf(1,0x49,2) ||
            bytes[3] !in setOf(0x11,1))return null
        val data=bytes.drop(4)
        if(data.any{it !in 48..57 && it !in 65..72 && it !in 74..78 && it!=80 && it !in 82..90} ||
            data.distinct().size==1 || data.take(3).all{it==48})return null
        return data.take(3).joinToString(""){it.toChar().toString()}
    }

    // J1979 table B23. Hex 0F in the Actros capture is not 0x15 (WWH).
    // Compliance is separate from CAN bitrate, address size and transport.
    private val standards=mapOf(
        1 to "OBD II (CARB)",2 to "OBD (EPA)",3 to "OBD и OBD II",4 to "OBD I",
        5 to "соответствие OBD не заявлено",6 to "EOBD",7 to "EOBD и OBD II",
        8 to "EOBD и OBD",9 to "EOBD, OBD и OBD II",10 to "JOBD",11 to "JOBD и OBD II",
        12 to "JOBD и EOBD",13 to "JOBD, EOBD и OBD II",0x11 to "EMD",0x12 to "EMD+",
        0x13 to "HD OBD-C",0x14 to "HD OBD",0x15 to "WWH-OBD",0x17 to "HD EOBD-I",
        0x18 to "HD EOBD-I N",0x19 to "HD EOBD-II",0x1A to "HD EOBD-II N",
        0x1C to "OBDBr-1",0x1D to "OBDBr-2")
    fun compliance(code:Int):String {
        require(code in 0..255)
        return "Стандарт OBD по ЭБУ · 0x"+code.toString(16).uppercase().padStart(2,'0')+
            " · "+(standards[code] ?: "не определён")
    }
    fun complianceReply(bytes:List<Int>?):String? {
        if(bytes==null || bytes.size!=4 || bytes.take(3)!=listOf(1,0x41,0x1C) ||
            bytes.last() !in 0..255)return null
        return compliance(bytes.last())
    }
}
