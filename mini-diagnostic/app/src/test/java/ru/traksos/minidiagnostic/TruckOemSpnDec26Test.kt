package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TruckOemSpnDec26Test {
    private val added = setOf(647, 748, 1208, 1235, 3058, 3218, 3228, 3515, 3556, 5024, 5031, 5319, 5357, 5358, 5359, 5360, 5361, 5362, 5363, 5364, 5365, 5395, 5397, 5441, 5442, 5484, 5571, 5585, 5741, 5742, 5745, 5746, 5747, 5797, 5798)
    private fun dmBytes(spn:Int,fmi:Int):ByteArray = byteArrayOf(0,255.toByte(),
        (spn and 255).toByte(),((spn ushr 8) and 255).toByte(),
        (((spn ushr 16) shl 5) or fmi).toByte(),1,255.toByte(),255.toByte())
    @Test fun allNewFactualReferencesDecodeWithoutManufacturingAnOemDiagnosis(){
        assertEquals(35,added.size)
        val rows=TruckOemSpnReference.entries.filter{it.spn in added}
        assertEquals(added,rows.map{it.spn}.toSet())
        assertEquals(801,(1..524286).count{TruckStandardReference.spn(it)!=null})
        for(row in rows){
            assertEquals(row,TruckSpnExtension.find(row.spn))
            assertEquals(row.label,TruckStandardReference.spn(row.spn))
            assertTrue(row.source.startsWith("https://"))
            assertTrue(row.scope.contains("сопоставление https://"))
            assertTrue(row.scope.contains("Не переносить фирменные сочетания SPN/FMI"))
            assertNull(row.unit)
            for(fmi in listOf(3,11,20,22,31)){
                val bytes=dmBytes(row.spn,fmi)
                val raw=bytes.joinToString(""){ "%02X".format(java.util.Locale.ROOT,it.toInt() and 255) }
                for((protocol,pgn) in listOf(TruckOfflineProtocol.DM1 to 65226,TruckOfflineProtocol.DM2 to 65227)){
                    val decoded=TruckJ1939.decode(pgn,3,bytes)!!.codes.single()
                    assertEquals(row.spn,decoded.spn)
                    assertEquals(fmi,decoded.fmi)
                    assertEquals(1,decoded.occurrence)
                    val help=MiniFaultPresentation.direct(protocol,raw,"3").single()
                    assertEquals("SPN "+row.spn+" / FMI "+fmi,help.code)
                    assertTrue(help.title.contains(row.label) && help.title.contains("название из OEM-источника"))
                    if(fmi==3) {
                        assertTrue(help.plain.contains("электрическое состояние цепи"))
                        assertTrue(help.plain.contains("По коду нельзя отличить"))
                    } else {
                        assertTrue(help.plain.contains("Точная причина и деталь не установлены"))
                    }
                    assertTrue(help.source!!.contains("Не переносить фирменные сочетания SPN/FMI"))
                    assertTrue(help.next.contains("Не заменяйте детали по одному коду"))
                    assertEquals(TruckStandardReference.j1939FmiDisplay(fmi),help.meaning)
                    val review=TruckOfflineReview.decode(protocol,raw,"3")
                    assertEquals(TruckReviewOutcome.RECORDS,review.outcome)
                    assertEquals(raw,review.rawHex)
                    assertEquals(1,review.unknownCount)
                    assertTrue(review.details.any{it.contains(row.label)})
                }
            }
        }
        assertTrue((20..30).all{TruckStandardReference.j1939Fmi(it)==null})
    }
    @Test fun preliminaryFmiAndPriorHoldsDoNotBecomeGenericLabels(){
        // CANboat Preliminary FMI identifiers are not measured quantities;
        // ambiguous OEM-specific overlaps and message-source IDs remain on hold.
        for(spn in listOf(609,1347,2000,2003,2011,2033,3243,3244,3247,3248,
            3252,3253,3254,4768,4769,4770,5052,5863,520558,524287)){
            assertNull(TruckStandardReference.spn(spn))
            assertNull(MiniFaultPresentation.j1939(spn,11).source)
        }
        assertEquals(46,ScopedOemFactsR8.entries.size)
    }
}
