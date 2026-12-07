package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesFrameModuleReferenceTest {
    private val ref = MercedesFrameModuleReference
    private val fm = MercedesFrameModuleReference.Module.FM
    private val hm = MercedesFrameModuleReference.Module.HM
    @Test fun positionsAreUniqueAndCompleteWithinScope() {
        assertEquals(202,ref.contacts.size)
        assertEquals(202,ref.contacts.map { it.id }.distinct().size)
        assertEquals(45,ref.contacts.count { it.vacant })
        for (m in listOf(fm,hm)) {
            assertEquals(101,ref.contacts.count { it.module==m })
            for (x in 2..5) assertEquals((1..21).toList(),ref.contacts.filter { it.module==m && it.connector==x }.map { it.pin })
            assertNull(ref.lookup(m,1,1))
            assertNull(ref.lookup(m,7,3))
            assertNotNull(ref.connectorNote(m,1))
        }
    }
    @Test fun moduleAndNetworkScopesAreNotInterchangeable() {
        assertEquals("CAN-H от GM",ref.lookup(fm,2,2)?.function)
        assertEquals("CAN-H от FM",ref.lookup(hm,3,2)?.function)
        assertEquals("CAN-H от HM",ref.lookup(fm,5,2)?.function)
        assertEquals("CAN-H от GM",ref.lookup(hm,5,2)?.function)
        assertEquals("Стоп справа",ref.lookup(hm,4,4)?.function)
        assertEquals("Дальний слева",ref.lookup(fm,4,4)?.function)
        assertEquals("F51",fm.fuse)
        assertEquals("F52",hm.fuse)
        assertEquals(80,fm.historicalFuseA)
        assertEquals(60,hm.historicalFuseA)
    }
    @Test fun symptomCardsResolveOnlyAssignedContacts() {
        assertEquals(34,ref.cards.size)
        for (card in ref.cards) {
            assertEquals(card.refs.size,card.contacts.size)
            assertTrue(card.contacts.all { it.module==card.module && !it.vacant })
        }
        assertEquals(6,ref.materials.size)
    }
}
