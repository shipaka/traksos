package ru.traksos.minidiagnostic

import ru.traksos.minidiagnostic.ActrosGmRead.Target

/** Positive replies from MP3 captures A, B and C. No VIN requests or parameter writes. */
internal object ActrosMp3Data {
    data class Group(val address:String,val tag:String,val query:String,val echo:List<Int>,val width:Int) {
        fun parse(raw:String):String? {
            if(raw.length !in 2..180 || raw[0]!='*')return null
            val v=raw.drop(1).split(' ').map{
                val n=it.toIntOrNull()?:return null
                if(n !in 0..255 || it!=n.toString())return null
                n
            }
            if(v.size!=echo.size+width || v.take(echo.size)!=echo)return null
            return v.drop(echo.size).joinToString(" "){it.toString(16).uppercase().padStart(2,'0')}
        }
    }
    private val fixed=listOf(
        Group("A8","2107","*608_87_A8_F2_21_07_FF_FF_FF_FF_FF",listOf(97,7),5),
        Group("A8","221D01","*608_87_A8_F2_22_1D_01_FF_FF_FF_FF",listOf(98,29,1),4),
        Group("A8","221D02","*608_87_A8_F2_22_1D_02_FF_FF_FF_FF",listOf(98,29,2),4),
        Group("A8","221D03","*608_87_A8_F2_22_1D_03_FF_FF_FF_FF",listOf(98,29,3),4),
        Group("A8","221D04","*608_87_A8_F2_22_1D_04_FF_FF_FF_FF",listOf(98,29,4),4),
        Group("A4","221D02","*608_87_A4_F2_22_1D_02_FF_FF_FF_FF",listOf(98,29,2),4),
        Group("A4","221D04","*608_87_A4_F2_22_1D_04_FF_FF_FF_FF",listOf(98,29,4),4),
        Group("A4","221D06","*608_87_A4_F2_22_1D_06_FF_FF_FF_FF",listOf(98,29,6),4),
        Group("A4","221D08","*608_87_A4_F2_22_1D_08_FF_FF_FF_FF",listOf(98,29,8),4),
        Group("A4","221D0A","*608_87_A4_F2_22_1D_0A_FF_FF_FF_FF",listOf(98,29,10),4),
        Group("89","221D01","*608_83_89_F2_22_1D_01",listOf(98,29,1),4),
        Group("89","221D02","*608_83_89_F2_22_1D_02",listOf(98,29,2),4),
        Group("89","221D03","*608_83_89_F2_22_1D_03",listOf(98,29,3),4),
        Group("BA","21E2","*608_82_BA_F2_21_E2",listOf(97,226),32),
        Group("40","22F1E1","*608_80_40_F2_03_22_F1_E1",listOf(98,241,225),11),
        Group("91","221D01","*608_80_91_F2_03_22_1D_01",listOf(98,29,1),6),
        Group("91","221E04","*608_80_91_F2_03_22_1E_04",listOf(98,30,4),1),
        Group("91","22F191","*608_80_91_F2_03_22_F1_91",listOf(98,241,145),12),
        Group("91","22F1E1","*608_80_91_F2_03_22_F1_E1",listOf(98,241,225),4),
        Group("A1","22F912","*608_83_A1_F2_22_F9_12",listOf(98,249,18),4)
    )
    fun commands(t:Target)=fixed.filter{it.address==t.key}

    fun stage(t:Target)=buildList<String> {
        val samples=commands(t)
        if(samples.isEmpty())return@buildList
        check(t.valid())
        add(t.profile.opening)
        samples.forEach{add("*203");add(it.query)}
        add(t.profile.closing)
        add("*203")
    }
    fun chain(t:Target)=if(commands(t).isEmpty())emptyList() else t.idChain+stage(t)

    // Start from the verified GM inventory, then test identity and idle for each target.
    fun read(selected:List<Target>,wire:ActrosGmRead.Wire,port:AutocomMetadataPort,
        clock:()->Long,pause:(Long)->Unit,active:()->Boolean,event:(String)->Unit,
        progress:(String)->Unit,publish:(MiniScanBlock,String)->Unit,released:()->Unit,
        rows:MutableList<MiniScanBlock>,report:MutableList<String>):MiniBenchResult {
        var received=0
        val planned=selected.sumOf{commands(it).size}
        fun result(ok:Boolean,note:String)=MiniBenchResult(
            if(ok)MiniBenchOutcome.SPP_CONNECTED else MiniBenchOutcome.FAILED,
            (report+note+"Групп данных · $received из $planned. Списки ошибок не запрашивались.").joinToString("\n"),
            blocks=rows.toList())
        for((i,t) in selected.withIndex()){
            val prefix=(i+1).toString()+"/"+selected.size+" · "+t.title
            var id:String?=null
            val samples=mutableListOf<String>()
            val groups=commands(t)
            var clean=false
            var stage="опознавание"
            val p=t.profile
            fun row(ok:Boolean,note:String?=null)=MiniScanBlock(t.name,t.title,emptyList(),ok,
                linkOnly=true,responded=id!=null,readNote=note,ecuIdentity=id?.let{
                    (listOf(it)+samples).joinToString("\n")
                })
            fun save(ok:Boolean,note:String?=null){
                val block=row(ok,note)
                rows.add(block)
                report.add(t.key+" · "+(note?:"Групп данных "+samples.size))
                publish(block,prefix+" · "+block.summary)
                event("GM_SAMPLE_"+t.key+"_COUNT_"+samples.size)
            }
            try {
                check(groups.isNotEmpty() && wire.ready())
                event("GM_SAMPLE_START_"+t.key)
                val tested=AddressedFaultRead.read(p,port,clock,pause,active,{progress(prefix+"\n"+it)},
                    precheck=true,checkOnly=true,verifyRefusalIdle=true,gmRoster=true,
                    onIdentity={id=it},onCleanRefusal={clean=true})
                if(!tested.first || id==null){
                    save(false,"Идентификатор не подтверждён, данные не запрошены")
                    if(!clean && !tested.first)return result(false,"Остановка на проверке "+t.key)
                    continue
                }
                wire.free()
                stage="открытие"
                progress(prefix+" · "+stage)
                check(wire.sample(t,p.opening,5000)=="*2")
                wire.quiet(2900)
                for(g in groups){
                    stage="проверка перед "+g.tag
                    val status=checkNotNull(Mp3AdapterStatus.parse(wire.sample(t,"*203",2200)+"\r"))
                    check(status.busy && status.centivolts>=1000)
                    stage=g.tag
                    progress(prefix+" · "+stage)
                    val reply=wire.sample(t,g.query,3500)
                    if(reply=="*!")break
                    val hex=checkNotNull(g.parse(reply))
                    val value=if(hex.split(' ').all{it=="FF"})"все байты FF · "+hex else hex
                    samples.add(g.tag+" · "+value)
                    received++
                    publish(row(false,"Получено групп "+samples.size+" из "+groups.size),prefix+" · "+g.tag)
                }
                stage="закрытие"
                check(wire.sample(t,p.closing,3500)=="*1")
                wire.free()
                if(samples.size!=groups.size){
                    wire.quiet(900)
                    wire.free()
                    save(false,"Отказ на запросе "+groups[samples.size].tag+", получено групп "+samples.size)
                }else save(true)
            }catch(e:Exception){
                if(e is InterruptedException)Thread.currentThread().interrupt()
                save(false,"Остановка · "+stage)
                return result(false,"Опрос остановлен на "+t.key+". Готовность адаптера не подтверждена.")
            }
        }
        released()
        return result(rows.all{it.complete},"Ответы приведены в HEX. FF во всех байтах отмечено отдельно.")
    }
}
