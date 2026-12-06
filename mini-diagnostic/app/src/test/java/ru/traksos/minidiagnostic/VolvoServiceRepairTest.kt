package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class VolvoServiceRepairTest {
    @Test fun modelSelectionDoesNotEnableVehicleIo() {
        val choices=TruckCatalog.candidates.single{it.maker=="Volvo"}.families
        assertTrue(choices.containsAll(VolvoModelReference.choices))
        assertEquals(47,VolvoModelReference.choices.distinct().size)
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun exactCodeAndFamilyRequired() {
        assertEquals(4,VolvoServiceRepair.entries.size)
        VolvoServiceRepair.entries.forEach { row ->
            assertNotNull(TruckBulletinCatalog.lookup(row.family,row.code))
            val card=MiniFullRepairCatalog.bulletin(row.family,row.code)!!
            assertTrue(card.originalPageReviewed)
            assertTrue(card.checks.isNotEmpty())
            assertTrue(card.materials.isNotEmpty())
            assertNull(MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_ISHIFT_CD,row.code))
        }
        assertNull(MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_EGR_RD20008,"P0402"))
        assertNull(MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_DEF_RD21038,"P20E8-00"))
    }
    @Test fun sourceSpecificMeasurements() {
        val e=MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_EGR_RD20008,"P0402-00")!!
        assertTrue(e.measurements.any{it.contains("5 В")})
        assertTrue(e.wiring!!.contains("EA-7"))
        val d=MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_DEF_RD21038,"P20E8-92")!!
        assertTrue(d.measurements.any{it.contains("80 °C") && it.contains("10 °C")})
        assertNull(d.wiring)
        val old=MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_ISHIFT_2009_NA,"MID 130 PID 158 FMI 1")!!
        assertFalse(old.originalPageReviewed)
        assertTrue(old.measurements.any{it.contains("12 В") && it.contains("порог")})
        val scr=MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_US17_US20,"P20EE-00")!!
        assertTrue(scr.checks.any{it.contains("совместно активными")})
    }
    @Test fun existingLegacyRowsHaveScopedOrientation() {
        val families=setOf(BulletinFamily.VOLVO_VECU_2007_NA,BulletinFamily.VOLVO_ISHIFT_2009_NA,BulletinFamily.VOLVO_SELECTOR_2009_NA)
        val rows=TruckBulletinCatalog.entries.filter{it.family in families}
        assertEquals(102,rows.size)
        rows.forEach { row ->
            val card=MiniFullRepairCatalog.bulletin(row.family,row.code)!!
            assertFalse(card.originalPageReviewed)
            assertTrue(card.checks.isNotEmpty())
        }
    }
}
