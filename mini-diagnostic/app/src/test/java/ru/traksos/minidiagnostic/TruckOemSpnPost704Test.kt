package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TruckOemSpnPost704Test {
    private val added = setOf(46, 234, 532, 781, 1073, 1112, 1239, 1318, 1329, 1330, 1413, 1414, 1415, 1416, 1417, 1418, 1419, 1420, 1442, 1443, 1485, 1569, 1592, 1593, 1632, 2408, 2858, 2859, 2860, 2861, 2862, 3050, 3245, 3249, 3279, 3283, 3340, 3362, 3464, 3468, 3485, 3645, 3673, 3936, 4090, 4095, 4096, 4201, 4202, 4225, 4427, 4782, 4809, 4810, 4814, 5264, 5265, 5419, 5421, 5435, 5743, 5928)
    private fun dmHex(spn:Int,fmi:Int):String {
        val raw=byteArrayOf(0,255.toByte(),(spn and 255).toByte(),((spn ushr 8) and 255).toByte(),
            (((spn ushr 16) shl 5) or fmi).toByte(),1,255.toByte(),255.toByte())
        return raw.joinToString(""){ "%02X".format(java.util.Locale.ROOT,it.toInt() and 255) }
    }
    @Test fun allNewFactualReferencesResolveThroughActualDecoderWithoutOemDiagnosis(){
        assertEquals(62,added.size)
        assertEquals(801,(1..524286).count{TruckStandardReference.spn(it)!=null})
        val rows=TruckOemSpnReference.entries.filter{it.spn in added}
        assertEquals(62,rows.size)
        assertTrue(rows.all{it.unit==null && it.scope.contains("независимое сопоставление") && it.scope.contains("Не переносить фирменные сочетания SPN/FMI")})
        for(row in rows){
            assertEquals(row.label,TruckStandardReference.spn(row.spn))
            assertEquals(row,TruckSpnExtension.find(row.spn))
            for(fmi in listOf(11,20,22,31)){
                val raw=dmHex(row.spn,fmi)
                val code=TruckJ1939.decode(65226,3,raw.chunked(2).map{it.toInt(16).toByte()}.toByteArray())!!.codes.single()
                assertEquals(row.spn,code.spn);assertEquals(fmi,code.fmi);assertEquals(1,code.occurrence)
                for(protocol in listOf(TruckOfflineProtocol.DM1,TruckOfflineProtocol.DM2)){
                    val help=MiniFaultPresentation.direct(protocol,raw,"3").single()
                    assertEquals("SPN "+row.spn+" / FMI "+fmi,help.code)
                    assertTrue(help.title.contains(row.label) && help.title.contains("название из OEM-источника"))
                    assertTrue(help.plain.contains("Точная причина и деталь не установлены"))
                    assertEquals(TruckStandardReference.j1939FmiDisplay(fmi),help.meaning)
                    val review=TruckOfflineReview.decode(protocol,raw,"3")
                    assertEquals(TruckReviewOutcome.RECORDS,review.outcome)
                    assertEquals(raw,review.rawHex)
                    assertEquals(1,review.unknownCount)
                    assertTrue(review.details.any{it.contains(row.label)})
                }
            }
        }
    }
    @Test fun correctedCacLabelAndFallbackDoNotInventDiagnosis(){
        assertEquals("Эффективность охладителя наддувочного воздуха 1",TruckStandardReference.spn(5285))
        assertTrue(TruckSpnExtension.find(5285)!!.scope.contains("Volvo"))
        val help=MiniFaultPresentation.j1939(5285,11)
        assertTrue(help.title.contains("Эффективность"))
        assertFalse(help.title.contains("Температура"))
        assertNull(TruckSpnExtension.find(5285)!!.unit)
        for(unknown in listOf(609,5052,1069,1347,520558,516096,524287)){
            assertNull(TruckStandardReference.spn(unknown))
            val fallback=MiniFaultPresentation.j1939(unknown,31)
            assertEquals("SPN "+unknown+" / FMI 31",fallback.code)
            assertNull(fallback.source)
            assertTrue(fallback.plain.contains("Точная причина и деталь не установлены"))
        }
        // All 32 FMI display refs remain complete, but revision-dependent and reserved
        // values are not interpreted as actual fault type (including old ECU data).
        assertEquals(32,(0..31).count{TruckStandardReference.fmiReference(it)!=null})
        assertTrue((20..30).all{TruckStandardReference.j1939Fmi(it)==null})
        assertNull(TruckStandardReference.j1939FmiDisplay(-1))
        assertNull(TruckStandardReference.j1939FmiDisplay(32))
    }
}
