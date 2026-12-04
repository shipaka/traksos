package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MiniRepairKeyTest {
    @Test fun exactNamespaceAndFormat(){
        val k=MiniRepairKey.truck(TruckVendorFamily.BENDIX_EC80_ABS_ATC,789,2,null)
        assertEquals("vendor:BENDIX_EC80_ABS_ATC",k.family)
        assertEquals("SPN 789 FMI 2",k.code)
        assertEquals("spn_fmi",k.format)
        assertNotEquals(k,MiniRepairKey.truck(TruckVendorFamily.BENDIX_EC80_ABS_ATC,789,2,1))
        assertEquals("auxiliary:CARRIER_APX_REV_D",MiniRepairKey.display(DisplayReferenceEdition.CARRIER_APX_REV_D,"00068")!!.family)
        assertEquals("00068",MiniRepairKey.display(DisplayReferenceEdition.CARRIER_APX_REV_D,"00068")!!.code)
        assertNotEquals(MiniRepairKey.display(DisplayReferenceEdition.CARRIER_APX_REV_D,"00068"),MiniRepairKey.display(DisplayReferenceEdition.CARRIER_ADVANCE_REV_D,"00068"))
        assertNull(MiniRepairKey.bulletin(BulletinFamily.MAN_EDC7_SPN_PARTIAL,"1"))
        assertNull(MiniRepairKey.bulletin(BulletinFamily.MAN_FFR_DISPLAY_TYPE,"1"))
        assertEquals("display_reference",MiniRepairKey.display(DisplayReferenceEdition.HALDEX_GEN2_INFO1,"S1A CONT")!!.format)
    }
}
