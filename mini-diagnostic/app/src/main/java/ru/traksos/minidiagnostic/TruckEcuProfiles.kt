package ru.traksos.minidiagnostic

enum class TruckSystem(val title: String) {
    ENGINE("Двигатель"), TRANSMISSION("Коробка передач"), BRAKES("ABS / EBS"),
    AFTERTREATMENT("SCR / AdBlue / DPF"), SUSPENSION("Пневмоподвеска / ECAS"),
    INSTRUMENTS("Приборная панель"), VEHICLE_CONTROL("Координация / управление движением"), BODY("Кузовная электроника"),
    RETARDER("Ретардер"), UNKNOWN("Неизвестный блок")
}
enum class TruckProtocolFamily(val title: String) {
    J1939("SAE J1939"), J1587("J1708 / J1587"), UDS("UDS"),
    KWP("KWP"), UNKNOWN("Протокол неизвестен")
}
data class TruckConfiguration(val maker: String, val family: String, val year: Int?,
    val generation: String, val system: TruckSystem)
data class TruckEcuProfileKey(val configuration: TruckConfiguration, val ecuPart: String,
    val ecuHardware: String, val ecuSoftware: String, val adapterModel: String,
    val adapterFirmware: String, val cableId: String, val protocol: TruckProtocolFamily)
data class TruckEcuEvidence(val key: TruckEcuProfileKey, val evidenceId: String)
enum class TruckProfileStatus { INCOMPLETE, NOT_IN_CATALOG, NO_EXACT_EVIDENCE, REFERENCE_MATCH }

// Records exact reviewed evidence only. A reference match never enables I/O.
class TruckEcuProfiles(entries: List<TruckEcuEvidence> = emptyList()) {
    private val byKey = entries.associateBy { it.key }
    init {
        require(byKey.size == entries.size)
        require(entries.all { complete(it.key) && inCatalog(it.key.configuration) && valid(it.evidenceId) })
    }
    fun status(key: TruckEcuProfileKey): TruckProfileStatus {
        if (!complete(key)) return TruckProfileStatus.INCOMPLETE
        if (!inCatalog(key.configuration)) return TruckProfileStatus.NOT_IN_CATALOG
        return if (byKey.containsKey(key)) TruckProfileStatus.REFERENCE_MATCH else TruckProfileStatus.NO_EXACT_EVIDENCE
    }
    private fun valid(value: String) = value.isNotBlank() && value.length <= 96 &&
        value == value.trim() && value.none { it.isISOControl() }
    private fun complete(key: TruckEcuProfileKey): Boolean {
        val c = key.configuration
        return c.year != null && c.year in 1990..2026 && c.system != TruckSystem.UNKNOWN &&
            key.protocol != TruckProtocolFamily.UNKNOWN &&
            listOf(c.maker,c.family,c.generation,key.ecuPart,key.ecuHardware,key.ecuSoftware,
                key.adapterModel,key.adapterFirmware,key.cableId).all(::valid)
    }
    private fun inCatalog(c: TruckConfiguration) =
        TruckCatalog.candidates.any { it.maker == c.maker && c.family in it.families }
}
