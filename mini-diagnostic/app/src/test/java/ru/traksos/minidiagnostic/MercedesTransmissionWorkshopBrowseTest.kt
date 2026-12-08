package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesTransmissionWorkshopBrowseTest{
    private val r=MercedesTransmissionWorkshopBrowse
    private val gs=MercedesTransmissionWorkshopBrowse.Selection(MercedesTransmissionWorkshopBrowse.Edition.GSII,932,"715.523",setOf("GE2"),confirmed=true)
    private val ags=MercedesTransmissionWorkshopBrowse.Selection(MercedesTransmissionWorkshopBrowse.Edition.AGS,options=setOf("GE1"),confirmed=true)
    @Test fun exactScopeAndManualConfirmation(){
        assertTrue(r.cards(gs.copy(confirmed=false)).isEmpty())
        assertTrue(r.cards(gs.copy(gearbox="715.352")).isEmpty())
        assertTrue(r.cards(gs.copy(series=963)).isEmpty())
        assertTrue(r.cards(gs.copy(options=setOf("GE1","GE2"))).isEmpty())
        assertTrue(r.cards(ags.copy(options=setOf("GE1","GE7"))).isEmpty())
        assertFalse(r.available("MAN",TruckSystem.TRANSMISSION))
    }
    @Test fun gsCodesAndDasParametersRemainSeparate(){
        val rows=r.cards(gs)
        assertEquals(154,rows.size)
        assertEquals(122,rows.count{it.group.startsWith("DTC")})
        assertEquals(207,r.cards(gs.copy(model="932.314",das2009=true)).size)
        assertEquals(154,r.cards(gs.copy(model="932.315",das2009=true)).size)
        assertEquals(154,r.cards(gs.copy(series=930,model="932.314",das2009=true)).size)
    }
    @Test fun agsCodeAndLearningSeparation(){
        val rows=r.cards(ags)
        assertEquals(132,rows.size)
        assertEquals(101,rows.count{it.group.startsWith("DTC")})
        assertEquals(2,rows.count{it.group.startsWith("Сообщения")})
        val a=rows.single{it.aliases=="8095"}
        val b=r.cards(gs).single{it.aliases=="8095"}
        assertNotEquals(a.title,b.title)
        assertTrue(rows.any{it.aliases=="cutIn"&&it.details.any{s->s.contains("60 бар")}})
    }
    @Test fun powershiftVariantsAndSymptomOnly(){
        val p=gs.copy(edition=MercedesTransmissionWorkshopBrowse.Edition.POWERSHIFT,gearbox="715.352",options=setOf("GE7"))
        val rows=r.cards(p)
        assertTrue(rows.isNotEmpty())
        assertTrue(rows.all{it.group.startsWith("Симптомы")})
        assertTrue(rows.any{it.aliases=="B3_GE7"})
        assertFalse(r.cards(p.copy(options=setOf("GE3"))).any{it.aliases=="B3_GE7"})
        assertTrue(r.cards(p.copy(gearbox="715.523")).isEmpty())
        assertTrue(r.cards(p.copy(options=setOf("GE7","GE8"))).isEmpty())
    }
}
