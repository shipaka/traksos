package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniAccountUpdateStatusTest {
    @Test fun expiredSubscriptionIsNotPresentedAsActive(){
        assertEquals("Кабинет не подключён",miniAccountSubscriptionStatus(false,9999,1000))
        assertTrue(miniAccountSubscriptionStatus(true,0,1000).contains("не подтверждён"))
        assertTrue(miniAccountSubscriptionStatus(true,1000,1000).contains("истёк"))
        assertTrue(miniAccountSubscriptionStatus(true,1001,1000).contains("действует"))
    }
    @Test fun pilotDownloadSizeAndVersionCheckAreSeparate(){
        assertEquals("Проверка версии: меньше секунды.",miniPilotCheckDuration(999L))
        assertEquals("Проверка версии: 4 с.",miniPilotCheckDuration(4_352L))
        assertEquals("меньше 1 МБ",miniPilotDownloadSize(800_000L))
        assertEquals("6,4 МБ",miniPilotDownloadSize(6_411_854L))
    }
    @Test fun updateStatusDoesNotConfuseCheckWithAvailability(){
        assertEquals("Новых версий нет.",miniUpdateStatusText("CURRENT",false))
        assertTrue(miniUpdateStatusText("SIGNER_MISMATCH",false).contains("Не удаляйте"))
        assertTrue(miniUpdateStatusText("AVAILABLE",false).contains("не удалось",ignoreCase=true))
        assertTrue(miniUpdateStatusText("AVAILABLE",true).contains("совместимое"))
        assertTrue(miniUpdateStatusText("",false).contains("ещё не выполнена"))
    }
}
