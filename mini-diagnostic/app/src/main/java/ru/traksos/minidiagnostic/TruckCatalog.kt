package ru.traksos.minidiagnostic

enum class VehicleKind(val title: String) { TRUCK("Тягач / грузовик"), TRAILER("Прицеп / полуприцеп") }

data class TruckCandidate(val maker: String, val families: List<String>)

// Selection catalog only: a model being listed does not establish ECU compatibility.
object TruckCatalog {
    internal val curatedCandidates = listOf(
        TruckCandidate("Volvo", VolvoModelReference.choices),
        TruckCandidate("MAN", listOf("TGX", "TGS", "TGM", "TGL", "TGA")),
        TruckCandidate("Scania", listOf("R", "S", "G", "P", "L", "4 series", "3 series", "T", "G230", "G250", "G270", "G310", "G380", "G470", "P470", "R280", "S370", "S420", "L220", "L250", "G Euro 6 2024+", "G Super Euro 6 2024+", "P Euro 6 2024+", "P Super Euro 6 2024+", "R Euro 6 2024+", "R Super Euro 6 2024+", "S Euro 6 2024+", "S Super Euro 6 2024+", "L Euro 6 2024+", "G420 Super 2022–2024", "G460 Super 2022–2024", "G500 Super 2022–2024", "G560 Super 2022–2024", "P420 Super 2022–2024", "P460 Super 2022–2024", "P500 Super 2022–2024", "R420 Super 2022–2024", "R460 Super 2022–2024", "R500 Super 2022–2024", "R560 Super 2022–2024", "S420 Super 2022–2024", "S460 Super 2022–2024", "S500 Super 2022–2024", "S560 Super 2022–2024", "G250 Euro 6 до 2017", "G280 Euro 6 до 2017", "G320 Euro 6 до 2017", "G340 Euro 6 до 2017", "G360 Euro 6 до 2017", "G370 Euro 6 до 2017", "G410 Euro 6 до 2017", "G440 Euro 6 до 2017", "G450 Euro 6 до 2017", "G480 Euro 6 до 2017", "G490 Euro 6 до 2017", "G280 Euro 6 2017–2024", "G320 Euro 6 2017–2024", "G340 Euro 6 2017–2024", "G360 Euro 6 2017–2024", "G370 Euro 6 2017–2024", "G410 Euro 6 2017–2024", "G450 Euro 6 2017–2024", "G500 Euro 6 2017–2024", "G540 Euro 6 2017–2024", "P250 Euro 6 до 2017", "P280 Euro 6 до 2017", "P320 Euro 6 до 2017", "P340 Euro 6 до 2017", "P360 Euro 6 до 2017", "P370 Euro 6 до 2017", "P410 Euro 6 до 2017", "P450 Euro 6 до 2017", "P220 Euro 6 2017–2024", "P250 Euro 6 2017–2024", "P280 Euro 6 2017–2024", "P320 Euro 6 2017–2024", "P340 Euro 6 2017–2024", "P360 Euro 6 2017–2024", "P370 Euro 6 2017–2024", "P410 Euro 6 2017–2024", "P450 Euro 6 2017–2024", "P500 Euro 6 2017–2024", "R370 Euro 6 до 2017", "R410 Euro 6 до 2017", "R440 Euro 6 до 2017", "R450 Euro 6 до 2017", "R480 Euro 6 до 2017", "R490 Euro 6 до 2017", "R520 Euro 6 до 2017", "R580 Euro 6 до 2017", "R730 Euro 6 до 2017", "R280 Euro 6 2017–2024", "R320 Euro 6 2017–2024", "R340 Euro 6 2017–2024", "R360 Euro 6 2017–2024", "R370 Euro 6 2017–2024", "R410 Euro 6 2017–2024", "R450 Euro 6 2017–2024", "R480 Euro 6 2017–2024", "R500 Euro 6 2017–2024", "R520 Euro 6 2017–2024", "R530 Euro 6 2017–2024", "R540 Euro 6 2017–2024", "R580 Euro 6 2017–2024", "R590 Euro 6 2017–2024", "R650 Euro 6 2017–2024", "R660 Euro 6 2017–2024", "R730 Euro 6 2017–2024", "R770 Euro 6 2017–2024", "S370 Euro 6 2017–2024", "S410 Euro 6 2017–2024", "S450 Euro 6 2017–2024", "S500 Euro 6 2017–2024", "S520 Euro 6 2017–2024", "S530 Euro 6 2017–2024", "S540 Euro 6 2017–2024", "S580 Euro 6 2017–2024", "S590 Euro 6 2017–2024", "S650 Euro 6 2017–2024", "S660 Euro 6 2017–2024", "S730 Euro 6 2017–2024", "S770 Euro 6 2017–2024", "L220 Euro 6 2017–2024", "L250 Euro 6 2017–2024", "L280 Euro 6 2017–2024", "L320 Euro 6 2017–2024", "L340 Euro 6 2017–2024", "L360 Euro 6 2017–2024", "G Euro 3/4/5 2017+", "R Euro 3/4/5 2017+", "P Euro 5 2017+", "S Euro 5 2017+")),
        TruckCandidate("Mercedes-Benz", listOf("Actros", "Arocs", "Axor", "Atego", "Antos", "Actros 1", "Actros 2", "Actros 3", "Actros 4", "Actros 5", "Actros L", "Actros F", "Axor 1", "Axor 2", "Atego 1", "Atego 2", "Atego 3", "Econic", "Unimog", "Zetros", "SK", "MK", "LK/LN2", "NG", "Accelo", "eActros", "eEconic")),
        TruckCandidate("Renault Trucks", listOf("T", "C", "K", "D", "Premium", "Magnum", "Midlum")),
        TruckCandidate("DAF", listOf("XF", "XG", "XG+", "CF", "LF", "XD", "XB", "XF 105")),
        TruckCandidate("IVECO", listOf("S-Way", "X-Way", "T-Way", "Stralis", "Trakker", "Eurocargo") + IvecoWorkshopR1.choices),
        TruckCandidate("КамАЗ", KamazModelReference.choices),
        TruckCandidate("МАЗ", listOf("5440", "6430", "6312", "6501", "4370", "4371", "4380", "4381С0", "4570", "4571", "5316", "5336", "5337", "5340", "5432", "5516", "5550", "5551", "6301", "6303", "6310", "6317", "6422", "6425", "6431", "6516", "6517", "6560")),
        TruckCandidate("Урал", listOf("Next", "4320", "5557", "6370", "9593", "43206", "44202")),
        TruckCandidate("SITRAK", listOf("C7H", "C9H")),
        TruckCandidate("HOWO", listOf("TX", "TH7", "T7H", "MAX", "TX7", "MATE", "NX")),
        TruckCandidate("FAW", listOf("J6", "J7", "J6P", "CA4180", "CA4250", "CA3250", "JH6", "J6M")),
        TruckCandidate("Shacman", listOf("F3000", "X3000", "X5000", "X6000", "H3000", "M3000", "L3000", "F2000", "X3S", "H3000S", "M3000S", "L5000", "X9", "H6000", "M6000", "L6000", "H6000e")),
        TruckCandidate("Dongfeng", listOf("KL", "KC", "GX", "DFL")),
        TruckCandidate("Foton", listOf("Auman", "Auman EST", "Auman D", "Aumark S", "eAUMAN", "eAUMARK", "eMILER", "Atlas", "Auman Galaxy", "Auman Latin America", "Auman R", "Auman ST", "Auman TL", "Auman GTL", "Auman TX", "Auman ETX", "Citytruck 10-16")),
        TruckCandidate("JAC", listOf("K7", "N series", "K3", "X-Series", "SPV", "N45", "N55", "N75", "N90", "N120")),
        TruckCandidate("Ford Trucks", listOf("F-MAX", "Cargo")),
        TruckCandidate("Isuzu", listOf("F series", "Giga", "N series", "FX series", "FY series", "GX series", "H series", "NQR")),
        TruckCandidate("Hino", listOf("500", "700", "Dutro"))
    )
    // Selection-only labels backed by the truck CAN guide. No ECU or route binding.
    internal val guideModels=listOf(
        TruckCandidate("Caterpillar",listOf("CT660")),
        TruckCandidate("Dennis Eagle",listOf("Elite 2")),
        TruckCandidate("Foton",listOf("Auman EST-M")),
        TruckCandidate("HOWO",listOf("ZZ331 T7S 430","ZZ425 420","ZZ425 N7 / NX")),
        TruckCandidate("International",listOf("7400","CV","HV","HX","MV","RH","LT","9900","DuraStar","WorkStar","PayStar")),
        TruckCandidate("Kenworth",listOf("T680","T880","T800")),
        TruckCandidate("Mack",listOf("MD")),
        TruckCandidate("Peterbilt",listOf("579","367","567")),
        TruckCandidate("SITRAK",listOf("C7H Nano+TFT")),
        TruckCandidate("Volvo",listOf("FM4")),
        TruckCandidate("Western Star",listOf("4700 ENH")),
        TruckCandidate("КамАЗ",listOf("5490 NEO дизель")),
        TruckCandidate("МАЗ",listOf("5340В2","5340В3","5340В5","5340В7","5340В9","5440В3","5440В5","5440В7","5440В9","6312В3","6312В5","6312В7","6312В9","6430В7","6430В9")),
        TruckCandidate("Isuzu",listOf("ELF 400"))
    )
    private val ymzChassis=listOf(
        TruckCandidate("МАЗ",listOf("5363В5","5363В3","5363В2","5550В5","5550В3","5550В2","6501В5")),
        TruckCandidate("Урал",listOf("4320-74","44202-74","55571-74Г38","5557-74М28")),
    )
    internal val sourceModels = MiniTruckRegistry.merge(MiniTruckRegistry.merge(curatedCandidates) + RussiaTruckSelection.candidates + guideModels + ymzChassis + MiniJ1939CivilReference.additions)
    val candidates = sourceModels.map(MiniReadModels::expand)
    // No physical profile is verified in this stage.
    fun liveReadAllowed(): Boolean = false
}
