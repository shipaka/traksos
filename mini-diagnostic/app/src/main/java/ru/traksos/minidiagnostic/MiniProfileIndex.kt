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
        val crosscheck by lazy { MiniProfileCrosscheck.note(this) }
        val search by lazy {(listOf(ref,make,name,model,role,sim,key,context,hint,status,reference,crosscheck) + connection.lines.take(2)).joinToString(" ").lowercase()}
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
    fun find(query:String):List<Variant>{
        val terms=query.trim().lowercase().split(Regex("\\s+")).filter{it.isNotBlank()}
        return rows.filter{!it.excluded && terms.all{word->it.search.contains(word)}}
            .sortedBy{when(it.state){"match"->0;"k3"->1;"mid"->2;"can"->3;else->4}}
    }
}
