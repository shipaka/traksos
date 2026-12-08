package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesGmElectricalReferenceTest {
    private val ref = MercedesGmElectricalReference
    @Test fun contactKeysAreUniqueAndTrailerComplete() {
        assertEquals(336,ref.contacts.size)
        assertEquals(278,ref.additionalGm.size)
        assertEquals(321,ref.contacts.count { it.connector.startsWith("A7 ") })
        assertEquals(ref.contacts.size,ref.contacts.map { it.connector to it.pin }.distinct().size)
        assertEquals((1..15).toList(),ref.trailer.map { it.pin })
        assertNull(ref.lookup("X12.7",6))
        assertNull(ref.lookup("A7 X25",16))
    }
    @Test fun trailerAndGmContactsRemainDistinct() {
        assertEquals("A7 X25/12",ref.lookup("X11.15",7)?.destination)
        assertEquals("X11.15/7",ref.lookup("a7 x25",12)?.destination)
        assertEquals("PSM A22",ref.lookup("X11.15",14)?.destination)
        assertNull(ref.lookup("A7 X25",14)?.destination)
        assertNull(ref.lookup("X11.15",4)?.destination)
        assertEquals("F5 20 A",ref.lookup("X11.15",9)?.fuse)
        assertEquals(10.0,ref.lookup("X11.15",9)!!.historicalLoadA!!,0.0)
    }
    @Test fun diagnosticAndVehicleCanAreNotTrailerCan() {
        assertEquals("Диагностический разъём",ref.lookup("A7 X13",11)?.destination)
        assertEquals("BS",ref.lookup("A7 X11",7)?.destination)
        assertEquals("BS",ref.lookup("A7 X11",9)?.destination)
        assertEquals(10,ref.cards.size)
        assertEquals(4,ref.materials.size)
    }
    @Test fun historicalSocketConflictCannotProduceDirectRoute() {
        for (pin in listOf(1,2,5,6)) {
            val row=ref.lookup("X11.15",pin)!!
            assertNull(row.destination)
            assertNull(row.historicalLoadA)
            assertTrue(row.function.contains("конфликт"))
        }
        for (pin in listOf(1,4,10,13)) assertNull(ref.lookup("A7 X25",pin)?.destination)
        assertTrue(ref.lookup("A7 X20",5)!!.function.contains("Конфликт"))
        assertNull(ref.lookup("A7 X20",5)?.destination)
    }
    @Test fun independentPowerBranchesAndConnectorGroups() {
        assertEquals("F29 (номинал зависит от исполнения)",ref.lookup("A7 X17",7)?.fuse)
        assertEquals("F19 (номинал зависит от исполнения)",ref.lookup("A7 X17",12)?.fuse)
        assertEquals("F11 15 A",ref.lookup("A7 X17",14)?.fuse)
        assertEquals("F21 10 A",ref.lookup("A7 X23",9)?.fuse)
        assertEquals("F7 30 A",ref.lookup("A7 X15",3)?.fuse)
        assertEquals("F26 30 A",ref.lookup("A7 X16",2)?.fuse)
        assertEquals("FM",ref.lookup("A7 X24",2)?.destination)
        assertEquals("HM",ref.lookup("A7 X20",2)?.destination)
        assertEquals(19,ref.allCards.size)
    }
}
