package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniFullRepairCatalogTest {
    @Test fun everyExistingVendorAndBulletinRecordHasOrientation(){
        TruckVendorDtcCatalog.entries.forEach{r->
            val help=MiniFullRepairCatalog.truck(r.family,r.spn,r.fmi,r.sid)
            assertNotNull(r.family.name+" "+r.spn+" "+r.fmi,help)
            assertTrue(help!!.checks.isNotEmpty())
        }
        TruckBulletinCatalog.entries.forEach{r->
            val help=MiniFullRepairCatalog.bulletin(r.family,r.code)
            if(TruckReferenceExport.bulletinFormat(r.family)=="observed_autocom_report_code" || VolvoD16RegionalReference.isObservation(r.family)){
                assertNull(help)
                assertNull(MiniRepairKey.bulletin(r.family,r.code))
                val row=TruckReferenceExportRow("bulletin:"+r.family.name,TruckReferenceExport.bulletinFormat(r.family),r.code,r.description,r.source,r.family.scope)
                assertNull(MiniRepairSnapshotBridge.forRow(row))
            }else assertNotNull(r.family.name+" "+r.code,help)
        }
    }
    @Test fun everyExactLegacyDisplayRowHasOrientation(){
        LegacyTrailerReferenceExport.rows().filter{it.format=="display_reference"}.forEach{r->
            val edition=DisplayReferenceEdition.valueOf(r.family.removePrefix("trailer:"))
            assertNotNull(r.family+" "+r.code,MiniFullRepairCatalog.display(edition,r.code))
        }
    }
    @Test fun gen2HasIndependentVerifiedSensorAndAuxValues(){
        val e=DisplayReferenceEdition.HALDEX_GEN2_INFO1
        val sensor=MiniFullRepairCatalog.display(e,"S2B CONT")!!
        assertTrue(sensor.originalPageReviewed)
        assertTrue(sensor.wiring!!.contains("SEN 2B"))
        assertTrue(sensor.measurements.any{it.contains("2,4")})
        assertTrue(MiniFullRepairCatalog.display(e,"AUX1")!!.measurements.single().contains("Только если"))
        assertTrue(MiniFullRepairCatalog.display(e,"AUX5")!!.measurements.isEmpty())
        assertNull(MiniFullRepairCatalog.display(e,"NOT-A-CODE"))
    }
    @Test fun orientationNeverFabricatesMeasurements(){
        val r=MiniRepairOrientation.reference("test","датчик","обрыв","https://example.com/manual.pdf")
        assertTrue(r.measurements.isEmpty())
        assertNull(r.wiring)
        assertFalse(r.originalPageReviewed)
        assertEquals(1,r.materials.size)
    }
}
