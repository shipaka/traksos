package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniUdsMercedesTest {
    private val groups=MiniUdsMercedes.groups.associateBy{it.key}

    @Test fun everyTargetUsesOnlyCompleteTruckCatalogueReceivers(){
        val receivers=MiniProfileIndex.rows.filter{it.make=="Mercedes-Benz" && !it.excluded &&
            it.pattern=="6*_1_500_*" && it.key.matches(Regex("18DAF1[0-9A-F]{2}"))}.map{it.key}.toSet()
        val targets=groups.values.flatMap{it.targets}
        assertEquals(10,groups.size)
        assertEquals(46,targets.map{it.rx}.toSet().size)
        for(g in groups.values){
            assertEquals("Mercedes-Benz",g.make)
            assertEquals(g.targets.size,g.targets.distinctBy{it.address}.size)
            assertEquals("01",g.targets.first().address)
            assertTrue(g.note.contains("6/14"))
            for(t in g.targets){
                assertTrue(t.rx,t.rx in receivers)
                assertEquals("18DA"+t.address+"F1",t.tx)
                assertEquals("18DAF1"+t.address,t.rx)
                val p=MercedesCanCatalog.paths.singleOrNull{it.address==t.address}
                if(p!=null)assertEquals(p.opening,t.opening)
                else assertTrue(g.key=="MB_405" && t.address in listOf("D0","2E"))
            }
        }
    }

    @Test fun separateTruckGenerationsAndUnimogFunctions(){
        val special=groups.getValue("MB_405").targets
        assertEquals(18,special.size)
        assertEquals("18DAD0F1",special.single{"STCU" in it.title}.tx)
        assertEquals("18DA2EF1",special.single{"ICM" in it.title}.tx)
        assertTrue(special.any{it.address=="8C" && "MUX3" in it.title})
        for((key,g) in groups)if(key!="MB_405"){
            val series=key.removePrefix("MB_").toInt()
            val expected=MercedesCanCatalog.paths.filter{
                series in it.profiles || it.address=="11" && series in listOf(60,61,63,65)
            }.map{it.address}.toSet()
            assertEquals(expected,g.targets.map{it.address}.toSet())
            assertFalse(g.targets.any{it.address in listOf("D0","2E")})
        }
        assertFalse(groups.getValue("MB_61").targets.any{it.address=="E6"})
        assertTrue(groups.getValue("MB_60").targets.any{it.address=="E6"})
    }
}
