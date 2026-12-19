package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniExactFaultScopeTest {
    private val q=MiniDtcQuery(bySpn=false,value="0001AF",filterVehicle=true,kind="truck",
        make="Example",model="T1",year="2013",generation="G1",variant="V1")
    private val scope=MiniExactFaultScope(q,"UDS","MR")
    private val link=MiniDtcLink("example-mr","r1","Example MR")
    private val exact=MiniDtcCandidate("UDS","EXAMPLE","MR","0001AF","Exact",listOf(link))
    private fun results(vararg rows:MiniDtcCandidate)=MiniDtcResults(rows.toList(),false,rows.size)

    @Test fun oneExactRecordAndMaterialOnly(){
        val wrongEcu=exact.copy(ecu="BS")
        val wrongCode=exact.copy(code="01AF")
        val wrongProtocol=exact.copy(protocol="OEM")
        assertEquals(link,scope.select(results(wrongEcu,wrongCode,wrongProtocol,exact)))
        assertNull(scope.select(results(wrongEcu,wrongCode,wrongProtocol)))
        assertNull(scope.select(results(exact,exact.copy(make="OTHER"))))
        assertNull(scope.select(results(exact.copy(links=emptyList()))))
        assertNull(scope.select(results(exact.copy(links=listOf(link,link.copy(id="other"))))))
        assertNull(scope.select(results(exact).copy(hasMore=true)))
        assertNull(scope.select(results(exact).copy(total=2)))
    }

    @Test fun sendsExactVehicleAndPreservesWireCode(){
        assertEquals(mapOf("code" to "0001AF","kind" to "truck","make" to "Example","model" to "T1",
            "year" to "2013","generation" to "G1","variant" to "V1"),q.fields())
        assertFalse(scope.copy(vehicle=q.copy(year="")).valid())
        assertFalse(scope.copy(vehicle=q.copy(filterVehicle=false)).valid())
        assertFalse(scope.copy(ecu=" ").valid())
        assertFalse(scope.copy(ecu="MR ").valid())
        assertFalse(scope.copy(protocol="OEM").valid())
    }

    @Test fun cacheIdentitySeparatesVehicleEcuAccountServerAndExpiry(){
        val origin="https://example.invalid"
        val key=scope.cacheKey(origin,"account-a",100L)
        assertTrue(key.matches(Regex("[0-9a-f]{64}")))
        assertNotEquals(key,scope.cacheKey(origin,"account-b",100L))
        assertNotEquals(key,scope.cacheKey("https://other.invalid","account-a",100L))
        assertNotEquals(key,scope.cacheKey(origin,"account-a",101L))
        assertNotEquals(key,scope.copy(ecu="BS").cacheKey(origin,"account-a",100L))
        assertNotEquals(key,scope.copy(vehicle=q.copy(variant="V2")).cacheKey(origin,"account-a",100L))
        assertNotEquals(key,scope.copy(vehicle=q.copy(year="2014")).cacheKey(origin,"account-a",100L))
        assertNotEquals(key,scope.copy(vehicle=q.copy(model="T2")).cacheKey(origin,"account-a",100L))
    }

    @Test fun derivesOnlyTypedImportedCodes(){
        assertEquals(MiniImportedFaultCode("UDS","0001AF"),
            MiniImportedFaultCode.fromDisplay(TruckOfflineProtocol.UDS,"0001AF"))
        assertNull(MiniImportedFaultCode.fromDisplay(TruckOfflineProtocol.UDS,"01AF"))
        assertEquals(MiniImportedFaultCode("J1939","84:2"),
            MiniImportedFaultCode.fromDisplay(TruckOfflineProtocol.DM2,"SPN 84 / FMI 2"))
        assertNull(MiniImportedFaultCode.fromDisplay(TruckOfflineProtocol.DM1,"SPN 84 / FMI 32"))
        assertNull(MiniImportedFaultCode.fromDisplay(null,"0001AF"))
    }
}
