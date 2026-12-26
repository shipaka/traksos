package ru.traksos.minidiagnostic

import java.text.Normalizer
import java.util.Locale

internal fun miniSharedCanShow(connected:Boolean,linked:Boolean,expiresAt:Long,now:Long):Boolean =
    connected&&linked&&expiresAt>now

internal object MiniSharedTechBaseMaterialRules {
    // Align model/make comparison with the server resolver (NFKC and ECMAScript whitespace).
    // No aliases or partial matching: a nearby model is still a different vehicle.
    private val catalogWhitespace=Regex("[\\u0009-\\u000D\\u0020\\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF]+")
    fun normalizeCatalogName(value:String)=Normalizer.normalize(value,Normalizer.Form.NFKC)
        .lowercase(Locale.ROOT).replace(catalogWhitespace," ").trim(' ')
    fun sameCatalogName(actual:String,requested:String):Boolean {
        val expected=normalizeCatalogName(requested)
        return expected.isNotEmpty()&&normalizeCatalogName(actual)==expected
    }
    val id=Regex("[a-z0-9][a-z0-9-]{0,95}")
    val ecu=Regex("[A-Za-z0-9]{1,12}")
    val code=Regex("[A-Za-z0-9]{4,12}")
    fun capturedCode(raw:String):String?=raw.trim().takeIf{code.matches(it)&&it.any(Char::isDigit)}
    private val unsafe=Regex("""<(?:script|foreignObject|iframe|style|a)\b|(?:href|src)\s*=|\bon\w+\s*=|url\s*\(""",RegexOption.IGNORE_CASE)
    fun validVector(svg:String)=svg.length in 45..18000&&
        svg.startsWith("<svg xmlns=\"http://www.w3.org/2000/svg\" ")&&svg.endsWith("</svg>")&&!unsafe.containsMatchIn(svg)
}
// A missing year remains a manual reference lookup, never an exact match.
internal const val MINI_FAULT_REFERENCE_WARNING="Справочно: год выпуска не подтверждён полностью. Не считать карточку точной для этой машины."
internal fun miniFaultYearInputValid(text:String):Boolean = text.isEmpty()||
    (text.matches(Regex("[0-9]{4}"))&&text.toInt() in 1900..2100)
internal fun miniFaultYearResponseValid(scope:String,requested:Int?,echoed:Int?,from:Int?,to:Int?,warning:String):Boolean {
    if(requested!=echoed||listOfNotNull(requested,from,to).any{it !in 1900..2100}||
        (from!=null&&to!=null&&from>to))return false
    if(requested!=null&&((from!=null&&requested<from)||(to!=null&&requested>to)))return false
    val exact=requested!=null&&from!=null&&to!=null
    return if(exact)scope=="exact" else scope=="reference-only"&&warning.startsWith(MINI_FAULT_REFERENCE_WARNING+" ")
}
// The labels only reveal a selector. The server still checks the exact
// vehicle and account before supplying any card or illustration.
internal fun miniSharedOrientationHint(make: String): String? =
    when (MiniSharedTechBaseMaterialRules.normalizeCatalogName(make)) {
        "iveco" -> "Укажите Eurocargo Euro VI или Stralis Euro VI точно как в ТехБазе."
        "renault" -> "Укажите T или T High точно как в ТехБазе."
        "volvo" -> "Укажите Volvo FH4 для полного списка. Эти схемы не подходят к FH3."
        "ford trucks" -> "Укажите точную модель из ТехБазы: F-MAX или F-LINE. Не подменяйте ими F-MAX MCA или F-LINE 9L."
        "маз" -> "Укажите точную модель из ТехБазы: 5440С5 или 5440С9. Не подменяйте ими 5440В9."
        else -> null
    }

internal fun miniSharedFailureText(status:Int?):String=when(status){
    401,403->"Проверьте доступ мастера и действующую подписку."
    404->"Для выбранного запроса подробная карточка недоступна. Краткую расшифровку можно поискать в офлайн-справочнике."
    409->"Найдено несколько карточек. Уточните модель и ЭБУ."
    400->"Проверьте модель, год выпуска, обозначение ЭБУ и формат исходного кода."
    else->"Не удалось загрузить подробности. Проверьте подключение и повторите."
}
// Locators only. Titles, diagrams, values and checks come from the server.
internal enum class MiniSharedPowerShiftNode(val label:String,private val key:String){
    A5("A5 · управление КПП","a5-tcm"),
    Y900("Y900 · исполнительный узел","y900-positioner"),
    B505("B505 · температура масла","b505-oil-temperature");
    val materialId get()="mercedes-actros-mp4-powershift-"+key
    companion object {
        const val MAKE="Mercedes-Benz"
        const val MODEL="Actros MP4"
    }
}

internal fun miniNeedsOrientationSystemChoice(items:Int,systems:Int)=items>24&&systems>1

internal data class MiniSharedOrientation(val id:String,val version:String,val title:String,val system:String){
    init {
        fun label(value:String,max:Int)=value.isNotBlank()&&value.length<=max&&value.none{it.isISOControl()}
        require(MiniSharedTechBaseMaterialRules.id.matches(id)&&version=="r1")
        require(label(title,250)&&label(system,120))
    }
}

internal data class MiniSharedReaderAccess(val online:Boolean,val allowed:Boolean)
internal fun miniSharedReadAccess(observeNetwork:()->Boolean,linked:Boolean,expiresAt:Long,now:Long):MiniSharedReaderAccess {
    val online=observeNetwork()
    return MiniSharedReaderAccess(online,miniSharedCanShow(online,linked,expiresAt,now))
}

internal data class MiniSharedMaterialParameter(val label:String,val value:String,val unit:String,val condition:String){
    init {
        fun valid(value:String,max:Int)=value.isNotBlank()&&value.length<=max&&value.none{it.isISOControl()}
        require(valid(label,100)&&valid(value,60)&&valid(unit,32)&&valid(condition,300))
    }
}
internal data class MiniSharedTechBaseMaterial(
    val id:String,val version:String,val title:String,val warning:String,val caption:String,
    val labels:List<String>,val notes:List<String>,val svg:List<String>,
    val parameters:List<MiniSharedMaterialParameter> = emptyList(),
){
    init {
        require(MiniSharedTechBaseMaterialRules.id.matches(id)&&version=="r1")
        fun valid(value:String,max:Int)=value.isNotBlank()&&value.length<=max&&value.none{it.isISOControl()}
        require(valid(title,250)&&valid(warning,1200)&&valid(caption,250))
        require(labels.size==3&&labels.all{valid(it,38)}&&notes.size==4&&notes.all{valid(it,350)})
        require(parameters.size<=24)
        require(svg.size<=4&&svg.all(MiniSharedTechBaseMaterialRules::validVector))
    }
}
