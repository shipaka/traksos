package ru.traksos.minidiagnostic
import org.junit.Test
import org.junit.Assert.assertEquals

class Mp3ParameterEvidenceTest {
    @Test fun coverage() {
        val rows=Mp3ParameterEvidence.blocks
        assertEquals(9,rows.size)
        assertEquals(30,rows.sumOf { it.groups })
        assertEquals(450,rows.sumOf { it.samples })
    }
    @Test fun localSearch(){
        assertEquals(9,Mp3ParameterEvidence.search("").size)
        assertEquals(1,Mp3ParameterEvidence.search("bs колёс").size)
        assertEquals(0,Mp3ParameterEvidence.search("Scania").size)
    }

    @Test fun archives() {
        val groups = Mp3ParameterEvidence.catalog
        assertEquals(75, groups.sumOf { it.first })
        assertEquals(375, groups.sumOf { it.second })
        assertEquals(127, groups.filter { it.reference }.sumOf { it.first + it.second })
        assertEquals(30, groups.distinctBy { Triple(it.ecu, it.service, it.identifier) }.size)
        assertEquals(3, Mp3ParameterEvidence.search("1d01").size)
        assertEquals(1, Mp3ParameterEvidence.search("Actros BS 1D04").size)
        assertEquals(0, Mp3ParameterEvidence.search("BS 1D01").size)
    }

    @Test fun sameIdentifierDifferentLayout() {
        val request = byteArrayOf(0x22, 0x1d, 1)
        val short = byteArrayOf(0x62, 0x1d, 1, 0, 0, 0, 0)
        val long = short + byteArrayOf(0, 0)
        assertEquals(4, Mp3ParameterEvidence.match("A8", request, short)?.bytes)
        assertEquals(6, Mp3ParameterEvidence.match("91", request, long)?.bytes)
        assertEquals(null, Mp3ParameterEvidence.match("91", request, short))
        assertEquals(null, Mp3ParameterEvidence.match("A4", request, short))
        assertEquals(null, Mp3ParameterEvidence.match("A8", request, short.copyOf().apply { this[2] = 2 }))
        assertEquals(null, Mp3ParameterEvidence.match("A8", request, short.copyOf().apply { this[0] = 0x7f }))
    }

    @Test fun seriesCoverage() {
        val rows = Mp3ParameterEvidence.series
        assertEquals(24, rows.size)
        assertEquals(323, rows.sumOf { it.count })
        assertEquals(46, rows.filter { it.allFF }.sumOf { it.count })
        for (group in Mp3ParameterEvidence.catalog.filterNot { it.reference }) {
            val key = "${group.ecu} ${group.service.toString(16)} ${group.identifier}"
            val matches = rows.filter { it.key == key }
            assertEquals(group.first, matches.filter { it.vehicle == 1 }.sumOf { it.count })
            assertEquals(group.second, matches.filter { it.vehicle == 2 }.sumOf { it.count })
        }
    }

    @Test fun distinguishWithinAndAcrossVehicles() {
        val archive = Mp3ParameterEvidence
        assertEquals(20, archive.details("").size)
        assertEquals(3, archive.details("1D01").size)
        assertEquals(1, archive.details("91 изменение").size)
        assertEquals(0, archive.details("BS изменение").size)
        assertEquals(2, archive.details("BS различие").size)
        assertEquals(3, archive.details("только FF").size)
        assertEquals(1, archive.details("MR 501").size)
        assertEquals(0, archive.details("F186").size)
        assertEquals(0, archive.details("Scania").size)
    }
}
