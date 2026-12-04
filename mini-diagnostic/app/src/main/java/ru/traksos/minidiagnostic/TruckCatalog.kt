package ru.traksos.minidiagnostic

enum class VehicleKind(val title: String) { TRUCK("Тягач / грузовик"), TRAILER("Прицеп / полуприцеп") }

data class TruckCandidate(val maker: String, val families: List<String>)

// Selection catalog only: a model being listed does not establish ECU compatibility.
object TruckCatalog {
    val candidates = listOf(
        TruckCandidate("Volvo", listOf("FH", "FM", "FMX", "FL", "FE")),
        TruckCandidate("MAN", listOf("TGX", "TGS", "TGM", "TGL", "TGA")),
        TruckCandidate("Scania", listOf("R", "S", "G", "P", "L", "4 series")),
        TruckCandidate("Mercedes-Benz", listOf("Actros", "Arocs", "Axor", "Atego", "Antos")),
        TruckCandidate("Renault Trucks", listOf("T", "C", "K", "D", "Premium", "Magnum", "Midlum")),
        TruckCandidate("DAF", listOf("XF", "XG", "XG+", "CF", "LF", "XD", "XB")),
        TruckCandidate("IVECO", listOf("S-Way", "X-Way", "T-Way", "Stralis", "Trakker", "Eurocargo")),
        TruckCandidate("КамАЗ", KamazModelReference.choices),
        TruckCandidate("МАЗ", listOf("5440", "6430", "6312", "6501")),
        TruckCandidate("Урал", listOf("Next", "4320")),
        TruckCandidate("SITRAK", listOf("C7H", "C9H")),
        TruckCandidate("HOWO", listOf("TX", "TH7", "T7H")),
        TruckCandidate("FAW", listOf("J6", "J7")),
        TruckCandidate("Shacman", listOf("F3000", "X3000", "X5000", "X6000")),
        TruckCandidate("Dongfeng", listOf("KL", "KC", "GX", "DFL")),
        TruckCandidate("Foton", listOf("Auman")),
        TruckCandidate("JAC", listOf("K7", "N series")),
        TruckCandidate("Ford Trucks", listOf("F-MAX", "Cargo")),
        TruckCandidate("Isuzu", listOf("F series", "Giga")),
        TruckCandidate("Hino", listOf("500", "700"))
    )
    // No physical profile is verified in this stage.
    fun liveReadAllowed(): Boolean = false
}
