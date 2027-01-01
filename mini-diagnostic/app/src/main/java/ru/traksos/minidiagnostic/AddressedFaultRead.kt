package ru.traksos.minidiagnostic

// Closed set. A vehicle name, a catalog entry or a received address cannot
// construct a new wire command. Each profile binds opening, read, parser and close.
internal enum class AddressedVehicle(val make:String,val model:String,val year:Int) {
    ACTROS_MP3_2013("Mercedes-Benz","Actros MP3",2013);
    override fun toString()="$make $model · $year"

    companion object {
        val mp3Years=2009..2013
        fun profiles(make:String?,model:String?,year:Int?):List<AddressedFaultProfile>{
            // The profile records the source vehicle. Keep the actual year in MiniSelectedRead.
            if(year==null || year !in mp3Years)return emptyList()
            val exact=entries.singleOrNull { it.make==make && it.model==model }?:return emptyList()
            return AddressedFaultProfile.entries.filter{it.vehicle==exact && it.fieldRequest==null}
        }
        fun fieldProfiles(make:String?,model:String?,year:Int?):List<AddressedFaultProfile>{
            val base=profiles(make,model,year)
            if(base.isEmpty())return emptyList()
            return base.filter{it.canReadList}+
                AddressedFaultProfile.entries.filter{it.fieldRequest!=null && !it.archiveOnly && it.vehicle==base.first().vehicle}
        }
    }
}

internal enum class AddressedFaultProfile(
    val vehicle:AddressedVehicle, val label:String, val opening:String, val closing:String,
    private val format:CdpActrosMp3RecordedReply.Profile,
    val fieldRequest:String?=null
) {
    // First list requests in original captures A 56072/66418 and B 16310/48924/76554/134220.
    MR(AddressedVehicle.ACTROS_MP3_2013,"MR · двигатель · A8",Mp3Snapshot.MR.init,Mp3Snapshot.MR.close,CdpActrosMp3RecordedReply.Profile.MR),
    BS(AddressedVehicle.ACTROS_MP3_2013,"BS · тормоза · A4",Mp3Snapshot.BS.init,Mp3Snapshot.BS.close,CdpActrosMp3RecordedReply.Profile.BS),
    GS(AddressedVehicle.ACTROS_MP3_2013,"GS · коробка · 89",Mp3Snapshot.GS.init,Mp3Snapshot.GS.close,CdpActrosMp3RecordedReply.Profile.GS),
    FR(AddressedVehicle.ACTROS_MP3_2013,"FR · 02","*64B_07_87_02_F2_3E_FF_FF_FF_FF_FF_FF","*607_87_02_F2_82_FF_FF_FF_FF_FF_FF",CdpActrosMp3RecordedReply.Profile.FR),
    // A 40330, B 145782 and B 69578. Counted 58 replies, no session escalation.
    GM(AddressedVehicle.ACTROS_MP3_2013,"GM · BA","*644_07_81_BA_F2_3E","*607_81_BA_F2_82",CdpActrosMp3RecordedReply.Profile.GM),
    INS(AddressedVehicle.ACTROS_MP3_2013,"INS · 15","*644_07_81_15_F2_3E","*607_81_15_F2_82",CdpActrosMp3RecordedReply.Profile.INS),
    // B 161632 / 162370 / 165488. Read list only. No follow-up detail or erase.
    EAPU(AddressedVehicle.ACTROS_MP3_2013,"EAPU · 40","*644_07_80_40_F2_01_3E","*607_80_40_F2_01_82",CdpActrosMp3RecordedReply.Profile.EAPU),
    // Only the F186 probe and close below may be sent. List formats are archive references.
    SUSPENSION(AddressedVehicle.ACTROS_MP3_2013,"ЭБУ 91 · назначение уточняется · только связь","*644_07_81_91_F2_3E","*607_81_91_F2_82",CdpActrosMp3RecordedReply.Profile.SUSPENSION),
    FM(AddressedVehicle.ACTROS_MP3_2013,"FM · 3D · только связь","*644_07_81_3D_F2_3E","*607_81_3D_F2_82",CdpActrosMp3RecordedReply.Profile.FM),
    // USB 28 Dec. MR / GM below select only the list layout.
    // 07 and 98 have a matching close for ID only. 1A and 32 are archive-only.
    // Never close another target using the BA command in the multi-block trace.
    ECU_07(AddressedVehicle.ACTROS_MP3_2013,"ЭБУ 07 · только связь","*64B_07_81_07_F2_3E","*607_81_07_F2_82",CdpActrosMp3RecordedReply.Profile.MR,"*609_114_3_87_07_F2_A1_FF_FF_FF_FF_FF_FF"),
    ECU_97(AddressedVehicle.ACTROS_MP3_2013,"ЭБУ 97 · вероятно MSF","*644_07_81_97_F2_3E","*607_81_97_F2_82",CdpActrosMp3RecordedReply.Profile.GM,"*608_84_97_F2_18_02_FF_FF"),
    ECU_98(AddressedVehicle.ACTROS_MP3_2013,"ЭБУ 98 · только связь","*644_07_81_98_F2_3E","*607_81_98_F2_82",CdpActrosMp3RecordedReply.Profile.GM,"*608_84_98_F2_18_02_FF_FF"),
    ECU_1A(AddressedVehicle.ACTROS_MP3_2013,"ЭБУ · 1A","*644_07_81_1A_F2_3E","",CdpActrosMp3RecordedReply.Profile.GM,"*608_84_1A_F2_18_02_FF_FF"),
    ECU_9D(AddressedVehicle.ACTROS_MP3_2013,"ЭБУ 9D · вероятно отопитель","*644_07_81_9D_F2_3E","*607_81_9D_F2_82",CdpActrosMp3RecordedReply.Profile.GM,"*608_84_9D_F2_18_02_FF_FF"),
    ECU_A1(AddressedVehicle.ACTROS_MP3_2013,"ЭБУ · A1","*64B_07_81_A1_F2_3E","*607_81_A1_F2_82",CdpActrosMp3RecordedReply.Profile.MR,"*609_114_3_87_A1_F2_A1_FF_FF_FF_FF_FF_FF"),
    ECU_13(AddressedVehicle.ACTROS_MP3_2013,"ЭБУ 13 · возможен модуль двери пассажира","*644_07_81_13_F2_3E","*607_81_13_F2_82",CdpActrosMp3RecordedReply.Profile.GM,"*608_84_13_F2_18_02_FF_FF"),
    ECU_20(AddressedVehicle.ACTROS_MP3_2013,"ЭБУ 20 · возможен модуль двери водителя","*644_07_81_20_F2_3E","*607_81_20_F2_82",CdpActrosMp3RecordedReply.Profile.GM,"*608_84_20_F2_18_02_FF_FF"),
    ECU_91(AddressedVehicle.ACTROS_MP3_2013,"ЭБУ 91 · задний модуль или подвеска","*644_07_80_91_F2_02_3E_01","*607_80_91_F2_01_82",CdpActrosMp3RecordedReply.Profile.GM,"*608_80_91_F2_04_18_02_FF_FF"),
    ECU_3D(AddressedVehicle.ACTROS_MP3_2013,"Передний модуль · 3D","*644_07_81_3D_F2_3E","*607_81_3D_F2_82",CdpActrosMp3RecordedReply.Profile.GM,"*608_84_3D_F2_18_02_FF_FF"),
    ECU_32(AddressedVehicle.ACTROS_MP3_2013,"ЭБУ 32 · вероятно ZDS","*644_07_80_32_F2_02_3E_01","",CdpActrosMp3RecordedReply.Profile.GM,"*608_80_32_F2_04_18_02_FF_FF");

    val archiveOnly:Boolean get()=closing.isEmpty()
    val canReadList:Boolean get()=when(this){
        MR,BS,GS,FR,GM,INS,EAPU->true
        SUSPENSION,FM,ECU_07,ECU_98,ECU_1A,ECU_32->false
        ECU_97,ECU_9D,ECU_A1,ECU_13,ECU_20,ECU_91,ECU_3D->true
    }

    fun screenCodes(raw:String)=decodedCodes(raw)?.map{"Код $it"}.orEmpty()

    val request get()=fieldRequest ?: format.request
    private fun decodedCodes(raw:String):List<String>? {
        if(fieldRequest==null)return CdpActrosMp3RecordedReply.parseAddressed(format,raw)?.codes
        val b=listWords(raw)?.map{it.toInt()} ?: return null
        if(b.size<2)return null
        val hex=format.width==3
        val size=if(hex)3 else 4
        if(hex && (b[0]!=88 || b.size!=2+b[1]*3))return null
        if(!hex && (b[1]!=225 || b[0]!=b.size || (b.size-2)%4!=0))return null
        val codes=b.drop(2).chunked(size).map{row->
            if(!hex && (row[0]>99 || row[1]>99))return null
            row.take(2).joinToString(""){it.toString(if(hex)16 else 10).uppercase().padStart(2,'0')}
        }
        return codes.takeIf{"0000" !in it && "FFFF" !in it && it.distinct().size==it.size}
    }
    private fun listWords(raw:String):List<String>? {
        // The archive may contain lists from another opening. A wire read has its own gate.
        if(!canReadList && fieldRequest==null)return null
        // *88 0 is a complete five-character empty reply only for a matching profile.
        val minLength=if(format.width==3)5 else 6
        if(raw.length !in minLength until CdpActrosMp3RecordedReply.LIST_BYTES || !raw.startsWith('*'))return null
        // Avoid recursive regex matching on long decimal lists.
        val words=raw.drop(1).split(' ')
        if(words.any{word->word.length !in 1..3 || (word.length>1 && word[0]=='0') ||
                word.any{it !in '0'..'9'} || word.toInt()>255})return null
        return words
    }

    // Only the envelope can be trusted here. A duplicate or unrecognised code
    // is never a successful read and must not be reported as an empty list.
    fun undecodableList(raw:String):Boolean {
        val words=listWords(raw) ?: return false
        if(words.size<=2)return false
        val framed=when(format.width){
            3 -> words[0]=="88" && words.size==2+3*words[1].toInt()
            4,5 -> words[1]=="225" && words[0].toInt()==words.size && (words.size-2)%format.width==0
            else -> false
        }
        return framed && decodedCodes(raw)==null
    }

    fun summary(raw:String,complete:Boolean=true):String? {
        if(listWords(raw)==null)return null
        val codes=decodedCodes(raw)?:return null
        if(!complete && codes.isEmpty())
            return label+"\nСеанс прерван. Отсутствие ошибок не подтверждено."
        val prefix=if(complete)"" else "Частичный результат. Сеанс не завершён.\n"
        return label+"\n"+prefix+if(codes.isEmpty())"Блок вернул пустой список."
            else (if(format.width==3)"Коды HEX · " else "Коды из списка · ")+codes.joinToString(", ")+"\nАктивность кодов не определена."
    }
}

// One selected ECU per operation. The caller owns the physical Bluetooth link.
internal object AddressedFaultRead {
    // actros 40404..40630, b 145860..145994. No arbitrary service or target.
    private val gmDetails=mapOf(
        "9714" to "*608_83_BA_F2_17_97_14",
        "4044" to "*608_83_BA_F2_17_40_44", "4144" to "*608_83_BA_F2_17_41_44",
        "1023" to "*608_83_BA_F2_17_10_23", "B223" to "*608_83_BA_F2_17_B2_23",
        "A061" to "*608_83_BA_F2_17_A0_61", "7044" to "*608_83_BA_F2_17_70_44",
        "7144" to "*608_83_BA_F2_17_71_44", "1540" to "*608_83_BA_F2_17_15_40")
    fun gmSearchCommands()=gmDetails.values.toList()
    fun gmRequests(reply:String,include9714:Boolean=true):List<Pair<String,String>> {
        val gm=AddressedFaultProfile.GM
        if(gm.summary(reply)==null)return emptyList()
        return gm.screenCodes(reply).map{it.removePrefix("Код ")}.mapNotNull{code->
            if(code=="9714" && !include9714)null else gmDetails[code]?.let{code to it}
        }.take(5)
    }
    fun gmRecord(text:String,code:String):String? =
        detailBytes(text,code,9)?.let{"GM · запись HEX "+it}

    fun detailBytes(text:String,code:String,width:Int):String? {
        val fields=text.split(' ')
        if(fields.size!=width+2 || fields.take(2)!=listOf("*87","1"))return null
        val b=fields.drop(2).map{word->
            val x=word.toIntOrNull() ?: return null
            if(x !in 0..255 || word!=x.toString())return null
            x.toString(16).uppercase().padStart(2,'0')
        }
        if(b[0]+b[1]!=code)return null
        return b.joinToString(" ")
    }

    // Socket and storage failures may both prepend markers before finish() takes 300 chars.
    fun journalDetail(text:String)=text.takeLast(300-"SPP_CLOSE_UNCONFIRMED JOURNAL_LIMIT ".length)

    fun read(profile:AddressedFaultProfile,port:AutocomMetadataPort,clock:()->Long,pause:(Long)->Unit,
             active:()->Boolean,progress:(String)->Unit,precheck:Boolean=false,checkOnly:Boolean=false,
             verifyRefusalIdle:Boolean=false,onList:(List<String>)->Unit={},onUnrecognized:()->Unit={},
             gmExtended:Boolean=false,onObservedList:(List<String>)->Unit={},onIdentity:(String)->Unit={},
             gmRoster:Boolean=false,rosterDetails:Boolean=false,held:Boolean=false,
             onDetails:(Int,Int)->Unit={_,_->},onCleanRefusal:()->Unit={}):Pair<Boolean,String>{
        require(!gmRoster || !gmExtended)
        require(!held || !gmRoster && precheck && checkOnly!=profile.canReadList &&
            (verifyRefusalIdle || checkOnly))
        require(!rosterDetails || (gmRoster && !checkOnly && verifyRefusalIdle && profile.canReadList))
        val a1Wait=gmRoster && !checkOnly && profile==AddressedFaultProfile.ECU_A1
        require(!a1Wait || (precheck && !checkOnly && verifyRefusalIdle))
        require(!gmExtended || (profile==AddressedFaultProfile.GM && !checkOnly))
        val records=mutableMapOf<String,String>()
        require(!checkOnly || precheck)
        require(!verifyRefusalIdle || !checkOnly || gmRoster)
        if(profile.archiveOnly)return false to "Этот адрес доступен только в архиве."
        if(!profile.canReadList && !checkOnly)return false to "Для этого блока доступна только проверка связи."
        if(profile.fieldRequest!=null && !precheck)return false to "Сначала требуется опознавание блока."
        val identity=AutocomMetadataDriver.run(port,clock,pause,active,identityOnly=true)
        if(PhoneAdapterCheck.from(identity)!=PhoneAdapterCheck.MATCH ||
            identity.observations.singleOrNull{it.key==BenchMetaKey.FIRMWARE}?.value!="3201")
            return false to "CDP+ 3201 не подтверждён. Опрос блока не начат."
        val lines=mutableListOf(profile.vehicle.make+" "+profile.vehicle.model,profile.label)
        var stage="проверка адаптера"
        var previous=-1L
        var attempted=false
        var closed=false
        var decoded=false
        var released=false
        var listReply:String?=null
        // Keep the outcome and first measurements together in the journal's
        // bounded tail. Only finished exchanges count, never infer KL15.
        var elapsedMs:Long?=null
        var openedMs:Long?=null
        var firstQueryMs:Long?=null
        var supply:String?=null
        var probe="нет подтверждения"
        var listState="не запрошен"
        var evidence:String?=null
        fun finish(ok:Boolean):Pair<Boolean,String>{
            val digest=buildList<String> {
                add(profile.name+" · "+(supply?:"питание неизвестно"))
                openedMs?.let{add("открытие $it мс")}
                firstQueryMs?.let{add("первый опрос $it мс")}
                if(precheck)add("проверка · $probe")
                add("список · $listState")
                if(!ok)add("этап · $stage")
                if(attempted && !closed)add("закрытие не подтверждено")
                evidence?.let{add(it)}
                add("зажигание неизвестно")
            }.joinToString(" / ")
            return ok to (lines+digest).joinToString("\n")
        }
        fun now():Long {
            val t=clock()
            check(t>=0 && t>=previous)
            previous=t
            return t
        }
        fun ready()=active() && port.connected() && active()
        fun quiet(ms:Long) {
            val start=now()
            var ticks=0
            while(true){
                check(ready())
                val waiting=port.available()
                if(waiting>0)evidence="лишние данные после ответа"
                check(waiting==0 && ready())
                val left=ms-(now()-start)
                if(left<=0){check(ready());return}
                check(++ticks<=ms/20+2)
                pause(minOf(left,20L))
            }
        }
        fun exchange(cmd:String,limit:Long):String {
            check(ready() && port.available()==0 && ready())
            val start=now()
            check(ready())
            if(cmd==profile.opening)attempted=true
            port.send((cmd+"\r").toByteArray(Charsets.US_ASCII))
            val collector=CdpJ1939RawReply()
            var room=if(cmd==profile.request)CdpActrosMp3RecordedReply.LIST_BYTES else 256
            var idle=0
            var received=0
            fun withinDeadline():Long {
                val elapsed=now()-start
                if(elapsed>=limit){
                    evidence=if(received==0)"тайм-аут ${elapsed} мс без полученных байтов"
                        else "тайм-аут ${elapsed} мс · получено байт $received"
                    error("timeout")
                }
                return elapsed
            }
            while(ready()){
                withinDeadline()
                val n=port.available()
                withinDeadline()
                check(ready() && n>=0)
                if(room<=0){
                    evidence="кадр без окончания · лимит $received байт"
                    error("size")
                }
                if(n==0){check(++idle<=limit/10+1);pause(10);continue}
                val max=minOf(n,room)
                val chunk=checkNotNull(port.receive(max))
                received+=chunk.size
                withinDeadline()
                check(ready() && chunk.size in 1..max)
                room-=chunk.size
                when(collector.feed(chunk)){
                    CdpRawReplyState.INVALID->{
                        evidence="неверный кадр · получено байт $received"
                        error("frame")
                    }
                    CdpRawReplyState.WAITING->Unit
                    CdpRawReplyState.COMPLETE->{
                        val elapsed=withinDeadline()
                        quiet(100)
                        check(ready())
                        elapsedMs=elapsed
                        lines.add("$stage · $elapsed мс")
                        val reply="*"+checkNotNull(collector.logical())
                        if(reply=="*!")evidence="отказ · $stage · $elapsed мс"
                        return reply
                    }
                }
            }
            error("inactive")
        }
        fun status():Mp3AdapterStatus {
            val s=checkNotNull(Mp3AdapterStatus.parse(exchange("*203",2200)+"\r"))
            lines.add(s.display())
            check(s.centivolts>0 && (!(gmRoster || held) || s.centivolts>=1000))
            if(supply==null)supply=java.lang.String.format(java.util.Locale.ROOT,"%.2f В",s.centivolts/100.0)
            return s
        }
        // A skipped block needs two idle observations after a confirmed close
        // or explicit open rejection. No timeout or ambiguous frame qualifies.
        fun verifyIdleAfterSkip(openRejected:Boolean=false) {
            if(!verifyRefusalIdle && !held)return
            stage="контроль освобождения адаптера"
            if(status().busy)return
            quiet(900)
            if(status().busy)return
            check(ready() && port.available()==0 && ready())
            if(openRejected)attempted=false
            lines.add(if(openRejected)"Открытие отклонено. Адаптер свободен." else "Закрытие и свободный адаптер подтверждены.")
            onCleanRefusal()
        }
        try {
            progress(lines.joinToString("\n"))
            if(status().busy){
                lines.add("Адаптер занят. Опрос не начат.")
                return finish(false)
            }
            if(precheck){
                val plan=AddressedPrecheck.forProfile(profile)
                fun stop(reason:String):Pair<Boolean,String>{
                    lines.add("$stage · $reason. Список не запрашивался.")
                    if(attempted)lines.add("Закрытие предварительного опроса не подтверждено.")
                    return finish(false)
                }
                stage=plan.labels.first()
                progress(lines.plus(stage).joinToString("\n"))
                attempted=true
                val open=exchange(plan.opening,5000)
                if(open!="*2"){
                    if(open=="*!"){
                        probe="отказ при открытии"
                        verifyIdleAfterSkip(true)
                    }
                    return stop(if(open=="*!")"Отказ адаптера" else "Открытие не подтверждено")
                }
                openedMs=elapsedMs
                quiet(2900)
                var first:String?=null
                var differentProbe=false
                for(i in 1..plan.copies){
                    stage=plan.labels[i]
                    progress(lines.plus(stage).joinToString("\n"))
                    val raw=exchange(plan.query,3500)
                    if(i==1)firstQueryMs=elapsedMs
                    if(raw=="*!"){
                        probe="отказ адаптера на опросе $i"
                        lines.add("$stage · отказ адаптера")
                        stage=plan.labels[plan.copies+1]
                        attempted=exchange(plan.closing,3500)!="*1"
                        if(!attempted)verifyIdleAfterSkip()
                        return stop(if(attempted)"Нет подтверждения" else "Предварительный сеанс закрыт")
                    }
                    if(!plan.accepts(raw))return stop(if(raw=="*255")"Нет итогового ответа" else "Ответ не соответствует запросу")
                    if(first!=null && raw!=first){
                        if(!verifyRefusalIdle || profile!=AddressedFaultProfile.MR || plan.copies!=2 || i!=2)
                            return stop("Ответы блока различаются")
                        differentProbe=true
                    }
                    first=raw
                }
                probe=if(differentProbe)"Ответы блока различаются" else "блок ответил"
                if(differentProbe)onUnrecognized()
                stage=plan.labels[plan.copies+1]
                if(exchange(plan.closing,3500)!="*1")return stop("Нет подтверждения")
                attempted=false
                stage=plan.labels[plan.copies+2]
                if(status().busy)return stop("Адаптер занят")
                // 100 ms quiet guard above plus 900 ms. USB interval varies by session.
                quiet(900)
                stage=plan.labels.last()
                if(status().busy)return stop("Адаптер занят")
                check(ready() && port.available()==0 && ready())
                lines.add("Предварительный опрос завершён")
                if(differentProbe){
                    lines.add("Ответы блока различаются. Список не запрашивался. Сеанс закрыт, адаптер свободен.")
                    onCleanRefusal()
                    return finish(false)
                }
                // A1 has no part-number reply. In the roster flow require the observed
                // 21 03 variant before attempting the existing standalone list request.
                val identified=if(gmRoster && profile==AddressedFaultProfile.ECU_A1 &&
                    first!="*97 3 7 255 255 255 255") null else plan.identity(first ?: return finish(false))
                if(identified!=null){
                    lines.add(identified)
                    try{onIdentity(identified)}catch(_:Exception){/* presentation only */}
                }else if(profile.fieldRequest!=null){
                    probe="исполнение не подтверждено"
                    lines.add("Блок ответил, исполнение не подтверждено. Сеанс закрыт, список не запрашивался.")
                    onUnrecognized()
                    if(verifyRefusalIdle || held)onCleanRefusal()
                    return finish(false)
                }
                if(checkOnly){
                    lines.add("Блок ответил. Сеанс закрыт, адаптер свободен. Список ошибок не запрашивался.")
                    return finish(true)
                }
                progress(lines.joinToString("\n"))
            }
            stage="открытие"
            val ack=exchange(profile.opening,5000)
            if(ack!="*2"){
                if(ack=="*!")verifyIdleAfterSkip(true)
                lines.add(if(ack=="*!")"Адаптер отказал при открытии." else "Открытие не подтверждено.")
            }else{
                if(!precheck)openedMs=elapsedMs
                stage="статус после открытия"
                progress(lines.plus("Ожидание статуса адаптера").joinToString("\n"))
                quiet(2900)
                if(!status().busy)lines.add("Адаптер свободен. Запрос списка не отправлен.")
                else {
                    if(a1Wait){
                        // C 60164–60182. Adapter counter for the active K channel, not an ECU reply.
                        // A1's exact 21 03, first close, idle checks and second opening precede this.
                        stage="порог ожидания A1"
                        progress(lines.plus(stage).joinToString("\n"))
                        if(exchange(ActrosGmRead.a1Counter,2200)!="*80"){
                            lines.add("Порог ожидания A1 не подтверждён. Список не запрашивался.")
                            return finish(false)
                        }
                    }
                    stage="список ошибок"
                    listState="нет подтверждения"
                    val reply=exchange(profile.request,3500)
                    val summary=profile.summary(reply)
                    decoded=summary!=null
                    val unreadable=verifyRefusalIdle && !decoded && profile.undecodableList(reply)
                    listState=when {
                        decoded -> "получен"
                        reply=="*!" -> "отказ адаптера"
                        unreadable -> "записи не расшифрованы"
                        else -> "нет подтверждения"
                    }
                    if(decoded){
                        listReply=reply
                        // A validated nonempty list may survive link cancellation during
                        // optional details or closing. It is not a completed read yet.
                        val observed=profile.screenCodes(reply)
                        if(observed.isNotEmpty()){
                            try{onObservedList(observed)}catch(_:Exception){/* UI must not interrupt closing. */}
                        }
                    }else lines.add(when{
                        reply=="*!"->"Адаптер отказал при чтении списка."
                        reply=="*255"->"Получен промежуточный ответ. Итог неизвестен."
                        unreadable->"Список получен, записи не расшифрованы. Сохраните журнал."
                        else->"Формат списка не подтверждён. Сохраните журнал."
                    })
                    if(unreadable)onUnrecognized()
                    if(decoded && (rosterDetails || !gmRoster && (gmExtended || (precheck && profile.fieldRequest!=null)))){
                        val gmDetail=gmExtended || rosterDetails && profile==AddressedFaultProfile.GM
                        val details=if(gmDetail)gmRequests(reply)
                            else if(rosterDetails)ActrosRecordedDetails.group(profile,reply)
                            else ActrosRecordedDetails.requests(profile,reply)
                        if(rosterDetails)onDetails(0,details.size)
                        val target=if(gmDetail)"GM" else profile.name.removePrefix("ECU_")
                        for((code,command) in details){
                            stage="подробности $target · $code"
                            progress(lines.plus(stage).joinToString("\n"))
                            val raw=exchange(command,3500)
                            if(raw=="*!"){
                                lines.add("$target · подробности недоступны для $code")
                                break
                            }
                            val record=if(gmDetail)gmRecord(raw,code)
                                else ActrosRecordedDetails.record(profile,code,raw)
                            if(record==null || rosterDetails && !ActrosRecordedDetails.matchesEntry(reply,code,raw)){
                                lines.add("Ответ $target не подтверждён для $code")
                                error("ACTROS_DETAIL_MISMATCH")
                            }
                            records["Код "+code]=record
                            if(rosterDetails){
                                onDetails(records.size,details.size)
                                onObservedList(profile.screenCodes(reply).map{line->line+records[line]?.let{"\n"+it}.orEmpty()})
                            }
                            lines.add(code+" · "+record)
                        }
                    }
                    // Never write on ambiguous input or after a pending response.
                    if(decoded || reply=="*!" || unreadable){
                        stage="завершение"
                        closed=exchange(profile.closing,3500)=="*1"
                        if(closed && !decoded)verifyIdleAfterSkip()
                        if(closed && decoded && held){
                            // The addressed *607_xx ACK alone does not release a shared SPP socket.
                            stage="готовность адаптера после закрытия"
                            progress(stage)
                            released=!status().busy && ready() && port.available()==0 && ready()
                        }
                    }
                }
            }
        }catch(_:Exception){
            lines.add("Остановка · $stage. Проверьте журнал и связь с адаптером.")
        }
        val complete=decoded && closed && (!held || released)
        if(held && closed && decoded && !released)
            lines.add("Готовность адаптера после закрытия не подтверждена. Опрос остановлен.")
        listReply?.let{reply->onList(profile.screenCodes(reply).map{code->code+records[code]?.let{"\n"+it}.orEmpty()});profile.summary(reply,complete)?.let{lines.add(it)}}
        if(attempted && !closed)lines.add("Завершение не подтверждено. Повторный опрос не выполняется.")
        if(closed)lines.add("Завершение подтверждено.")
        return finish(complete)
    }

    fun run(op:Mp3Operation.Faults,port:AutocomMetadataPort,clock:()->Long,pause:(Long)->Unit,
            active:()->Boolean,progress:(String)->Unit,publish:(MiniScanBlock,String)->Unit,
            turn:MiniSppInbox.Turn?):MiniBenchResult {
        require(turn==null || op.canReuseLink)
        val profile=op.profile
        var refusal=false
        var unrecognized=false
        var codes:List<String>?=null
        var identity:String?=null
        fun row(values:List<String>,complete:Boolean)=MiniFaultOrigins.actros(
            MiniScanBlock(profile.name,profile.screenName,values,complete,refused=refusal && !unrecognized,
                linkOnly=op.checkOnly,responded=complete || values.isNotEmpty() || codes!=null ||
                    unrecognized || identity!=null,ecuIdentity=identity),profile)
        val (ok,detail)=read(profile,port,clock,pause,active,progress,op.precheck,op.checkOnly,
            op.verifyRefusalIdle,onList={codes=it},onUnrecognized={unrecognized=true},
            gmExtended=profile==AddressedFaultProfile.GM && !op.checkOnly,held=turn!=null,
            onIdentity={identity=it},onObservedList={values->
                publish(row(values,false),profile.screenName+" · список получен, завершение связи")
            },onCleanRefusal={refusal=true})
        // Both skip paths have already seen two free statuses. A successful
        // list has an explicit final status, a link-only check has two.
        if(turn!=null && (ok || refusal))turn.actrosReleased()
        return MiniBenchResult(if(ok)MiniBenchOutcome.SPP_CONNECTED else MiniBenchOutcome.FAILED,
            detail,addressedCleanRefusal=refusal,blocks=listOf(row(codes.orEmpty(),ok)))
    }
}

// Preserve distinct user choices, including the identity-only short BS opening.
internal sealed class Mp3Operation {
    data class Composition(val truck:MiniSelectedRead,val inventoryOnly:Boolean,
                           val one:ActrosGmRead.Target?=null,val extended:Boolean=false,
                           val identifyAll:Boolean=false,val details:Boolean=false,
                           val samples:Boolean=false):Mp3Operation(){
        init {
            require(ActrosGmRead.offered(truck) && !(inventoryOnly && one!=null))
            require(!extended || (!inventoryOnly && one==null))
            require(!details || extended && !samples)
            require(!samples || (!identifyAll && !extended && !inventoryOnly && one==null))
            require(!identifyAll || (!inventoryOnly && !extended && one==null))
        }
        val title get()=when {
            inventoryOnly -> "Только состав машины"
            identifyAll -> "Опознать блоки · до 16"
            details -> "Ошибки и подробности · до 14 блоков"
            samples -> "Снимок данных · до 7 блоков"
            extended -> "Расширенный опрос · до 14 блоков"
            one!=null -> if(one.linkOnly)one.title else "Ошибки · "+one.title
            else -> "Ошибки доступных блоков · до 7"
        }
        val label get()=truck.label+" · GM · "+title
        fun events()=listOf(ActrosGmRead.confirmed,"GM_YEAR_"+truck.year,
            when {
                inventoryOnly -> "GM_INVENTORY_ONLY"
                identifyAll -> "GM_IDENTIFY_ALL"
                details -> "GM_LISTS_DETAILS"
                samples -> "GM_SAMPLE_GROUPS"
                extended -> "GM_LISTS_EXTENDED"
                one!=null && one.linkOnly -> "GM_LINK_"+one.name
                else -> "GM_LISTS_"+(one?.name ?: "MATCHED")
            })
        fun matches(events:List<String>,selection:String)=events==events() && selection==label
    }
    data class Snapshot(val block:Mp3Snapshot,val onlyIdentity:Boolean):Mp3Operation()
    data class Faults(val profile:AddressedFaultProfile,val precheck:Boolean=false,val checkOnly:Boolean=false,val verifyRefusalIdle:Boolean=false):Mp3Operation(){
        init { require(!checkOnly || precheck); require(!verifyRefusalIdle || !checkOnly) }
        val canReuseLink get()=precheck && !profile.archiveOnly && checkOnly!=profile.canReadList &&
            verifyRefusalIdle==profile.canReadList && (profile.canReadList || profile.fieldRequest!=null)
    }
}
