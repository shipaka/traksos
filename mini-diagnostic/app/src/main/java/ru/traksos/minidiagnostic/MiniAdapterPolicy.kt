package ru.traksos.minidiagnostic

enum class MiniAdapterKind(val title:String,val transport:String) {
    TRAKSOS("TrakSOS Mini · ESP32","Bluetooth LE"),
    AUTOCOM("Autocom / Delphi CDP+","Bluetooth Classic SPP")
}
enum class MiniAdapterCheck { OWN_BLE_BENCH, AUTOCOM_SPP_BENCH }
enum class MiniDiagnosticCapability { IDENTITY, READ_DTC, READ_PARAMETERS, CLEAR_DTC, CALIBRATION, ACTUATORS }
enum class MiniCapabilityEvidence { BENCH_ONLY, UNVERIFIED_ECU }
object MiniAdapterPolicy {
    fun check(kind:MiniAdapterKind):MiniAdapterCheck = when(kind) {
        MiniAdapterKind.TRAKSOS -> MiniAdapterCheck.OWN_BLE_BENCH
        MiniAdapterKind.AUTOCOM -> MiniAdapterCheck.AUTOCOM_SPP_BENCH
    }
    // Shared offline parsers have no dependency on selected physical adapter.
    fun offlineRoutes(kind:VehicleKind)=AutocomRecordedRouter.routes(kind)
    // Same feature menu and decoders for both adapters; capability is a separate
    // exact route / firmware / ECU-profile validation, never inherited by adapter name.
    fun capabilities(kind:MiniAdapterKind):Map<MiniDiagnosticCapability,MiniCapabilityEvidence> =
        MiniDiagnosticCapability.entries.associateWith{MiniCapabilityEvidence.UNVERIFIED_ECU}
    // Neither bench probe verifies ECU access.
    fun liveReadAllowed(kind:MiniAdapterKind):Boolean=when(kind) {
        MiniAdapterKind.TRAKSOS,MiniAdapterKind.AUTOCOM -> false
    }
    fun clearAllowed(kind:MiniAdapterKind):Boolean=when(kind) {
        MiniAdapterKind.TRAKSOS,MiniAdapterKind.AUTOCOM -> false
    }
}
