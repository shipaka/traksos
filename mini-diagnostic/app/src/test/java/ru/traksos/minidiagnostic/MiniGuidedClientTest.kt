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
        for(page in listOf(MiniGuidedPage.MORE,MiniGuidedPage.RESULT))
            assertEquals(MiniGuidedPage.REVIEW,miniGuidedPrevious(page,truck))
        for(page in listOf(MiniGuidedPage.BLOCKS,MiniGuidedPage.DETAILS))
            assertEquals(MiniGuidedPage.MORE,miniGuidedPrevious(page,truck))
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
        for(option in MiniIncompleteProfiles.variants.filter{it.make=="MAN"}){
            for(year in option.years){
                val base=requireNotNull(v("MAN",option.base,year))
                assertNull(MiniSelectedSae.offer(base))
                assertFalse(miniGuidedReadAllowed(MiniReadBranch.NETWORK,base))
                val exact=requireNotNull(v("MAN",option.label,year))
                assertTrue(miniGuidedReadAllowed(MiniReadBranch.NETWORK,exact))
                assertTrue(MiniSelectedSae.requiresDocumentDialog(exact,MiniReadBranch.NETWORK))
                assertTrue(MiniReadModels.routes(exact).isEmpty())
                assertFalse(miniGuidedReadAllowed(MiniReadBranch.OEM,exact))
            }
        }
        assertFalse(miniGuidedReadAllowed(MiniReadBranch.OEM,null))
    }
    @Test fun trailerChoicesAreExistingReadOrLinkOperationsOnly(){
        assertEquals(listOf("knorrTebs","knorrTebs","wabcoTebs"),MiniGuidedTrailerAction.entries.map{it.mode})
        assertEquals(listOf(false,true,false),MiniGuidedTrailerAction.entries.map{it.info})
        assertEquals("Проверить связь",MiniGuidedTrailerAction.WABCO_LINK.confirmTitle)
    }
    @Test fun coldTrailerDraftCanOnlyReturnToReviewAfterExplicitReadyAction(){
        for(action in MiniGuidedTrailerAction.entries){
            val draft=MiniTrailerAdapterDraft(action)
            assertNull(draft.review(true,false,true))
            assertNull(draft.review(false,true,true))
            assertNull(draft.review(true,true,false))
            assertSame(action,draft.review(true,true,true))
        }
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

    private val g get()=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,
        MiniTruckPicker.candidates.single{it.maker=="Scania"},"G",2011,null))
    private val address="AA:BB:CC:DD:EE:FF"
    private val otherAddress="11:22:33:44:55:66"
    private fun continuation(ticket:MiniGuidedReadTicket,step:MiniMobileStep=MiniMobileStep.ADAPTER,
        vehicle:MiniSelectedRead?=g,branch:MiniReadBranch=MiniReadBranch.OEM,alias:String="",
        now:Long=2000,foreground:Boolean=true,external:Boolean=false,tab:MiniMobileTab=MiniMobileTab.DIAGNOSTICS,
        page:MiniGuidedPage=MiniGuidedPage.REVIEW,advanced:Boolean=false,ready:Boolean=true,
        device:String?=address,busy:Boolean=false)=miniGuidedContinuation(ticket,vehicle,branch,alias,now,
            foreground,external,tab,step,page,advanced,ready,device,busy)
    @Test fun oneConfirmedReadContinuesExactlyOnceAfterEligibleAdapter(){
        val ticket=MiniGuidedReadTicket(g,MiniReadBranch.OEM,"",1000)
        assertEquals(MiniGuidedReadContinuation.WAIT,continuation(ticket,ready=false))
        assertEquals(MiniGuidedReadContinuation.RETURN_TO_REVIEW,continuation(ticket))
        assertEquals(MiniGuidedReadContinuation.READ_ONCE,continuation(ticket,step=MiniMobileStep.VEHICLE))
        assertTrue(ticket.consume())
        assertFalse(ticket.consume())
        assertEquals(MiniGuidedReadContinuation.CANCEL,continuation(ticket,step=MiniMobileStep.VEHICLE))
    }
    @Test fun pendingReadCannotCrossVehicleModeAliasTabOrExpiredSafety(){
        val ticket=MiniGuidedReadTicket(g,MiniReadBranch.OEM,"",1000,address)
        val other=MiniSelectedRead.truck(VehicleKind.TRUCK,MiniTruckPicker.candidates.single{it.maker=="Scania"},"G",2012,null)
        for(decision in listOf(
            continuation(ticket,vehicle=other),continuation(ticket,branch=MiniReadBranch.NETWORK),
            continuation(ticket,alias="other"),continuation(ticket,tab=MiniMobileTab.HISTORY),
            continuation(ticket,page=MiniGuidedPage.MORE),continuation(ticket,advanced=true),
            continuation(ticket,now=181001),continuation(ticket,foreground=false),
            continuation(ticket,step=MiniMobileStep.SYSTEM))){
            assertEquals(MiniGuidedReadContinuation.CANCEL,decision)
        }
        assertEquals(MiniGuidedReadContinuation.WAIT,continuation(ticket,foreground=false,external=true))
        assertEquals(MiniGuidedReadContinuation.WAIT,continuation(ticket,external=true))
        assertEquals(MiniGuidedReadContinuation.WAIT,continuation(ticket,busy=true))
    }
    @Test fun noSilentReplacementOfPinnedAdapter(){
        val ticket=MiniGuidedReadTicket(g,MiniReadBranch.OEM,"",1000,address)
        assertEquals(MiniGuidedReadContinuation.WAIT,continuation(ticket,device=otherAddress))
        assertEquals(MiniGuidedReadContinuation.CANCEL,continuation(ticket,device=otherAddress,step=MiniMobileStep.VEHICLE))
        assertNull(ticket.explicitAdapter("02:00:00:00:00:00"))
        assertNull(ticket.explicitAdapter(null))
        val picked=requireNotNull(ticket.explicitAdapter(otherAddress))
        assertEquals(MiniGuidedReadContinuation.RETURN_TO_REVIEW,continuation(picked,device=otherAddress))
        assertEquals(MiniGuidedReadContinuation.WAIT,continuation(picked,device=address))
        assertEquals(MiniGuidedReadContinuation.WAIT,continuation(ticket,device=null))
    }
    @Test fun connectionPromptOnlyOffersNecessaryActionAndDoesNotGuess(){
        assertEquals(MiniGuidedConnectAction.TYPE,miniGuidedConnectAction(false,true,MiniBluetoothHealth.READY,true,false))
        assertEquals(MiniGuidedConnectAction.PERMISSION,miniGuidedConnectAction(true,false,MiniBluetoothHealth.PERMISSION_REQUIRED,false,false))
        assertEquals(MiniGuidedConnectAction.PAIR,miniGuidedConnectAction(true,true,MiniBluetoothHealth.OFF,false,false))
        assertEquals(MiniGuidedConnectAction.PICK,miniGuidedConnectAction(true,true,MiniBluetoothHealth.READY,true,false))
        assertEquals(MiniGuidedConnectAction.WAIT,miniGuidedConnectAction(true,true,MiniBluetoothHealth.READY,true,true))
    }
    @Test fun availableYearsFirstButNoYearIsPromotedOrLost(){
        val original=listOf(MiniSeriesYear(2026,false),MiniSeriesYear(2023,false),MiniSeriesYear(2016,true),MiniSeriesYear(2011,true),MiniSeriesYear(2008,false))
        val ordered=miniGuidedYears(original)
        assertEquals(listOf(2016,2011,2026,2023,2008),ordered.map{it.year})
        assertEquals(original.toSet(),ordered.toSet())
        assertFalse(ordered.single{it.year==2023}.available)
    }
    @Test fun heroPanelsOccupyBalancedUsefulPortraitHeight(){
        val normal=miniGuidedHeroLayout(535f,360f,1f)
        assertFalse(normal.compact)
        assertTrue((2*normal.panelHeight+normal.gap)/535f in .68f..0.82f)
        assertTrue(normal.panelArt>90f)
        assertTrue(normal.reviewHeight/535f in .42f..0.46f)
        assertTrue(normal.readHeight in 70f..78f)
    }
    @Test fun narrowLargeFontKeepsPanelFootprintButReducesArtwork(){
        val normal=miniGuidedHeroLayout(535f,360f,1f)
        val narrow=miniGuidedHeroLayout(535f,320f,1.3f)
        assertTrue(narrow.compact)
        assertEquals(normal.panelHeight,narrow.panelHeight,0.01f)
        assertTrue(narrow.panelArt<normal.panelArt)
        assertTrue(narrow.reviewArt<=122f)
        assertTrue(narrow.readHeight>=60f)
    }
    @Test fun heroSizingIsBoundedForShortAndTallWindows(){
        val short=miniGuidedHeroLayout(260f,320f,1.6f)
        assertTrue(short.compact)
        assertTrue(short.panelHeight>=132f && short.panelArt>=56f)
        assertTrue(short.readHeight>=60f)
        val tall=miniGuidedHeroLayout(1200f,600f,1f)
        assertEquals(260f,tall.panelHeight,0.01f)
        assertTrue(tall.reviewHeight<=320f && tall.readHeight<=78f)
    }

    @Test fun genericColdAdapterNeverStartsAndRequiresAnExplicitReview(){
        val routes=CdpJ1939Route.entries.take(1)
        val draft=MiniGenericAdapterDraft(routes,true,true,null,null,false)
        assertEquals(MiniGenericStartAction.CONNECT,miniGenericStartAction(true,false,true))
        assertEquals(MiniGenericStartAction.BLOCKED,miniGenericStartAction(false,false,true))
        assertEquals(MiniGenericStartAction.BLOCKED,miniGenericStartAction(true,false,false))
        assertEquals(MiniGenericStartAction.BLOCKED,miniGenericStartAction(false,true,true))
        assertFalse(draft.canReturn(true,false,true)) // unpaired, or denied permission
        assertFalse(draft.canReturn(true,true,false)) // readiness change alone cannot resume
        assertFalse(draft.canReturn(false,true,true)) // cancellation/navigation invalidates context
        assertTrue(draft.canReturn(true,true,true))
        assertEquals(routes,draft.routes)
        assertTrue(draft.stored && draft.parameters)
        assertEquals(MiniGenericStartAction.CONFIRM,miniGenericStartAction(true,true,true))
    }

}
