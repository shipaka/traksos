package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

internal data class MiniPublicRef(val id:String,val version:String,val title:String)
internal data class MiniPublicCard(val ref:MiniPublicRef,val applicability:String,val description:String,
    val location:String,val firstChecks:String,val illustrationLabel:String,val diagram:List<String>,val context:List<String>,
    val powerShiftSketch:MiniPublicPowerShiftSketch?=null)

internal class MiniPublicMissing:Exception()
internal class MiniPublicTechBase(private val get:(String)->Map<String,Any?>){
    companion object {
        const val ROOT="/api/public/techbase"
        private val idPattern=Regex("[a-z0-9][a-z0-9-]{0,95}")
        private val versionPattern=Regex("r[1-9][0-9]{0,8}")
        private val external=Regex("https?://|www\\.",RegexOption.IGNORE_CASE)
        private fun Map<*,*>.field(key:String,max:Int):String=
            (this[key] as? String)?.trim()?.takeIf{it.isNotEmpty()&&it.length<=max&&!external.containsMatchIn(it)}
                ?:error("Invalid public card field")
        private fun Map<*,*>.ref()=MiniPublicRef(field("id",96).also{require(idPattern.matches(it))},
            field("version",10).also{require(versionPattern.matches(it))},field("title",250))
        fun configured(base:String):Boolean=runCatching{
            val url=URL(base)
            url.protocol=="https"&&url.host.isNotBlank()&&url.userInfo==null&&url.query==null&&url.ref==null&&
                (url.path.isEmpty()||url.path=="/")
        }.getOrDefault(false)
        fun from(base:String):MiniPublicTechBase=MiniPublicTechBase{path->
            check(configured(base))
            val conn=URL(base.trimEnd('/')+path).openConnection() as HttpURLConnection
            try {
                conn.instanceFollowRedirects=false
                conn.connectTimeout=6000;conn.readTimeout=6000
                conn.setRequestProperty("Accept","application/json")
                val status=conn.responseCode
                if(status==404&&path.startsWith(ROOT+"/materials/"))throw MiniPublicMissing()
                check(status==200)
                val bytes=conn.inputStream.use{input->
                    val out=java.io.ByteArrayOutputStream()
                    val buffer=ByteArray(2048)
                    while(true){
                        val n=input.read(buffer)
                        if(n<0)break
                        check(n>0&&out.size()+n<=32*1024)
                        out.write(buffer,0,n)
                    }
                    out.toByteArray()
                }
                JSONObject(String(bytes,Charsets.UTF_8)).toPublicFields()
            } finally {conn.disconnect()}
        }
        private fun JSONObject.toPublicFields():Map<String,Any?> = keys().asSequence().associateWith{publicValue(opt(it))}
        private fun publicValue(value:Any?):Any? = when(value){
            is JSONObject -> value.toPublicFields()
            is JSONArray -> (0 until value.length()).map{publicValue(value.opt(it))}
            JSONObject.NULL -> null
            else -> value
        }
    }
    fun search(query:String):List<MiniPublicRef>{
        val encoded=URLEncoder.encode(query.trim().take(100),"UTF-8")
        val rows=get(ROOT+"?q="+encoded)["cards"] as? List<*> ?: error("Invalid public list")
        require(rows.size<=40)
        return rows.map{(it as? Map<*,*>)?.ref()?:error("Invalid public list row")}.distinct()
    }
    private fun Map<String,Any?>.publicContext():List<String>{
        fun valid(value:Any?):String?=(value as? String)?.trim()?.takeIf{
            it.isNotEmpty()&&it.length<=120&&!external.containsMatchIn(it)
        }
        val vehicle=listOfNotNull(valid(this["make"])).plus(
            (this["models"] as? List<*>)?.take(6)?.mapNotNull{valid(it)}.orEmpty()).distinct()
        val from=(this["yearFrom"] as? Int)?.takeIf{it in 1900..2100}
        val to=(this["yearTo"] as? Int)?.takeIf{it in 1900..2100}
        val years=when{
            from!=null&&to==from -> from.toString()
            from!=null&&to!=null&&from<to -> from.toString()+"–"+to
            from!=null&&to==null -> "от "+from
            to!=null&&from==null -> "до "+to
            else -> null
        }
        return listOfNotNull(vehicle.takeIf{it.isNotEmpty()}?.joinToString(" · "),years,valid(this["system"]))
    }

    fun open(ref:MiniPublicRef):MiniPublicCard {
        require(idPattern.matches(ref.id)&&versionPattern.matches(ref.version))
        val data=get(ROOT+"/materials/"+ref.id+"/"+ref.version)
        require(data.ref()==ref)
        val steps=data["diagram"] as? List<*> ?: error("Invalid public diagram")
        require(steps.size in 2..12)
        val diagram=steps.map{mapOf("step" to it).field("step",180)}
        return MiniPublicCard(ref,data.field("applicability",1500),data.field("description",1600),
            data.field("location",1600),data.field("firstChecks",1600),data.field("illustrationLabel",500),diagram,data.publicContext(),
            MiniPublicPowerShiftSketch.forExactRelease(ref.id,ref.version,data["placementSketch"]))
    }
}

@Composable
internal fun MiniPublicTechBaseEntry(enabled:Boolean){
    var open by rememberSaveable{mutableStateOf(false)}
    OutlinedButton(onClick={open=true},enabled=enabled,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
        Text("ТехБаза без подписки")
    }
    if(open)MiniPublicTechBaseDialog(onClose={open=false})
}
@Composable
private fun MiniPublicTechBaseDialog(onClose:()->Unit){
    val base=BuildConfig.MINI_API_URL
    val api=remember(base){MiniPublicTechBase.from(base)}
    val configured=MiniPublicTechBase.configured(base)
    var query by rememberSaveable{mutableStateOf("")}
    var cards by remember{mutableStateOf<List<MiniPublicRef>>(emptyList())}
    var detail by remember{mutableStateOf<MiniPublicCard?>(null)}
    var message by remember{mutableStateOf("")}
    var busy by remember{mutableStateOf(false)}
    val scope=rememberCoroutineScope()
    fun search(){
        if(!configured||busy)return
        busy=true;message="";detail=null;cards=emptyList()
        scope.launch {
            try {
                cards=withContext(Dispatchers.IO){api.search(query)}
                if(cards.isEmpty())message="Нет открытых материалов для этого запроса."
            } catch(e:CancellationException){throw e}
            catch(_:Exception){message="Не удалось загрузить открытую ТехБазу. Проверьте интернет или повторите позже."}
            finally{busy=false}
        }
    }
    LaunchedEffect(Unit){search()}
    Dialog(onDismissRequest=onClose,properties=DialogProperties(usePlatformDefaultWidth=false)){
        Surface(modifier=Modifier.safeDrawingPadding().imePadding().padding(12.dp).widthIn(max=530.dp).fillMaxWidth(),
            shape=MaterialTheme.shapes.large){
            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),
                verticalArrangement=Arrangement.spacedBy(10.dp)){
                Text("ТехБаза TrakSOS",style=MaterialTheme.typography.titleLarge)
                Text("Открытые справочные материалы. Не подключается к машине.")
                if(!configured)Text("В этой сборке сервер открытой ТехБазы не настроен.")
                else if(detail==null){
                    OutlinedTextField(query,{query=it.take(100)},label={Text("Марка, модель или код")},
                        enabled=!busy,singleLine=true,modifier=Modifier.fillMaxWidth())
                    OutlinedButton(onClick={search()},enabled=!busy,modifier=Modifier.heightIn(min=48.dp)){Text("Найти")}
                    for(ref in cards){
                        OutlinedButton(onClick={
                            busy=true;message=""
                            scope.launch {
                                try{detail=withContext(Dispatchers.IO){api.open(ref)}}
                                catch(e:CancellationException){throw e}
                                catch(_:MiniPublicMissing){message="Материал этой версии не опубликован."}
                                catch(_:Exception){message="Не удалось открыть карточку. Повторите позже."}
                                finally{busy=false}
                            }
                        },enabled=!busy,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(ref.title)}
                    }
                } else detail?.let{card->
                    Text(card.ref.title,style=MaterialTheme.typography.titleMedium)
                    if(card.context.isNotEmpty())Text(card.context.joinToString(" · "),
                        style=MaterialTheme.typography.labelLarge,color=MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(card.applicability)
                    Text(card.description)
                    Text("Где находится: "+card.location)
                    Text("Что проверить сначала: "+card.firstChecks)
                    Text(card.illustrationLabel,style=MaterialTheme.typography.labelLarge)
                    card.powerShiftSketch?.let { MiniPublicPowerShiftFigure(it) }
                    Text("Текстовые ориентиры",style=MaterialTheme.typography.labelLarge)
                    Column(Modifier.fillMaxWidth(),horizontalAlignment=Alignment.CenterHorizontally){
                        card.diagram.forEachIndexed{i,step->
                            if(i>0)Text("↓",Modifier.clearAndSetSemantics{},color=MaterialTheme.colorScheme.primary)
                            OutlinedCard(Modifier.fillMaxWidth()){
                                Text((i+1).toString()+". "+step,Modifier.padding(10.dp),
                                    style=MaterialTheme.typography.bodyMedium)
                            }
                        }
                    }
                    TextButton(onClick={detail=null},modifier=Modifier.heightIn(min=48.dp)){Text("К результатам")}
                }
                if(busy)MiniLoadingLine()
                if(message.isNotEmpty())Text(message)
                TextButton(onClick=onClose,modifier=Modifier.heightIn(min=48.dp)){Text("Закрыть")}
            }
        }
    }
}
