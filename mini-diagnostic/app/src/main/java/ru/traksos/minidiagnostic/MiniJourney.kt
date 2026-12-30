package ru.traksos.minidiagnostic

import android.content.Context
import android.os.SystemClock
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.work.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import java.util.concurrent.TimeUnit

/** Only catalogue labels, never an alias, garage plate, VIN or typed search. */
internal data class MiniScope(val make:String,val model:String,val year:Int?,val trailer:Boolean=false){
    val profile get()=listOf(make,model).filter{it.isNotBlank()}.joinToString(" · ")
        .replace(Regex("[^\\p{L}\\p{N} .·,\\-+_/():&–]")," ").take(160).trim()
    companion object {
        fun truck(v:MiniSelectedRead)=MiniScope(v.make,v.model,v.year)
        fun trailer(wabco:Boolean)=MiniScope("Прицеп",if(wabco)"WABCO TEBS E" else "Knorr TEBS",null,true)
        fun from(plan:MiniDriverPlan):MiniScope {
            plan.truck?.let{return truck(it)}
            plan.fieldKind?.let{return MiniScope(it.make,it.model,null)}
            return trailer((plan.primary.single() as MiniDriverStep.Trailer).wabco)
        }
    }
}

internal enum class MiniTap { AUTO,MANUAL,GARAGE,FAVORITE,CATALOG,TRUCK,TRAILER,MAKE,MODEL,YEAR,PROFILE,
    BLOCK,ALTERNATIVE,CONNECT,CONFIRM,EXTRA,START,STEP,REPLY,LINK,NO_REPLY,REFUSED,PARTIAL,COMPLETE,
    FAILED,CANCELLED,TRANSPORT,JOURNAL,RX,TX,TRUNCATED,J1939,OBD,SCANIA,ACTROS,ISUZU,KNORR,WABCO,FIELD,COMMAND,BACK }
internal data class MiniMoment(val ms:Long,val action:MiniTap,val value:Int?=null,
    val command:String?=null,val route:String?=null,val service:String?=null)

internal class MiniTrace(private val clock:()->Long={SystemClock.elapsedRealtime()}){
    private val start=clock()
    private val items=mutableListOf<MiniMoment>()
    @Synchronized fun add(action:MiniTap,value:Int?=null,command:String?=null,route:CdpJ1939Route?=null,service:String?=null){
        val elapsed=(clock()-start).coerceIn(items.lastOrNull()?.ms?:0L,86_400_000L)
        val item=MiniMoment(elapsed,action,value?.coerceIn(0,65535),command,route?.name,service)
        if(items.size<511)items.add(item)
        else {
            // Keep the terminal result even when a long session fills the trace.
            if(items.size==511)items.add(item) else items[511]=item
            if(items[510].action!=MiniTap.TRUNCATED)items[510]=MiniMoment(elapsed,MiniTap.TRUNCATED)
        }
    }
    @Synchronized fun snapshot()=items.toList()
    fun wire(tx:Boolean,bytes:ByteArray){
        val command=if(tx && bytes.size>=4 && bytes[0]==42.toByte())
            String(bytes,1,3,Charsets.US_ASCII).takeIf{it.all{ch->ch in "0123456789ABCDEF"}} else null
        val service=if(command=="608" && bytes.size<=32){
            val wire=String(bytes,Charsets.US_ASCII).trimEnd('\r','\n')
            when(wire){
                "*608 01 03"->"OBD03"
                "*608 01 07"->"OBD07"
                "*608_17_FF_FF"->"KWP17"
                "*608_1A_80"->"KWP1A"
                else->CdpEmissionRead.entries.firstOrNull{wire==CdpJ1939Envelope.request(it)}?.name
            }
        }else null
        add(if(tx)MiniTap.TX else MiniTap.RX,bytes.size,command,service=service)
    }
    fun step(step:MiniDriverStep){
        when(step){
            is MiniDriverStep.Network->add(MiniTap.J1939,route=step.route)
            is MiniDriverStep.Engine->add(MiniTap.OBD)
            is MiniDriverStep.Field->add(MiniTap.FIELD)
            is MiniDriverStep.Trailer->add(if(step.wabco)MiniTap.WABCO else MiniTap.KNORR)
            is MiniDriverStep.Address->add(MiniTap.ACTROS)
            MiniDriverStep.IsuzuTk4->add(MiniTap.ISUZU)
            MiniDriverStep.Scania->add(MiniTap.SCANIA)
        }
    }
}

internal fun miniLiveSummary(rows:List<MiniScanBlock>,failed:Boolean,finished:Boolean):AutocomRecordedResult {
    val complete=rows.count{it.responded&&it.complete&&!it.refused&&!it.linkOnly}
    val state=when {
        finished && !failed && complete>0 && complete==rows.size->AutocomRecordedOutcome.DECODED
        rows.any{it.responded||it.codes.isNotEmpty()}->AutocomRecordedOutcome.PARTIAL
        else->AutocomRecordedOutcome.REJECTED
    }
    val lines=buildList {
        add(when{
            !finished->"Опрос прерван. Приведены полученные ответы."
            failed->"Опрос завершился со сбоем."
            rows.isEmpty()->"Нет подтверждённого списка ошибок."
            else->"Получены списки ошибок · $complete из ${rows.size} блоков"
        })
        rows.take(128).forEach{row->
            add((row.title+" · "+row.summary+if(row.codes.isEmpty())"" else "\n"+row.codes.joinToString(", ")).take(900))
        }
        if(rows.size>128)add("Показаны первые 128 блоков. Полная запись на телефоне.")
    }
    return AutocomRecordedResult(state,lines)
}

/** A read keeps its original account and garage binding even if another screen opens. */
internal class MiniReadRecord(val account:String,val scope:MiniScope,val garageId:String?,val trace:MiniTrace?) {
    val observations=MiniAttemptRows()
    private val time=System.currentTimeMillis()
    private val id=UUID.randomUUID().toString()
    fun save(c:Context,rows:List<MiniScanBlock>,reply:MiniBenchResult?,finished:Boolean):String {
        val failed=reply==null || reply.outcome in setOf(MiniBenchOutcome.FAILED,MiniBenchOutcome.CANCELLED) ||
            reply.transportIssue || reply.journalIssue
        val summary=miniLiveSummary(rows,failed,finished)
        val acceptsLive=MiniPrivateHistory.acceptsLive(c)
        val result=if(!acceptsLive)null else runCatching {
            MiniPrivateHistory.save(c,id,time,if(scope.trailer)VehicleKind.TRAILER else VehicleKind.TRUCK,
                if(scope.trailer)AutocomRecordedRoute.TRAILER_FRONT else AutocomRecordedRoute.TRUCK_PORT,
                AutocomRecordedFormat.UNKNOWN,MiniCaptureOrigin.AUTOCOM,scope.make,scope.model,
                listOfNotNull("Опрос Mini",scope.year?.toString()).joinToString(" · "),"",summary,null,
                garageVehicleId=garageId.takeUnless{scope.trailer},garageTrailerId=garageId.takeIf{scope.trailer},
                liveAccount=account)
        }.getOrNull()
        val message=if(!acceptsLive)"Сервер пока не подтвердил приём отчётов. Запись на телефоне." else when(result){
            MiniPrivateHistory.Saved.QUEUED->"Отчёт добавлен в очередь личного кабинета."
            MiniPrivateHistory.Saved.EXPIRED->"Проверьте подписку. Отчёт остался на телефоне."
            else->"Не удалось добавить отчёт в кабинет. Проверьте подключение и очередь."
        }
        if(trace!=null){
            if(reply?.transportIssue==true)trace.add(MiniTap.TRANSPORT)
            if(reply?.journalIssue==true)trace.add(MiniTap.JOURNAL)
            trace.add(when{
                !finished->MiniTap.CANCELLED
                failed->MiniTap.FAILED
                summary.outcome==AutocomRecordedOutcome.DECODED->MiniTap.COMPLETE
                summary.outcome==AutocomRecordedOutcome.PARTIAL->MiniTap.PARTIAL
                else->MiniTap.NO_REPLY
            },rows.size)
            val events=trace.snapshot()
            if(!runCatching{MiniJourneys.enqueue(c,account,scope,events)}.getOrDefault(false))
                return "$message Техническая очередь заполнена или недоступна."
        }
        return message
    }
}

internal object MiniJourneys {
    internal val storage=kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob()+Dispatchers.IO)
    fun reviewClosed(c:Context,owner:String,scope:MiniScope,events:List<MiniMoment>){
        storage.launch{runCatching{enqueue(c,owner,scope,events)}}
    }
    private const val WORK="mini-journeys-v1"
    private const val MAX_FILES=5000
    private const val MAX_BYTES=64L*1024*1024
    private fun prefs(c:Context)=c.applicationContext.getSharedPreferences(WORK,Context.MODE_PRIVATE)
    private fun dir(c:Context,owner:String)=File(c.noBackupFilesDir,"journey-"+UUID.fromString(owner))
    fun enabled(c:Context,owner:String)=owner.isNotBlank() && owner==MiniPrivateHistory.account(c) &&
        prefs(c).getBoolean(owner,false)
    private fun paused(c:Context,owner:String)=prefs(c).getStringSet("paused-$owner",emptySet()).orEmpty()
    fun begin(c:Context,scope:MiniScope,garage:MiniGarageCard?,trail:MiniTrace?):MiniReadRecord? {
        val owner=MiniPrivateHistory.account(c)
        if(owner.isEmpty() || (garage!=null && (garage.owner!=owner || garage.trailer!=scope.trailer)))return null
        val trace=if(enabled(c,owner) && scope.profile !in paused(c,owner))trail?:MiniTrace() else null
        trace?.add(MiniTap.START)
        return MiniReadRecord(owner,scope,garage?.vehicle?.id,trace)
    }
    @Synchronized fun forget(c:Context,owner:String){
        if(owner.isEmpty())return
        prefs(c).edit().remove(owner).remove("paused-$owner").remove("cursor-$owner").remove("last-$owner").commit()
        runCatching{dir(c,owner).deleteRecursively()}
        runCatching{WorkManager.getInstance(c).cancelUniqueWork(WORK)}
    }
    @Synchronized fun set(c:Context,owner:String,on:Boolean):Boolean{
        if(owner.isBlank()||owner!=MiniPrivateHistory.account(c))return false
        if(!on){forget(c,owner);return !enabled(c,owner)}
        if(!prefs(c).edit().putBoolean(owner,true).commit())return false
        schedule(c)
        return true
    }
    fun schedule(c:Context){
        if(!enabled(c,MiniPrivateHistory.account(c))||BuildConfig.MINI_API_URL.isBlank())return
        runCatching{
            val constraints=Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
            WorkManager.getInstance(c).enqueueUniquePeriodicWork(WORK,ExistingPeriodicWorkPolicy.KEEP,
                PeriodicWorkRequestBuilder<MiniJourneyWorker>(30,TimeUnit.MINUTES).setConstraints(constraints).build())
        }
    }
    private fun files(c:Context,owner:String)=dir(c,owner).listFiles()?.filter{it.extension=="json"}.orEmpty()
    fun pending(c:Context,owner:String)=if(owner.isBlank())0 else files(c,owner).size
    @Synchronized fun enqueue(c:Context,owner:String,scope:MiniScope,items:List<MiniMoment>):Boolean {
        if(!enabled(c,owner)||scope.profile in paused(c,owner))return true
        val folder=dir(c,owner)
        check(folder.isDirectory||folder.mkdirs())
        val events=JSONArray()
        items.forEach{item->events.put(JSONObject().put("action",item.action.name).put("ms",item.ms)
            .put("value",item.value).put("command",item.command).put("route",item.route).put("service",item.service))}
        val id=UUID.randomUUID().toString()
        val bytes=JSONObject().put("id",id).put("apkVersion",BuildConfig.VERSION_CODE)
            .put("profile",scope.profile).put("year",scope.year?:JSONObject.NULL).put("events",events)
            .toString().toByteArray(Charsets.UTF_8)
        val existing=files(c,owner)
        if(bytes.size>65536 || existing.size>=MAX_FILES || bytes.size+existing.sumOf{it.length()}>MAX_BYTES)return false
        val temp=File(folder,"pending.tmp")
        FileOutputStream(temp).use{it.write(bytes);it.fd.sync()}
        return temp.renameTo(File(folder,"$id.json"))
    }
    fun transfer(c:Context,stopped:()->Boolean):Boolean {
        val owner=MiniPrivateHistory.account(c)
        fun active()=!stopped()&&enabled(c,owner)
        if(!active())return true
        val rules=MiniPrivateHistory.journal(c,owner)
        check(rules.getString("accountId")==owner)
        val blocked=rules.getJSONArray("paused").let{a->(0 until a.length()).map{a.getString(it)}.toSet()}
        synchronized(this){
            if(!active())return true
            check(prefs(c).edit().putStringSet("paused-$owner",blocked).commit())
        }
        if(!rules.getBoolean("enabled"))return true
        val ordered=files(c,owner).sortedWith(compareBy<File>({it.lastModified()},{it.name}))
        val batch=miniDeliveryBatch(ordered,prefs(c).getString("cursor-$owner",null),40){it.name}
        var retained=false
        for(file in batch){
            if(!active())return true
            val data=runCatching{JSONObject(file.readText())}.getOrNull()
            val id=file.nameWithoutExtension
            val profile=data?.optString("profile").orEmpty()
            if(profile in blocked){check(file.delete());continue}
            if(!active())return true
            val answer=if(data==null || profile.isBlank() || data.optString("id")!=id)null else try{
                MiniPrivateHistory.journal(c,owner,data)
            }catch(e:MiniPrivateHistory.MiniHttpFailure){
                if(!miniRecordRejected(e.status))throw e
                null
            }
            synchronized(this){
                if(!active())return true
                if(answer==null || (answer.optString("accepted")!=id && answer.optString("skipped")!=id)){
                    retained=true
                    prefs(c).edit().putString("cursor-$owner",file.name).apply()
                }else{
                    check(file.delete())
                    if(answer.optString("accepted")==id)
                        prefs(c).edit().putLong("last-$owner",System.currentTimeMillis()).apply()
                }
            }
        }
        return !retained && ordered.size<=batch.size
    }
    fun lastUpload(c:Context,owner:String)=prefs(c).getLong("last-$owner",0L)
}
class MiniJourneyWorker(c:Context,p:WorkerParameters):Worker(c,p){
    override fun doWork():Result=try{
        if(MiniJourneys.transfer(applicationContext){isStopped})Result.success() else Result.retry()
    }catch(_:Exception){Result.retry()}
}

@Composable
internal fun MiniJournalSettings(available:Boolean){
    val c=androidx.compose.ui.platform.LocalContext.current.applicationContext
    val owner=MiniPrivateHistory.account(c)
    if(owner.isEmpty()||BuildConfig.MINI_API_URL.isBlank())return
    val worker=rememberCoroutineScope()
    var enabled by remember(owner){mutableStateOf(MiniJourneys.enabled(c,owner))}
    var changing by remember{mutableStateOf(false)}
    var error by remember{mutableStateOf(false)}
    val status by produceState(0 to 0L,owner,enabled){
        value=0 to 0L
        while(enabled && MiniJourneys.enabled(c,owner)){
            value=withContext(Dispatchers.IO){MiniJourneys.pending(c,owner) to MiniJourneys.lastUpload(c,owner)}
            kotlinx.coroutines.delay(5000L)
        }
    }
    MiniSettingsHeading("Помощь в улучшении Mini")
    OutlinedCard(onClick={
        changing=true
        worker.launch{
            try{
                error=!withContext(Dispatchers.IO){runCatching{MiniJourneys.set(c,owner,!enabled)}.getOrDefault(false)}
                enabled=MiniJourneys.enabled(c,owner)
            }finally{changing=false}
        }
    },enabled=available&&!changing,modifier=Modifier.fillMaxWidth()){
        Row(Modifier.fillMaxWidth().padding(12.dp),verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){
            Text("Отправлять технический журнал",Modifier.weight(1f))
            Switch(enabled,null,enabled=available&&!changing)
        }
        Text("С вашего разрешения Mini отправляет в TrakSOS профиль машины, год, действия при опросе, типы команд, размеры ответов и сбои. Без номера машины, VIN, координат и содержимого ответов. При наличии сети — примерно раз в 30 минут. Отключение удалит очередь журналов на телефоне. Личные отчёты сохраняются отдельно.",
            Modifier.padding(start=12.dp,end=12.dp,bottom=12.dp),style=MaterialTheme.typography.bodySmall)
        if(enabled){
            Text("В очереди · ${status.first} из 5000",Modifier.padding(12.dp))
            if(status.second>0L)Text("Последняя отправка · "+
                java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.SHORT,java.text.DateFormat.SHORT)
                    .format(java.util.Date(status.second)),Modifier.padding(start=12.dp,end=12.dp,bottom=12.dp),
                style=MaterialTheme.typography.bodySmall)
        }
        if(error)Text("Не удалось изменить настройку.",color=MaterialTheme.colorScheme.error)
    }
}
