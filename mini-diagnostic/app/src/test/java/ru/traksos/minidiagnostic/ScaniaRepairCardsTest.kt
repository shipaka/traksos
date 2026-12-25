package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ScaniaRepairCardsTest {
    @Test fun allScaniaRowsRetainExactSourceAndChecks(){
        val rows=TruckBulletinCatalog.entries.filter{it.family.name.startsWith("SCANIA_")}
        assertEquals(801,rows.size)
        // Three field-observed codes have new explicitly scoped source rows.
        listOf(
            Triple(BulletinFamily.SCANIA_VIS_CUV_R13,"VIS/CUV 101","https://acu.su/code/scania/43.html"),
            Triple(BulletinFamily.SCANIA_VIS_CUV_R13,"VIS/CUV 122","https://acu.su/code/scania/43.html"),
            Triple(BulletinFamily.SCANIA_SMS_6_REF,"SMS 306","https://acu.su/code/scania/52.html")
        ).forEach{(family,code,source)->
            val row=rows.single{it.family==family && it.code==code}
            assertEquals(source,row.source)
        }
        assertEquals(205,ScaniaRepairCards.structuredCount())
        assertTrue(ScaniaRepairCards.structuredKeys().all{(family,code)->TruckBulletinCatalog.lookup(family,code)!=null})
        rows.forEach{row->
            val card=MiniFullRepairCatalog.bulletin(row.family,row.code)!!
            assertTrue(card.checks.contains(row.description))
            assertTrue(card.materials.any{it.url==row.source})
            assertFalse(card.originalPageReviewed)
        }
    }
    @Test fun bodyAndLightingThresholdsStayScoped(){
        val b=BulletinFamily.SCANIA_BWS_R13
        val v=BulletinFamily.SCANIA_VIS_CUV_R13
        assertTrue(MiniFullRepairCatalog.bulletin(b,"BWS 1")!!.measurements.isEmpty())
        assertTrue(MiniFullRepairCatalog.bulletin(b,"BWS 2")!!.measurements.any{it.contains("0,25 В")})
        assertTrue(MiniFullRepairCatalog.bulletin(v,"VIS/CUV 3")!!.measurements.any{it.contains("7,5 А")&&it.contains("1482564")})
        assertTrue(MiniFullRepairCatalog.bulletin(v,"VIS/CUV 20")!!.measurements.any{it.contains("7 А")})
        assertNull(MiniFullRepairCatalog.bulletin(v,"BWS 2"))
    }
    @Test fun heaterMeasurementsRemainScoped(){
        val a=BulletinFamily.SCANIA_AHS_ATA_R12
        val glow=MiniFullRepairCatalog.bulletin(a,"AHS/ATA 120")!!
        assertTrue(glow.measurements.any{it.contains("2 ± 0,2 Ом")})
        assertTrue(glow.measurements.any{it.contains("24 В запрещено")})
        assertTrue(glow.wiring!!.contains("Разъём B"))
        val pump=MiniFullRepairCatalog.bulletin(a,"AHS/ATA 147")!!
        assertTrue(pump.measurements.any{it.contains("36 ± 1,8 Ом")})
        assertTrue(pump.wiring!!.contains("V41"))
        assertNull(MiniFullRepairCatalog.bulletin(BulletinFamily.SCANIA_AHS_CTS_R11,"AHS/ATA 120"))
    }
    @Test fun climateMeasurementScope(){
        val a=BulletinFamily.SCANIA_CCS_ACC_R11
        assertTrue(MiniFullRepairCatalog.bulletin(a,"CCS/ACC 19")!!.measurements.any{it.contains("4,52–5,5 В")})
        assertTrue(MiniFullRepairCatalog.bulletin(a,"CCS/ACC 10")!!.measurements.none{it.contains("0,1 В")})
        assertNull(MiniFullRepairCatalog.bulletin(BulletinFamily.SCANIA_AHS_CTS_R11,"CCS/ACC 19"))
    }
    @Test fun bmsMeasurementsExcludeContradictoryValue(){
        val b=BulletinFamily.SCANIA_BMS_2065508
        assertTrue(MiniFullRepairCatalog.bulletin(b,"BMS 17")!!.measurements.any{it.contains("0,7 мм")})
        assertTrue(MiniFullRepairCatalog.bulletin(b,"BMS 20")!!.measurements.any{it.contains("200 кОм")})
        assertTrue(MiniFullRepairCatalog.bulletin(b,"BMS 21")!!.measurements.any{it.contains("1,2 кОм")})
        assertTrue(MiniFullRepairCatalog.bulletin(b,"BMS 44")!!.measurements.isEmpty())
        assertNull(MiniFullRepairCatalog.bulletin(b,"BMS 44")!!.wiring)
    }
    @Test fun identicalCodesDoNotTransferValuesOrPins(){
        val optic=MiniFullRepairCatalog.bulletin(BulletinFamily.SCANIA_OPTICRUISE_1995,"E004")!!
        val ems=MiniFullRepairCatalog.bulletin(BulletinFamily.SCANIA_EMS_S6,"E004")!!
        assertTrue(optic.measurements.any{it.contains("+24 В")})
        assertTrue(optic.wiring!!.contains("36"))
        assertTrue(ems.measurements.isEmpty())
        assertNull(ems.wiring)
        val rail=MiniFullRepairCatalog.bulletin(BulletinFamily.SCANIA_EMS_RAIL_REF,"EMS 135")!!
        val supply=MiniFullRepairCatalog.bulletin(BulletinFamily.SCANIA_EMS_SUPPLY_REF,"EMS 135")!!
        assertTrue(rail.measurements.isEmpty())
        assertTrue(supply.measurements.any{it.contains("7 с")})
        assertNull(MiniFullRepairCatalog.bulletin(BulletinFamily.SCANIA_EMS_RAIL_REF,"135"))
    }
    @Test fun exactMeasurementsAndFormatReachSnapshotBridge(){
        val row=TruckReferenceExport.rows().single{it.family=="bulletin:SCANIA_EBS2_BLINK"&&it.code=="3/2"}
        val card=MiniRepairSnapshotBridge.forRow(row)!!
        assertTrue(card.measurements.any{it.contains("4,55–5,45 В")})
        assertTrue(card.wiring!!.contains("B-2/B-3"))
        assertNull(MiniRepairSnapshotBridge.forRow(row.copy(format="spn_fmi")))
        val wheel=MiniFullRepairCatalog.bulletin(BulletinFamily.SCANIA_EBS2_BLINK,"7/1")!!
        assertTrue(wheel.measurements.any{it.contains("950–1930 Ом")})
        assertNull(wheel.wiring)
        val sensor=MiniFullRepairCatalog.bulletin(BulletinFamily.SCANIA_SMS_6_REF,"SMS 261")!!
        assertTrue(sensor.measurements.any{it.contains("не нормой")||it.contains("не норм")})
        val pde=MiniFullRepairCatalog.bulletin(BulletinFamily.SCANIA_EMS_PDE_R6,"EMS 50178")!!
        assertTrue(pde.measurements.any{it.contains("0,4–0,6 Ом")})
    }
}
