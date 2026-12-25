package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class IsuzuNReferenceTest {
    @Test fun exactCodeGroupsAndManufacturerMeaning(){
        val e=BulletinFamily.ISUZU_N_4HK1_ECM_NA
        val d=BulletinFamily.ISUZU_N_4HK1_DCU_NA
        val c=BulletinFamily.ISUZU_N_4HK1_DENSO_2011
        assertEquals(3,IsuzuNReference.entries.count{it.family==e})
        assertEquals(6,IsuzuNReference.entries.count{it.family==d})
        assertEquals(24,IsuzuNReference.entries.count{it.family==c})
        assertTrue(TruckBulletinCatalog.lookup(c,"p0087")!!.description.contains("давление"))
        assertTrue(TruckBulletinCatalog.lookup(c,"P0264")!!.description.contains("цилиндра 4"))
        assertTrue(TruckBulletinCatalog.lookup(d,"P2206")!!.description.contains("NOx"))
        assertNull(TruckBulletinCatalog.lookup(e,"P20EE"))
        assertNull(TruckBulletinCatalog.lookup(c,"P0264-00"))
    }
    @Test fun scopeAndWorkshopExportAreExplicit(){
        val links=MiniModelWorkshopIndex.modelLinked("Isuzu","N series")
        assertTrue("bulletin:ISUZU_N_4HK1_ECM_NA" in links)
        assertTrue("bulletin:ISUZU_N_4HK1_DCU_NA" in links)
        assertTrue("bulletin:ISUZU_N_4HK1_DENSO_2011" in links)
        assertTrue(MiniModelWorkshopIndex.modelLinked("Isuzu","F series").none{it.contains("ISUZU_N_4HK1")})
        assertTrue(MiniModelWorkshopIndex.modelLinked("Isuzu","Giga").none{it.contains("ISUZU_N_4HK1")})
        val scoped=TechBaseReferenceSnapshot.rows().filter{it.family.startsWith("bulletin:ISUZU_N_4HK1_")}
        assertEquals(90,scoped.size)
        assertEquals(89,scoped.count{it.family!="bulletin:ISUZU_N_4HK1_FUEL_SB21J001"})
        assertEquals("P0172",scoped.single{it.family=="bulletin:ISUZU_N_4HK1_FUEL_SB21J001"}.code)
        assertFalse("bulletin:ISUZU_N_4HK1_FUEL_SB21J001" in links)
        assertEquals(TruckSystem.AFTERTREATMENT,MiniModelWorkshopIndex.systemFor("bulletin:ISUZU_N_4HK1_DCU_NA"))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun namedComponentsDoNotSpreadAcrossModels(){
        assertTrue(TruckFamilyReferenceCatalog.modelReferences("Isuzu","N series",TruckSystem.ENGINE).any{it.id=="isuzu-na-n-gpcm"})
        assertFalse(TruckFamilyReferenceCatalog.modelReferences("Isuzu","Giga",TruckSystem.ENGINE).any{it.id=="isuzu-na-n-gpcm"})
    }
}
