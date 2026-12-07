package ru.traksos.minidiagnostic

import org.junit.Test
import org.junit.Assert.*

class MercedesTrailerNetworkRepairTest {
    private fun card(family:BulletinFamily,code:String)=MercedesLegacyRepair.reference(
        MercedesLegacyReference.entries.single{it.family==family&&it.code==code}
    )!!
    @Test fun bsNetworkDoesNotConfuseLightingAndTrailerPsm() {
        for(code in listOf("0260","0263","0275","0276")){
            val c=card(BulletinFamily.MB_LEGACY_BS,code)
            assertTrue(c.checks.any{it.contains("CAN 11")&&it.contains("X12")&&it.contains("X11")})
            assertTrue(c.materials.any{it.url.contains("manualmachine.com")})
            assertFalse(c.originalPageReviewed)
        }
    }
    @Test fun psmHasSeparateNetwork() {
        for(code in listOf("0370","0371","0372","0375","0376")){
            val c=card(BulletinFamily.MB_LEGACY_PSM,code)
            assertTrue(c.checks.any{it.contains("CAN 7")&&it.contains("CAN 11")})
            assertFalse(c.originalPageReviewed)
        }
    }
    @Test fun valveFaultsDoNotIdentifyTrailerEcuAsFaulty() {
        for(code in listOf("7500","7512","7596","7606","7742","7743")){
            val c=card(BulletinFamily.MB_LEGACY_BS,code)
            assertTrue(c.checks.any{it.contains("клапан управления тормозами прицепа")})
            assertFalse(c.originalPageReviewed)
        }
        assertFalse(card(BulletinFamily.MB_LEGACY_MR,"0308").materials.any{it.url.contains("manualmachine.com")})
    }
}
