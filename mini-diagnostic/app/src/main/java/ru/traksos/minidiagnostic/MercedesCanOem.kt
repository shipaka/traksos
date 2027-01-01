package ru.traksos.minidiagnostic

/** CDP+ service bench only. No fallback address, write service, or arbitrary request. */
internal object MercedesCanOem {
    const val confirmed="MB_CAN_BENCH_CONFIRMED"
    const val listCommand="*608_19_02_FF"
    private val reference=Regex("(?:[0-9A-F]{2}){1,128}")
    fun validId(id:String)=reference.matches(id) && id.chunked(2).any{it!="00" && it!="FF"}
    private fun hex(b:Int)=b.toString(16).padStart(2,'0').uppercase()
    private fun bytes(raw:String):List<Int>? {
        if(raw.length !in 2..4096 || raw.first()!='*')return null
        val tokens=raw.drop(1).split(' ')
        if(tokens.size>1024)return null
        return tokens.map{word->
            if(word.length !in 1..3 || word.any{it !in '0'..'9'} ||
                (word.length>1 && word[0]=='0'))return null
            word.toInt().takeIf{it<=255} ?: return null
        }
    }
    class Request(val truck:MiniSelectedRead,val path:MercedesCanCatalog.Path,
                  val expected:String?,val verifiedBench:Boolean) {
        init {
            require(verifiedBench && path in MercedesCanCatalog.routes(truck))
            require(expected==null || validId(expected))
        }
        val title="Стенд · "+path.title+if(expected==null)" · опознавание" else " · ошибки"
        val label=truck.label+" · "+title
        fun events()=listOf(confirmed,"MB_CAN_614_500","MB_CAN_YEAR_"+truck.year,
            "MB_CAN_ADDR_"+path.address,if(expected==null)"MB_CAN_ID" else "MB_CAN_DTC")
        fun matches(events:List<String>,selection:String)=events==events() && selection==label &&
            verifiedBench && path in MercedesCanCatalog.routes(truck)
    }
    data class Table(val mask:String,val codes:List<String>)
    fun parseList(raw:String):Table? {
        val b=bytes(raw) ?: return null
        if(b.size<3 || b[0]!=89 || b[1]!=2 || b[2]==0 || (b.size-3)%4!=0)return null
        val seen=mutableSetOf<String>()
        val codes=ArrayList<String>()
        for(i in 3 until b.size step 4){
            val code=hex(b[i])+hex(b[i+1])+hex(b[i+2])
            val status=b[i+3]
            if(!seen.add(code) || status==0 || (status and b[2])!=status)return null
            codes.add("DTC "+code+" · статус "+hex(status))
        }
        return Table(hex(b[2]),codes)
    }
    private fun problem(raw:String,service:Int):String? {
        if(raw=="*!" || raw=="*255")return "Нет итогового ответа блока"
        val b=bytes(raw) ?: return null
        if(b.size!=3 || b[0]!=127 || b[1]!=service)return null
        return when(b[2]){
            0x78->"NRC 78 · ответ ещё не готов"
            0x21->"NRC 21 · блок занят"
            else->"Отказ блока · NRC "+hex(b[2])
        }
    }
    fun run(req:Request,ask:(String,Long)->String,event:(String)->Unit,
            progress:(String)->Unit):MiniBenchResult {
        val p=req.path
        var stage="Проверка адаптера"
        var id:String?=null
        var table:Table?=null
        var error:String?=null
        var attempted=false
        var replied=false
        var idle=false
        fun step(s:String){stage=s;progress(p.title+" · "+s)}
        fun finish():MiniBenchResult {
            val ok=idle && error==null && id!=null && (req.expected==null || table!=null)
            val note=buildList {
                add(p.title+" · "+p.tx+" → "+p.rx)
                id?.let{add("F191 · "+it)}
                error?.let{add(it)}
                if(!idle && attempted)add("Завершение сеанса не подтверждено")
                val t=table
                when {
                    t!=null->{
                        add((if(ok)"Кодов " else "Получено до остановки · ")+t.codes.size+" · маска "+t.mask)
                        addAll(t.codes)
                    }
                    req.expected==null || !attempted || id!=req.expected->add("Ошибки не запрашивались")
                    else->add("Список ошибок не получен")
                }
            }.joinToString("\n")
            val rows=if(!attempted)emptyList() else listOf(MiniScanBlock(
                "MB_CAN_"+p.address,req.title,table?.codes.orEmpty(),ok,
                responded=replied,linkOnly=req.expected==null,readNote=if(ok)null else error,
                ecuIdentity=id?.let{"F191 · "+it}))
            return MiniBenchResult(if(ok)MiniBenchOutcome.SPP_CONNECTED else MiniBenchOutcome.FAILED,
                note,transportIssue=!idle && attempted,blocks=rows)
        }
        try {
            check(req.matches(req.events(),req.label))
            step("Проверка CDP+")
            check(ask("*20A",3000)=="*CDP+")
            step("Проверка версии 3200 или 3201")
            check(ask("*201",3000) in setOf("*3200","*3201"))
            step("Проверка свободного адаптера")
            val ready=Regex("""\*0 [1-9][0-9]{3}""")
            check(ready.matches(ask("*203",3000)))
            step("Опознавание F191")
            attempted=true
            val first=ask(p.opening,12000)
            error=problem(first,0x22)
            if(first=="*!" || first=="*255")return finish()
            if(error==null){
                val b=checkNotNull(bytes(first))
                check(b.size in 4..131 && b.take(3)==listOf(98,241,145))
                replied=true
                id=b.drop(3).joinToString(""){hex(it)}.takeIf{validId(it)}
                when {
                    id==null -> error="Пустой идентификатор F191"
                    req.expected==null -> event("MB_CAN_ID_RECEIVED")
                    req.expected!=id -> {
                        error="F191 не совпадает с образцом"
                        event("MB_CAN_ID_MISMATCH")
                    }
                    else -> {
                        step("Чтение ошибок")
                        val response=ask(listCommand,12000)
                        error=problem(response,0x19)
                        if(error==null){
                            table=parseList(response)
                            if(table==null)error="Формат списка не подтверждён"
                            else event("MB_CAN_LIST_RECEIVED")
                        }
                    }
                }
            }else replied=true
            step("Закрытие канала")
            check(ask("*607",3500)=="*1")
            step("Проверка состояния после закрытия")
            check(ready.matches(ask("*203",3000)))
            idle=true
            event(if(error==null)"MB_CAN_CLOSED" else "MB_CAN_INCOMPLETE_CLOSED")
        }catch(e:Exception){
            if(e is InterruptedException)Thread.currentThread().interrupt()
            error=listOfNotNull(error,"Остановка · "+stage).joinToString("\n")
        }
        return finish()
    }
}
