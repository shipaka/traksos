package ru.traksos.minidiagnostic

enum class VehicleKind(val title: String) { TRUCK("Тягач / грузовик"), TRAILER("Прицеп / полуприцеп") }

data class TruckCandidate(val maker: String, val families: List<String>)

// Selection catalog only: a model being listed does not establish ECU compatibility.
object TruckCatalog {
    internal val curatedCandidates = listOf(
        TruckCandidate("Volvo", listOf("FH", "FM", "FMX", "FL", "FE")),
        TruckCandidate("MAN", listOf("TGX", "TGS", "TGM", "TGL", "TGA")),
        TruckCandidate("Scania", listOf("R", "S", "G", "P", "L", "4 series")),
        TruckCandidate("Mercedes-Benz", listOf("Actros", "Arocs", "Axor", "Atego", "Antos", "Actros 1", "Actros 2", "Actros 3", "Actros 4", "Actros 5", "Actros L", "Actros F", "Axor 1", "Axor 2", "Atego 1", "Atego 2", "Atego 3", "Econic", "Unimog", "Zetros", "SK", "MK", "LK/LN2", "NG", "Accelo", "eActros", "eEconic")),
        TruckCandidate("Renault Trucks", listOf("T", "C", "K", "D", "Premium", "Magnum", "Midlum")),
        TruckCandidate("DAF", listOf("XF", "XG", "XG+", "CF", "LF", "XD", "XB", "XF 105")),
        TruckCandidate("IVECO", listOf("S-Way", "X-Way", "T-Way", "Stralis", "Trakker", "Eurocargo") + IvecoWorkshopR1.choices),
        TruckCandidate("КамАЗ", KamazModelReference.choices),
        TruckCandidate("МАЗ", listOf("5440", "6430", "6312", "6501", "4370", "4371", "4380", "4570", "4571", "5316", "5336", "5337", "5340", "5432", "5516", "5550", "5551", "6301", "6303", "6310", "6317", "6422", "6425", "6431", "6516", "6517", "6560")),
        TruckCandidate("Урал", listOf("Next", "4320", "5557", "6370", "9593", "43206", "44202")),
        TruckCandidate("SITRAK", listOf("C7H", "C9H")),
        TruckCandidate("HOWO", listOf("TX", "TH7", "T7H", "MAX", "TX7", "MATE", "NX")),
        TruckCandidate("FAW", listOf("J6", "J7", "J6P", "CA4180", "CA4250", "CA3250", "JH6", "J6M")),
        TruckCandidate("Shacman", listOf("F3000", "X3000", "X5000", "X6000", "H3000", "M3000", "L3000", "F2000", "X3S", "H3000S", "M3000S", "L5000", "X9", "H6000", "M6000", "L6000", "H6000e")),
        TruckCandidate("Dongfeng", listOf("KL", "KC", "GX", "DFL")),
        TruckCandidate("Foton", listOf("Auman", "Auman EST", "Auman D", "Aumark S", "eAUMAN", "eAUMARK", "eMILER", "Atlas", "Auman Galaxy", "Auman Latin America", "Auman R", "Auman ST", "Auman TL", "Auman GTL", "Auman TX", "Auman ETX", "Citytruck 10-16")),
        TruckCandidate("JAC", listOf("K7", "N series", "K3", "X-Series", "SPV", "N45", "N55", "N75", "N90", "N120")),
        TruckCandidate("Ford Trucks", listOf("F-MAX", "Cargo")),
        TruckCandidate("Isuzu", listOf("F series", "Giga", "N series", "FX series", "FY series", "GX series", "H series")),
        TruckCandidate("Hino", listOf("500", "700", "Dutro"))
    )
    val candidates = MiniTruckRegistry.merge(MiniTruckRegistry.merge(curatedCandidates) + RussiaTruckSelection.candidates)
    // No physical profile is verified in this stage.
    fun liveReadAllowed(): Boolean = false
}
