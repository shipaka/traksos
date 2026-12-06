package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class VolvoHistoricReferenceTest {
    @Test fun exactHistoricalLinks(){
        val rows=VolvoHistoricModelReference.entries
        assertEquals(59,rows.size)
        assertEquals(rows.size,rows.map{it.id}.distinct().size)
        val c=TruckFamilyReferenceCatalog
        assertTrue(c.modelReferences("Volvo","F10",TruckSystem.ENGINE).any{it.name=="EDC"})
        assertTrue(c.modelReferences("Volvo","FS7",TruckSystem.TRANSMISSION).any{it.name=="R800"})
        assertTrue(c.modelReferences("Volvo","NH12",TruckSystem.ENGINE).any{it.name=="D12C / D12D"})
        assertEquals(setOf("D12C340","D12C380","D12C420","D12D340","D12D380","D12D420","D12D460"),c.modelReferences("Volvo","NH",TruckSystem.ENGINE).map{it.name}.toSet())
        assertFalse(c.modelReferences("Volvo","FL7",TruckSystem.ENGINE).any{it.name.contains("VP44")})
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun d6bCodeIsScoped(){
        val rows=VolvoD6bReference.entries
        assertEquals(3,rows.size)
        for(row in rows){
            assertEquals(row,TruckBulletinCatalog.lookup(row.family,row.code))
            assertEquals(TruckSystem.ENGINE,MiniModelWorkshopIndex.systemFor("bulletin:"+row.family.name))
            assertFalse(MiniFullRepairCatalog.bulletin(row.family,row.code)!!.originalPageReviewed)
        }
        val card=MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_FL6_D6B_FST23104,"MID 128 PID 78 FMI 4")!!
        assertTrue(card.measurements.any{it.contains("−20…+30 кПа")})
        assertTrue(card.measurements.any{it.contains("17 бар")})
        assertNull(card.wiring)
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_FL6_D6B_FST23104,"MID 128 SID 78 FMI 4"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_FL6_D6B_FST23104,"MID 128 PID 78 FMI 3"))
        assertEquals(2,MiniModelCoverageIndex.forTruck("Volvo","FL6").scopedManualCodes)
        assertEquals(0,MiniModelCoverageIndex.forTruck("Volvo","FL7").scopedManualCodes)
    }
}
