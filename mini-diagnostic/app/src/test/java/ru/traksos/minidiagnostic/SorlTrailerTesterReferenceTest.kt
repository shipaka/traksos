package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class SorlTrailerTesterReferenceTest {
    @Test fun electronicMessagesNeedNumberAndText() {
        assertEquals(27,SorlTrailerTesterReference.count)
        val edition=DisplayReferenceEdition.SORL_ABS_TESTER_36302900020
        for(n in 1..4) {
            val absent=DisplayReferenceLookup.find(edition,"3.$n Нет Д №$n")!!
            val short=DisplayReferenceLookup.find(edition,"3.$n КЗ Д №$n")!!
            assertTrue(absent.component!!.endsWith(n.toString()))
            assertNotEquals(absent.condition,short.condition)
            assertEquals(absent.condition,SorlTrailerTesterReference.lookup("3.$n Нет Д $n")!!.condition)
            assertTrue(SorlTrailerTesterReference.lookup("4.$n Зазор Д №$n")!!.condition!!.contains("зазора"))
            assertTrue(SorlTrailerTesterReference.lookup("4.$n Сигнал Д №$n")!!.condition!!.contains("соединение"))
        }
        assertTrue(SorlTrailerTesterReference.lookup("2.4 КЗ М П")!!.condition!!.contains("замыкание"))
        assertTrue(SorlTrailerTesterReference.lookup("8.2 Низк. напр.")!!.source!!.contains("#page=14"))
        for(code in listOf("2.1","3.1","8.2","3.1 Нет Д №2","3.1 Нет Д 1 1","7.1 Ош. лампы.","АБС исправна","11"))
            assertNull(SorlTrailerTesterReference.lookup(code))
        assertNull(DisplayReferenceLookup.find(DisplayReferenceEdition.VIE_101,"3.1 Нет Д №1"))
        assertTrue(ReferenceSelection.forTarget("sorl-research").isEmpty())
    }
}

class SorlTrailerReviewTest {
    private fun frame(body:String):String {
        val sum=body.split(" ").sumOf{it.toInt(16)} and 255
        return body+" "+MiniKwpServices.hex(sum)
    }
    private val tx=frame("84 33 F1 18 02 FF FF")
    @Test fun physicalPairKeepsRawCodeAndStatus(){
        val response=frame("85 F1 33 58 01 AB CD 08")
        assertTrue("ABCD · статус 08" in SorlTrailerReview.review(tx,response))
        assertTrue("контрольную" in SorlTrailerReview.review(tx,response.dropLast(2)+"00"))
        assertTrue("Адреса" in SorlTrailerReview.review(tx,frame("85 F1 34 58 01 AB CD 08")))
        assertTrue("не подтверждён" in SorlTrailerReview.review(tx,frame("85 F1 33 58 02 AB CD 08")))
    }
    @Test fun pendingAndEmptyHaveDifferentMeanings(){
        assertTrue("Ожидание" in SorlTrailerReview.review(tx,frame("83 F1 33 7F 18 78")))
        assertTrue("фильтру" in SorlTrailerReview.review(tx,frame("82 F1 33 58 00")))
        assertTrue("Отрицательный" in SorlTrailerReview.review(tx,frame("83 F1 33 7F 18 11")))
        assertTrue("Повтор" in SorlTrailerReview.review(tx,frame("88 F1 33 58 02 AB CD 01 AB CD 08")))
    }
}

class TrailerKwpArchiveTest {
    @Test fun physicalAndBareUseDifferentAddressLabels(){
        val text=SorlTrailerReview.transcript("""
TX *608_83_BA_F2_13_FF_FF
RX *83 1 171 205
TX *608_17_FF_FF
RX *87 1 12 13 14
TX *608_80_40_F2_04_18_02_FF_FF
RX *88 1 18 52 5
""")
        assertTrue("адрес запроса BA" in text && "ABCD" in text)
        assertTrue("без адреса" in text && "0C0D · статус 0E" in text)
        assertTrue("адрес запроса 40" in text && "1234 · статус 05" in text)
    }
    @Test fun observedLayoutsAreNotStandardTriples(){
        for(n in 9..10){
            val text=SorlTrailerReview.transcript("TX *608_17_FF_FF\nRX *87 1"+" 0".repeat(n))
            assertTrue("$n байт" in text)
            assertFalse("нет записей" in text)
        }
    }
    @Test fun brokenPairsCannotBeClean(){
        for(raw in listOf("TX *608_17_FF_FF\nRX *88 0",
            "TX *608_17_FF_FF\nобрыв\nRX *87 0",
            "TX *608_80_40_F2_03_18_02_FF_FF\nRX *88 0",
            "TX *608_17_FF_FF\nRX *87 0 0",
            "TX *608_17_FF_FF\nRX *127 23 120"))
            assertFalse("нет записей" in SorlTrailerReview.transcript(raw))
    }
}
