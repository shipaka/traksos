package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class HdSnapshotTest {
    @Test fun coverage(){
        val groups=ExtraSnapshot.values().filterNot{it.shortProfile}
        val extra=groups.flatMap{it.keys}
        val base=CdpJ1939ParameterRead.entries.map{it.pgn}
        val original=groups.filterNot{it.catalogFields}.flatMap{it.keys}
        val added=groups.filter{it.catalogFields}.flatMap{it.keys}
        assertEquals(24,original.distinct().size)
        assertEquals(27,(original+base).distinct().size)
        assertEquals(39,added.distinct().size)
        assertEquals(63,extra.distinct().size)
        assertEquals(66,(extra+base).distinct().size)
        val engine=ExtraSnapshot.ENGINE
        assertEquals(5,engine.keys.distinct().size)
        assertTrue((base+extra).containsAll(engine.keys))
        val missing=engine.keys.flatMap{engine.decode(it,"00 FF FF FF FF FF FF FF FF",setOf(0))!!}
        assertEquals(17,missing.size)
        assertTrue(missing.all{it.endsWith("нет данных")})
        for(g in groups) for(k in g.keys){
            val rows=g.decode(k,"00 FF FF FF FF FF FF FF FF",setOf(0))!!
            assertEquals(MiniJ1939Parameters.signals.count{it.pgn==k},rows.size)
            assertTrue(rows.all{it.contains("недоступно")})
        }
    }
    @Test fun mixed(){
        val r=ExtraSnapshot.BRAKE.decode(65198,"0B FF FF 64 7D FF FF FF FF & 03 FF FF 64 7D FF FF FF FF & #",setOf(11))!!
        assertEquals(4,r.size)
        assertTrue(r[0].contains("8 бар"))
        assertTrue(r[1].contains("10 бар"))
        assertTrue(r[2].contains("03"))
        assertTrue(r[3].contains("без ответа"))
    }
    @Test fun retainBaseOnRejection(){
        val r=CdpJ1939ReferenceSession.run({b,_ ->
            when(String(b).trim()){
                "*607"->"1"
                "*65B_6E_250"->"2"
                "*608V00_FE_CA"->"00 00 FF 00 00 00 00"
                "*608V00_F0_04"->"00 FF FF FF 00 32 FF FF FF"
                ExtraSnapshot.GEAR.request(61442)->"!"
                else->"#"
            }
        },activeDm1Only=true,includeParameters=true,extra=ExtraSnapshot.GEAR)
        assertTrue(r.closeConfirmed)
        assertEquals("EXTRA_INVALID",r.failure)
        val data=r.parameters[CdpJ1939ParameterRead.EEC1] as CdpJ1939ParameterReply.Data
        assertEquals(1600.0,data.readings.single().values.getValue("rpm")!!,0.0)
    }
}