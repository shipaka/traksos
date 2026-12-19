package ru.traksos.minidiagnostic

internal enum class Mp3Snapshot(val label:String,val addr:String,val init:String,val close:String,val groups:List<Int>){
    MR("MR · двигатель","A8","*64B_07_87_A8_F2_3E_FF_FF_FF_FF_FF_FF","*607_87_A8_F2_82_FF_FF_FF_FF_FF_FF",listOf(1,2,3,4)),
    BS("BS · тормоза","A4","*644_07_87_A4_F2_3E_FF_FF_FF_FF_FF_FF","*607_87_A4_F2_82_FF_FF_FF_FF_FF_FF",listOf(2,4)),
    GS("GS · коробка","89","*644_07_81_89_F2_3E","*607_81_89_F2_82",listOf(1,2,3));

    fun read(port:AutocomMetadataPort, clock:()->Long, pause:(Long)->Unit, active:()->Boolean,
             progress:(String)->Unit):Pair<Boolean,String>{
        val lines=mutableListOf("Actros MP3 · $label · экспериментальный снимок")
        val identity=AutocomMetadataDriver.run(port,clock,pause,active,identityOnly=true)
        if(PhoneAdapterCheck.from(identity)!=PhoneAdapterCheck.MATCH ||
            identity.observations.singleOrNull{it.key==BenchMetaKey.FIRMWARE}?.value!="3201")
            return false to "Нужен подтверждённый CDP+ 3201. Опрос блока не начат."
        fun ready()=active() && port.connected()
        fun ask(command:String, timeoutMs:Long=3500L):String{
            check(ready() && port.available()==0)
            port.send((command+"\r").toByteArray(Charsets.US_ASCII))
            val until=clock()+timeoutMs
            val buf=StringBuilder()
            while(ready() && clock()<until){
                val n=port.available()
                if(n==0){pause(10);continue}
                check(n in 1..96)
                val bytes=checkNotNull(port.receive(n))
                check(bytes.size in 1..n)
                for((i,b) in bytes.withIndex()){
                    if(b.toInt()==13){
                        check(i==bytes.lastIndex && buf.isNotEmpty())
                        pause(100)
                        check(ready() && port.available()==0)
                        return buf.toString()
                    }
                    check(b.toInt() in 32..126 && buf.length<95)
                    buf.append(b.toInt().toChar())
                }
            }
            error("timeout")
        }
        var stage="питание адаптера"
        var synced=false
        var complete=false
        var closed=false
        try{
            progress("$label · $stage")
            val supply=AutocomMetadata.parse(MetadataField.SUPPLY,ask("*203")+"\r") as? MetadataValue.Voltage
                ?: return false to "Нет подтверждённого ответа питания CDP+. Опрос блока не начат."
            lines.add("Питание на входе CDP+ · "+java.lang.String.format(java.util.Locale.ROOT,"%.2f",supply.centivolts/100.0)+" В · оценка адаптера")
            stage="открытие"
            // Actros-28: adapter acknowledgement up to 3613 ms, then ~3 s before 2103.
            val start=clock()
            val opened=ask(init,5000L)
            val elapsed=clock()-start
            if(opened!="*2")return false to lines.plus("Открытие не подтверждено · $elapsed мс. Запрос 2103 не отправлен.").joinToString("\n")
            lines.add("Адаптер подтвердил открытие · $elapsed мс с проверкой тишины")
            progress(lines.joinToString("\n")+"\nОжидание перед 2103")
            stage="пауза перед идентификацией"
            repeat(30){check(ready() && port.available()==0);pause(100)}
            fun fetch(cmd:String,echo:List<Int>):String {
                val r=ask(cmd)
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
            if(this==MR) lines.add(BrandParameterCalc.decode(key,id))
            for(i in groups){
                stage="1D0$i"
                progress(lines.joinToString("\n")+"\nЗапрос $stage")
                pause(300)
                val cmd=if(this==GS) "*608_83_89_F2_22_1D_0$i" else "*608_87_"+addr+"_F2_22_1D_0"+i+"_FF_FF_FF_FF"
                synced=false
                val hex=fetch(cmd,listOf(98,29,i))
                lines.add("$stage · $hex\n"+BrandParameterCalc.decode("$name $addr · $stage",hex))
            }
            complete=true
        } catch(e:Exception){
            lines.add("Остановка · $stage. Не получен ожидаемый ответ. Повтора нет.")
        } finally {
            if(synced && active()) closed=runCatching{ask(close)=="*1"}.getOrDefault(false)
        }
        if(!closed)lines.add("Завершение сеанса не подтверждено. Не повторяйте опрос автоматически.")
        return (complete && closed) to lines.joinToString("\n")
    }
}
