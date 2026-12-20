package ru.traksos.minidiagnostic

internal enum class Mp3Snapshot(val label:String,val addr:String,val init:String,val close:String,val groups:List<Int>){
    MR("MR · двигатель","A8","*64B_07_87_A8_F2_3E_FF_FF_FF_FF_FF_FF","*607_87_A8_F2_82_FF_FF_FF_FF_FF_FF",listOf(1,2,3,4)),
    BS("BS · тормоза","A4","*644_07_87_A4_F2_3E_FF_FF_FF_FF_FF_FF","*607_87_A4_F2_82_FF_FF_FF_FF_FF_FF",listOf(2,4)),
    GS("GS · коробка","89","*644_07_81_89_F2_3E","*607_81_89_F2_82",listOf(1,2,3));

    // Short identification sessions in recording B: TX 14274, 47540, 74614.
    val identificationInit get()=if(this==BS) "*644_07_81_A4_F2_3E" else init
    val identificationClose get()=if(this==BS) "*607_81_A4_F2_82" else close

    fun read(port:AutocomMetadataPort, clock:()->Long, pause:(Long)->Unit, active:()->Boolean,
             progress:(String)->Unit,identifyOnly:Boolean=false):Pair<Boolean,String>{
        val lines=mutableListOf("Actros MP3 · $label · "+if(identifyOnly)"проверка связи с блоком" else "экспериментальный снимок")
        val identity=AutocomMetadataDriver.run(port,clock,pause,active,identityOnly=true)
        if(PhoneAdapterCheck.from(identity)!=PhoneAdapterCheck.MATCH ||
            identity.observations.singleOrNull{it.key==BenchMetaKey.FIRMWARE}?.value!="3201")
            return false to "Нужен подтверждённый CDP+ 3201. Опрос блока не начат."
        fun ready()=active() && port.connected()
        var replyMs=0L
        fun ask(command:String, timeoutMs:Long=3500L):String{
            check(ready() && port.available()==0)
            val started=clock()
            port.send((command+"\r").toByteArray(Charsets.US_ASCII))
            var idle=0
            var previous=started
            fun elapsed():Long{
                val now=clock()
                check(now>=previous)
                previous=now
                return now-started
            }
            val buf=StringBuilder()
            while(ready() && elapsed()<timeoutMs){
                val n=port.available()
                if(n==0){if(++idle>timeoutMs/10+1)break;pause(10);continue}
                check(n in 1..96)
                val bytes=checkNotNull(port.receive(n))
                check(bytes.size in 1..n)
                for((i,b) in bytes.withIndex()){
                    if(b.toInt()==13){
                        check(i==bytes.lastIndex && buf.isNotEmpty())
                        val received=elapsed()
                        if(received>=timeoutMs)error("timeout")
                        pause(100)
                        check(ready() && port.available()==0)
                        replyMs=received
                        return buf.toString()
                    }
                    check(b.toInt() in 32..126 && buf.length<95)
                    buf.append(b.toInt().toChar())
                }
            }
            if(!ready())error("disconnected")
            error("timeout")
        }
        var stage="питание адаптера"
        var synced=false
        var complete=false
        var closed=false
        try{
            progress("$label · $stage")
            val supply=Mp3AdapterStatus.parse(ask("*203")+"\r")
                ?: return false to "Нет подтверждённого ответа питания CDP+. Опрос блока не начат."
            lines.add(supply.display()+" · $replyMs мс")
            if(supply.busy)return false to lines.plus("Адаптер уже занят. Открытие не отправлено.").joinToString("\n")
            stage="открытие"
            // Actros-28: adapter acknowledgement up to 3613 ms, then ~3 s before 2103.
            val opened=ask(if(identifyOnly) identificationInit else init,5000L)
            val elapsed=replyMs
            if(opened!="*2")return false to lines.plus("Открытие не подтверждено · $elapsed мс. Запрос 2103 не отправлен.").joinToString("\n")
            lines.add("Адаптер подтвердил открытие · $elapsed мс")
            progress(lines.joinToString("\n")+"\nОжидание перед 2103")
            stage="пауза перед идентификацией"
            repeat(30){check(ready() && port.available()==0);pause(100)}
            fun fetch(cmd:String,echo:List<Int>):String {
                val r=ask(cmd)
                lines.add("$stage · ответ за $replyMs мс")
                if(r=="*255"){
                    lines.add("$stage · *255, окончательный ответ не подтверждён.")
                    error("PENDING")
                }
                synced=true
                if(r=="*!"){
                    lines.add("$stage · отказ адаптера *! после открытия. Причина неизвестна.")
                    error("REJECTED")
                }
                require(r.matches(Regex("""\*[0-9]{1,3}( [0-9]{1,3}){6}""")))
                val v=r.drop(1).split(" ").map{it.toInt()}
                require(v.all{it in 0..255} && v.take(echo.size)==echo)
                return v.drop(echo.size).joinToString(" "){it.toString(16).uppercase().padStart(2,'0')}
            }
            stage="2103"
            val id=fetch("*608_87_"+addr+"_F2_21_03_FF_FF_FF_FF_FF",listOf(97,3))
            val key="$name $addr · 2103"
            lines.add("Блок $addr ответил · 2103 · $id")
            if(identifyOnly)lines.add("Получено эхо 61 03. Ошибки и параметры не запрашивались.")
            if(this==MR && !identifyOnly) lines.add(BrandParameterCalc.decode(key,id))
            if(!identifyOnly)for(i in groups){
                stage="1D0$i"
                progress(lines.joinToString("\n")+"\nЗапрос $stage")
                pause(200)
                stage="статус перед 1D0$i"
                synced=false
                val state=Mp3AdapterStatus.parse(ask("*203",2200L)+"\r")?:error("status")
                lines.add("Перед 1D0$i · "+state.display()+" · $replyMs мс")
                if(!state.busy)error("idle")
                stage="1D0$i"
                val cmd=if(this==GS) "*608_83_89_F2_22_1D_0$i" else "*608_87_"+addr+"_F2_22_1D_0"+i+"_FF_FF_FF_FF"
                synced=false
                val hex=fetch(cmd,listOf(98,29,i))
                lines.add("$stage · $hex\n"+BrandParameterCalc.decode("$name $addr · $stage",hex))
            }
            complete=true
        } catch(e:Exception){
            val reason=when(e.message){
                "idle"->"адаптер сообщил, что свободен. Продолжение сеанса не подтверждено"
                "status"->"неизвестный ответ на *203"
                "timeout"->"истекло время ожидания полного ответа"
                "disconnected"->"опрос отменён или связь потеряна"
                "PENDING","REJECTED"->"чтение не подтверждено"
                else->"не получен ожидаемый ответ"
            }
            lines.add("Остановка · $stage. $reason. Повтора нет.")
        } finally {
            if(synced && active()) closed=runCatching{ask(if(identifyOnly) identificationClose else close)=="*1"}.getOrDefault(false)
        }
        if(closed)lines.add("Адаптер подтвердил завершение сеанса.")
        if(!closed)lines.add("Завершение сеанса не подтверждено. Не повторяйте опрос автоматически.")
        return (complete && closed) to lines.joinToString("\n")
    }
}
