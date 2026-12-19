package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class Mp3SnapshotTest {
    private class Port(val corrupt:Boolean=false,val fw:String="3201"):AutocomMetadataPort {
        val sent=mutableListOf<String>()
        var queue=""
        override fun connected()=true
        override fun available()=queue.length
        override fun receive(maxBytes:Int):ByteArray {
            val part=queue.take(minOf(2,maxBytes))
            queue=queue.drop(part.length)
            return part.toByteArray()
        }
        override fun send(bytes:ByteArray){
            val q=String(bytes).removeSuffix("\r")
            sent.add(q)
            queue=when {
                q==BenchMetaKey.DEVICE.command -> "*CDP+"
                q==BenchMetaKey.FIRMWARE.command -> "*"+fw
                q=="*203"->"*0 2445"
                q.startsWith("*64")->"*2"
                q.startsWith("*607")->"*1"
                q.contains("_21_03")->"*97 3 57 50 13 245 1"
                corrupt->"*98 29 99 0 0 0 0"
                else->"*98 29 "+q.substringAfter("1D_").take(2).toInt()+" 208 7 0 0"
            }+"\r"
        }
    }
    private fun run(p:Port,m:Mp3Snapshot):Pair<Boolean,String>{
        var t=0L
        return m.read(p,{t},{t+=it},{true},{})
    }
    @Test fun allRoutes(){
        for(m in Mp3Snapshot.values()){
            val p=Port()
            val r=run(p,m)
            assertTrue(r.second,r.first)
            assertTrue(r.second.contains("2000 / 0"))
            assertEquals(m.close,p.sent.last())
            assertTrue(r.second.contains("24.45 В"))
            assertEquals(6+m.groups.size,p.sent.size)
            assertTrue(p.sent.none{it.contains("_14_")})
        }
    }
    @Test fun wrongEcho(){
        val p=Port(true)
        assertFalse(run(p,Mp3Snapshot.BS).first)
        assertEquals(7,p.sent.size)
        assertEquals(Mp3Snapshot.BS.close,p.sent.last())
    }
    @Test fun unknownFirmware(){
        val p=Port(fw="3200")
        assertFalse(run(p,Mp3Snapshot.MR).first)
        assertEquals(2,p.sent.size)
    }
    @Test fun scania(){
        val s=BrandParameterCalc.decode("EMS S8 · 0CFF8100","A120001001FFFFFF")
        assertTrue(s.contains("Генератор · зарядка"))
        assertTrue(s.contains("превышен · да"))
    }
}