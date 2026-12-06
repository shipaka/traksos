package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class JapaneseDensoReferenceR2Test {
    @Test fun exactGenerationSpecificRows(){
        val old=BulletinFamily.HINO_DENSO_2004_2007
        val newer=BulletinFamily.HINO_DENSO_2010
        val isuzu=BulletinFamily.ISUZU_N_4HK1_DENSO_2011
        val rows=JapaneseDensoReferenceR2.entries
        assertEquals(143,rows.size)
        assertEquals(23,rows.count{it.family==old})
        assertEquals(64,rows.count{it.family==newer})
        assertEquals(56,rows.count{it.family==isuzu})
        assertTrue(TruckBulletinCatalog.lookup(old,"P0266")!!.description.contains("цилиндра 2"))
        assertTrue(TruckBulletinCatalog.lookup(newer,"P0266")!!.description.contains("цилиндра 3"))
        assertTrue(TruckBulletinCatalog.lookup(newer,"P0302")!!.description.contains("цилиндра 3"))
        assertNull(TruckBulletinCatalog.lookup(old,"P0302"))
        assertTrue(TruckBulletinCatalog.lookup(old,"U0073")!!.description.contains("CAN1"))
        assertTrue(TruckBulletinCatalog.lookup(newer,"U0073")!!.description.contains("CAN2"))
        assertTrue(TruckBulletinCatalog.lookup(isuzu,"P0420")!!.description.contains("DPF"))
    }
    @Test fun everyRowInSharedExportWithoutRewriting(){
        val export=TechBaseReferenceSnapshot.rows().associateBy{it.family to it.code}
        JapaneseDensoReferenceR2.entries.forEach{
            val row=export["bulletin:"+it.family.name to it.code]!!
            assertEquals(it.description,row.description)
            assertEquals(it.source,row.source)
        }
    }
    @Test fun regionalModelReferencesNeverProveLiveSupport(){
        assertTrue(TruckFamilyReferenceCatalog.modelReferences("Hino","300",TruckSystem.ENGINE).any{it.id=="hino-ru-300-n04cus"})
        assertTrue(TruckFamilyReferenceCatalog.modelReferences("Mitsubishi Fuso","Canter",TruckSystem.ENGINE).any{it.id=="fuso-ru-canter-4m50"})
        assertTrue(MiniModelWorkshopIndex.modelLinked("Hino","500").none{it.contains("HINO_DENSO")})
        assertTrue(MiniModelWorkshopIndex.modelLinked("Hino","300").none{it.contains("HINO_DENSO")})
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
