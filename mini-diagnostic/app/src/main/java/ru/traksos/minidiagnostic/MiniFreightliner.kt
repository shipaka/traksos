package ru.traksos.minidiagnostic

/**
 * Freightliner SB 54-295 applies only to the marked M2, 108SD and 114SD.
 * Its build interval is 2016-01-02 through 2021-01-18. Keep complete years.
 * The factory socket identifies the primary engine diagnostic link. Its
 * colour must be selected, never inferred from the model year or adapter.
 */
internal object MiniFreightliner {
    private const val MAKE="Freightliner"
    private val years=2017..2020
    private val models=mapOf("Business Class M2" to "M2","108SD" to "108SD","114SD" to "114SD")
    private val choices=buildMap<String,MiniSelectedSae.Offer> {
        for((model,id) in models) {
            fun socket(colour:String,type:String,route:CdpJ1939Route) {
                val label="$model · $colour разъём"
                val check="Только Freightliner $model с заводским модулем BHM. " +
                    "На машине должен быть $colour диагностический разъём на 9 контактов. " +
                    "Смотрите на гнездо машины, а не на цвет переходника. " +
                    "Нужен совместимый кабель C → 6, D → 14 CDP+ с проверенным питанием и массой. " +
                    "Только основная линия двигателя. Дополнительные линии не используются."
                put(label,MiniSelectedSae.Offer(listOf(route),check,"FRTL_${id}_TYPE_$type"))
            }
            socket("чёрный","I",CdpJ1939Route.CAN_6_14_250)
            socket("зелёный","II",CdpJ1939Route.CAN_6_14_500)
        }
    }
    fun expand(original:TruckCandidate):TruckCandidate {
        if(original.maker!=MAKE)return original
        val added=choices.keys.filter { it !in original.families && MiniTruckPicker.exclusionReason(MAKE,it)==null }
        return if(added.isEmpty())original else original.copy(families=original.families + added)
    }
    fun hasModel(make:String,model:String)=make==MAKE && model in choices
    // Also block damaged/restored labels from falling through to generic SAE.
    fun reserved(model:String)=model.substringBefore(" · ") in models && " · " in model
    fun offer(v:MiniSelectedRead)=choices[v.model]?.takeIf { v.make==MAKE && v.system==null && v.year in years }

    val sources by lazy {
        val labels=choices.keys.toList()
        fun ref(kind:MiniDiagnosticSources.Kind,title:String,text:String,url:String)=
            MiniDiagnosticSources.Ref(MAKE,labels,years,kind,title,text,url)
        listOf(
            ref(MiniDiagnosticSources.Kind.WIRING,"Freightliner · 54-295 · с. 1",
                "Business Class M2, 108SD и 114SD, выпуск 02.01.2016–18.01.2021. " +
                    "Для диагностики двигателя на заводском разъёме чёрный соответствует J1939 250 кбит/с, " +
                    "зелёный — 500 кбит/с. В Mini оставлены полные 2017–2020 годы.",
                "https://static.nhtsa.gov/odi/tsbs/2022/MC-10216931-0001.pdf#page=1"),
            ref(MiniDiagnosticSources.Kind.WIRING,"Freightliner · 54-292 · рис. 1",
                "Заводская колодка OBD16 на 9 контактов и совместимый зелёный штекер. " +
                    "Обозначение OBD16 здесь относится к модельному году.",
                "https://static.nhtsa.gov/odi/tsbs/2015/MC-10140788-9999.pdf#page=1"),
            ref(MiniDiagnosticSources.Kind.WIRING,"NMFTA · SAE J1939 · с. 11",
                "Основная пара C (CAN H) и D (CAN L), масса A, питание B. " +
                    "Пары F/G и H/J в этом маршруте исключены.",
                "https://nmfta.org/wp-content/uploads/2026/04/Heavy-Vehicle-Networking-Using-SAE-J1939.pdf#page=11"),
            ref(MiniDiagnosticSources.Kind.CABLE,"AutoPi · схема переходника 9 → 16",
                "Пример распайки C → 6 и D → 14. Совместимость конкретного кабеля с CDP+ проверяется отдельно.",
                "https://docs.autopi.io/hardware/accessories/cummins-9pin-j1939-obd2/"),
            ref(MiniDiagnosticSources.Kind.UNITS,"Axiomatic · таблица сообщений J1939",
                "Общие сообщения DM1 (PGN 65226) и DM2 (PGN 65227) содержат активные и ранее активные ошибки. " +
                    "Состав ответивших блоков определяется при чтении.",
                "https://products.axiomatic.com/Asset/UMAX030310.pdf#page=23")
        )
    }
}
