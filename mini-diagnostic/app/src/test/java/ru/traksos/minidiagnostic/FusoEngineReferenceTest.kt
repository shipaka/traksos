package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class FusoEngineReferenceTest {
    @Test fun exactCodeGroupsAndCylinderMapping(){
        val m=BulletinFamily.FUSO_4M50_TWDE0926
        val p=BulletinFamily.FUSO_4P10_2011_DISPLAY
        assertEquals(61,FusoEngineReference.entries.count{it.family==m})
        assertEquals(67,FusoEngineReference.entries.count{it.family==p})
        assertTrue(TruckBulletinCatalog.lookup(m,"P0200")!!.description.contains("1 и 4"))
        assertTrue(TruckBulletinCatalog.lookup(m,"P1200")!!.description.contains("2 и 3"))
        assertTrue(TruckBulletinCatalog.lookup(m,"P0192")!!.description.contains("Блинк-код 11"))
        assertNull(TruckBulletinCatalog.lookup(m,"11"))
        assertTrue(TruckBulletinCatalog.lookup(p,"652-3")!!.description.contains("цилиндра 3"))
        assertTrue(TruckBulletinCatalog.lookup(p,"654-3")!!.description.contains("цилиндра 2"))
        assertNull(TruckBulletinCatalog.lookup(p,"SPN 652 FMI 3"))
        assertNull(TruckBulletinCatalog.lookup(p,"P0200"))
    }
    @Test fun exportPreservesLiteralNamespace(){
        val rows=TechBaseReferenceSnapshot.rows().filter{it.family.startsWith("bulletin:FUSO_")}
        assertEquals(132,rows.size)
        assertEquals(128,rows.count{it.family in setOf("bulletin:FUSO_4M50_TWDE0926","bulletin:FUSO_4P10_2011_DISPLAY")})
        val newDisplay=rows.filter{it.family in setOf("bulletin:FUSO_FE_FG_EEC_C1006210","bulletin:FUSO_FE_FG_DUONIC_C1005630")}
        assertEquals(4,newDisplay.size)
        assertTrue(newDisplay.all{it.format=="manufacturer_display_pair"})
        assertTrue(rows.filter{it.family=="bulletin:FUSO_4P10_2011_DISPLAY"}.all{it.format=="manufacturer_display_code"})
        FusoEngineReference.entries.forEach{ref->
            val row=rows.single{it.family=="bulletin:"+ref.family.name && it.code==ref.code}
            assertEquals(ref.description,row.description)
            assertEquals(ref.source,row.source)
        }
    }
    @Test fun onlyScopedCanterModelSuggestions(){
        val links=MiniModelWorkshopIndex.modelLinked("Mitsubishi Fuso","Canter")
        assertTrue("bulletin:FUSO_4M50_TWDE0926" in links)
        assertTrue("bulletin:FUSO_4P10_2011_DISPLAY" in links)
        assertTrue(MiniModelWorkshopIndex.modelLinked("Mitsubishi Fuso","FE").none{it.contains("FUSO_")})
        assertTrue(TruckFamilyReferenceCatalog.modelReferences("Mitsubishi Fuso","Canter",TruckSystem.TRANSMISSION).any{it.id=="fuso-canter-m038-duonic"})
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
