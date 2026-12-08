package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesLegacyBrakeCoolingWorkshopTest {
    private val ref=MercedesLegacyBrakeCoolingWorkshop
    private fun v(series:Int,engine:String,vararg options:String,end:Int?=null)=
        MercedesLegacyBrakeCoolingWorkshop.Vehicle(series,engine,options.toSet(),end)

    @Test fun fanAndPumpVariantsAreSeparated() {
        val mz5=v(934,"541.974","MZ5")
        val mz3=v(934,"541.974","MZ3")
        val mz2=v(934,"541.974","MZ2")
        assertEquals(7,ref.characteristics(mz5).count { it.id.startsWith("F") })
        assertEquals("выше 96 °C",ref.characteristics(mz5).single { it.id=="F03" }.value)
        assertFalse(ref.characteristics(mz3).any { it.id.startsWith("F") })
        assertEquals(2,ref.characteristics(mz2).count { it.id.startsWith("P") })
        assertFalse(ref.characteristics(v(934,"542.962","MZ2")).any { it.id.startsWith("P") })
        assertFalse(ref.characteristics(v(934,"541.974","MZ3","MZ5")).any { it.id.startsWith("F") })
        assertFalse(ref.cards(v(933,"542.962","MZ3")).any { it.id=="C11" })
    }
    @Test fun turboBrakeAndWastegateRequireSourceScope() {
        assertTrue(ref.characteristics(v(940,"457.948","MZ4")).any { it.id=="T01" })
        assertFalse(ref.characteristics(v(940,"457.948")).any { it.id=="T01" })
        assertFalse(ref.characteristics(v(942,"457.948","MZ4")).any { it.id=="T01" })
        assertTrue(ref.cards(v(942,"457.948","MZ4")).any { it.id=="C07" })
        assertTrue(ref.characteristics(v(934,"542.968")).any { it.id=="W01" })
        assertFalse(ref.characteristics(v(934,"542.969")).any { it.id=="W01" })
        assertTrue(ref.observations(v(934,"541.974")).all { it.text.contains("знак сравнения") })
    }
    @Test fun rearCoolingSerialAndEquipmentDoNotMix() {
        assertTrue(ref.cards(v(934,"542.962","G02","MP1",end=233213)).any { it.id=="C21" })
        assertTrue(ref.cards(v(934,"542.962","G02","MP1",end=233214)).any { it.id=="C22" })
        assertFalse(ref.cards(v(934,"542.962","G02","MP1")).any { it.id in setOf("C21","C22","C23") })
        assertTrue(ref.cards(v(934,"542.962","GK8","MP1")).any { it.id=="C23" })
        assertFalse(ref.cards(v(934,"542.962","GK8","G02","MP1",end=233214)).any { it.id in setOf("C21","C22","C23") })
    }
    @Test fun inventoryAndSourceLinksAreConsistent() {
        assertEquals(22,ref.characteristics.size)
        assertEquals(22,ref.characteristics.map { it.id }.distinct().size)
        assertEquals(24,ref.cards.size)
        assertEquals(24,ref.cards.map { it.id }.distinct().size)
        assertEquals(3,ref.observations.size)
        val urls=ref.documents.map { it.url }.toSet()
        assertTrue(ref.cards.all { c->c.docs.all { ref.source(it).url in urls } })
        assertEquals(10,ref.characteristics(v(934,"541.974")).count { it.id.startsWith("B") })
    }
}
