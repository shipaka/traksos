package ru.traksos.minidiagnostic

/** Separate UDS request per physical address. A new opening never inherits a
 * positive ID, a diagnostic response, or a channel from a preceding ECU. */
internal class MiniUdsSession private constructor(
    private val plan:MiniDriverPlan, private val step:MiniDriverStep.Uds
):MiniCatalogSession {
    private val profile=step.target
    override val title=profile.title
    override val prefix="UDS500"
    override val label=if(plan.block==null)plan.title+" · "+title else plan.title
    override val events=listOf(CONFIRMED,step.id,if(plan.block==null)"UDS500_GROUP" else "UDS500_SINGLE")
    override fun matches(selection:List<String>,vehicle:String)=
        selection==events && vehicle==label && eligible(plan,step)

    override fun run(ask:(String,Long)->String,event:(String)->Unit):MiniBenchResult {
        require(matches(events,label))
        if(profile.wwh)return MiniChinaCan.run(step,ask,event)
        val channel=profile.tx+" → "+profile.rx+" · 500 кбит/с"
        var did=profile.did
        var identified=false
        var refused=false
        var table:MercedesCanOem.Table?=null
        fun result(outcome:MiniBenchOutcome,note:String,lost:Boolean=false):MiniBenchResult {
            val complete=outcome==MiniBenchOutcome.SPP_CONNECTED
            val codes=table?.codes.orEmpty()
            val row=MiniScanBlock(step.id,title,codes,complete,refused=refused,
                responded=identified || refused,readNote=if(complete)null else note,
                ecuIdentity=if(identified && !profile.traxon && profile.daily==null)"UDS · "+didName(did)+" · ответ получен" else null,
                origins=codes.mapIndexed{i,code->MiniFaultOrigin(step.id,i,code,
                    if(profile.traxon)"ZF TraXon · 19 02 08" else "UDS · 19 02 FF",channel,null)})
            val message=(listOf(title+" · "+channel,note)+codes).joinToString("\n")
            return MiniBenchResult(outcome,message,transportIssue=lost,
                addressedCleanRefusal=refused && !lost && !complete,blocks=listOf(row))
        }
        fun send(command:String,timeout:Long=3500L):String {
            if(Thread.currentThread().isInterrupted)throw InterruptedException()
            return ask(command,timeout).also{raw->
                check(raw.length in 2..16384 && raw.first()=='*' && raw.all{it in ' '..'~'})
            }
        }
        fun close(outcome:MiniBenchOutcome,note:String):MiniBenchResult {
            if(send("*607")!="*1" || !idle.matches(send("*203")))
                return result(MiniBenchOutcome.FAILED,"Закрытие канала не подтверждено. Опрос остановлен.",true)
            event(step.id+"_CLOSED")
            return result(outcome,note)
        }
        fun problem(raw:String,sid:Int):MiniBenchResult? {
            if(raw=="*255" || raw=="*!")return close(MiniBenchOutcome.SPP_NO_ECU_DATA,
                if(sid==0x22)"Нет ответа на первый запрос. Ошибки не запрашивались." else "Блок не вернул список ошибок.")
            val nrc=negative.matchEntire(raw)?.groupValues ?: return null
            if(nrc[1].toInt()!=sid || nrc[2].toInt() !in 1..255)return null
            val reason=nrc[2].toInt()
            if(reason==0x78)return result(MiniBenchOutcome.FAILED,"Блок ожидает завершения запроса. Опрос остановлен.",true)
            refused=true
            return close(MiniBenchOutcome.FAILED,"Отказ UDS · NRC "+reason.toString(16).uppercase().padStart(2,'0'))
        }
        return try {
            // Same version and idle gates as the manual 668 driver. Renault and
            // Volvo use the two-pass CDP+ preparation from the F2 profiles.
            if(profile.tester=="F1" || profile.traxon){
                check(send("*20A")=="*CDP+" && send("*201") in versions && idle.matches(send("*203")))
            }else{
                val serial=ScaniaS6.AdapterIdentity()
                var version=""
                repeat(2){pass->
                    check(idle.matches(send("*203")))
                    if(pass==0)check(send("*20A")=="*CDP+")
                    check(serial.accepts(send("*200")))
                    val firmware=send("*201")
                    check(firmware in versions && (pass==0 || firmware==version))
                    version=firmware
                    check(send("*60b")=="*128" && send("*60bc")=="*121")
                }
            }
            event(step.id+"_OPEN")
            var raw=send(profile.opening,12000L)
            if(profile.traxon){
                // EOL queries 19 02 08 directly. Never send the generic ID,
                // fallback or FF-mask read on this line.
                problem(raw,0x19)?.let{return it}
                val dtcs=MiniUdsTraxon.parse(raw) ?: return close(MiniBenchOutcome.FAILED,
                    "Нет полного ответа 59 02 для подтверждённых ошибок КПП.")
                identified=true
                table=dtcs
                event(step.id+"_LIST_RECEIVED")
                return close(MiniBenchOutcome.SPP_CONNECTED,"Подтверждённых ошибок КПП · "+dtcs.codes.size)
            }
            // Only an explicit 7F 22 31 allows asking the same ECU for the part
            // number instead. Never retry a silent ECU on another address.
            if(profile.daily==null && raw=="*127 34 49"){
                did=0xF187
                event(step.id+"_ALTERNATE_F187")
                raw=send(ALTERNATE,12000L)
            }
            problem(raw,0x22)?.let{return it}
            if(!matchesDid(raw,did,profile.daily))return close(MiniBenchOutcome.FAILED,
                "Ожидался ответ "+didName(did)+". Ошибки не запрашивались.")
            identified=true
            event(step.id+(if(profile.daily==null)"_ID_" else "_PROBE_")+didName(did))
            val reply=send(MercedesCanOem.listCommand,12000L)
            problem(reply,0x19)?.let{return it}
            val parsed=MercedesCanOem.parseList(reply) ?: return close(MiniBenchOutcome.FAILED,
                "Неполный или неверный ответ на 19 02 FF.")
            table=parsed
            event(step.id+"_LIST_RECEIVED")
            close(MiniBenchOutcome.SPP_CONNECTED,"Кодов по маске "+parsed.mask+" · "+parsed.codes.size)
        }catch(e:Exception){
            if(e is InterruptedException)Thread.currentThread().interrupt()
            result(MiniBenchOutcome.FAILED,"Не удалось завершить обмен с CDP+. Результат неполный.",true)
        }
    }

    companion object {
        const val CONFIRMED="UDS500_CABLE_POWER_CONFIRMED"
        const val ALTERNATE="*608_22_F1_87"
        private val versions=setOf("*3200","*3201")
        private val idle=Regex("[*]0 [1-9][0-9]{3}")
        private val negative=Regex("[*]127 ([1-9][0-9]{0,2}) ([1-9][0-9]{0,2})")
        private val token=Regex("0|[1-9][0-9]{0,2}")
        private fun didName(did:Int)=did.toString(16).uppercase().padStart(4,'0')
        private fun matchesDid(raw:String,did:Int,probe:MiniDailyProbe?):Boolean {
            val start="*98 "+(did ushr 8)+" "+(did and 255)+" "
            if(raw.length>528 || !raw.startsWith(start))return false
            val bytes=raw.removePrefix(start).split(' ')
            if(bytes.size !in 1..128 || !bytes.all{it.matches(token) && it.toInt()<=255})return false
            // Zero is a normal reading for e.g. steering angle or A/C off.
            if(probe!=null)return did==probe.did && bytes.size==probe.bytes
            return bytes.any{it!="0" && it!="255" && it!="32"}
        }
        private fun eligible(plan:MiniDriverPlan,step:MiniDriverStep.Uds)=
            plan.udsGroup?.key==step.groupKey && step in plan.primary && plan.current()
        fun request(plan:MiniDriverPlan,step:MiniDriverStep.Uds):MiniUdsSession {
            require(eligible(plan,step))
            return MiniUdsSession(plan,step)
        }
    }
}
