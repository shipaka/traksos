package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class TruckJ1939InventoryTest {
    private val claim="0 18EEFF03 01 00 60 24 11 05 08 91"
    private val dm="2 18FECA03 00 FF 9D 00 03 01 FF FF"
    @Test fun nameFieldsDecodedWithoutUniqueNumber() {
        val n=TruckJ1939Inventory.decodeName(byteArrayOf(1,0,0x60,0x24,0x11,5,8,0x91.toByte()))!!
        assertEquals(291,n.manufacturerCode)
        assertEquals(5,n.function)
        assertEquals(2,n.functionInstance)
        assertEquals(1,n.ecuInstance)
        assertEquals(4,n.vehicleSystem)
        assertEquals(1,n.systemInstance)
        assertEquals(1,n.industryGroup)
        assertTrue(n.arbitraryAddressCapable)
    }
    @Test fun nameAndDmCountedByAddress() {
        val r=TruckJ1939Inventory.review(claim+"\n"+dm)
        assertEquals(AutocomRecordedOutcome.DECODED,r.outcome)
        assertTrue(r.details.any{it.contains("Код производителя 291")})
        assertTrue(r.details.any{it.contains("DM1: 1")})
        assertFalse(r.details.any{it.contains("01 00 60 24")})
    }
    @Test fun conflictOrMovementNeverResolves() {
        val a=TruckJ1939Inventory.review(claim+"\n"+claim.replace("0 18","1 18").replace("03 01","03 02"))
        assertEquals(AutocomRecordedOutcome.PARTIAL,a.outcome)
        assertFalse(a.details.any{it.contains("Код производителя")})
        val b=TruckJ1939Inventory.review(claim+"\n"+claim.replace("0 18","1 18").replace("FF03","FF04"))
        assertEquals(AutocomRecordedOutcome.PARTIAL,b.outcome)
    }
    @Test fun dmWithoutClaimAndCannotClaimStayPartial() {
        assertEquals(AutocomRecordedOutcome.PARTIAL,TruckJ1939Inventory.review(dm).outcome)
        assertEquals(AutocomRecordedOutcome.PARTIAL,TruckJ1939Inventory.review(claim.replace("FF03","FFFE")).outcome)
    }
    @Test fun repeatedSameClaimIsNotConflict() {
        assertEquals(AutocomRecordedOutcome.DECODED,TruckJ1939Inventory.review(claim+"\n"+claim.replace("0 18","1 18")).outcome)
        assertEquals(AutocomRecordedOutcome.REJECTED,TruckJ1939Inventory.review("0 18EEFF03 ZZ").outcome)
        assertNull(TruckJ1939Inventory.decodeName(ByteArray(8)))
    }
    @Test fun routeScopeAndNoLivePermission() {
        assertEquals(AutocomRecordedOutcome.REJECTED,AutocomRecordedRouter.review(VehicleKind.TRAILER,
            AutocomRecordedRoute.TRAILER_FRONT,AutocomRecordedFormat.J1939_INVENTORY,claim).outcome)
        MiniAdapterKind.entries.forEach{assertFalse(MiniAdapterPolicy.liveReadAllowed(it))}
    }
}
