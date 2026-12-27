package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniSelectedReadTest {
    @Test fun mp3SystemChoiceMatchesResultAndJournalAcrossRecordedYears() {
        val routes=listOf(CdpJ1939Route.CAN_6_14_250)
        val truck=TruckCandidate("Mercedes-Benz",listOf("Actros MP3"))
        for(year in 2009..2013) for((system,expected) in listOf(
            TruckSystem.VEHICLE_CONTROL to AddressedFaultProfile.FR,
            TruckSystem.BODY to AddressedFaultProfile.GM
        )){
            val selected=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,truck,"Actros MP3",year,system))
            val choice=selected.blockChoices().single()
            assertEquals(expected,choice.exactFor(selected))
            assertEquals(system.title,MiniScanBlock(expected.name,expected.label,emptyList(),true).readGroup())
            assertEquals(MiniAutoRead.Direct(listOf(expected)),MiniAutoRead.resolve(selected,expected,routes))
            val events=selected.journalEvents(expected)
            assertTrue("SEL_SYSTEM_"+system.name in events)
            assertTrue("SEL_ECU_"+expected.name in events)
            assertTrue("SEL_YEAR_"+year in events)
            val other=if(expected==AddressedFaultProfile.FR)AddressedFaultProfile.GM else AddressedFaultProfile.FR
            assertTrue(MiniAutoRead.resolve(selected,other,routes) is MiniAutoRead.Blocked)
            assertTrue(MiniAutoRead.resolve(selected,null,routes) is MiniAutoRead.Blocked)
            assertTrue(runCatching{selected.journalEvents(other)}.isFailure)
        }
    }

    @Test fun everyTruckFamilyAndSystemCanCarryNetworkSelectionWithoutInventingAddress() {
        var count=0
        for(truck in TruckCatalog.candidates) for(model in truck.families) for(system in TruckSystem.entries){
            val selection=MiniSelectedRead.truck(VehicleKind.TRUCK,truck,model,2020,system)
            assertNotNull(selection)
            assertEquals(model,selection!!.model)
            assertEquals(system,selection.system)
            assertTrue(selection.addressedProfiles().isEmpty())
            count++
        }
        assertTrue(count>1000)
    }

    @Test fun exactAddressProfilesOnlyAndNoTrailerFallback() {
        val truck=TruckCandidate("Mercedes-Benz",listOf("Actros MP3","Actros 3"))
        fun select(model:String,year:Int,system:TruckSystem?,kind:VehicleKind=VehicleKind.TRUCK)=
            MiniSelectedRead.truck(kind,truck,model,year,system)
        assertEquals(listOf(AddressedFaultProfile.MR),select("Actros MP3",2013,TruckSystem.ENGINE)!!.addressedProfiles())
        assertEquals(listOf(AddressedFaultProfile.BS),select("Actros MP3",2013,TruckSystem.BRAKES)!!.addressedProfiles())
        assertEquals(9,select("Actros MP3",2013,null)!!.addressedProfiles().size)
        assertTrue(select("Actros 3",2013,null)!!.addressedProfiles().isEmpty())
        assertEquals(9,select("Actros MP3",2012,null)!!.addressedProfiles().size)
        assertTrue(select("Actros MP3",2014,null)!!.addressedProfiles().isEmpty())
        assertNull(select("Actros MP3",2013,null,VehicleKind.TRAILER))
        assertNull(select("Actros MP3",1989,null))
        assertNull(select("Actros MP4",2013,null))
    }

    @Test fun reversibleMetadataFitsExistingJournalAndDistinguishesFailedAttempt() {
        val make="КамАЗ"
        val model="Семейство тягачей — испытание длинного названия"
        val row=MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,2026,TruckSystem.BRAKES)!!
        val events=row.journalEvents()
        assertTrue(events.all{it.matches(Regex("[A-Z0-9_]{1,64}"))})
        fun decode(key:String):String=events.filter{it.startsWith("SEL_${key}_")}.sorted()
            .joinToString(""){it.substringAfterLast('_')}.chunked(2).map{it.toInt(16).toByte()}.toByteArray().toString(Charsets.UTF_8)
        assertEquals(make,decode("MAKE"));assertEquals(model,decode("MODEL"))
        assertTrue("SEL_MODE_J1939_NETWORK" in events)
        assertTrue("SEL_SYSTEM_BRAKES" in events)
        assertEquals("SELECTED_READ_COMPLETE",events.last())
        val lines=listOf("START UTC_EPOCH_MS=123 MODE=j1939pilot")+
            events.mapIndexed{i,event->"$i EVENT $event"}+
            "${events.size} END FAILED"
        val parsed=AutocomJournalStats.parse(lines.asSequence())
        assertNotNull(parsed)
        assertEquals("FAILED",parsed!!.outcome)
        assertNull(parsed.openedMs)
        val mp=MiniSelectedRead.exact(AddressedVehicle.ACTROS_MP3_2013)
        assertTrue("SEL_ECU_MR" in mp.journalEvents(AddressedFaultProfile.MR))
        assertTrue("SEL_MODE_ADDRESSED_LINK" in mp.journalEvents(AddressedFaultProfile.MR,true))
    }

    @Test fun scaniaOperatorContextIsDistinctFromNetworkAndOtherFamilies() {
        val candidate=TruckCandidate("Scania",listOf("G","G440"))
        val row=MiniSelectedRead.truck(VehicleKind.TRUCK,candidate,"G",2011,null)!!
        val all=row.scaniaJournalEvents(null)
        assertTrue("SEL_MODE_SCANIA_OEM" in all)
        assertFalse(all.any{it.startsWith("SEL_ECU_")})
        assertEquals(listOf("SELECTED_READ_COMPLETE","SCANIA_2011_CAN250","SCANIA_ROUTES_27"),all.takeLast(3))
        assertTrue("SEL_MODE_J1939_NETWORK" in row.journalEvents())
        assertFalse("SEL_MODE_SCANIA_OEM" in row.journalEvents())
        for(address in ScaniaS6.addresses()) {
            val one=row.scaniaJournalEvents(address)
            assertTrue("SEL_ECU_S6_$address" in one)
            assertEquals("SCANIA_ROUTES_1",one.last())
            assertTrue(one.all{it.matches(Regex("[A-Z0-9_]{1,64}"))})
        }
        assertThrows(IllegalArgumentException::class.java){row.scaniaJournalEvents("FF")}
        val early=MiniSelectedRead.truck(VehicleKind.TRUCK,candidate,"G440",2011,null)!!
        assertThrows(IllegalArgumentException::class.java){early.scaniaJournalEvents(null)}
        val other=MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate("MAN",listOf("TGX")),"TGX",2011,null)!!
        assertThrows(IllegalArgumentException::class.java){other.scaniaJournalEvents(null)}
        val newer=MiniSelectedRead.truck(VehicleKind.TRUCK,candidate,"G",2018,null)!!
        assertThrows(IllegalArgumentException::class.java){newer.scaniaJournalEvents(null)}
    }

    @Test fun blockReaderRemainsAvailableOnErrorsAndParametersOnly() {
        for(feature in MiniDiagnosticFunction.entries) {
            assertTrue(selectedTruckPanel(MiniMobileStep.FUNCTIONS,feature))
            assertEquals(feature==MiniDiagnosticFunction.ERRORS || feature==MiniDiagnosticFunction.PARAMETERS,
                selectedTruckPanel(MiniMobileStep.DETAIL,feature))
            assertFalse(selectedTruckPanel(MiniMobileStep.VEHICLE,feature))
        }
    }

    @Test fun networkRetainsBlockContextWithoutClaimingItsAddress() {
        for(make in listOf("Scania","MAN","Volvo")) {
            val truck=TruckCatalog.candidates.first{it.maker.equals(make,true)}
            val model=truck.families.first()
            val block=MiniSelectedRead.truck(VehicleKind.TRUCK,truck,model,2020,TruckSystem.ENGINE)!!
            val events=block.journalEvents()
            assertTrue("SEL_MODE_J1939_NETWORK" in events)
            assertTrue("SEL_SYSTEM_ENGINE" in events)
            assertFalse(events.any{it.startsWith("SEL_ECU_")})
            assertTrue(runCatching{block.journalEvents(AddressedFaultProfile.MR)}.exceptionOrNull() is IllegalArgumentException)
            val vehicle=MiniSelectedRead.truck(VehicleKind.TRUCK,truck,model,2020,null)!!
            assertEquals("NETWORK",vehicle.journalSystem)
            assertTrue("SEL_SYSTEM_NETWORK" in vehicle.journalEvents())
        }
    }

    @Test fun exactBlockAndNetworkAreDistinctAndLinkOnlyCannotClaimAList() {
        val truck=TruckCandidate("Mercedes-Benz",listOf("Actros MP3"))
        fun select(system:TruckSystem)=MiniSelectedRead.truck(VehicleKind.TRUCK,truck,"Actros MP3",2013,system)!!
        val engine=select(TruckSystem.ENGINE)
        val addressed=engine.journalEvents(AddressedFaultProfile.MR)
        assertTrue("SEL_MODE_ADDRESSED_LIST" in addressed && "SEL_ECU_MR" in addressed)
        assertTrue("SEL_MODE_J1939_NETWORK" in engine.journalEvents())
        assertTrue(runCatching{engine.journalEvents(AddressedFaultProfile.BS)}.exceptionOrNull() is IllegalArgumentException)
        val suspension=select(TruckSystem.SUSPENSION)
        val profile=suspension.addressedProfiles().single()
        assertTrue("SEL_MODE_ADDRESSED_LINK" in suspension.journalEvents(profile,true))
        assertTrue(runCatching{suspension.journalEvents(profile)}.exceptionOrNull() is IllegalArgumentException)
    }
}
