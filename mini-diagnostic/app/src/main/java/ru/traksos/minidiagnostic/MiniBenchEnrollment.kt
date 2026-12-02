package ru.traksos.minidiagnostic

import java.io.InputStream
import java.util.Locale

// Local USB bench enrollment only. The file is a bearer secret; do not log,
// share, upload or persist it in app storage. Never accept it over BLE.
internal class MiniBenchEnrollment private constructor(val id:ByteArray,private val key:ByteArray):AutoCloseable {
    companion object{
        const val SIZE=56
        private val MAGIC="TSMAUTH1".toByteArray(Charsets.US_ASCII)
        fun read(input:InputStream):MiniBenchEnrollment? {
            val raw=ByteArray(SIZE)
            try{
                var offset=0
                while(offset<raw.size){
                    val n=input.read(raw,offset,raw.size-offset)
                    if(n<=0)return null
                    offset+=n
                }
                if(input.read()!=-1||!raw.copyOfRange(0,8).contentEquals(MAGIC))return null
                val id=raw.copyOfRange(8,24)
                if(id.all{it==0.toByte()}||(24 until SIZE).all{raw[it]==0.toByte()})return null
                return MiniBenchEnrollment(id,raw.copyOfRange(24,SIZE))
            }finally{raw.fill(0)}
        }
    }
    private var closed=false
    fun idHex()=id.joinToString(""){String.format(Locale.ROOT,"%02x",it.toInt() and 255)}
    fun save():Boolean{
        if(closed)return false
        try{return MiniAdapterKeyStore.importNew(id,key)}
        finally{close()}
    }
    override fun close(){closed=true;key.fill(0)}
}
