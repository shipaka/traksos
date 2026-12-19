package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class Mp3SnapshotTest {
    private class Port(val corrupt:Boolean=false,val fw:String="3201",val delayMs:Long=0,val readDelay:Long=0,val before:String="*0 2445",val inside:String="*1 2549",val id:String="*97 3 57 50 13 245 1"):AutocomMetadataPort {
        val sent=mutableListOf<String>()
        var queue=""
        var now=0L
        var due=0L
        val times=mutableListOf<Long>()
        override fun connected()=true
        override fun available()=if(now>=due)queue.length else 0
        override fun receive(maxBytes:Int):ByteArray {
            if(sent.last().startsWith("*64")) now+=readDelay
            val part=queue.take(minOf(2,maxBytes))
            queue=queue.drop(part.length)
            return part.toByteArray()
        }
        override fun send(bytes:ByteArray){
            val q=String(bytes).removeSuffix("\r")
            sent.add(q)
            times.add(now)
            due=now+(if(q.startsWith("*64"))delayMs else 0L)
            queue=when {
                q==BenchMetaKey.DEVICE.command -> "*CDP+"
                q==BenchMetaKey.FIRMWARE.command -> "*"+fw
                q=="*203"->if(sent.any{it.startsWith("*64")})inside else before
                q.startsWith("*64")->"*2"
                q.startsWith("*607")->"*1"
                q.contains("_21_03")->id
                corrupt->"*98 29 99 0 0 0 0"
                else->"*98 29 "+q.substringAfter("1D_").take(2).toInt()+" 208 7 0 0"
            }+"\r"
        }
    }
    private fun run(p:Port,m:Mp3Snapshot):Pair<Boolean,String>{
        return m.read(p,{p.now},{p.now+=it},{true},{})
    }
    @Test fun lateAckAndFailedIdentification(){
        val p=Port(delayMs=3613L,id="*!")
        val r=run(p,Mp3Snapshot.MR)
        assertFalse(r.first)
        assertTrue(r.second.contains("подтвердил открытие"))
        assertTrue(r.second.contains("Остановка · 2103"))
        val i=p.sent.indexOf(Mp3Snapshot.MR.init)
        assertTrue(p.times[i+1]-p.times[i]>=6613L)
        assertTrue(p.sent.none{it.contains("_22_")})
    }
    @Test fun pendingDoesNotTriggerMoreCommands(){
        val p=Port(id="*255")
        val r=run(p,Mp3Snapshot.MR)
        assertFalse(r.first)
        assertTrue(r.second.contains("*255"))
        assertTrue(p.sent.last().contains("_21_03"))
    }
    @Test fun deadlineIsAtLastByte(){
        val timely=run(Port(delayMs=4990),Mp3Snapshot.MR)
        assertTrue(timely.first)
        assertTrue(timely.second.contains("4990 мс"))
        val late=Port(delayMs=4990,readDelay=5)
        val stopped=run(late,Mp3Snapshot.MR)
        assertFalse(stopped.first)
        assertTrue(stopped.second.contains("истекло время"))
        assertEquals(Mp3Snapshot.MR.init,late.sent.last())
    }
    @Test fun frozenClock(){
        val p=Port(delayMs=100)
        val result=Mp3Snapshot.MR.read(p,{p.now},{ if(p.sent.lastOrNull()?.startsWith("*64")!=true)p.now+=it },{true},{})
        assertFalse(result.first)
        assertEquals(Mp3Snapshot.MR.init,p.sent.last())
    }
    @Test fun noRetryAfterTimeout(){
        val p=Port(delayMs=5100L)
        assertFalse(run(p,Mp3Snapshot.BS).first)
        assertEquals(Mp3Snapshot.BS.init,p.sent.last())
        assertEquals(1,p.sent.count{it==Mp3Snapshot.BS.init})
    }
    @Test fun statusGuard(){
        val busy=Port(before="*1 2445")
        assertFalse(run(busy,Mp3Snapshot.BS).first)
        assertEquals("*203",busy.sent.last())
        for(raw in listOf("*0 2445","*2 2445","*1 6001","*255","*!")){
            val p=Port(inside=raw)
            assertFalse(run(p,Mp3Snapshot.MR).first)
            assertEquals("*203",p.sent.last())
            assertTrue(p.sent.none{it.contains("_22_")})
        }
        assertNull(Mp3AdapterStatus.parse("*1 2549"))
        val log="START MODE=mp3snapshot\n1 TX_ATTEMPT 2A 32 30 33 0D\n2 EVENT TX_OK\n3 RX 2A 31 20 32\n4 RX 35 34 39 0D"
        assertTrue(BluetoothReadingReview.rows(log).any{it.contains("25.49 В") && it.contains("занят")})
    }
    @Test fun identifyOnlyUsesShortSessions(){
        for(m in Mp3Snapshot.values()){
            val p=Port(id=when(m){
                Mp3Snapshot.MR->"*97 3 57 50 13 245 1"
                Mp3Snapshot.BS->"*97 3 10 3 14 255 255"
                Mp3Snapshot.GS->"*97 3 19 49 13 6 70"
            })
            val result=m.read(p,{p.now},{p.now+=it},{true},{},identifyOnly=true)
            assertTrue(result.second,result.first)
            assertEquals(6,p.sent.size)
            assertEquals(listOf("*203",m.identificationInit,"*608_87_"+m.addr+"_F2_21_03_FF_FF_FF_FF_FF",m.identificationClose),p.sent.drop(2))
            assertTrue(result.second.contains("эхо 61 03"))
        }
        assertEquals("*644_07_81_A4_F2_3E",Mp3Snapshot.BS.identificationInit)
        assertEquals("*607_81_A4_F2_82",Mp3Snapshot.BS.identificationClose)
    }
    @Test fun noFallbackOnRejection(){
        val p=Port(id="*!")
        val result=Mp3Snapshot.BS.read(p,{p.now},{p.now+=it},{true},{},identifyOnly=true)
        assertFalse(result.first)
        assertEquals(6,p.sent.size)
        assertEquals("*607_81_A4_F2_82",p.sent.last())
        assertFalse(p.sent.contains(Mp3Snapshot.BS.init))
    }
    @Test fun allRoutes(){
        for(m in Mp3Snapshot.values()){
            val p=Port()
            val r=run(p,m)
            assertTrue(r.second,r.first)
            assertTrue(r.second.contains("2000 / 0"))
            assertEquals(m.close,p.sent.last())
            assertTrue(r.second.contains("25.49 В"))
            p.sent.forEachIndexed{i,q->if(q.contains("_22_"))assertEquals("*203",p.sent[i-1])}
            assertTrue(r.second.contains("24.45 В"))
            assertEquals(6+2*m.groups.size,p.sent.size)
            assertTrue(p.sent.none{it.contains("_14_")})
        }
    }
    @Test fun wrongEcho(){
        val p=Port(true)
        assertFalse(run(p,Mp3Snapshot.BS).first)
        assertEquals(8,p.sent.size)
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