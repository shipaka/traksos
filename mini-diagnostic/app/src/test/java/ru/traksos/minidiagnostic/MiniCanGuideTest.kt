package ru.traksos.minidiagnostic

import java.io.File
import org.junit.Assert.*
import org.junit.Test
import ru.traksos.minidiagnostic.MiniCanGuide.Section.*

class MiniCanGuideTest {
    private val rows=listOf("","app/","mini-diagnostic/app/").map{File(it+"src/main/assets/mini-can-guide.tsv")}
        .first{it.isFile}.useLines{MiniCanGuide.parse(it)}
    private fun find(make:String,model:String,year:Int)=MiniCanGuide.group(rows,make,model,year)

    @Test fun bundledSourcesAndDates(){
        assertEquals(246,rows.size)
        assertEquals(48,rows.map{it.make}.distinct().size)
        for(r in rows){
            assertTrue(r.sources.startsWith("https://"))
            if(r.start!=null && r.end!=null)assertTrue(r.start<=r.end)
        }
    }

    @Test fun noBorrowingAcrossYearsOrConnections(){
        assertTrue(find("IVECO","Daily",2013)[CHECK].orEmpty().any{it.pair=="6/14"})
        assertTrue(find("IVECO","Daily",2016)[YEAR].orEmpty().any{it.speed=="500"})
        assertEquals("—",find("IVECO","Daily",2017)[YEAR]!!.single().speed)
        assertFalse(find("IVECO","Daily",2020)[YEAR]!!.any{it.pair=="6/14" && it.speed=="500"})
        assertEquals(setOf("250","500"),find("Volvo","FH",2019)[YEAR]!!.map{it.speed}.filter{it!="—"}.toSet())
        for(year in 2013..2024)assertEquals("3/11",find("Volvo","VN",year)[YEAR]!!.single().pair)
    }

    @Test fun noImplicitModelOrEditionMatches(){
        assertEquals("6/14",find("Tatra","Phoenix",2012)[UNDATED]!!.single().pair)
        assertNull(find("Tatra","Phoenix",2012)[YEAR])
        assertEquals(setOf(OTHER_MODEL),find("Dongfeng","KX",2020).keys)
        assertEquals("—",find("Dongfeng","GX",2020)[UNDATED]!!.single().speed)
        for(m in listOf("2500","3500")){
            assertTrue(find("Ram",m,2019)[YEAR]!!.single().point.contains("VSIM"))
            assertNull(find("Ram",m,2020)[YEAR])
        }
        assertEquals("Actros IV",find("Mercedes-Benz","Actros 4",2019)[YEAR]!!.single().model)
        assertEquals("Actros V",find("Mercedes-Benz","Actros 5",2019)[YEAR]!!.single().model)
        assertEquals("F-Series",find("Isuzu","F series",2022)[YEAR]!!.single().model)
        assertTrue(find("unknown","VN",2021).isEmpty())
    }
}
