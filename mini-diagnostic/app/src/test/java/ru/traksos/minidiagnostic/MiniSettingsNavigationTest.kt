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
}
