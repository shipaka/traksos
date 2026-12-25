package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniGuidedClientTest {
    @Test fun clientModesAreExactlyExplicitOemAndNetwork(){
        assertEquals(listOf(MiniReadBranch.OEM,MiniReadBranch.NETWORK),miniGuidedModes())
        assertEquals("Фирменная диагностика",miniGuidedModeTitle(MiniReadBranch.OEM))
        assertEquals("Универсальная SAE J1939",miniGuidedModeTitle(MiniReadBranch.NETWORK))
        assertFalse(MiniReadBranch.AUTO in miniGuidedModes())
    }
    @Test fun diagnosticsTabStartsChoicesButKeepsExistingResultsAndAdvancedEntry(){
        assertTrue(miniGuidedDirectEntry(MiniMobileTab.HOME,MiniMobileTab.DIAGNOSTICS,MiniMobileStep.ADAPTER,false))
        assertTrue(miniGuidedDirectEntry(MiniMobileTab.SETTINGS,MiniMobileTab.DIAGNOSTICS,MiniMobileStep.ADAPTER,false))
        assertFalse(miniGuidedDirectEntry(MiniMobileTab.HISTORY,MiniMobileTab.DIAGNOSTICS,MiniMobileStep.SYSTEM,false))
        assertFalse(miniGuidedDirectEntry(MiniMobileTab.HOME,MiniMobileTab.DIAGNOSTICS,MiniMobileStep.ADAPTER,true))
        assertFalse(miniGuidedDirectEntry(MiniMobileTab.DIAGNOSTICS,MiniMobileTab.DIAGNOSTICS,MiniMobileStep.ADAPTER,false))
    }
    @Test fun screenBackNeverAutomaticallyOpensTechnicalForm(){
        val truck=VehicleKind.TRUCK
        assertNull(miniGuidedPrevious(MiniGuidedPage.MODE,truck))
        assertEquals(MiniGuidedPage.MODE,miniGuidedPrevious(MiniGuidedPage.CHOICE,truck))
        assertEquals(MiniGuidedPage.CHOICE,miniGuidedPrevious(MiniGuidedPage.CATALOG,truck))
        assertEquals(MiniGuidedPage.CATALOG,miniGuidedPrevious(MiniGuidedPage.REVIEW,truck))
        for(page in listOf(MiniGuidedPage.BLOCKS,MiniGuidedPage.RESULT,MiniGuidedPage.DETAILS))
            assertEquals(MiniGuidedPage.REVIEW,miniGuidedPrevious(page,truck))
        assertEquals(MiniGuidedPage.TRAILER,miniGuidedPrevious(MiniGuidedPage.DETAILS,VehicleKind.TRAILER))
        assertEquals(MiniGuidedPage.CHOICE,miniGuidedPrevious(MiniGuidedPage.TRAILER,VehicleKind.TRAILER))
    }
    @Test fun guidedReadNeverPromotesUnknownOrChangesBranch(){
        fun v(make:String,model:String,year:Int)=MiniSelectedRead.truck(VehicleKind.TRUCK,
            MiniTruckPicker.candidates.single{it.maker==make},model,year,null)
        val g=v("Scania","G",2011)
        assertTrue(miniGuidedReadAllowed(MiniReadBranch.OEM,g))
        assertTrue(miniGuidedReadAllowed(MiniReadBranch.NETWORK,g))
        assertFalse(miniGuidedReadAllowed(MiniReadBranch.AUTO,g))
        assertFalse(miniGuidedReadAllowed(MiniReadBranch.OEM,v("Scania","G",2023)))
        assertFalse(miniGuidedReadAllowed(MiniReadBranch.NETWORK,v("MAN","TGX",2023)))
        assertFalse(miniGuidedReadAllowed(MiniReadBranch.OEM,null))
    }
    @Test fun trailerChoicesAreExistingReadOrLinkOperationsOnly(){
        assertEquals(listOf("knorrTebs","knorrTebs","wabcoTebs"),MiniGuidedTrailerAction.entries.map{it.mode})
        assertEquals(listOf(false,true,false),MiniGuidedTrailerAction.entries.map{it.info})
        assertEquals("Проверить связь",MiniGuidedTrailerAction.WABCO_LINK.confirmTitle)
    }
    @Test fun selectedSnapshotsNeverCrossOemSaeOrGenericAndBlockedAttemptInvalidatesToken(){
        val maker=MiniTruckPicker.candidates.single{it.maker=="Scania"}
        val g=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,maker,"G",2011,null))
        val other=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,maker,"G",2012,null))
        fun visible(branch:MiniReadBranch=MiniReadBranch.NETWORK,origin:MiniReadBranch=MiniReadBranch.NETWORK,
            current:MiniSelectedRead?=g,live:MiniSelectedRead?=g,token:Long?=41L,id:Long=41L,
            generic:Boolean=false,data:Boolean=true,exact:Boolean=true,alias:String="",liveAlias:String="")=
            miniSelectedNetworkSnapshotVisible(current,live,alias,liveAlias,branch,origin,token,id,generic,data,exact)
        // Same vehicle and mode: retained captured parameters remain visible
        // without any current adapter/permission (this is presentation only).
        assertTrue(visible())
        assertFalse(visible(branch=MiniReadBranch.OEM))
        assertTrue(visible(branch=MiniReadBranch.AUTO,exact=false))
        assertFalse(visible(origin=MiniReadBranch.OEM))
        assertFalse(visible(generic=true))
        // A fresh SAE blocked before actual session admission has no token.
        assertFalse(visible(token=null))
        assertFalse(visible(token=40L,id=41L))
        assertFalse(visible(token=0L,id=0L))
        assertFalse(visible(data=false))
        assertFalse(visible(current=other))
        assertFalse(visible(current=null))
        assertFalse(visible(alias="other"))
        val scoped=g.forSystem(TruckSystem.ENGINE)
        assertFalse(visible(live=scoped,exact=true))
        assertTrue(visible(live=scoped,exact=false))
        assertEquals(MiniReadBranch.NETWORK,miniSelectedAttemptBranch("j1939pilot",MiniReadBranch.AUTO))
        assertEquals(MiniReadBranch.OEM,miniSelectedAttemptBranch("scaniaS6",MiniReadBranch.AUTO))
        assertEquals(MiniReadBranch.OEM,miniSelectedAttemptBranch("mp3snapshot",MiniReadBranch.OEM))
    }
}
