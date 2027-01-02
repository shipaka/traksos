package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniChassisLinksTest {
    private val catalog = MiniChassisLinks
    private val cd = CdpJ1939Route.CAN_6_14_500
    private val chassis = CdpJ1939Route.CAN_3_11_250
    private fun truck(make:String,model:String,y:Int) = requireNotNull(MiniSelectedRead.truck(
        VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,y,null))

    @Test fun allNewModelYearsResolveThroughActualDriverChoices() {
        val profiles = catalog.profiles
        assertEquals(15,profiles.size)
        assertEquals(13,profiles.map { it.make to it.model }.distinct().size)
        var direct = 0
        var split = 0
        for (p in profiles) {
            val groups = miniDriverIndex.entries.single { it.key.maker == p.make }.value
            val family = groups.single { p.label in it.group.exactModels }
            for (year in p.years) {
                val v = truck(p.make,p.label,year)
                val plan = family.plans[year].orEmpty().single { it.truck == v }
                assertTrue(plan.current())
                assertEquals(p, catalog.find(plan.truck))
                assertEquals(listOf(p.primary),plan.steps(false))
                assertEquals(listOf(p.primary,p.secondary),plan.steps(true))
                assertEquals(!p.round, MiniProtocolSearch.paired(plan))
                assertEquals(chassis,p.secondary.route)
                val events = MiniFieldNetwork.events(plan,p.secondary)
                assertTrue(events.all { it.matches(Regex("[A-Z0-9_]{1,64}")) })
                assertTrue("SELECTED_SAE_LINE_CAN_3_11_250" in events)
                if (p.round) {
                    split++
                    val network = p.primary as MiniDriverStep.Network
                    assertEquals(cd,network.route)
                    assertTrue("CHASSIS_CD_614_500_CONFIRMED" in MiniFieldNetwork.events(plan,network))
                    assertTrue("CHASSIS_FG_311_250_CONFIRMED" in events)
                    assertTrue("F → 3" in p.check && "G → 11" in p.check && "H/J" in p.check)
                } else {
                    direct++
                    assertTrue("CHASSIS_OBD13_311_250_CONFIRMED" in events)
                    val engine = (p.primary as MiniDriverStep.Engine).profile
                    assertTrue(engine.acceptsChannel("29-500"))
                    assertFalse(engine.acceptsChannel("29-250"))
                }
            }
        }
        assertEquals(20,direct)
        assertEquals(16,split)
    }

    @Test fun exactLabelAndStepRequiredBeforeAnyJournalEvent() {
        for (p in catalog.profiles) {
            val v = truck(p.make,p.label,p.years.first)
            val plan = requireNotNull(MiniDriverPlan.forTruck(v))
            for (y in listOf(p.years.first-1,p.years.last+1)) {
                if (y in TruckReadChoice.years) assertNull(MiniDriverPlan.forTruck(truck(p.make,p.label,y)))
            }
            assertNull(catalog.find(truck(p.make,p.model,p.years.first)))
            assertNull(catalog.find(truck("Other",p.label,p.years.first)))
            assertNull(catalog.find(truck(p.make,p.label + " другой жгут",p.years.first)))
            assertNull(MiniDriverPlan.forTruck(v.forSystem(TruckSystem.BRAKES)))
            val wrong = p.secondary.copy(route=CdpJ1939Route.CAN_3_11_500)
            assertFalse(plan.copy(extra=listOf(wrong)).current())
            assertTrue(runCatching { MiniFieldNetwork.events(plan,wrong) }.isFailure)
            assertTrue(runCatching { MiniFieldNetwork.events(plan,p.secondary.copy(scope="OTHER")) }.isFailure)
        }
    }

    @Test fun actualWireSequenceSeparatesBothNetworksAndUsesTheExistingReadSet() {
        for (route in listOf(cd,chassis)) {
            val calls = mutableListOf<String>()
            val dm = "00 00 FF 6E 00 03 02 FF FF"
            val report = CdpJ1939ReferenceSession.run({ frame,_ ->
                val cmd = frame.decodeToString().removeSuffix("\r")
                calls.add(cmd)
                when(cmd) {
                    "*607" -> "1"
                    route.initCommand -> "2"
                    "*608V00_FE_CA","*608V00_FE_CB" -> dm
                    else -> "#"
                }
            },activeDm1Only=true,route=route,includeStored=true,includeParameters=true,extra=ExtraSnapshot.IDENTITY)
            assertTrue(report.closeConfirmed)
            assertNull(report.failure)
            val init = if(route==cd) "*65B_6E_500" else "*65B_3B_250"
            assertEquals(listOf("*607",init,"*608V00_FE_CA","*608V00_FE_CB",
                "*608V00_FD_C5","*608V00_FE_EB","*608V00_FE_DA","*608V00_EE_00","*607"),calls)
            val row=identifiedNetworkRows(route,report,true,true).single()
            assertTrue(row.listRead)
            assertTrue(row.originAt(0)!!.method.contains("DM1"))
            assertTrue(row.originAt(1)!!.method.contains("DM2"))
            assertTrue(row.originAt(0)!!.channel.contains(route.label))
        }
    }

    // Exercise the same metadata, framing, scan and outcome path as a driver step.
    private fun directScan(route:CdpJ1939Route=cd, dm1:String?="#", init:String="2",
                           close:String="1", firmware:String="3201"):CdpJ1939ScanReport {
        var time=0L
        val port=object:AutocomMetadataPort {
            private var pending=byteArrayOf()
            private var reset=false
            override fun connected()=true
            override fun available()=pending.size
            override fun receive(maxBytes:Int)=pending.also {
                check(it.size<=maxBytes)
                pending=byteArrayOf()
            }
            override fun send(bytes:ByteArray){
                check(pending.isEmpty())
                val reply=when(val cmd=bytes.decodeToString().removeSuffix("\r")){
                    "*20A" -> "CDP+"
                    "*201" -> firmware
                    "*607" -> if(reset)close else "1".also{reset=true}
                    route.initCommand -> init
                    "*608V00_FE_CA" -> dm1
                    "*608V00_FE_CB" -> dm1
                    "*608V00_FD_C5","*608V00_FE_EB","*608V00_FE_DA" -> "#"
                    "*608V00_EE_00" -> "0 145 162 96 36 17 0 0 16"
                    else -> error(cmd)
                }
                if(reply!=null)pending=("*"+reply+"\r").toByteArray()
            }
        }
        return CdpJ1939AutoScan.adaptive(setOf(route),{true}){ line ->
            CdpJ1939BenchDriver.run(port,{time},{time+=it},{true},activeDm1Only=true,
                route=line,includeStored=true,includeParameters=true,extra=ExtraSnapshot.IDENTITY)
        }
    }

    @Test fun missingDm1DoesNotInventDm2OrIdentification() {
        val scan=directScan()
        val report=requireNotNull(scan.entries.single().report.reference)
        assertEquals(listOf("*607","*65B_6E_500","*608V00_FE_CA","*607"),report.steps.map { it.command })
        assertTrue(report.closeConfirmed)
        val rows=identifiedNetworkRows(cd,report,true,true)
        assertTrue(rows.isEmpty())
        val silent=MiniBenchResult(scan.outcome(CdpJ1939Connection.DIRECT,setOf(cd),rows),"")
        assertEquals(MiniBenchOutcome.SPP_NO_ECU_DATA,silent.outcome)
        assertTrue(MiniDriverPlan.canContinue(silent))
        assertFalse(MiniDriverPlan.canContinue(silent.transportFinalized(false)))
        assertFalse(MiniDriverPlan.canContinue(silent.copy(journalIssue=true)))
        assertFalse(MiniDriverPlan.canContinue(silent.copy(outcome=MiniBenchOutcome.CANCELLED)))
        val next=directScan(chassis,dm1="00 00 FF 6E 00 03 02 FF FF")
        val answers=identifiedNetworkRows(chassis,next.entries.single().report.reference,true,true)
        assertTrue(answers.single().listRead)
        assertTrue("NAME" in answers.single().ecuIdentity.orEmpty())
        assertFalse("91 A2 60 24" in next.toString())
        assertEquals(MiniBenchOutcome.SPP_CONNECTED,next.outcome(CdpJ1939Connection.DIRECT,setOf(chassis),answers))
    }

    @Test fun onlyExactClosedNoDataOnOneApprovedDirectRouteCanContinue() {
        val method=CdpJ1939Connection.DIRECT
        val scan=directScan()
        val failed=MiniBenchOutcome.FAILED
        for(bad in listOf(directScan(init="!"),directScan(dm1="!"),directScan(dm1="# "),
            directScan(dm1="00 00 FF"),directScan(dm1=null),directScan(close="!"),
            directScan(firmware="3000"),scan.copy(complete=false),scan.copy(skipped=listOf(chassis)),
            scan.copy(entries=scan.entries+scan.entries))) {
            assertEquals(failed,bad.outcome(method,setOf(cd),emptyList()))
        }
        assertEquals(failed,scan.outcome(method,setOf(chassis),emptyList()))
        assertEquals(failed,scan.outcome(method,setOf(cd,chassis),emptyList()))
        assertEquals(failed,scan.outcome(method,setOf(cd),listOf(MiniScanBlock("x","x",emptyList(),false))))
        val primary=CdpJ1939Route.CAN_6_14_250
        val direct=directScan(primary)
        for(other in listOf(CdpJ1939Connection.AUTO,CdpJ1939Connection.EOBD))
            assertEquals(failed,direct.outcome(other,setOf(primary),emptyList()))
    }

    @Test fun directModeRetainsIsoEvidenceAndRequiresAValidClose() {
        val engine = catalog.profiles.first { it.model=="TerraPro" }.engine!!
        fun read(close:String) = MiniObdCan.read(engine,{ cmd,_ ->
            when(cmd) {
                "*650" -> "*1"
                "*607" -> close
                "*203" -> "*0 2447"
                "*652_9_8" -> "*ISO 15765-4 (CAN 29-500)"
                "*608 02 01 00" -> "*01 41 00 D8 3A 00 11"
                "*608 01 03" -> "*01 43 01 06 50"
                "*608 01 07" -> "*01 47 01 06 50"
                else -> error(cmd)
            }
        })
        val result = read("*1")
        assertTrue(MiniDriverPlan.canContinue(result))
        assertTrue(result.blocks.single().originAt(0)!!.method.contains("ISO 15765-4"))
        assertFalse(MiniDriverPlan.canContinue(read("*!")))
    }

    @Test fun sameSourceSeenOnBothBusesIsNotOneResponse() {
        val p = catalog.profiles.single { it.family==MiniChassisLinks.Family.MD21 && it.model=="MD6" }
        val dm = CdpJ1939Envelope.parseLogical("0B 00 FF 6E 00 03 02")
        val first = miniScanRows(cd,dm,null,false,true)
        val second = miniScanRows(chassis,dm,dm,true,true)
        val codes = MiniProtocolSearch.merge(first,second)
        assertEquals(2,codes.size)
        val details = catalog.observed(p,codes)
        assertEquals(2,details.size)
        assertTrue("C/D" in details[0] && "ABS" !in details[0])
        assertTrue("F/G" in details[1] && "ABS" in details[1])
        val row = second.single()
        assertTrue(catalog.observed(p,listOf(row.copy(refused=true),row.copy(responded=false),
            row.copy(id="CAN_3_11_500/11"),row.copy(id="CAN_3_11_250/0B"))).isEmpty())
        assertTrue(catalog.observed(p,listOf(row.copy(linkOnly=true))).single().contains("только идентификация"))
    }

    @Test fun dl1TableChecksBothPgnAndSourceAndPreservesPriority() {
        val hd = catalog.profiles.single { it.model=="LR" }
        assertTrue("правый" in catalog.addresses(hd).getValue(6))
        assertTrue(catalog.profiles.filter { it.model!="LR" }.none { 6 in catalog.addresses(it) })
        assertEquals(38,catalog.addresses(hd).keys.sumOf { catalog.messages(hd,it).size })
        assertEquals(catalog.source(hd,0x0CF00400L),catalog.source(hd,0x18F00400L))
        assertNotNull(catalog.source(hd,0x18FECA00L))
        assertNotNull(catalog.source(hd,0x18F0010BL))
        assertNull(catalog.source(hd,0x18FECA0BL))
        assertNull(catalog.source(hd,0x19FECA00L))
        assertNull(catalog.source(hd,0x38FECA00L))
        assertNull(catalog.source(hd,0x0CF0000FL))
        assertNotNull(catalog.source(hd,0x0CF00000L))
        val cab = requireNotNull(catalog.source(hd,0x18E03D17L))
        assertTrue("PGN 57344" in cab && "DA 0x3D" in cab && "SA 0x17" in cab)
        assertNull(catalog.source(hd,0x19E03D17L))
        assertNull(catalog.source(hd,0x18E0173DL))
        val vn = catalog.profiles.first { it.family == MiniChassisLinks.Family.VOLVO_VN }
        val md = catalog.profiles.first { it.family == MiniChassisLinks.Family.MD21 }
        assertNull(catalog.source(vn,0x18FEF011L))
        assertNotNull(catalog.source(hd,0x18FEF011L))
        assertNull(catalog.source(md,0x18FDC40BL))
        assertNotNull(catalog.source(vn,0x18FDC40BL))
        assertEquals(37,catalog.addresses(vn).keys.sumOf { catalog.messages(vn,it).size })
        assertEquals(35,catalog.addresses(md).keys.sumOf { catalog.messages(md,it).size })
        for (p in catalog.profiles) {
            if (p.round) assertNull(catalog.source(p,0x18FECA00L))
            for (sa in catalog.addresses(p).keys) for (pgn in catalog.messages(p,sa))
                assertNotNull(catalog.source(p,(pgn.toLong() shl 8) or sa.toLong()))
        }
    }
}
