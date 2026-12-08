package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class EndurantXdOperationRepairTest {
    private val xd=TruckVendorFamily.EATON_ENDURANT_XD
    private fun get(s:Int,f:Int)=MiniRepairCatalog.truck(xd,s,f)!!
    @Test fun exactCoverage(){
        val rows=EndurantXdReference.entries.filter{EndurantXdOperationRepair.lookup(it)!=null}
        assertEquals(163,rows.size)
        assertEquals(163,rows.map{it.spn to it.fmi}.distinct().size)
        for(r in rows)assertTrue(get(r.spn,r.fmi).scope.contains("Текст отдельной главы"))
        assertNull(EndurantXdOperationRepair.lookup(TruckVendorDtcCatalog.lookup(TruckVendorFamily.EATON_ENDURANT_HD,2983,17,null)!!))
        assertNull(MiniRepairCatalog.truck(xd,3461,20))
        assertNull(MiniRepairCatalog.truck(xd,5951,21))
    }
    @Test fun clutchAndRailConditions(){
        assertTrue(get(2983,17).measurements.single().contains("35 мм"))
        assertTrue(get(2983,18).measurements.single().contains("37 мм"))
        assertTrue(get(6150,1).measurements.single().contains("80 об/мин"))
        assertTrue(get(7847,14).checks.any{it.contains("5516018")})
        assertTrue(get(6147,17).checks.any{it.contains("задний ход")})
        assertTrue(get(5951,7).checks.any{it.contains("назад")})
        assertTrue(get(5952,31).checks.any{it.contains("вперёд")})
        assertNull(get(5939,0).wiring)
    }
    @Test fun ptoPhasesAndDiscrepancy(){
        assertTrue(get(3458,7).checks.any{it.contains("подтверждение не получено")})
        assertTrue(get(3462,7).checks.any{it.contains("без команды")})
        assertTrue(get(3454,20).measurements.single().contains("4,00–5,25"))
        assertTrue(get(3462,20).wiring!!.contains("20-way"))
        assertTrue(get(3461,9).checks.any{it.contains("FMI20")})
        assertTrue(get(3456,13).checks.any{it.contains("несовместима")})
    }
}
