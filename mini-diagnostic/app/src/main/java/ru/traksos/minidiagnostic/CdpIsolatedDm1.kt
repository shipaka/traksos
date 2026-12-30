package ru.traksos.minidiagnostic

// The vehicle picker and scan planner accept only CdpJ1939Route. Keep the
// isolated simulator test out of those lists, even for its 6/14 control.
internal sealed interface CdpJ1939Channel {
    val initCommand: String
}

internal enum class CdpIsolatedDm1(val pins: String, val kbps: Int, override val initCommand: String) : CdpJ1939Channel {
    CAN_12_13_250("12H/13L", 250, "*65B_CD_250"),
    CAN_12_13_500("12H/13L", 500, "*65B_CD_500"),
    CONTROL_250("6H/14L", 250, CdpJ1939Route.CAN_6_14_250.initCommand),
    CONTROL_500("6H/14L", 500, CdpJ1939Route.CAN_6_14_500.initCommand);

    val label get() = pins + " · " + kbps + " кбит/с" + if (pins == "6H/14L") " · контроль" else ""
    val event get() = "J1939_ISOLATED_" + name

    fun receivedDm1(report: CdpJ1939BenchReport): Boolean {
        val session = report.reference ?: return false
        val data = session.results[CdpEmissionRead.DM1] as? CdpJ1939Reply.Data ?: return false
        return report.transportFailure == null && session.failure == null && session.closeConfirmed &&
            session.steps.any { it.command == initCommand } && data.ecus.isNotEmpty()
    }
}
