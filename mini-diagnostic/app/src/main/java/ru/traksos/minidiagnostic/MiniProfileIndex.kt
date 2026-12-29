package ru.traksos.minidiagnostic

/** Reverse lookup only. The existing reader supplies its actual opening.
 * SIM is a catalog variant, not the CAN identifier format field. The initial
 * evidence set admits only primary SIM variants. Never select one by position. */
internal object MiniProfileIndex {
    data class Variant(val number:Int,val make:String,val name:String,val sim:String,
        val key:String,val pattern:String,val model:String,val role:String,val state:String,
        val evidence:Int){
        val ref get()="V"+number.toString().padStart(3,'0')
        val opening get()=miniObservedOpenings[evidence]
        val excluded get()=state=="excluded"
        val context get()=when {
            state!="match" -> ""
            make=="Volvo" -> "FH4 · 2019"
            opening.startsWith("*66A_1_500_") -> "S · 2018"
            else -> "G / P / R · 250 кбит/с"
        }
        val status get()=when(state){
            "match" -> "Совпала команда · модель ЭБУ требует проверки"
            "can" -> "CAN ID · нет точной привязки открытия"
            "mid" -> "MID по имени и ключу · линия неизвестна"
            "k3" -> "K3 · адрес согласован с шаблоном, обмен не подтверждён"
            "conflict" -> "Адрес расходится с шаблоном"
            "excluded" -> "Вне грузового чтения"
            else -> "Неполная привязка"
        }
        val hint get()=when {
            opening.isNotEmpty() -> "Открытие в записи · "+opening
            pattern=="*" -> "Команда неизвестна"
            else -> "Шаблон каталога · "+pattern
        }
        val reference by lazy {MiniProfileEvidence.note(this)}
        val connection by lazy { MiniProfileConnections.describe(this) }
        val canRoute by lazy { MiniProfileCanRead.route(this) }
        val legacyNote by lazy { MiniProfileLegacyRead.origin(this) }
        val modelNote by lazy { MiniProfileCanRead.model(this) }
        val card by lazy { MiniProfileCards.of(this) }
        val search by lazy {
            (listOf(ref, make, name, model, role, sim, key, context, hint, status, reference, connection.method,
                connection.address, modelNote, legacyNote, makeAlias[make].orEmpty()) + card.details).joinToString(" ").lowercase()
        }
    }
    val rows by lazy {
        miniProfileData.flatMap{it.lines()}.mapIndexed{i,line->
            val p=line.split('|')
            Variant(i+1,p[0],p[1],p[2],p[3],p[4],p[5],p[6],p[7],p[8].toInt())
        }
    }
    private val byOpening by lazy {
        rows.filter{it.state=="match" && it.sim=="1" && it.opening.isNotBlank()}
            .groupBy{it.make to it.opening}
    }
    fun matches(make:String?,command:String):List<Variant> =
        if(make==null)emptyList() else byOpening[make to command].orEmpty()
    fun event(make:String?,command:String):String? {
        val hits=matches(make,command)
        if(hits.isEmpty())return null
        return "PROFILE_CANDIDATES_"+hits.joinToString("_"){it.ref}
    }
    private val makeAlias = mapOf(
        "Volvo" to "Вольво", "Scania" to "Скания Сканиа",
        "Renault Trucks" to "Рено", "MAN" to "МАН", "Mercedes-Benz" to "Мерседес МБ",
        "Allison" to "Аллисон", "ZF" to "ЗФ"
    )
    private val separated = Regex("""\b(?:0x)?(?:18|1c|1f)[ :-](?:da|40|41)[ :-][0-9a-f]{2}[ :-][0-9a-f]{2}\b""")
    private val hexPrefix = Regex("""\b0x(?=[0-9a-f]{2,}\b)""")
    private val midTerm = Regex("""\bmid\s*([0-9]{3})\b""")
    private val pidTerm = Regex("""\b80[ :-]?(f3|ea|c2)[ :-]?([0-9a-f]{2})\b""")
    private val spaces = Regex("""\s+""")
    private val ready by lazy {
        rows.filterNot { it.card.proof == CardProof.ARCHIVE }.sortedBy { it.card.proof.ordinal }
    }

    /** Paste a recording to find candidates. Never weaken matches() or change event() for search. */
    fun find(query: String): List<Variant> {
        val raw = query.trim().lowercase()
        if (MiniProfileExchange.tagged(query)) {
            val pair = MiniProfileExchange.read(query) ?: return emptyList()
            return ready.filter { pair.accepts(it) }
        }
        if ("*194" in raw) {
            val parsed = MiniProfileLegacyRead.cdp(raw) ?: return emptyList()
            return ready.filter { parsed.matches(it) }
        }
        if (raw.startsWith("can:")) {
            val report = MiniProfileCanRead.read(raw) ?: return emptyList()
            return ready.filter { it.canRoute == report.route }
        }
        if (raw.startsWith("did:")) {
            val did = raw.substringAfter(':').trim().uppercase().replace(" ", "")
            return ready.filter { MiniProfileCanRead.referenced(it, did) }
        }
        if (raw.substringBefore(':').trim() == "j1587" && ':' in raw) {
            val parsed = MiniProfileLegacyRead.read(raw) ?: return emptyList()
            return ready.filter { parsed.matches(it) }
        }
        if (raw.substringBefore(':').trim() == "kwp" && ':' in raw) {
            val source = MiniProfileRouteNotes.fromFrame(raw) ?: return emptyList()
            return ready.filter { source.accepts(it) }
        }
        val code = MiniProfileLegacyRead.code(raw)
        val rest = if (code == null) raw else MiniProfileLegacyRead.strip(raw)
        if (code != null && MiniProfileLegacyRead.code(rest) != null) return emptyList()
        val q = separated.replace(rest) { hit -> hit.value.filterNot { it in " :-" } }.replace(hexPrefix, "")
        val mids = midTerm.findAll(q).map { it.groupValues[1].toInt() }.toList()
        val params = pidTerm.findAll(q).map { "80 " + it.groupValues[1] + " " + it.groupValues[2] }.toList()
        val terms = q.replace(midTerm, " ").replace(pidTerm, " ").split(spaces).filter { it.isNotBlank() }
        return ready.filter { v ->
            (code == null || MiniProfileLegacyRead.label(v, code) != null) &&
            mids.all { v.connection.mid == it } &&
                params.all { p -> v.card.parameters.any { p.equals(it.lookup, true) } } && terms.all { term ->
                when {
                    term == "рено" || term == "renault" -> v.make == "Renault Trucks"
                    term.length == 4 && term[0] == 'v' && term.drop(1).all(Char::isDigit) -> term.equals(v.ref, true)
                    term.startsWith("*") && '_' in term ->
                        term.equals(v.opening, true) || term.equals(v.connection.comparison, true) ||
                            // FM12 rejected the cable. Keep the negative lookup, never index it as an opening.
                            (term == "*66f_80" && v.make == "Volvo" && v.connection.mid == 128 &&
                                v.reference.contains("*66F_80")) ||
                            (v.card.proof == CardProof.DEMO && term.equals("*66F_" + v.key, true)) ||
                            (v.card.proof == CardProof.TEMPLATE && term.equals("*6" + v.pattern, true)) ||
                            term in v.card.identification.lowercase().split(' ', '\n', ',', '.')
                    term.startsWith("1f41") && term.length >= 8 ->
                        term.equals(MiniProfileRouteNotes.functional(v), true)
                    term.length == 8 && (term.startsWith("18da") || term.startsWith("1cda") || term.startsWith("1f40")) ->
                        term.equals(v.key, true) || term.equals(v.connection.requestId, true) ||
                            term.equals(v.connection.responseId, true)
                    else -> term in v.search
                }
            }
        }
    }
}
