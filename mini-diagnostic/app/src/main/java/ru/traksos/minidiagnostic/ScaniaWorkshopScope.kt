package ru.traksos.minidiagnostic

import java.util.Locale

// Candidate routing only: exact published part-number scope, no ECU identification.
// Editions without an explicit part-number list remain manually selectable.
internal object ScaniaWorkshopScope {
    private val byFamily = mapOf(
        BulletinFamily.SCANIA_EMS_PDE_R6 to setOf("2098557", "2098556", "2110163", "2110160"),
        BulletinFamily.SCANIA_EMS_NOX_INFO_R6 to setOf("2098547", "2098546", "2098545", "2096902", "2096901", "9000000", "2089202", "2089201", "2089200", "2110164", "2110165", "2110166", "2110162", "2110116"),
        BulletinFamily.SCANIA_EMS_RAIL_REF to setOf("2098547", "2098546", "2098545", "2096902", "2096901", "9000000", "2089202", "2089201", "2089200"),
        BulletinFamily.SCANIA_EMS_SUPPLY_REF to setOf("2110164", "2110165", "2110166", "2110162", "2110116"),
        BulletinFamily.SCANIA_EMS_2098_AIR_REF to setOf("2098547", "2098546", "2098545", "2096902", "2096901"),
        BulletinFamily.SCANIA_EMS_2089_AIR_REF to setOf("9000000", "2089202", "2089201", "2089200"),
        BulletinFamily.SCANIA_SMS_6_REF to setOf("1526129", "1526130", "1530439", "1530440", "1759696", "1851677"),
        BulletinFamily.SCANIA_SMS_3_REF to setOf("1530440", "1759696", "1851677"),
        BulletinFamily.SCANIA_ICL_LEGACY_REF to setOf("1521528", "1521529", "1529191", "1529192", "1540243", "1521530", "1521531", "1521532", "1521533", "1529194", "1529195"),
        BulletinFamily.SCANIA_GMS_1548413 to setOf("1548413", "1724590", "1757823", "1763365"),
        BulletinFamily.SCANIA_RET_1548413 to setOf("1548413", "1724590", "1757823", "1763365"),
        BulletinFamily.SCANIA_GMS_ALLISON_REF to setOf("1761440", "1761450", "1847996", "2025050"),
        BulletinFamily.SCANIA_BMS_2065508 to setOf("2065508", "1475154", "1475157"),
        BulletinFamily.SCANIA_CCS_ACC_R11 to setOf("1722700", "1736767", "1789786", "1850725", "1880086", "1891042"),
        BulletinFamily.SCANIA_AHS_CTS_R11 to setOf("1540419", "1540421", "1547542", "1758151"),
        BulletinFamily.SCANIA_AHS_ATA_R12 to setOf("1444640", "1501010", "1544847", "1544849", "1724823"),
        BulletinFamily.SCANIA_ICL2_R12 to setOf("1887264", "1887265", "1887266", "2020199", "2020262", "2052463"),
        BulletinFamily.SCANIA_BWS_R13 to setOf("1438441", "1743367", "1785012", "2056132"),
        BulletinFamily.SCANIA_VIS_CUV_R13 to setOf("1482564", "1527199", "1880408", "1943668", "2025650", "2025654"),
        BulletinFamily.SCANIA_APS_LEGACY to setOf("1477557", "1720000", "1770183", "1796172", "1897632", "1941956"),
        BulletinFamily.SCANIA_EEC3_LEGACY to setOf("1917610", "1946972", "2001560", "2058730", "2061658", "2093916"),
        BulletinFamily.SCANIA_COO_LEGACY to setOf("2082768", "1781256", "1729188", "1504488")
    )
    private val byKey = byFamily.mapKeys { "bulletin:" + it.key.name }
    fun isScania(family: MiniWorkshopFamily): Boolean =
        family.key.startsWith("bulletin:SCANIA_") || family.key.startsWith("vendor:SCANIA_")
    fun normalizePart(input: String): String? =
        input.trim().takeIf { it.matches(Regex("[0-9]{7}")) }
    fun normalizeCode(input: String): String? {
        if(input.length > 64 || input.any { it.isISOControl() }) return null
        return input.trim().uppercase(Locale.ROOT).replace(Regex(" +"), " ").takeIf { it.isNotEmpty() }
    }
    fun parts(family: MiniWorkshopFamily): Set<String> = byKey[family.key].orEmpty()
    fun matchesPart(family: MiniWorkshopFamily, input: String): Boolean =
        normalizePart(input)?.let { it in parts(family) } ?: false
    fun exactRows(family: MiniWorkshopFamily, input: String): List<TruckReferenceExportRow> {
        val code = normalizeCode(input) ?: return emptyList()
        return if(isScania(family)) family.rows.filter { it.code == code } else emptyList()
    }
    fun familiesForPart(input: String, families: List<MiniWorkshopFamily> = MiniModelWorkshopIndex.bundled): List<MiniWorkshopFamily> =
        families.filter { isScania(it) && matchesPart(it,input) }
    fun candidates(input: String, part: String = "", system: TruckSystem = TruckSystem.UNKNOWN,
        families: List<MiniWorkshopFamily> = MiniModelWorkshopIndex.bundled): List<TruckReferenceExportRow> =
        families.filter { isScania(it) && (system == TruckSystem.UNKNOWN || it.system == system) &&
            (part.isBlank() || matchesPart(it,part)) }.flatMap { exactRows(it,input) }
}
