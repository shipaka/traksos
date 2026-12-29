package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniYamzCodesTest {
    private fun find(q:String)=MiniEngineLookup.reference(q).filter { " · SPN " in it }

    @Test fun batteryFlashAloneIsAmbiguous() {
        val both=find("ЯМЗ 536 1-2-4")
        assertEquals(2,both.size)
        assertTrue(both.any { "выше" in it && "SPN 168 FMI 3 · KTS 542" in it })
        assertTrue(both.any { "ниже" in it && "SPN 168 FMI 4 · KTS 543" in it })
        assertEquals(both,find("ямз-5340 Б2 аскан 22"))
        assertEquals(find("YAMZ536 B1 KTS 543"),find("ЯМЗ 536 SPN 168 FMI 4"))
        assertEquals(find("ЯМЗ 5340 Б2 4-1-1"),find("ЯМЗ 536 SPN 639 FMI 12"))
    }

    @Test fun separateTheTwoEngineVersionsAndSyntaxErrors() {
        assertTrue(find("ЯМЗ 536 Б1 6-1-9").single().contains("SPN 105 FMI 15"))
        assertTrue(find("ЯМЗ 536 Б2 6-1-9").single().contains("SPN 3058 FMI 18"))
        assertEquals(2,find("ЯМЗ 5340 KTS 3541").size)
        for(q in listOf("1-2-4","ЯМЗ 536","ММЗ 536 1-2-4","ЯМЗ 53603 1-2-4",
            "ЯМЗ 536 Б1 SPN 3058 FMI 18","ЯМЗ 536 Б2 SPN 105 FMI 15","ЯМЗ 534 1-2-4",
            "ЯМЗ 536 SPN 524288 FMI 3","ЯМЗ 536 SPN 168 FMI 32","ЯМЗ 536 SPN 168",
            "ЯМЗ 536 Б3 1-2-4","ЯМЗ 536 124","ЯМЗ 536 1-2-4 4-1-1","ЯМЗ 536 KTS 543x")) {
            assertTrue(q,find(q).isEmpty())
        }
        assertTrue(MiniEngineLookup.reference("ЯМЗ 536").isEmpty())
        assertTrue(MiniEngineLookup.reference("ЯМЗ 536 9-9-9").last().contains("не исключает"))
    }

    @Test fun everyIndexPreservesAllMatchingCodes() {
        val all=MiniYamzCodes.entries
        assertEquals(425,all.size)
        assertEquals(425,all.distinctBy { listOf(it.blink,it.spn,it.fmi,it.kts,it.ascan) }.size)
        assertEquals(147,all.map{it.blink}.distinct().size)
        for(version in 1..2) {
            val rows=all.filter{(it.mask and version)!=0}
            assertEquals(if(version==1)393 else 376,rows.size)
            val index=mutableMapOf<String,MutableList<String>>()
            for(r in rows) {
                assertTrue(r.spn in 0..524287 && r.fmi in 0..31 && r.mask in 1..3)
                for(term in listOf(r.blink,"SPN ${r.spn} FMI ${r.fmi}","KTS ${r.kts}","АСКАН ${r.ascan}"))
                    index.getOrPut(term){mutableListOf()}.add(r.label())
            }
            for((term,expected) in index)assertEquals(term,expected,find("ЯМЗ 536 Б$version $term"))
        }
    }
}
