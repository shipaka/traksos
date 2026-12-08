package ru.traksos.minidiagnostic

import org.junit.Test
import org.junit.Assert.*

class MercedesFrTrainingReferenceTest {
    private val ref=MercedesFrTrainingReference
    @Test fun exactPositionsAndVariantGate(){
        val pins=ref.select("ATEGO_GLOBAL_TRAINING_FR",listOf(18,18,15,18))
        assertEquals(69,pins.size)
        assertEquals(69,pins.map{it.socket to it.pin}.distinct().size)
        for((socket,count) in listOf("X1.18" to 18,"X2.18" to 18,"X3.15" to 15,"X4.18" to 18))
            assertEquals((1..count).toList(),pins.filter{it.socket==socket}.map{it.pin})
        assertEquals(10,pins.count{it.disputed})
        assertTrue(ref.select(null,listOf(18,18,15,18)).isEmpty())
        assertTrue(ref.select("ACTROS",listOf(18,18,15,18)).isEmpty())
        assertTrue(ref.select("ATEGO_GLOBAL_TRAINING_FR",listOf(18,18,21,18)).isEmpty())
        assertEquals("Диагностическая K-line",pins.single{it.socket=="X2.18"&&it.pin==5}.purpose)
        assertTrue(pins.single{it.socket=="X4.18"&&it.pin==3}.disputed)
    }
    @Test fun actualFrPedalAndNetworkCards(){
        val pedal=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_FR,"4440")!!
        assertTrue(pedal.checks.any{it.contains("X1.18/3")})
        assertTrue(pedal.measurements.any{it.contains("24 В номинально")})
        assertTrue(pedal.measurements.any{it.contains("падает")})
        assertTrue(pedal.measurements.any{it.contains("растёт")})
        val can=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_FR,"0202")!!
        assertTrue(can.checks.any{it.contains("X2.18/16")&&it.contains("X4.18/1")})
        assertTrue(can.checks.any{it.contains("21-pin")})
        assertFalse(can.originalPageReviewed)
    }
    @Test fun conflictingSupplyAndDistinctSubsystems(){
        val coolant=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_FR,"3130")!!
        assertTrue(coolant.checks.any{it.contains("X3.15/13")&&it.contains("общее питание")})
        assertTrue(coolant.measurements.any{it.contains("5 В номинально")})
        val charge=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_FR,"1125")!!
        assertTrue(charge.measurements.any{it.contains("300 Ом")})
        val clutch=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_FR,"1223")!!
        assertTrue(clutch.checks.any{it.contains("X1.18/1,2")})
        val mr=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_MR,"0308")!!
        assertFalse(mr.materials.any{it.url.contains("manual-kaufmann")})
        assertEquals(7,ref.signals.size)
    }
}
