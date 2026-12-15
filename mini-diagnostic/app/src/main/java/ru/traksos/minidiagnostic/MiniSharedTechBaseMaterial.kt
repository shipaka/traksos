package ru.traksos.minidiagnostic

internal object MiniSharedTechBaseMaterialRules {
    val id=Regex("[a-z0-9][a-z0-9-]{0,95}")
    val ecu=Regex("[A-Za-z0-9]{1,12}")
    val code=Regex("[A-Za-z0-9]{4,12}")
    private val unsafe=Regex("""<(?:script|foreignObject|iframe|style|a)\b|(?:href|src)\s*=|\bon\w+\s*=|url\s*\(""",RegexOption.IGNORE_CASE)
    fun validVector(svg:String)=svg.length in 45..18000&&
        svg.startsWith("<svg xmlns=\"http://www.w3.org/2000/svg\" ")&&svg.endsWith("</svg>")&&!unsafe.containsMatchIn(svg)
}
internal data class MiniSharedTechBaseMaterial(
    val id:String,val version:String,val title:String,val warning:String,val caption:String,
    val labels:List<String>,val notes:List<String>,val svg:List<String>,
){
    init {
        require(MiniSharedTechBaseMaterialRules.id.matches(id)&&version=="r1")
        fun valid(value:String,max:Int)=value.isNotBlank()&&value.length<=max&&value.none{it.isISOControl()}
        require(valid(title,250)&&valid(warning,1200)&&valid(caption,250))
        require(labels.size==3&&labels.all{valid(it,38)}&&notes.size==4&&notes.all{valid(it,350)})
        require(svg.size<=4&&svg.all(MiniSharedTechBaseMaterialRules::validVector))
    }
}
