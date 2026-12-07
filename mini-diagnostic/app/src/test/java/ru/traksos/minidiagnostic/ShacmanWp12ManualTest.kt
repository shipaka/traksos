package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ShacmanWp12ManualTest {
    @Test fun exactEngineVariantIsRequired(){
        val m=ShacmanWp12Manual
        assertEquals(4,m.variants.size)
        assertEquals(316,m.find("WP12.430E40")!!.powerKw)
        assertEquals(2060,m.find("WP12.430E40")!!.torqueNm)
        assertNull(m.find("WP12"))
        assertNull(m.find("WP12.430E50"))
        assertNull(m.find("F3000"))
        assertNull(m.find(null))
        assertTrue(m.available("Shacman",TruckSystem.ENGINE))
        assertFalse(m.available("Shacman",TruckSystem.BRAKES))
        assertFalse(m.available("Volvo",TruckSystem.ENGINE))
    }
    @Test fun reviewedSpecificationsAndCircuitsRemainScoped(){
        val m=ShacmanWp12Manual
        assertEquals(11,m.specs.size)
        assertEquals(14,m.circuits.size)
        assertTrue(m.specs.any{it.value.contains("100 кПа")&&it.page==11})
        assertTrue(m.circuits.any{it.label.contains("цилиндра 6")&&it.value=="A32/A02"})
        assertTrue(m.circuits.all{it.page==41})
        assertTrue(m.SCOPE.contains("сверить номер ЭБУ"))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun unrelatedDescriptionCannotAttachPinout(){
        val f=BulletinFamily.WEICHAI_EDC17
        val row=TruckBulletinCode(f,"TEST SPN 157 FMI 4","Неисправность неуказанного узла.","https://example.org")
        assertNull(ShacmanWorkshopRepair.find(row)!!.wiring)
        assertNotNull(MiniFullRepairCatalog.bulletin(f,"131 P0192 SPN 157 FMI 4")!!.wiring)
    }
}
