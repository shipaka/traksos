package ru.traksos.minidiagnostic

import android.app.ActivityManager
import android.content.Context
import android.os.Build

// OS-retained history can distinguish a process death from a closed RFCOMM
// socket. It is not a stack trace and is not proof of a Bluetooth root cause.
internal data class MiniProcessExitRow(val utcMs: Long, val reason: Int, val status: Int, val importance: Int)

internal object MiniProcessExitReport {
    const val LIMIT = 32
    fun reasonName(reason: Int): String = when (reason) {
        0 -> "UNKNOWN"
        1 -> "EXIT_SELF"
        2 -> "SIGNALED"
        3 -> "LOW_MEMORY"
        4 -> "CRASH"
        5 -> "CRASH_NATIVE"
        6 -> "ANR"
        7 -> "INITIALIZATION_FAILURE"
        8 -> "PERMISSION_CHANGE"
        9 -> "EXCESSIVE_RESOURCE_USAGE"
        10 -> "USER_REQUESTED"
        11 -> "USER_STOPPED"
        12 -> "DEPENDENCY_DIED"
        13 -> "OTHER"
        14 -> "FREEZER"
        15 -> "PACKAGE_STATE_CHANGE"
        16 -> "PACKAGE_UPDATED"
        else -> "UNRECOGNIZED"
    }
    fun render(rows: List<MiniProcessExitRow>): String = buildString {
        append("OS process exit history; absence of records is not proof of no crash.\n")
        append("utc_ms,reason_code,reason,status,importance\n")
        rows.filter { it.utcMs >= 0 }.sortedByDescending { it.utcMs }.take(LIMIT).forEach {
            append(it.utcMs).append(',').append(it.reason).append(',').append(reasonName(it.reason))
                .append(',').append(it.status).append(',').append(it.importance).append('\n')
        }
        if (rows.isEmpty()) append("NO_RECORDS_RETAINED\n")
    }

    fun collect(context: Context): String {
        if (Build.VERSION.SDK_INT < 30) return "UNAVAILABLE_BELOW_ANDROID_11\n"
        return runCatching {
            val manager = context.getSystemService(ActivityManager::class.java)
                ?: return "ACTIVITY_MANAGER_UNAVAILABLE\n"
            val rows = manager.getHistoricalProcessExitReasons(context.packageName, 0, LIMIT)
                .map { MiniProcessExitRow(it.timestamp, it.reason, it.status, it.importance) }
            render(rows)
        }.getOrElse { "OS_EXIT_HISTORY_UNAVAILABLE\n" }
    }
}
