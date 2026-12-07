package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesGmElectricalReferenceTest {
    private val ref = MercedesGmElectricalReference
    @Test fun contactKeysAreUniqueAndTrailerComplete() {
        assertEquals(58,ref.contacts.size)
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
}
