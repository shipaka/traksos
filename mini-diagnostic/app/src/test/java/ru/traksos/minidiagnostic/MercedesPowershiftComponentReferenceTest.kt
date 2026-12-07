package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
import java.time.LocalDate

class MercedesPowershiftComponentReferenceTest {
    @Test fun exactGenerationAndSupplier(){
        val e=MercedesPowershiftComponentReference
        val w=MercedesPowershiftComponentReference.Supplier.WABCO
        val f=MercedesPowershiftComponentReference.Supplier.FESTO
        fun pick(series:Int,option:String,date:String,s:MercedesPowershiftComponentReference.Supplier?)=
            e.circuit(series,option,"715.371","G5G",LocalDate.parse(date),s)?.document
        assertEquals("pe2621w2101f",pick(963,"V2B","2019-06-01",w))
        assertEquals("pe2621w2101fa",pick(964,"V2J","2019-06-01",f))
        assertEquals("pe2621w2101sta",pick(963,"V2E","2013-06-01",w))
        assertEquals("pe2621w2101stb",pick(964,"V2I","2013-04-01",f))
        assertNull(pick(963,"V2B","2019-05-31",w))
        assertNull(pick(963,"V2A","2013-05-31",w))
        assertNull(pick(964,"V2I","2013-03-31",w))
        assertNull(pick(964,"V2B","2020-01-01",w))
        assertNull(pick(963,"V2B","2020-01-01",null))
        assertNull(e.circuit(963,"V2B","715.371","G5H",LocalDate.of(2020,1,1),w))
        assertNull(e.circuit(963,"V2B","715.371","G5G",null,w))
    }
    @Test fun sourceAuditAndRepair(){
        val f=BulletinFamily.MB_WIS_TCM_2012
        val e=MercedesPowershiftComponentReference
        assertEquals(197,TruckBulletinCatalog.count(f))
        assertEquals(13,e.valveNames.size)
        assertEquals(3,e.travelNames.size)
        assertEquals(listOf("y7","y8","y10","y13"),e.supplyGroups["01F6E5"])
        assertEquals(listOf("b1","b2","b3"),e.supplyGroups["01F5E3"])
        val group=MiniFullRepairCatalog.bulletin(f,"01F6E5")!!
        assertTrue(group.checks.any{it.contains("общая группа питания")})
        assertTrue(group.measurements.any{it.contains("Y900 y13")})
        assertTrue(group.materials.any{it.url.endsWith("gf2619w3007h")})
        val tilt=MiniFullRepairCatalog.bulletin(f,"26F1EE")!!
        assertTrue(tilt.checks.any{it.contains("встроен в A5")})
        val driver=MiniFullRepairCatalog.bulletin(f,"16F6E4")!!
        assertTrue(driver.checks.any{it.contains("не приравнивать")})
        assertNull(TruckBulletinCatalog.lookup(f,"0FF4F3"))
        for(code in listOf("26F3EFF","48F3EFF","49F3EFF","4AF3EFF","4BF3EFF","48F3EF"))assertNull(TruckBulletinCatalog.lookup(f,code))
        assertTrue(MiniFullRepairCatalog.bulletin(f,"0EF5E2")!!.materials.any{it.url.endsWith("gf2520w3002h")})
        assertFalse(MiniFullRepairCatalog.bulletin(BulletinFamily.MB_WIS_CPC_2012,"5B0002")!!.materials.any{it.url.endsWith("gf2621w3001h")})
    }
}
