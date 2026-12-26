package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ScopedOemFactsR8Test {
    @Test fun exactScopeAndContextRemainSeparate(){
        val rows=ScopedOemFactsR8.entries
        assertEquals(46,rows.size)
        assertEquals(46,rows.map{Triple(it.family,it.code,it.source)}.distinct().size)
        assertTrue(rows.all{TruckBulletinCatalog.lookup(it.family,it.code)==it && it.source.startsWith("https://") && MiniModelWorkshopIndex.systemFor(it.family.name)!=null})
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.HINO_J08_TURBO_TT15026,"P141F"))
        assertTrue(TruckBulletinCatalog.lookup(BulletinFamily.HINO_J05_2018_19_SCR_SB18004,"P24FE")!!.description.contains("ложная"))
        assertTrue(BulletinFamily.HINO_J08_SCR_SB14028.scope.contains("MY2015"))
        val f=BulletinFamily.FUSO_FE_FG_EEC_C1006210
        assertNotNull(TruckBulletinCatalog.lookup(f,"SPN 520558 FMI 31"))
        assertNull(TruckBulletinCatalog.lookup(f,"SPN 520558 FMI 18"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.FUSO_FE_FG_DUONIC_C1005630,"SPN 520558 FMI 31"))
        assertNull(TruckStandardReference.spn(520558))
        assertFalse(MiniModelWorkshopIndex.modelLinked("Isuzu","NQR").contains("bulletin:ISUZU_N_4HK1_FUEL_SB21J001"))
        assertEquals(46,TruckReferenceExport.rows().count{it.family.removePrefix("bulletin:") in rows.map{r->r.family.name}.toSet()})
    }
    @Test fun exactTrailerScreenReferencesDoNotTransfer(){
        val h=DisplayReferenceEdition.HALDEX_ITCM_9A_US_2020
        val w=DisplayReferenceEdition.WABCO_IABS_4005004300_TABS0047
        assertTrue(DisplayReferenceLookup.find(h,"9A")!!.condition!!.contains("8 В"))
        assertNull(DisplayReferenceLookup.find(h,"SPN 64 FMI 5"))
        assertNull(DisplayReferenceLookup.find(w,"64/5"))
        assertTrue(DisplayReferenceLookup.find(w,"SPN 64 FMI 5")!!.component!!.contains("d"))
        assertEquals(2,LegacyTrailerReferenceExport.rows().count{it.family in setOf("trailer:"+h.name,"trailer:"+w.name)})
    }
    @Test fun corroboratedGenericLabelsAndExplicitHolds(){
        assertEquals(810,(1..524286).count{TruckStandardReference.spn(it)!=null})
        assertNull(TruckStandardReference.spn(3217))
        assertNull(TruckStandardReference.spn(3673))
        assertTrue(TruckStandardReference.spn(1049)!!.contains("оси 1"))
        assertTrue(TruckStandardReference.spn(1052)!!.contains("оси 2"))
        assertTrue(TruckStandardReference.spn(1351)!!.contains("пневмосистем"))
        assertTrue(TruckOemSpnReference.entries.none{it.spn in setOf(802,924,1043,3217,3673,5025,5027)})
        val generic=MiniFaultPresentation.j1939(1052,17)
        assertTrue(generic.title.contains("название из OEM-источника"))
        assertTrue(generic.plain.contains("не доказывает неисправность"))
        assertTrue(generic.source!!.contains("Не переносить фирменные сочетания SPN/FMI"))
    }
}
