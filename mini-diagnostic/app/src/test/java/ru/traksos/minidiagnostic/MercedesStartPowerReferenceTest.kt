package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesStartPowerReferenceTest {
    private val ref=MercedesStartPowerReference
    @Test fun positionsAndUnknownsStayScoped() {
        assertEquals(49,ref.contacts.size)
        assertEquals(49,ref.contacts.map { it.connector to it.pin }.distinct().size)
        assertEquals(2,ref.contacts.count { it.status==MercedesStartPowerReference.Status.NOT_LISTED })
        assertEquals(2,ref.contacts.count { it.status==MercedesStartPowerReference.Status.CONFLICT })
        assertEquals(MercedesStartPowerReference.Status.NOT_LISTED,ref.lookup("K2 X1",5)?.status)
        assertEquals(MercedesStartPowerReference.Status.CONFLICT,ref.lookup("S109",3)?.status)
        assertEquals(MercedesStartPowerReference.Status.CONFLICT,ref.lookup("X5.2",3)?.status)
        assertNull(ref.lookup("K2 X1",22))
        assertNull(ref.lookup("X5",3))
    }
    @Test fun sheetIndexIsScopedAndDoesNotInventPins() {
        assertEquals(46,ref.elements.size)
        assertEquals(46,ref.elements.map { it.id }.distinct().size)
        assertTrue(ref.elements.all { it.sheets.isNotEmpty() && it.sheets.all { n->n in 1..13 } })
        assertEquals(listOf(5,13),ref.element("X2.2.18")?.sheets)
        assertNull(ref.element("X5.2"))
        assertTrue(ref.element("F73")!!.note!!.contains("не подтверждены"))
    }
    @Test fun symptomCardsResolveLegendReferences() {
        assertEquals(16,ref.cards.size)
        assertTrue(ref.cards.all { card->card.refs.all { ref.element(it)!=null } })
        assertEquals(5,ref.materials.size)
    }
}
