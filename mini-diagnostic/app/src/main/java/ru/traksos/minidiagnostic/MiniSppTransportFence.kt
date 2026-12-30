package ru.traksos.minidiagnostic

/**
 * One exclusive RFCOMM owner per process, shared by foreground link and screen
 * probes. No automatic recovery after a failed close: the old socket may
 * still be alive even if its generation has been cancelled.
 */
internal class MiniSppTransportFence {
    class Lease internal constructor()
    private var owner: Lease? = null
    private var blocked = false

    @Synchronized fun acquire(): Lease? {
        if (owner != null || blocked) return null
        return Lease().also { owner = it }
    }

    @Synchronized fun closeUnconfirmed(): Boolean = blocked

    @Synchronized fun unavailableMessage(): String = if (blocked) CLOSE_UNCONFIRMED else
        "Другой Bluetooth-сеанс ещё удерживает канал. Сначала остановите его."

    // The calling owner invalidates its generation before releasing. A stale
    // release cannot close or free a newer owner. The lease is held until the
    // local close returns normally; this is NOT an ECU termination ACK.
    @Synchronized fun release(lease: Lease, close: () -> Unit): Boolean {
        if (owner !== lease || blocked) return false
        return try {
            close()
            owner = null
            true
        } catch (_: Exception) {
            blocked = true
            false
        }
    }

    companion object {
        val process = MiniSppTransportFence()
        const val CLOSE_UNCONFIRMED = "Закрытие Bluetooth-сокета не подтверждено. Новые подключения заблокированы. На неподвижном автомобиле отсоедините адаптер, затем полностью перезапустите приложение."
    }
}

// socketClosed means the operation's socket ownership is settled; the
// foreground service may still own a deliberately returned idle socket.
internal data class MiniSppCloseResult(val socketClosed: Boolean = true, val journalSaved: Boolean = true,
    val retainedLink: Boolean = false) {
    val safeToContinue get() = socketClosed && journalSaved
    fun terminal(outcome: String) = if (socketClosed) outcome else "FAILED"
    fun detail(text: String) = if (socketClosed) text else "SPP_CLOSE_UNCONFIRMED $text"
    fun note() = listOfNotNull(
        if (!socketClosed) MiniSppTransportFence.CLOSE_UNCONFIRMED else null,
        if (!journalSaved) "Ошибка завершения журнала. Проверьте локальные записи." else null
    ).joinToString("\n")
}
