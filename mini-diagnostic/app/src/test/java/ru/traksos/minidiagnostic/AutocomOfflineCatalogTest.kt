package ru.traksos.minidiagnostic

import java.io.ByteArrayInputStream
import org.junit.Assert.*
import org.junit.Test

class AutocomOfflineCatalogTest {
    private val header="source_record_id;brand_code;system_id_text;sim_index;protocol_name;init_pattern_observed;evidence_status;live_use"
    private val first="1234567;010;000A;1;sample_indigo;A_00;source_catalog_only;not_verified"
    private val alternate="1234568;010;000A;1;sample_violet;A_00;source_catalog_only;not_verified"
    private val crossSection="1234569;011;000A;1;sample_indigo;A_00;source_catalog_only;not_verified"
    private val otherWidth="1234570;010;0A;1;sample_indigo;A_00;source_catalog_only;not_verified"
    private val scope=AutocomExactScope(
        AutocomVehicleScope("synthetic-make","synthetic-model","g2",2013,"cab-a","module-power","hw-2","sw-7"),
        AutocomRecordedAdapterScope("synthetic-adapter","fw-2",AutocomOfflineTransport.USB_EXPORT,"observed-route-1"),
        AutocomEvidenceProtocol.KWP_LIKE
    )

    private fun bytes(vararg rows:String) =
        (listOf(header)+rows.toList()).joinToString("\r\n",postfix="\r\n").toByteArray()
    private fun source(data:ByteArray,revision:String="test-v1") =
        AutocomCatalogSource("synthetic-catalog",revision,catalogDigest(data))
    private fun read(vararg rows:String):AutocomOfflineCatalog {
        val data=bytes(*rows)
        return AutocomOfflineCatalog.read(ByteArrayInputStream(data),source(data))
    }
    private fun binding(c:AutocomOfflineCatalog,
                        row:AutocomCatalogRow=c.record("1234567")!!,
                        chosen:AutocomExactScope=scope) =
        AutocomReviewedOfflineBinding(chosen,c.source,row.sourceRecordId,row.rowDigest,"test-pcap-pair-a")

    @Test fun exactInputPreservesWidthAndCollisionsButNotRawTemplate(){
        val data=byteArrayOf(0xEF.toByte(),0xBB.toByte(),0xBF.toByte())+bytes(first,alternate,crossSection,otherWidth)
        val c=AutocomOfflineCatalog.read(ByteArrayInputStream(data),source(data))
        assertEquals(4,c.rows.size)
        assertEquals(3,c.candidates("000A").size)
        assertEquals(2,c.candidates("000A","010").size)
        assertEquals(listOf("1234570"),c.candidates("0A","010").map{it.sourceRecordId})
        assertEquals(c.rows[0].templateDigest,c.rows[2].templateDigest)
        assertTrue(CATALOG_DIGEST.matches(c.rows[0].rowDigest))
        assertFalse(c.rows[0].toString().contains("A_00"))
    }

    @Test fun uniqueCatalogueRowAndCrossSectionReuseNeverSelfPromote(){
        val c=read(first,alternate,crossSection,otherWidth)
        val selector=AutocomOfflineProfileSelector(c)
        assertEquals(AutocomSelectionReason.SCOPE_REQUIRED,selector.select(AutocomCatalogQuery("000A")).reason)
        assertEquals(AutocomSelectionReason.NO_REVIEWED_BINDING,
            selector.select(AutocomCatalogQuery("0A","010",scope)).reason)
        assertEquals(AutocomSelectionStatus.NOT_SUPPORTED,
            selector.select(AutocomCatalogQuery("FF","010",scope)).status)
        assertEquals(3,selector.select(AutocomCatalogQuery("000A",scope=scope)).candidateCount)
    }

    @Test fun reviewedExactScopeDisambiguatesButNoFallbackOnVariantTransportOrVersion(){
        val c=read(first,alternate,crossSection)
        val selector=AutocomOfflineProfileSelector(c,listOf(binding(c)))
        val exact=selector.select(AutocomCatalogQuery("000A","010",scope))
        assertEquals(AutocomSelectionStatus.REVIEWED_OFFLINE,exact.status)
        assertEquals("1234567",exact.recordId)
        assertEquals("test-pcap-pair-a",exact.reviewedEvidenceRef)
        assertEquals(2,exact.candidateCount)
        for(other in listOf(
            scope.copy(vehicle=scope.vehicle.copy(make="different-make")),
            scope.copy(vehicle=scope.vehicle.copy(model="different-model")),
            scope.copy(vehicle=scope.vehicle.copy(year=2014)),
            scope.copy(vehicle=scope.vehicle.copy(generation="g3")),
            scope.copy(vehicle=scope.vehicle.copy(variant="cab-b")),
            scope.copy(vehicle=scope.vehicle.copy(ecuFamily="module-brake")),
            scope.copy(vehicle=scope.vehicle.copy(ecuHardware="hw-1")),
            scope.copy(vehicle=scope.vehicle.copy(ecuSoftware="sw-8")),
            scope.copy(adapter=scope.adapter.copy(adapterModel="different-adapter")),
            scope.copy(adapter=scope.adapter.copy(adapterFirmware="fw-3")),
            scope.copy(adapter=scope.adapter.copy(transport=AutocomOfflineTransport.BLUETOOTH_EXPORT)),
            scope.copy(adapter=scope.adapter.copy(observedLogicalRoute="observed-route-2")),
            scope.copy(protocol=AutocomEvidenceProtocol.J1939)
        )){
            assertEquals(AutocomSelectionReason.NO_REVIEWED_BINDING,
                selector.select(AutocomCatalogQuery("000A","010",other)).reason)
        }
        assertEquals(AutocomSelectionReason.STALE_OR_MISMATCHED_EVIDENCE,
            selector.select(AutocomCatalogQuery("000A","011",scope)).reason)
        assertEquals(AutocomSelectionReason.SCOPE_REQUIRED,
            selector.select(AutocomCatalogQuery("000A",scope=scope)).reason)
    }

    @Test fun duplicateScopeAndDuplicateSignatureRefuseEvenIdenticalSources(){
        val c=read(first,alternate,crossSection)
        val same=binding(c)
        val q=AutocomCatalogQuery("000A","010",scope)
        for(second in listOf(same,binding(c,c.record("1234568")!!))){
            val selector=AutocomOfflineProfileSelector(c,listOf(same,second))
            assertEquals(AutocomSelectionReason.REVIEWED_SCOPE_CONFLICT,selector.select(q).reason)
            assertNull(selector.select(q).recordId)
        }
        val duplicate=read(first,first.replace("1234567","7654321"))
        assertEquals(AutocomSelectionReason.DUPLICATE_LOGICAL_ROW,
            AutocomOfflineProfileSelector(duplicate,listOf(binding(duplicate))).select(q).reason)
    }

    @Test fun noSelectorPromotionWhenRecordOrBindingRevisionChanged(){
        val c=read(first,alternate)
        val original=binding(c)
        val q=AutocomCatalogQuery("000A","010",scope)
        val changed=read(first.replace("A_00","A_01"),alternate)
        for(b in listOf(original.copy(rowDigest="0".repeat(64)),
            original.copy(recordId="9999999"),
            original.copy(source=original.source.copy(revision="test-v2")))){
            assertEquals(AutocomSelectionReason.STALE_OR_MISMATCHED_EVIDENCE,
                AutocomOfflineProfileSelector(c,listOf(b)).select(q).reason)
        }
        assertEquals(AutocomSelectionReason.STALE_OR_MISMATCHED_EVIDENCE,
            AutocomOfflineProfileSelector(changed,listOf(original)).select(q).reason)
    }

    @Test fun malformedDuplicatedAndSelfPromotedRowsAreRejected(){
        for(rows in listOf(
            arrayOf(first,first),
            arrayOf(first.replace("source_catalog_only","reviewed_offline")),
            arrayOf(first.replace("not_verified","live_verified")),
            arrayOf(first.replace(";010;",";10;")),
            arrayOf(first.replace(";000A;",";000a;")),
            arrayOf(first.replace("A_00","A_00;unexpected")),
            arrayOf(first.replace("sample_indigo","sample indigo")),
            arrayOf(first+";"),
            arrayOf(first,"")
        )){
            val d=bytes(*rows)
            assertThrows(IllegalArgumentException::class.java){
                AutocomOfflineCatalog.read(ByteArrayInputStream(d),source(d))
            }
        }
        val d=bytes(first)
        assertThrows(IllegalArgumentException::class.java){
            AutocomOfflineCatalog.read(ByteArrayInputStream(bytes(alternate)),source(d))
        }
        assertThrows(IllegalArgumentException::class.java){
            AutocomOfflineCatalog.read(ByteArrayInputStream(d+byteArrayOf(0)),source(d+byteArrayOf(0)))
        }
    }

    @Test fun userImportedBytesCannotPromoteEvenWithExactAppBindingShape(){
        val d=bytes(first)
        val unpinned=AutocomOfflineCatalog.inspectUnpinned(ByteArrayInputStream(d))
        assertFalse(unpinned.hasIndependentSourcePin)
        val selector=AutocomOfflineProfileSelector(unpinned,listOf(binding(unpinned)))
        val result=selector.select(AutocomCatalogQuery("000A","010",scope))
        assertEquals(AutocomSelectionReason.UNPINNED_SOURCE,result.reason)
        assertNull(result.recordId)
        assertNull(result.reviewedEvidenceRef)
    }

    @Test fun enforcesBoundedReadBeforeInterpretingData(){
        val oversized=ByteArray(AutocomOfflineCatalog.MAX_BYTES+1)
        val failure=assertThrows(IllegalArgumentException::class.java){
            AutocomOfflineCatalog.read(ByteArrayInputStream(oversized),source(oversized))
        }
        assertEquals("CATALOG_SIZE_LIMIT",failure.message)
    }
}
