package ru.traksos.minidiagnostic

/**
 * Exact designations in MiniTruckRegistry narrow down the family picker.
 * A badge is shared across chassis and generations. It cannot select an ECU,
 * choose a cable or start a read. Keep the canonical MiniUdsMercedes groups.
 */
internal object MiniAddressMercedes {
    // Chassis and generation codes, including the year shared by both generations.
    // https://asproddb.mercedes-benz-trucks.com/asproddb-static/catalog/catalogs/0000CB0C912.pdf?_noCache=1743832541623#page=4
    // EXMOT WK-899, diesel 963 (Actros / Antos) and 964 (Arocs).
    // https://katalog.exmot.pl/gb/strona-glowna/1890-.html
    // Use full calendar years, capped by the existing diagnostic group.
    // 1846 and 2546 are OM 470 LA from July 2016, never the older OM 501.
    private val shared = setOf(
        "1824", "1827", "1832", "1833", "1836", "1840", "1843", "1851", "2024",
        "2040", "2532", "2533", "2535", "2540", "2543", "2633", "2636", "2640", "2648"
    )
    private val late = setOf("1846", "2546")

    // Bosch Diesel, 1848 L/LS and 2551 L/LS, 963 with OM 471 from September 2011.
    // https://www.boschaftermarket.com/xrm/media/images/country_specific/it/xx_pdfs_28/catalogs/diesel.pdf#page=429
    // 1846 LS, OM 470, MP4, road test in 2017 and chassis 963.403 MY 2019.
    // https://download.eurotransport.de/daimler/lastautoomnibus/2017/lastauto_omnibus_2017_11_IVW.pdf#page=34
    // https://iantrucks.com/en/stock/mercedes-benz-actros-1846-4x2-streamspace-230-mp4-euro-6-my-2019-665-vd/pdf#page=3
    private val actrosOnly = setOf("1848LS", "2551 L")

    // CIAK, Atego 3, 04/2013 onward. Mercedes calls this generation Atego 4.
    // Series 967 with X100.16 / CAN 10 and CGW A2 is the deciding feature.
    // https://ciak.hr/wp-content/uploads/2020/05/Ciak-Truck.pdf#page=107
    // https://joemanual.com/wp-content/uploads/2025/04/Mercedes-Benz-Atego-Truck-Introduction-to-Service-Manual-2013.pdf#page=53
    private val atego = setOf(
        "816", "818", "823", "918", "924", "1018", "1218", "1223", "1224",
        "1318", "1323", "1324", "1518", "1523", "1524"
    )

    fun keys(model: String, year: Int?): Set<String> = buildSet {
        val badge = model.trim().uppercase()
        fun fits(from: Int, through: Int) = year == null || year in from..through
        when (badge) {
            "3553" -> if (fits(2019, 2019)) add("MB_64")
            in atego -> {
                if (fits(2014, 2021)) add("MB_67")
                if (fits(2021, 2024)) add("MB_68")
            }
            // One documented year only, 1224 LnR 4x2, approval dated 2019-04-12.
            // https://www.scanvo.dk/assets/files/media/attachment/9678/godkendelseserklaering_g40874_ref_7635_mb_atego_1224_.pdf#page=1
            "967PKX2" -> if (fits(2019, 2019)) add("MB_67")
            // TÜV Süd 12-00035-AS-MUC-36, row 33. The same approvals also
            // occur on eActros (row 47). Require diesel MP5 explicitly.
            // https://www.veigel-automotive.de/wp-content/eba/ABE/Typ%204%20KBA%2090056/ABE_90056_Typ4.pdf#page=16
            // https://ec.europa.eu/safety-gate-alerts/api/download/notification/detail/pdf/10012795/en#page=1
            "963-0-A", "963-4-A" -> if (fits(2023, 2023)) add("MB_61")
            "1846LS" -> if (fits(2017, 2019)) add("MB_60")
            in shared, in late, in actrosOnly, "2435", "4148" -> {
                val start = when (badge) {
                    in late -> 2017
                    in actrosOnly, "1851" -> 2012
                    else -> 2013
                }
                if (badge != "4148") {
                    if (fits(start, 2019)) add("MB_60")
                    if (fits(2019, 2023)) add("MB_61")
                    if (badge !in actrosOnly && fits(maxOf(start, 2014), 2019)) add("MB_63")
                }
                if (badge != "2435" && badge !in actrosOnly) {
                    if (fits(maxOf(start, 2014), 2019)) add("MB_64")
                    if (fits(2019, 2024)) add("MB_65")
                }
            }
        }
    }

    fun condition(key: String): String = when (key) {
        "MB_60" -> "Только дизельный Actros MP4 серии 963, коды V1A и V2A. Старые серии 930–934 исключены."
        "MB_61" -> "Только дизельный Actros MP5 серии 963, V1A + V2B или V1O + V2F. Исключены eActros, Actros F и L."
        "MB_63" -> "Только дизельный Antos серии 963 с кодом V1C, до 2019 года включительно."
        "MB_64" -> "Только дизельный Arocs 4 серии 964, V1B + V2I или V1I + V3K."
        "MB_65" -> "Только дизельный Arocs 5 серии 964, V1B + V2J или V1I + V3L."
        "MB_67", "MB_68" -> "Только дизельный Atego серии 967 с разъёмом X100.16. Серии 970–976 исключены."
        else -> ""
    }
}
