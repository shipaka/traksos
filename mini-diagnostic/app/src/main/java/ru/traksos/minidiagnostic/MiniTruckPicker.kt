package ru.traksos.minidiagnostic

/** Only a projection for NEW menu choices. The raw catalogue and historical
 * vehicle keys remain unchanged. No diagnostic eligibility is inferred here.
 * Uncertain mixed makes and commercial vans/pickups remain selectable.
 */
internal object MiniTruckPicker {
    private val outsideScopeMakes=setOf("Am General","Hummer","Lincoln",
        "Setra","Fordson","White")
    private val outsideScopeModels=mapOf(
        "Chevrolet" to setOf("Suburban"),
        "GMC" to setOf("Hummer","Coach","Cckw"),
        "Ford" to setOf("Excursion","Bailey","Benimar","Chausson","Swift","Trigano"),
        "Fiat" to setOf("Adria","Auto Trail","Benimar","Burstner","Carthago","Dethleffs","Hymer","Mobilvetta","Pilote","Rapido","Roller Team","Swift"),
        "Mercedes-Benz" to setOf("Adria","Hymer","Of"),
        "Peugeot" to setOf("Bailey"),
        "Toyota" to setOf("Cruiser","Land Cruiser"),
        "Volkswagen" to setOf("Grand California"),
        "Volvo" to setOf("B10","B10M","B10M-4X2-75T","B12M","B57","B57-60","B58","B6FA","B9M","TGB"),
        "Scania" to setOf("Bf","K113","SBA111"),
        "ГАЗ" to setOf("ГАЗель City"),
        "IVECO" to setOf("40-10.2WM"),
        "Dodge" to setOf("Wc","WC51","WC62","WM300")
    )
    // Exact duplicated registry labels only; never use this map to substitute
    // a historical model or issue a command. Retain the old row if its
    // canonical counterpart is absent from the source catalogue.
    private val duplicateLabels=mapOf(
        ("Daimler" to "Actros") to ("Mercedes-Benz" to "Actros"),
        ("Daimler" to "Atego") to ("Mercedes-Benz" to "Atego"),
        ("Daimlerchrysler" to "815") to ("Mercedes-Benz" to "815"),
        ("Daimlerchrysler" to "Atego") to ("Mercedes-Benz" to "Atego"),
        ("Daimlerchrysler" to "Vario") to ("Mercedes-Benz" to "Vario"),
        ("Mitsubishi" to "Canter") to ("Mitsubishi Fuso" to "Canter"),
        ("Vauxhall" to "Movano") to ("Opel" to "Movano"),
        ("Ford" to "Cargo") to ("Ford Trucks" to "Cargo"),
        ("Ford" to "F-Line") to ("Ford Trucks" to "F-LINE"),
        ("Ford" to "F-Max") to ("Ford Trucks" to "F-MAX"),
        ("Tadano Faun" to "Atf") to ("Tadano" to "Atf"),
        ("Chrysler" to "Ram") to ("Dodge" to "Ram"),
        ("Sinotruk" to "C7H") to ("SITRAK" to "C7H"),
        ("Sinotruk" to "T5G") to ("HOWO" to "T5G")
    )
    private val rawKeys by lazy { TruckCatalog.candidates.flatMap{c->c.families.map{c.maker to it}}.toSet() }
    fun exclusionReason(make:String,model:String):String?=when{
        make in outsideScopeMakes -> "Вне коммерческого меню"
        model in outsideScopeModels[make].orEmpty() -> "Вне назначения грузовой диагностики"
        duplicateLabels[make to model] in rawKeys -> "Дублирующее обозначение"
        else -> null
    }
    fun visibleCandidate(candidate:TruckCandidate):TruckCandidate=candidate.copy(
        families=candidate.families.filter{exclusionReason(candidate.maker,it)==null})
    val candidates by lazy { TruckCatalog.candidates.map(::visibleCandidate).filter{it.families.isNotEmpty()} }
    // A prior saved choice remains in storage/history, but is not a way to
    // recreate an out-of-scope NEW read selection.
    fun canRestore(value:MiniLastVehicle):Boolean=value.kind!=VehicleKind.TRUCK ||
        candidates.any{it.maker==value.maker && value.model in it.families}
}
