package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class EndurantHdVehicleRepairTest {
    private val hd=TruckVendorFamily.EATON_ENDURANT_HD
    private fun get(s:Int,f:Int)=MiniRepairCatalog.truck(hd,s,f)!!
    @Test fun remainingKeysAndWholeHdCatalogHaveDedicatedCards(){
        val rows=EndurantHdReference.entries
        assertEquals(763,rows.size)
        assertEquals(rows.size,rows.map{it.spn to it.fmi}.distinct().size)
        assertEquals(314,rows.count{EndurantHdVehicleRepair.lookup(it)!=null})
        for(r in rows)assertNotNull(r.description,MiniRepairCatalog.truck(hd,r.spn,r.fmi,r.sid))
        assertEquals(5,rows.count{get(it.spn,it.fmi).scope.contains("КОНФЛИКТ")})
    }
    @Test fun sourceConflictsPreserveKeysWithoutUnverifiedMeasurements(){
        for((s,f) in listOf(160 to 11,160 to 17,160 to 18,160 to 31,752 to 3)){
            val card=get(s,f)
            assertTrue(card.scope.contains("КОНФЛИКТ"))
            assertTrue(card.measurements.isEmpty())
            assertNull(card.wiring)
            assertTrue(card.checks.any{it.contains("индекс",ignoreCase=true)})
        }
        assertNull(MiniRepairCatalog.truck(hd,752,31))
        assertNull(EndurantHdVehicleRepair.lookup(TruckVendorDtcCatalog.lookup(TruckVendorFamily.EATON_ENDURANT_XD,158,2,null)!!))
    }
    @Test fun specificConditionsAndSafetyRemainScoped(){
        assertTrue(get(158,2).measurements.single().contains("10 об/мин"))
        assertTrue(get(2983,17).measurements.single().contains("36"))
        assertTrue(get(2983,18).measurements.single().contains("38"))
        assertTrue(get(7847,31).checks.any{it.contains("без запроса")})
        assertTrue(get(3452,9).checks.any{it.contains("Вход запроса")})
        assertTrue(get(3456,5).checks.any{it.contains("Выход включения")})
        assertTrue(get(3460,7).checks.any{it.contains("без команды")})
        assertTrue(get(3453,9).scope.contains("по индексу"))
        assertTrue(get(3453,9).measurements.isEmpty())
        assertNull(get(3453,9).wiring)
    }
}
