package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import java.nio.file.Files
import java.nio.file.Paths
import java.nio.file.StandardOpenOption

/** Opt-in test-only readout of the actual compiled catalog. No product changes,
 * no database writes, and no export unless a local destination is supplied. */
class SpnSourceAuditExportTest {
    @Test fun guardedDpfOutletTemperatureStaysTemperatureAndNeverPressure(){
        val row=TruckSpnExtension.find(3246)!!
        assertEquals("Температура на выходе DPF",row.label)
        assertEquals(TruckSystem.AFTERTREATMENT,row.system)
        assertNull(row.unit) // do not fabricate an engineering scaling/unit
        assertFalse(TruckCanboatSpnReference.entries.any{it.spn==3246})
        assertEquals(1,TruckSpnExtension.entries.count{it.spn==3246})
        assertEquals(row.label,TruckStandardReference.spn(3246))
        val dm=TruckOfflineReview.decode(TruckOfflineProtocol.DM1,"00 FF AE 0C 03 01 FF FF","3")
        assertEquals(TruckReviewOutcome.RECORDS,dm.outcome)
        assertTrue(dm.details.any{it.contains("Температура на выходе DPF")})
        assertTrue(dm.details.none{it.contains("Давление на выходе DPF")})
        assertEquals(1,dm.unknownCount) // still not a confirmed OEM diagnosis
    }
    @Test fun exactCompiledCatalogExportIsOptionalAndComplete(){
        val references=(1..516095).mapNotNull{spn->
            TruckStandardReference.spn(spn)?.let{ label->
                val extension=TruckSpnExtension.find(spn)
                // Independent direct OEM corroboration, audit metadata only.
                val source=if(spn==3242) "https://www.volvotrucks.us/media/vtna/files/shared/body-builder/manuals/volvo-bb-section-3-vecu4.pdf#page=41" else if(spn==3246) "https://www.volvotrucks.us/media/vtna/files/shared/body-builder/manuals/volvo-bb-section-3-vecu4.pdf#page=40;https://static.nhtsa.gov/odi/tsbs/2014/MC-10141907-9999.pdf#page=2" else extension?.source.orEmpty()
                val scope=if(spn==3242) "Volvo VECU4 PGN64948 DPF inlet temperature; no scaling inference" else if(spn==3246) "Volvo VECU4 PGN64947 and Detroit EPA07 DPF outlet temperature; no scaling inference" else extension?.scope.orEmpty()
                listOf(spn.toString(),label,extension?.unit.orEmpty(),if(spn==3246||spn==3242)"temperature" else "",source,scope)
            }
        }
        assertEquals(810,references.size)
        assertTrue(references.all{it.none{v->'\t' in v||'\n' in v||'\r' in v}})
        val output=System.getenv("TRAKSOS_SPN_AUDIT_OUTPUT")?.takeIf{it.isNotBlank()}?:return
        val path=Paths.get(output)
        val content=(listOf(listOf("spn","label","unit","dimension","source","scope"))+references).joinToString("\n"){it.joinToString("\t")}+"\n"
        Files.write(path,content.toByteArray(Charsets.UTF_8),StandardOpenOption.CREATE_NEW,StandardOpenOption.WRITE)
    }
    @Test fun reviewedThirdBatchKeepsCorrectedNamesAndHoldsUnresolvedCodes(){
        assertEquals(322,TruckOemSpnReference.entries.size)
        assertTrue(TruckStandardReference.spn(160)!!.contains("промежуточного вала"))
        assertTrue(TruckStandardReference.spn(796)!!.contains("ось 1 справа"))
        assertTrue(TruckStandardReference.spn(934)!!.contains("ось 2 слева"))
        assertTrue(TruckStandardReference.spn(943)!!.contains("ось 3 справа"))
        assertTrue(TruckStandardReference.spn(807)!!.contains("Клапан ASR 2"))
        assertFalse(TruckStandardReference.spn(807)!!.contains("управляемой оси"))
        assertEquals("Температура газов на входе DPF",TruckStandardReference.spn(3242))
        assertFalse(TruckCanboatSpnReference.entries.any{it.spn in setOf(3242,3246)})
        for(n in listOf(11756,10294,15202,1069,2983,815,5052,609,2000,3673)) {
            assertFalse(TruckOemSpnReference.has(n))
        }
        val raw=MiniFaultPresentation.j1939(160,5)
        assertTrue(raw.title.contains("название из OEM-источника"))
        assertTrue(raw.source!!.contains("применимость и точная причина не подтверждены"))
    }
    @Test fun licensedExternalTractorCaptureKeepsOemCodeDistinctFromExplicitZero(){
        // MIT © 2018 Tractor Hacking / CAN-data, pinned commit
        // db5c894d8810835403a7204238fe7d0498783173. External observations,
        // not Dmitry's field data and not proof of Mini's adapter operation.
        // sept2018-march2019/logs/noStartInGear1.csv, row 257 (t=727.0).
        val packet=byteArrayOf(1,255.toByte(),244.toByte(),254.toByte(),255.toByte(),0,255.toByte(),255.toByte())
        val dm=TruckJ1939.decode(65226,3,packet)!!
        assertFalse(dm.explicitNoCodes)
        val code=dm.codes.single()
        assertEquals(524020,code.spn);assertEquals(31,code.fmi);assertEquals(0,code.occurrence)
        val help=MiniFaultPresentation.j1939(code.spn,code.fmi)
        assertTrue(help.title.startsWith("Фирменный SPN"));assertNull(help.source)
        // Another source has an explicit zero; it cannot clear SA3 memory.
        val zero=TruckJ1939.decode(65226,6,byteArrayOf(0,255.toByte(),0,0,0,0,255.toByte(),255.toByte()))!!
        assertTrue(zero.explicitNoCodes);assertTrue(zero.codes.isEmpty())
        // sept2017-march2018/parsed/LeftSensorUnplugged-CheckEngine-1of3.txt,
        // CAN ID 0x1CFECA00, one complete record. Filename not a cause diagnosis.
        val sample=TruckJ1939.decode(65226,0,byteArrayOf(4,255.toByte(),100,0,4,0))!!.codes.single()
        assertEquals(100,sample.spn);assertEquals(4,sample.fmi)
        assertTrue(MiniFaultPresentation.j1939(sample.spn,sample.fmi).title.contains("масла"))
    }
}
