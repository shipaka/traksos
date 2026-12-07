package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniCloudHistoryPresentationTest {
    @Test fun searchNeverMixesVehicleAndOrderScopes(){
        val choices=listOf(MiniHistoryChoice("vehicleId","1","Volvo FH4"),
            MiniHistoryChoice("vehicleId","2","Volvo FH4"),
            MiniHistoryChoice("trailerId","3","Volvo FH4"))
        assertEquals(listOf("1","2"),miniCloudHistoryChoices(choices,"vehicleId","fh4 volvo").map{it.id})
        assertTrue(miniCloudHistoryChoices(choices,"orderId","").isEmpty())
    }
    @Test fun unknownStatusNeverBecomesStoredOrActive(){
        assertEquals("Статус неизвестен",miniCloudHistoryStatus(""))
        assertEquals("Статус неизвестен",miniCloudHistoryStatus("OTHER"))
        assertTrue(miniCloudHistoryStatus("ACTIVE").startsWith("Активная"))
        assertTrue(miniCloudHistoryStatus("STORED").startsWith("Сохранённая"))
    }
    @Test fun historyPageClampsWhenSearchChanges(){
        assertEquals(0,miniCloudHistoryPage(5,0))
        assertEquals(0,miniCloudHistoryPage(5,12))
        assertEquals(1,miniCloudHistoryPage(5,13))
        assertEquals(0,miniCloudHistoryPage(-1,50))
    }
}
