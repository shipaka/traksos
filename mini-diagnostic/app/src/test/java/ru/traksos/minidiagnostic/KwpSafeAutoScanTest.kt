package ru.traksos.minidiagnostic

import org.junit.Test

class KwpSafeAutoScanTest {
    private val key=KwpConnectionKey("CDP+","3201","synthetic-board","synthetic-cable",24)
    private fun target(id:String,ecu:Int=1,pin:Int=7)=KwpApprovedTarget(id,
        KwpApprovedRoute("route-$pin",key,pin,pin,"synthetic-only"),
        KwpReadProfile(0xF1,ecu,KwpInitMode.FAST,listOf(0x18,0,0xFF,0),0xEF to 0x8F),
        "synthetic-binding")
    private fun proof(t:KwpApprovedTarget)=t.route.let{
        KwpVehicleLineEvidence(it.connection,it.id,it.vehiclePin,it.cdpPin,it.evidenceId)
    }
    private fun run(k:KwpConnectionKey,targets:List<KwpApprovedTarget>,
        active:()->Boolean,open:(KwpApprovedTarget)->KwpReadPort?):KwpScanResult =
        KwpSafeAutoScan.run(k,targets,targets.map(::proof).toSet(),active,open)
    private class Port(val profile:KwpReadProfile,val closeOk:Boolean=true,val initOk:Boolean=true,
        val response:List<Int>?=listOf(0x58,0)):KwpReadPort {
        var sent=0
        var closed=0
        override fun initialize(profile:KwpReadProfile):KwpInitEvidence? = if(initOk)
            KwpInitEvidence.Fast(KwpPhysicalFrame.encode(profile.ecu,profile.tester,listOf(0x81)),
                KwpPhysicalFrame.encode(profile.tester,profile.ecu,listOf(0xC1,0xEF,0x8F))) else null
        override fun exchange(frame:ByteArray,timeoutMs:Long):ByteArray? {
            sent++
            return response?.let { KwpPhysicalFrame.encode(profile.tester,profile.ecu,it) }
        }
        override fun close():Boolean { closed++;return closeOk }
    }
    @Test fun matchingCableAloneCannotAuthorizeAnyElectricalRoute() {
        val a=target("a")
        val b=target("b",2,13)
        for(lines in listOf(emptySet(),setOf(proof(a)),setOf(proof(a),proof(b).copy(vehiclePin=14)),
            setOf(proof(a),proof(b).copy(evidenceId="unverified")))) {
            val r=KwpSafeAutoScan.run(key,listOf(a,b),lines,{true}){error("must not open")}
            check(r.stop==KwpScanStop.NO_VERIFIED_VEHICLE_LINE && r.entries.isEmpty())
        }
    }
    @Test fun explicitPartialModeReadsOnlyConfirmedTargetsAndDefersOthers(){
        val a=target("a")
        val b=target("b",2,13)
        val c=target("c",3,7)
        val opened=mutableListOf<String>()
        val r=KwpSafeAutoScan.runConfirmedSubset(key,listOf(a,b,c),setOf(proof(a)),{true}){
            opened.add(it.id);Port(it.profile)
        }
        check(r.scan.stop==KwpScanStop.COMPLETED)
        check(opened==listOf("a","c") && r.deferred==listOf("b"))
    }
    @Test fun partialModeCannotAuthorizeAnyTargetWithoutMatchingProof(){
        val a=target("a")
        val r=KwpSafeAutoScan.runConfirmedSubset(key,listOf(a),
            setOf(proof(a).copy(evidenceId="other")),{true}){error("must not open")}
        check(r.scan.stop==KwpScanStop.NO_VERIFIED_VEHICLE_LINE && r.deferred==listOf("a"))
    }
    @Test fun partialModeNeverHidesGlobalCatalogConflict(){
        val a=target("a")
        val conflicting=target("b",2).copy(route=a.route.copy(vehiclePin=6))
        val r=KwpSafeAutoScan.runConfirmedSubset(key,listOf(a,conflicting),setOf(proof(a)),{true}){
            error("must not open")
        }
        check(r.scan.stop==KwpScanStop.INVALID_CATALOG && r.scan.entries.isEmpty())
    }
    @Test fun partialModeStopsOnUncertaintyAndDoesNotTryDeferredRoute(){
        val a=target("a")
        val b=target("b",2,13)
        val c=target("c",3)
        val opened=mutableListOf<String>()
        val r=KwpSafeAutoScan.runConfirmedSubset(key,listOf(a,b,c),setOf(proof(a)),{true}){
            opened.add(it.id);Port(it.profile,closeOk=false)
        }
        check(r.scan.stop==KwpScanStop.SESSION_UNCERTAIN)
        check(opened==listOf("a") && r.deferred==listOf("b"))
    }
    @Test fun partialModeWithEmptyCompiledProfileListStillDoesNotTransmit(){
        val r=KwpSafeAutoScan.runConfirmedSubset(key,CdpApprovedKwpProfiles.entries,emptySet(),{true}){
            error("must not open")
        }
        check(r.scan.stop==KwpScanStop.NO_VERIFIED_PROFILE && r.deferred.isEmpty())
    }
    @Test fun noProductionProfilesMeansNoPortOrTransmission() {
        val r=run(key,CdpApprovedKwpProfiles.entries,{true}){error("must not open")}
        check(r.stop==KwpScanStop.NO_VERIFIED_PROFILE && r.entries.isEmpty())
    }
    @Test fun wrongCableFirmwareBoardOrVoltageCannotOpenPort() {
        for(k in listOf(key.copy(cableId="other"),key.copy(firmware="1622"),key.copy(boardRevision="other"),key.copy(nominalVoltage=12))) {
            val r=run(k,listOf(target("a")),{true}){error("must not open")}
            check(r.stop==KwpScanStop.NO_VERIFIED_PROFILE)
        }
    }
    @Test fun rejectGroundPowerDuplicatesAndAmbiguousRouteBeforeOpening() {
        val t=target("a")
        for(catalog in listOf(listOf(target("bad",pin=4)),listOf(target("bad",pin=16)),
            listOf(t,t.copy(id="other")),listOf(t,target("b",2).copy(route=t.route.copy(vehiclePin=2))),
            List(9){target("t$it",it+1)})) {
            check(run(key,catalog,{true}){error("must not open")}.stop==KwpScanStop.INVALID_CATALOG)
        }
    }
    @Test fun readsOnlyApprovedTargetsInOrderAndClosesEach() {
        val ports=mutableListOf<Port>()
        val r=run(key,listOf(target("a"),target("b",2)),{true}){
            check(ports.all{it.closed==1})
            Port(it.profile).also{p->ports.add(p)}
        }
        check(r.stop==KwpScanStop.COMPLETED && r.hasMatchedReadReply)
        check(r.entries.map{it.id}==listOf("a","b") && ports.all{it.sent==1 && it.closed==1})
    }
    @Test fun uncertainInitializationOrReadOrCloseStopsBeforeNextTarget() {
        val t=target("a")
        for(p in listOf(Port(t.profile,initOk=false),Port(t.profile,closeOk=false),
            Port(t.profile,response=null),Port(t.profile,response=listOf(0x7F,0x18,0x78)))) {
            var opens=0
            val r=run(key,listOf(t,target("b",2)),{true}){opens++;p}
            check(r.stop==KwpScanStop.SESSION_UNCERTAIN && opens==1 && p.closed==1)
        }
    }
    @Test fun explicitEcuNegativeIsNotSuccessfulRead() {
        val r=run(key,listOf(target("a"),target("b",2)),{true}){
            Port(it.profile,response=listOf(0x7F,0x18,0x11))
        }
        check(r.stop==KwpScanStop.COMPLETED && !r.hasMatchedReadReply && r.entries.size==2)
    }
    @Test fun cancellationAfterOpeningStillClosesPort() {
        var active=true
        val t=target("a")
        val p=Port(t.profile)
        val r=run(key,listOf(t),{active}){active=false;p}
        check(r.stop==KwpScanStop.CANCELLED && p.sent==0 && p.closed==1)
    }
    @Test fun cancellationAndPortFailureAreNotSuccess() {
        check(run(key,listOf(target("a")),{false}){error("must not open")}.stop==KwpScanStop.CANCELLED)
        check(run(key,listOf(target("a")),{true}){null}.stop==KwpScanStop.PORT_UNAVAILABLE)
    }
}
