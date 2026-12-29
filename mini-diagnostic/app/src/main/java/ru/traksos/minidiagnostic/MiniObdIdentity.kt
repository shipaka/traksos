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
}
