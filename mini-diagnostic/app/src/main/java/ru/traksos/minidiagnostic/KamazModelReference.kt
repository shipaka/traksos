package ru.traksos.minidiagnostic

// Selection and reference evidence only. No transport profiles, addresses or TX.
internal object KamazModelReference {
    val generations = listOf("К3", "К4", "К5")
    val euro5Models = listOf("4308", "43118", "43253", "43255", "43265", "43501", "43502", "5308", "5325", "53504", "5350", "53605", "5490", "63501", "65111", "65115", "65116", "65117", "65201", "65206", "65207", "65208", "65209", "6520", "65221", "65222", "65224", "65225", "6522", "6540", "6560", "65801", "65802", "65806", "6580")
    val currentModels = listOf("54901", "54902", "53251", "65656", "65657", "65658", "65659", "6595", "65951", "65952", "65954", "65955", "65956", "65958", "65959")
    val compassModels = listOf("Компас 5", "Компас 6", "Компас 9", "Компас 12")
    // Chassis and tractor model index, KAMAZ export catalogue, p.114.
    val historicalModels = listOf("5460","4326","54115","6460","44108","53215","53229","55111","43114","65226","65228","53228")
    val models = euro5Models + currentModels + compassModels + historicalModels
    val choices = generations + models

    // Scanmatik 2.22.4 coverage is evidence of named block families, not CDP+ support.
    val blockGroups: List<Pair<String,List<String>>> = listOf(
        "Двигатель" to listOf("Элара 50.3763 Евро-3", "M230.E3", "M240", "M240.S1 (CAN K5 P6)", "M20", "M20v2", "M20.21", "Bosch MS6.1", "Bosch EDC7UC31 (КАМАЗ 740, P702)", "Cummins CM2150 (ISBe, ISDe)", "Cummins CM2880", "Daimler MR-PLD Euro 3", "Daimler MR-PLD Euro 4/5", "Bosch MD1CE100"),
        "Тормоза и подвеска" to listOf("WABCO ABS-D+/E (KWP2000)", "WABCO ABS E+ E4/E8 (CAN)", "WABCO EBS3", "WABCO ECAS 6x2 CAN2", "Knorr-Bremse ABS 6", "Knorr-Bremse EBS5s", "SORL CM4XL-25VI-EDB", "SORL EBS", "SORL CM-ESC", "SORL ECAS CAN"),
        "Кузов и шлюзы" to listOf("CBCU3-E", "ЦБУЭ 21.3867000", "ЦБУЭ 211.3867000", "ЦБУЭ 213.3867000", "ЦБУЭ 215.3867000", "РМДА 233.3867000", "CGW 36.37230000", "BCM", "ICM"),
        "Нейтрализация ОГ" to listOf("SCR-Detronic MGS", "SCR Emitec GEN UDA2"),
        "Прочие" to listOf("ADM2", "ADM3", "CPC4-IMO-ECAN", "VC1CC006", "FLA")
    )
    private val byModel = mapOf(
        "5490" to listOf("WABCO EBS3","WABCO ECAS 6x2 CAN2","SORL EBS","ЦБУЭ 211.3867000"),
        "54901" to listOf("ЦБУЭ 213.3867000","VC1CC006")
    )
    fun documentedModelCandidates(model:String):List<String> =
        if(model in compassModels) listOf("SORL CM-ESC","BCM","ICM")
        else byModel[model].orEmpty()

    fun liveReadAllowed():Boolean = false
}
