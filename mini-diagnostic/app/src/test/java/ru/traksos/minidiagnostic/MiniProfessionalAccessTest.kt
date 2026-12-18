package ru.traksos.minidiagnostic

import org.junit.Assert.assertEquals
import org.junit.Test

class MiniProfessionalAccessTest {
    private val now = 2_000L

    @Test fun signedOutIsDenied() {
        assertEquals(MiniProfessionalAccess.DENIED_SIGNED_OUT,
            miniProfessionalAccess(true,false,false,0,now))
    }

    @Test fun expiredHistorySubscriptionIsDenied() {
        assertEquals(MiniProfessionalAccess.DENIED_EXPIRED,
            miniProfessionalAccess(true,false,true,now,now))
    }

    @Test fun ordinaryActiveKeyDoesNotImplyProfessionalTier() {
        assertEquals(MiniProfessionalAccess.DENIED_TIER_UNCONFIRMED,
            miniProfessionalAccess(true,false,true,now+1,now))
    }

    @Test fun validOwnerGrantAllowsProfessionalMaterialWithoutHistoryLink() {
        assertEquals(MiniProfessionalAccess.ALLOWED_OWNER,
            miniProfessionalAccess(true,true,false,0,now))
    }

    @Test fun ownerBytesCannotBypassDisabledFounderGate() {
        assertEquals(MiniProfessionalAccess.DENIED_SIGNED_OUT,
            miniProfessionalAccess(false,true,false,0,now))
    }
}
