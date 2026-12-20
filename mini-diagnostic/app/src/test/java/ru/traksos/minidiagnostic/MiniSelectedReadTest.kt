package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniSelectedReadTest {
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
        assertTrue(select("Actros MP3",2012,null)!!.addressedProfiles().isEmpty())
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
}
