package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniSettingsNavigationTest {
    @Test fun onlyIdleWorkspaceAllowsOptionalNavigation(){
        for(busy in listOf(false,true))
            for(recording in listOf(false,true))
                for(exporting in listOf(false,true))
                    assertEquals(!busy&&!recording&&!exporting,
                        miniSettingsCanNavigate(busy,recording,exporting))
    }

    private val guest=MiniSettingsAccess(linked=false,hasServer=false,founder=false,
        manualAccess=false,autocom=true,advanced=false)

    @Test fun basicMenuNeedsNoAccountAndHasNoEmptyJournal(){
        assertEquals(listOf(MiniSettingsPage.ROOT,MiniSettingsPage.KNOWLEDGE,MiniSettingsPage.APP),
            MiniSettingsPage.entries.filter(guest::allows))
        assertFalse(guest.copy(linked=true).allows(MiniSettingsPage.JOURNAL))
        assertFalse(guest.copy(hasServer=true).allows(MiniSettingsPage.JOURNAL))
        assertTrue(guest.copy(linked=true,hasServer=true).allows(MiniSettingsPage.JOURNAL))
        val owner=guest.copy(founder=true)
        assertTrue(owner.allows(MiniSettingsPage.JOURNAL))
        assertFalse(owner.canSend)
    }

    @Test fun restoredToolPagesNeedCurrentAccessAndTheRightAdapter(){
        val pages=listOf(MiniSettingsPage.TOOLS,MiniSettingsPage.BENCH,MiniSettingsPage.ANALYSIS)
        val master=guest.copy(linked=true,hasServer=true,manualAccess=true)
        assertTrue(master.canToggleTools)
        assertFalse(pages.any(master::allows))
        val active=master.copy(advanced=true)
        assertTrue(pages.all(active::allows))
        assertFalse(pages.any(active.copy(autocom=false)::allows))
        val revoked=active.copy(manualAccess=false,founder=true)
        assertFalse(revoked.canToggleTools)
        assertFalse(pages.any(revoked::allows))
    }

    @Test fun backFromAnySectionReturnsToSettingsWithinTwoSteps(){
        assertNull(MiniSettingsPage.ROOT.previous())
        for(page in MiniSettingsPage.entries.filterNot{it==MiniSettingsPage.ROOT}){
            val previous=page.previous()
            if(page==MiniSettingsPage.ANALYSIS || page==MiniSettingsPage.BENCH){
                assertEquals(MiniSettingsPage.TOOLS,previous)
                assertEquals(MiniSettingsPage.ROOT,previous?.previous())
            }else assertEquals(MiniSettingsPage.ROOT,previous)
        }
    }
}
