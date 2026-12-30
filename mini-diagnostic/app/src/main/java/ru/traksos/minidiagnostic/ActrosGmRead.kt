package ru.traksos.minidiagnostic

/** Read a fresh GM inventory first. No command, pin or address is derived from input. */
internal object ActrosGmRead {
    const val confirmed="ACTROS_GM_K7_CONFIRMED"
    const val inventory="*608_82_BA_F2_84_80"
    private val gm=AddressedFaultProfile.GM
    enum class Target(val profile:AddressedFaultProfile,val address:Int,val marker:Int) {
        MR(AddressedFaultProfile.MR,0xA8,0x50),
        BS(AddressedFaultProfile.BS,0xA4,0x50),
        GS(AddressedFaultProfile.GS,0x89,0x50),
        FR(AddressedFaultProfile.FR,0x02,0x50),
        GM(AddressedFaultProfile.GM,0xBA,0x84),
        INS(AddressedFaultProfile.INS,0x15,0x84),
        EAPU(AddressedFaultProfile.EAPU,0x40,0x84);

        val key get()=hex(address)
        val title get()=profile.screenName+" · "+name
        val chain get()=listOf("*20A","*201","*203",profile.opening,"*203",profile.request,profile.closing,"*203")
        fun valid():Boolean {
            if(!profile.canReadList || profile.fieldRequest!=null)return false
            val start=profile.opening.split('_')
            if(start.size<6 || start[0] !in setOf("*644","*64B") ||
                start[1]!="07" || start[3]!=key || start[4]!="F2")return false
            val header="_"+key+"_F2_"
            return profile.closing.startsWith("*607_"+start[2]+header) &&
                profile.request.contains(header) && when(marker){
                    0x50 -> profile.request.startsWith(if(this==FR)"*609_115_3_87_" else "*609_114_3_87_") &&
                        profile.request.endsWith("_F2_A1_FF_FF_FF_FF_FF_FF")
                    0x84 -> profile.request.startsWith("*608_") && profile.request.endsWith("_18_02_FF_FF")
                    else -> false
                }
        }
    }

    private fun hex(n:Int)=n.toString(16).padStart(2,'0').uppercase()
    val rosterChain get()=listOf("*20A","*201","*203",gm.opening,inventory,gm.closing,"*203")
    fun offered(v:MiniSelectedRead)=v.system==null && v.make=="Mercedes-Benz" &&
        v.model=="Actros MP3" && v.year in AddressedVehicle.mp3Years

    /** Raw CDP ASCII contains decimal bytes. Pair markers are compared as numeric values. */
    fun parse(raw:String):Map<Int,Int>? {
        if(raw.length !in 10..2048 || !raw.startsWith("*196 128 "))return null
        val b=raw.drop(1).split(' ').map{
            if(it.length !in 1..3 || it.any{c->c !in '0'..'9'} || it.length>1 && it[0]=='0')return null
            it.toInt().also{n->if(n>255)return null}
        }
        if(b.size<5 || b[2] !in 1..255 || b.size!=3+2*b[2])return null
        val pairs=linkedMapOf<Int,Int>()
        for(i in 3 until b.size step 2)if(pairs.put(b[i],b[i+1])!=null)return null
        return pairs
    }

    fun eligible(pairs:Map<Int,Int>,one:Target?):List<Target> =
        if(pairs[Target.GM.address]!=Target.GM.marker)emptyList()
        else Target.entries.filter{(one==null || one==it) && it.valid() && pairs[it.address]==it.marker}

    private class Wire(val port:AutocomMetadataPort,val now:()->Long,val pause:(Long)->Unit,val active:()->Boolean) {
        fun ready()=active() && !Thread.currentThread().isInterrupted && port.connected() && active()
        fun quiet(ms:Long) {
            val start=now()
            var ticks=0
            while(true){
                check(ready() && port.available()==0 && ready())
                val elapsed=now()-start
                check(elapsed>=0)
                if(elapsed>=ms)return
                check(++ticks<=ms/10+2)
                pause(minOf(10L,ms-elapsed))
            }
        }
        // Only inventory commands and the release check. DTC traffic uses AddressedFaultRead.
        fun ask(command:String,limit:Long):String {
            check(command in rosterChain && ready() && port.available()==0 && ready())
            val start=now()
            port.send((command+"\r").toByteArray(Charsets.US_ASCII))
            val collector=CdpJ1939RawReply()
            var room=if(command==inventory)2049 else 64
            var polls=0
            while(ready()){
                val available=port.available()
                check(available>=0 && room>0 && now()-start in 0 until limit && ready())
                if(available==0){
                    check(++polls<=limit/10+2)
                    pause(10)
                    continue
                }
                val max=minOf(available,room)
                val bytes=checkNotNull(port.receive(max))
                check(bytes.size in 1..max && now()-start in 0 until limit && ready())
                room-=bytes.size
                when(collector.feed(bytes)){
                    CdpRawReplyState.INVALID->error("BAD_FRAME")
                    CdpRawReplyState.COMPLETE->{
                        quiet(if(command==inventory)120 else 100)
                        return "*"+checkNotNull(collector.logical())
                    }
                    CdpRawReplyState.WAITING->Unit
                }
            }
            error("STOPPED")
        }
        fun free(){
            val raw=ask("*203",2200)
            val state=checkNotNull(Mp3AdapterStatus.parse(raw+"\r"))
            check(!state.busy && state.centivolts>=1000 && raw.length==7)
        }
    }

    fun run(job:Mp3Operation.Composition,port:AutocomMetadataPort,clock:()->Long,pause:(Long)->Unit,
            active:()->Boolean,event:(String)->Unit,progress:(String)->Unit,
            publish:(MiniScanBlock,String)->Unit,released:()->Unit):MiniBenchResult {
        val link=Wire(port,clock,pause,active)
        val rows=mutableListOf<MiniScanBlock>()
        val report=mutableListOf<String>()
        var stage="проверка CDP+"
        fun step(s:String){stage=s;progress(s)}
        fun result(ok:Boolean,note:String):MiniBenchResult{
            val summary=if(rows.isEmpty())"" else "\nСписков получено "+rows.count{it.complete}+
                " из "+rows.size+" попыток. Кодов "+rows.sumOf{it.codes.size}+"."
            return MiniBenchResult(if(ok)MiniBenchOutcome.SPP_CONNECTED else MiniBenchOutcome.FAILED,
                (report+note).joinToString("\n")+summary,blocks=rows.toList())
        }
        try {
            check(offered(job.truck) && Target.entries.all{it.valid()})
            step("Проверка CDP+ 3201")
            val id=AutocomMetadataDriver.run(port,clock,pause,active,identityOnly=true)
            if(PhoneAdapterCheck.from(id)!=PhoneAdapterCheck.MATCH ||
                id.observations.singleOrNull{it.key==BenchMetaKey.FIRMWARE}?.value!="3201")
                return result(false,"CDP+ 3201 не подтверждён. Запрос к машине не отправлен.")
            step("Проверка свободного адаптера")
            link.quiet(100)
            link.free()
            step("Открытие GM")
            if(link.ask(gm.opening,5000)!="*2")return result(false,"Нет подтверждения открытия GM. Перечень не запрошен.")
            step("Чтение состава машины через GM")
            val raw=link.ask(inventory,3500)
            val pairs=parse(raw)
            if(pairs==null && raw!="*!"){
                event("GM_ROSTER_INVALID")
                return result(false,if(raw=="*255")"Нет итогового ответа GM. Завершение не подтверждено."
                    else "Неполный или неожиданный ответ GM. Завершение не подтверждено. Ошибки не запрашивались.")
            }
            step("Закрытие GM и проверка адаптера")
            check(link.ask(gm.closing,3500)=="*1")
            link.free()
            if(pairs==null){
                released()
                return result(false,"Адаптер отказал в чтении перечня. Сеанс закрыт, ошибки не запрашивались.")
            }
            val group=eligible(pairs,null)
            val selected=eligible(pairs,job.one)
            event("GM_ROSTER_COUNT_"+pairs.size)
            report.add("GM сообщил блоков · "+pairs.size+". Совпало профилей · "+group.size+".")
            report.add(pairs.entries.joinToString("\n"){(a,m)->
                val target=Target.entries.firstOrNull{it.address==a}
                hex(a)+" / "+hex(m)+" · "+when{
                    target==null -> "вне этого режима"
                    target !in group -> target.name+" · исполнение не подтверждено"
                    else -> target.title
                }
            })
            if(job.inventoryOnly || selected.isEmpty()){
                released()
                return result(job.inventoryOnly,if(job.inventoryOnly)"Состав получен. Ошибки не запрашивались."
                    else "Нет совпадения с выбранным профилем или маркером GM. Опрос не начат.")
            }
            report.add("Выбрано для чтения · "+selected.size)
            for((i,target) in selected.withIndex()){
                val p=target.profile
                val prefix=(i+1).toString()+"/"+selected.size+" · "+target.title
                step(prefix+" · подключение")
                check(link.ready())
                event("GM_LIST_START_"+target.name)
                var codes:List<String>?=null
                var cleanRefusal=false
                var unrecognized=false
                fun row(complete:Boolean,note:String?=null)=MiniFaultOrigins.actros(
                    MiniScanBlock(p.name,p.screenName,codes.orEmpty(),complete,
                        refused=cleanRefusal && !unrecognized,responded=codes!=null || unrecognized,readNote=note),p)
                val (ok,detail)=AddressedFaultRead.read(p,port,clock,pause,active,{step(prefix+"\n"+it)},
                    verifyRefusalIdle=true,onList={codes=it},onUnrecognized={unrecognized=true},
                    onObservedList={observed->
                        codes=observed
                        publish(row(false),prefix+" · список получен, проверяем закрытие")
                    },onCleanRefusal={cleanRefusal=true})
                val block=row(ok,if(!ok && unrecognized)"Ответ получен, формат не подтверждён" else null)
                rows.add(block)
                report.add(target.name+" · "+block.summary+
                    if(block.codes.isEmpty())"" else "\n"+block.codes.joinToString(", "))
                publish(block,prefix+" · "+block.summary)
                event("GM_LIST_"+target.name+when{ok->"_CLOSED";cleanRefusal->"_SKIP";else->"_STOP"})
                if(!ok && !cleanRefusal)return result(false,detail+"\nОпрос остановлен. Новые адреса не запрошены.")
                // Refusals already need two idle replies in AddressedFaultRead.
                if(ok){
                    step(prefix+" · проверка свободного адаптера")
                    link.free()
                }
            }
            released()
            val full=rows.all{it.complete}
            return result(full,if(full)"Выбранные профили прочитаны. Активность кодов не определена."
                else "Опрос завершён частично. Не все блоки вернули список.")
        } catch(e:Exception) {
            if(e is InterruptedException)Thread.currentThread().interrupt()
            return result(false,"Остановка · "+stage+". Проверьте соединение и журнал. Готовность адаптера не подтверждена.")
        }
    }
}
