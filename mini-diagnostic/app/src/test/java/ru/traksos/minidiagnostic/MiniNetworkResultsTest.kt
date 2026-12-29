package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniNetworkResultsTest {
    private val line=CdpJ1939Route.CAN_6_14_250
    private fun reply(data:String)=CdpJ1939Envelope.parseLogical(data)
    private val clean="00 FF 00 00 00 00"
    private val fault="00 FF 6E 00 03 02"

    @Test fun rolesUseDecimalAddressesAndKeepUnknownSourcesSeparate(){
        val addresses=listOf(0,3,4,5,6,7,11,15,16,17,23,24,33,39,40,41,42,43,45,49,50,61,90,232)
        val data=reply((addresses+201).joinToString("&"){it.toString(16).padStart(2,'0')+" "+clean})
        val rows=miniScanRows(line,data,data,true,true)
        assertEquals(25,rows.size)
        assertEquals(24,rows.count{!it.title.startsWith("Блок №")})
        assertEquals("Блок №201",rows.last().title)
        assertEquals(TruckSystem.UNKNOWN,rows.last().networkSystem)
        assertEquals(TruckSystem.RETARDER,miniScanSystem(16))
        assertEquals(TruckSystem.AFTERTREATMENT,miniScanSystem(61))
        assertEquals(TruckSystem.UNKNOWN,miniScanSystem(249))
        assertTrue(rows.all{it.complete && it.codes.isEmpty()})
    }

    @Test fun activeAndStoredRemainIndependentPerSource(){
        val active=reply("10 $fault&3D $clean")
        val past=reply("10 $clean&21 $fault")
        val rows=miniScanRows(line,active,past,true,true)
        val retarder=rows.single{it.id.endsWith("/16")}
        assertEquals("Активные · 1\nСохранённые · нет",retarder.summary)
        assertTrue(retarder.codes.single().startsWith("Активная"))
        assertTrue(retarder.complete)
        val exhaust=rows.single{it.id.endsWith("/61")}
        assertTrue(exhaust.summary.contains("Сохранённые · нет ответа"))
        assertFalse(exhaust.complete)
        val body=rows.single{it.id.endsWith("/33")}
        assertTrue(body.summary.contains("Активные · нет ответа"))
        assertTrue(body.codes.single().startsWith("Сохранённая"))
        assertFalse(body.complete)
    }

    @Test fun malformedAndInterruptedReadsDoNotAppearClean(){
        val data=reply("10 00 FF 6E 00 03 82")
        val ok=reply("10 $clean")
        val partial=miniScanRows(line,data,ok,true,true).single()
        assertFalse(partial.listRead)
        assertTrue(partial.summary.contains("не расшифрованы"))
        val interrupted=miniScanRows(line,ok,ok,true,false).single()
        assertFalse(interrupted.listRead)
        assertTrue(interrupted.summary.contains("Чтение не завершено"))
    }

    @Test fun unrequestedHistoryIsIgnoredAndRoutesKeepDistinctIds(){
        val active=reply("10 $clean")
        val old=reply("10 $fault&21 $fault")
        val row=miniScanRows(line,active,old,false,true).single()
        assertTrue(row.codes.isEmpty())
        assertNull(row.storedResult)
        assertFalse(row.summary.contains("Сохранённые"))
        val other=miniScanRows(CdpJ1939Route.CAN_3_11_250,active,null,false,true).single()
        assertNotEquals(row.id,other.id)
    }

    @Test fun standardRolesAreLabelsOnlyAndNeverCreateAnAnswer(){
        assertTrue((0..98).all{!miniSourceTitle(it).startsWith("Блок №")})
        assertTrue((99..231).all{miniSourceTitle(it)=="Блок №$it"})
        assertTrue("Динамический" in miniSourceTitle(232))
        assertTrue((233..253).all{miniScanSystem(it)==TruckSystem.UNKNOWN})
        assertEquals(TruckSystem.UNKNOWN,miniScanSystem(32))
        assertEquals(TruckSystem.UNKNOWN,miniScanSystem(59))
        assertEquals(TruckSystem.SUSPENSION,miniScanSystem(0x2F))
        assertEquals(TruckSystem.AFTERTREATMENT,miniScanSystem(0x55))
        val data=reply("20 $clean&2F $fault&30 $clean&33 $clean&55 $clean")
        val rows=miniScanRows(line,data,null,false,true)
        assertEquals(5,rows.size)
        assertEquals(1,rows.count{it.matchesInterest(TruckSystem.SUSPENSION)})
        assertEquals("Шлюз тягача и прицепа",rows.first().title)
        assertTrue(rows.none{it.networkSystem==TruckSystem.BRAKES})
        assertEquals("Контроль давления в шинах",rows.single{it.id.endsWith("/51")}.title)
    }
}
