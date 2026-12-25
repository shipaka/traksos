package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class Trailer66BBenchReplayTest {
    private val f1=TrailerIso7638.F1
    private val f1_0a="*66B_1_125_18CEC8F1_18CEF1C8_000_0A_18CEC8F1_0A_01_3E_FF_FF_FF_FF_FF_100#"
    private val f1_050="*66B_1_125_18CEC8F1_18CEF1C8_050_0B_18CEC8F1_0B_01_3E_FF_FF_FF_FF_FF_100#"
    private val side250="*66B_1_250_18CE0BF1_18CEF10B_000_0B_18CE0BF1_0B_01_3E_FF_FF_FF_FF_FF_0H10L08#"
    private data class Frame(val tx:Boolean,val command:String,val packet:Int,val ms:Long)
    private fun timeout(open:String,close:String,frames:List<Int>,times:List<Long>) =
        listOf(open,"*256","*606T",close,"*1").mapIndexed { i,s -> Frame(i in setOf(0,2,3),s,frames[i],times[i]) }
    // Redacted historical bench trace, 24 V, no ECU; actual relative milliseconds/frame numbers.
    private val f1Trace=timeout(f1,"*607",listOf(1070,1072,1073,1080,1082),listOf(0L,57,93,35117,35345))
    private val f050Trace=timeout(f1_050,"*607",listOf(1392,1394,1395,1403,1405),listOf(0L,53,72,35073,35469))
    private val f0aFirst=timeout(f1_0a,"*607_01_20",listOf(2976,2978,2979,2987,2989),listOf(0L,53,85,35087,35783))
    private val f0aSecond=timeout(f1_0a,"*607_01_20",listOf(3140,3142,3143,3151,3153),listOf(0L,47,68,35073,35085))
    private val sideTrace=listOf(side250,"*256","*608pFF","*255","*608_2E_FD_00_01","*255","*607","*1")
        .mapIndexed { i,s -> Frame(i%2==0,s,listOf(1233,1235,1236,1238,1239,1241,1242,1244)[i],
            listOf(0L,52,85,107,133,1054,1074,1086)[i]) }
    private fun replay(r:MiniFamilyRoutes,frames:List<Frame>,device:String="redacted"){
        frames.forEach{r.feed(device,it.tx,it.command,it.packet,it.ms*1000)}
    }
    private fun routes(frames:List<Frame>):List<String>{
        val r=MiniFamilyRoutes(); replay(r,frames)
        assertTrue("No DTC from adapter-only bench",r.faults().isEmpty()); return r.routes()
    }
    @Test fun exactHistoricalAttemptsRemainDistinct(){
        val r=MiniFamilyRoutes()
        listOf(f1Trace,f050Trace,f0aFirst,f0aSecond,sideTrace).forEachIndexed{i,t->replay(r,t,"bench-$i")}
        val rows=r.routes(); assertEquals(5,rows.size)
        assertTrue(rows[0].contains("66B F1 · TX 1070") && rows[0].contains("35024 мс"))
        assertTrue(rows[1].contains("F1/050") && rows[1].contains("35001 мс"))
        assertTrue(rows[2].contains("F1/0A") && rows[2].contains("35002 мс"))
        assertTrue(rows[3].contains("F1/0A") && rows[3].contains("35005 мс"))
        assertTrue(rows[4].contains("SIDE · 250") && rows[4].contains("чтение ЭБУ не подтверждено"))
        assertTrue(rows.drop(1).all{it.contains("SAE J1939")})
        assertTrue(rows.none{it.contains("DTC")}); assertTrue(r.faults().isEmpty())
    }
    @Test fun exactExtendedCloseOnlyFor0aAndValidTimeout(){
        assertTrue(routes(f1Trace.map{if(it.command=="*607")it.copy(command="*607_01_20") else it}).isEmpty())
        assertTrue(routes(f0aFirst.map{if(it.command=="*607_01_20")it.copy(command="*607") else it}).isEmpty())
        assertTrue(routes(f0aFirst.map{if(it.command=="*607_01_20")it.copy(command="*607_01_21") else it}).isEmpty())
        assertTrue(routes(f0aFirst.map{when(it.packet){2987->it.copy(ms=34000);2989->it.copy(ms=34100);else->it}}).isEmpty())
        assertTrue(routes(f0aFirst.map{when(it.packet){2987->it.copy(ms=36100);2989->it.copy(ms=36200);else->it}}).isEmpty())
        assertTrue(routes(f0aFirst.dropLast(1)).isEmpty())
        val r=MiniFamilyRoutes(); replay(r,f0aFirst.take(3)); r.boundary("redacted"); replay(r,f0aFirst.drop(3))
        assertTrue(r.routes().isEmpty())
    }
    @Test fun alternateProfileDoesNotInheritSeverityOrGenericDtc(){
        val r=MiniFamilyRoutes()
        val fake=listOf(f1_050,"*256","*606T","*2","*608_19_07_E0_FF","*89 7 255 3 0 1",
            "*608_19_08_E0_FF","*89 8 255 32 1 18 52 86 8","*607","*1")
        replay(r,fake.mapIndexed{i,s->Frame(i%2==0,s,i+1,i*10L)})
        assertTrue(r.routes().none{it.contains("DTC")}); assertTrue(r.faults().isEmpty())
        assertTrue(routes(sideTrace.map{if(it.command=="*255")it.copy(command="*1")else it}).isEmpty())
        assertTrue(routes(sideTrace.dropLast(1)).isEmpty())
    }
}
