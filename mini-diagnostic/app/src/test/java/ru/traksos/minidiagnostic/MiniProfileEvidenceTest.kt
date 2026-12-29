package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniProfileEvidenceTest {
    private val rows=MiniProfileIndex.rows
    @Test fun correlateWithoutPromotingTemplates(){
        assertEquals(135,rows.count{it.state=="key" && MiniProfileEvidence.mid(it)!=null})
        assertEquals(276,rows.count{MiniProfileEvidence.mid(it)!=null})
        assertEquals(234,rows.count{MiniProfileEvidence.request(it)!=null})
        assertTrue(rows.filter{it.excluded}.all{it.reference.isEmpty()})
        assertTrue(rows.filter{it.key.length!=8 || !it.key.startsWith("18DA")}.all{MiniProfileEvidence.request(it)==null})
        assertTrue(MiniProfileIndex.find("Kerax MID 136").any{it.name.contains("ebsbasic_kerax")})
        assertTrue(MiniProfileIndex.find("Volvo MID 150").any{it.name.contains("ecs3")})
        assertTrue(MiniProfileIndex.find("Mercedes 18DA17F1").any{it.key=="18DAF117" && it.opening.isEmpty()})
        assertTrue(rows.filter{it.key=="AB"}.all{MiniProfileEvidence.mid(it)==null})
        assertEquals(46,rows.count{it.opening.isNotEmpty()})
    }
    @Test fun refusalIsNotAWorkingRoute(){
        val secondary=rows.single{MiniProfileEvidence.secondary(it)}
        assertTrue(secondary.reference.contains(CdpBtBenchProfile.SCANIA_S_ENGINE_1C.opening))
        assertTrue(secondary.opening.isEmpty())
        val cable=MiniProfileIndex.find("*66F_80")
        assertEquals(13,cable.size)
        assertTrue(cable.all{it.make=="Volvo" && it.key=="80" && it.reference.contains("Wrong cable") && it.opening.isEmpty()})
    }
}
