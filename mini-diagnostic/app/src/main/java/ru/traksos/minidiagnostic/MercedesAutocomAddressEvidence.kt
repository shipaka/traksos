package ru.traksos.minidiagnostic

/**
 * Offline evidence copied from two matching pages of the owner-supplied Autocom help.
 * This is not a route table: it must never select pins, transport or a live request.
 */
internal object MercedesAutocomAddressEvidence {
    enum class Strength { AUTOCOM_INTERNAL_REFERENCE, OPERATOR_CONTEXT_ONLY }
    data class Entry(val module: String, val address: Int, val strength: Strength)

    val documented = listOf(
        Entry("WS", 0x98, Strength.AUTOCOM_INTERNAL_REFERENCE),
        Entry("MSF", 0x97, Strength.AUTOCOM_INTERNAL_REFERENCE),
        Entry("BS", 0xA4, Strength.AUTOCOM_INTERNAL_REFERENCE),
        Entry("FM", 0x3D, Strength.AUTOCOM_INTERNAL_REFERENCE),
        Entry("FR", 0x02, Strength.AUTOCOM_INTERNAL_REFERENCE),
        Entry("GM", 0xBA, Strength.AUTOCOM_INTERNAL_REFERENCE),
        Entry("GS", 0x89, Strength.AUTOCOM_INTERNAL_REFERENCE),
        Entry("HM", 0x91, Strength.AUTOCOM_INTERNAL_REFERENCE),
        Entry("INS", 0x15, Strength.AUTOCOM_INTERNAL_REFERENCE),
        Entry("TMB", 0x13, Strength.AUTOCOM_INTERNAL_REFERENCE),
        Entry("TMF", 0x20, Strength.AUTOCOM_INTERNAL_REFERENCE),
        Entry("ZDS", 0x32, Strength.AUTOCOM_INTERNAL_REFERENCE),
        Entry("HZR", 0x1C, Strength.AUTOCOM_INTERNAL_REFERENCE),
        Entry("KOM", 0x1A, Strength.AUTOCOM_INTERNAL_REFERENCE),
        Entry("RS", 0x8F, Strength.AUTOCOM_INTERNAL_REFERENCE),
        Entry("EDW", 0x2C, Strength.AUTOCOM_INTERNAL_REFERENCE),
        Entry("PSM", 0xAE, Strength.AUTOCOM_INTERNAL_REFERENCE),
        Entry("SPA", 0x85, Strength.AUTOCOM_INTERNAL_REFERENCE),
        Entry("SRS", 0x2A, Strength.AUTOCOM_INTERNAL_REFERENCE),
    )

    // Kept separate because the address table does not contain MR=A8.
    val observedOnly = listOf(Entry("MR", 0xA8, Strength.OPERATOR_CONTEXT_ONLY))

    fun documentedByAddress(address: Int): Entry? = documented.singleOrNull { it.address == address }
    const val transportVerified = false
    const val routeVerified = false
    const val liveUse = false
}
