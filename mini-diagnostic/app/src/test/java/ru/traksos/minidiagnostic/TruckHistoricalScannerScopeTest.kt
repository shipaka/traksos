package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TruckHistoricalScannerScopeTest {
    @Test fun explicitMidIsScopedAndDisplayedInBothBases() {
        val v=TruckHistoricalScannerScope.find("Volvo","FH",2009,TruckSystem.ENGINE).single()
        val r=TruckHistoricalScannerScope.find("Renault Trucks","Premium",2009,TruckSystem.ENGINE).single()
        assertEquals(128,v.mid)
        assertEquals(v.mid,r.mid)
        assertTrue(v.displayLabel().endsWith("MID 128 (0x80)"))
        assertTrue(r.displayLabel().endsWith("MID 128 (0x80)"))
        assertNotEquals(v.connector,r.connector)
        assertTrue(v.sourceUrl().endsWith("#page=432"))
        assertTrue(r.sourceUrl().endsWith("#page=272"))
    }

    @Test fun brakesDoNotBecomeEngineOrA4() {
        val v=TruckHistoricalScannerScope.find("Volvo","FH",2009,TruckSystem.BRAKES).single()
        val r=TruckHistoricalScannerScope.find("Renault Trucks","Premium",2009,TruckSystem.BRAKES).single()
        assertEquals(136,v.mid)
        assertEquals(136,r.mid)
        assertTrue(v.displayLabel().endsWith("MID 136 (0x88)"))
        val mb=TruckHistoricalScannerScope.find("Mercedes-Benz","Actros 3",2009,TruckSystem.BRAKES).single()
        assertEquals("BS",mb.designation)
        assertNull(mb.mid)
    }

    @Test fun noCrossYearGenerationOrManufacturerInheritance() {
        for(year in listOf(null,2008,2013,2020)){
            assertTrue(TruckHistoricalScannerScope.find("Mercedes-Benz","Actros 3",year,TruckSystem.ENGINE).isEmpty())
        }
        assertTrue(TruckHistoricalScannerScope.find("Mercedes-Benz","Actros",2009,TruckSystem.ENGINE).isEmpty())
        assertTrue(TruckHistoricalScannerScope.find("Volvo","FH13",2009,TruckSystem.ENGINE).isEmpty())
        assertTrue(TruckHistoricalScannerScope.find("MAN","TGX",2009,TruckSystem.UNKNOWN).isEmpty())
        assertTrue(TruckHistoricalScannerScope.find("MAN","FH",2009,TruckSystem.ENGINE).isEmpty())
        assertTrue(TruckHistoricalScannerScope.find("Scania","P",2009,TruckSystem.ENGINE).isEmpty())
    }

    @Test fun historicalCoverageDoesNotFillAnActualEcuProfile() {
        assertTrue(TruckHistoricalScannerScope.find("Scania","R",2009,TruckSystem.VEHICLE_CONTROL).isNotEmpty())
        val key=TruckEcuProfileKey(TruckConfiguration("Scania","R",2009,"TEST",TruckSystem.VEHICLE_CONTROL),
            "PART","HW","SW","VCI","FW","CABLE",TruckProtocolFamily.KWP)
        assertEquals(TruckProfileStatus.NO_EXACT_EVIDENCE,TruckEcuProfiles().status(key))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
