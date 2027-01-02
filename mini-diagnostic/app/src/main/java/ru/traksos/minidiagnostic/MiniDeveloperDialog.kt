package ru.traksos.minidiagnostic

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.URI
import javax.net.ssl.HttpsURLConnection

internal data class MiniDeveloperInfo(
    val entity:String, val inn:String, val ogrn:String, val address:String,
    val phone:String, val email:String
){
    fun isPublished()=listOf(entity,inn,ogrn,address,phone,email).any{it.isNotBlank()}
}

internal object MiniDeveloperSource {
    private const val MAX_BYTES=16384
    private const val CACHE="mini_public_legal_v1"
    fun base(value:String=BuildConfig.MINI_API_URL):String{
        val uri=URI(value.trimEnd('/'))
        require(uri.scheme=="https" && !uri.host.isNullOrBlank() && uri.userInfo==null &&
            uri.query==null && uri.fragment==null && uri.path.orEmpty().isEmpty())
        return uri.toASCIIString()
    }
    fun parse(body:JSONObject):MiniDeveloperInfo= parseFields { key ->
        body.opt(key).let{if(it==JSONObject.NULL)null else it}
    }
    // Pure validator, exercised on the JVM without Android's stub JSONObject.
    fun parseFields(read:(String)->Any?):MiniDeveloperInfo{
        require(read("brand")=="TrakSOS")
        fun field(key:String,max:Int):String{
            val value=read(key)
            if(value==null)return ""
            require(value is String && value.length<=max && value.none{it.isISOControl() && it!='\n'})
            return value.trim()
        }
        return MiniDeveloperInfo(field("entity",500),field("inn",40),field("ogrn",40),
            field("address",1000),field("phone",160),field("email",320))
    }
    fun cached(context:Context):MiniDeveloperInfo?=runCatching{
        val raw=context.getSharedPreferences(CACHE,Context.MODE_PRIVATE).getString("body",null)?:return null
        require(raw.toByteArray(Charsets.UTF_8).size<=MAX_BYTES)
        parse(JSONObject(raw))
    }.getOrNull()
    fun fetch(context:Context):MiniDeveloperInfo{
        val connection=URI(base()+"/api/legal").toURL().openConnection() as HttpsURLConnection
        try{
            connection.instanceFollowRedirects=false
            connection.connectTimeout=8000
            connection.readTimeout=8000
            connection.useCaches=false
            connection.setRequestProperty("Accept","application/json")
            check(connection.responseCode==200)
            val bytes=connection.inputStream.use{stream->
                val out=java.io.ByteArrayOutputStream()
                val buffer=ByteArray(1024)
                while(true){
                    val n=stream.read(buffer)
                    if(n<0)break
                    check(n>0 && out.size()+n<=MAX_BYTES)
                    out.write(buffer,0,n)
                }
                out.toByteArray()
            }
            val raw=String(bytes,Charsets.UTF_8)
            val value=parse(JSONObject(raw))
            // A successful empty response replaces older published data as well.
            context.getSharedPreferences(CACHE,Context.MODE_PRIVATE).edit().putString("body",raw).apply()
            return value
        }finally{connection.disconnect()}
    }
}
@Composable
internal fun MiniDeveloperDialog(onClose:()->Unit){
    val context=LocalContext.current
    var data by remember{mutableStateOf<MiniDeveloperInfo?>(null)}
    var busy by remember{mutableStateOf(true)}
    var stale by remember{mutableStateOf(false)}
    var retry by remember{mutableIntStateOf(0)}
    var linkError by remember{mutableStateOf(false)}
    val website=remember{runCatching{MiniDeveloperSource.base()}.getOrNull()}
    LaunchedEffect(retry){
        busy=true;stale=false
        try{
            val cached=withContext(Dispatchers.IO){MiniDeveloperSource.cached(context)}
            if(data==null)data=cached
            if(website!=null)data=withContext(Dispatchers.IO){MiniDeveloperSource.fetch(context)}
        }catch(e:CancellationException){throw e}
        catch(_:Exception){stale=true}
        finally{busy=false}
    }
    MiniScrollableDialog("О разработчике",onClose,canClose=true,showConnection=false,spacing=12){
            MiniLogo(Modifier.width(180.dp).height(36.dp))
            Text("Mini Diagnostic",style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
            Text("Версия "+BuildConfig.VERSION_NAME,style=MaterialTheme.typography.labelMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
            if(busy)MiniLoadingLine()
            if(!busy && website==null)Text(
                if(data!=null)"Показаны сохранённые сведения. В этой версии обновление недоступно."
                else "В этой версии загрузка контактов и реквизитов недоступна.",
                style=MaterialTheme.typography.bodyMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
            if(stale)Text(if(data!=null)"Нет связи с сайтом. Показаны последние сохранённые данные." else "Не удалось получить сведения с сайта.",
                style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.error)
            data?.let{info->
                if(!info.isPublished())MiniEmptyState("Сведения ещё не опубликованы","Официальные реквизиты появятся после заполнения на сайте TrakSOS.")
                else{
                    Text("Оператор платформы",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.SemiBold)
                    listOf("Наименование" to info.entity,"ИНН" to info.inn,"ОГРН / ОГРНИП" to info.ogrn,
                        "Адрес" to info.address,"Телефон поддержки" to info.phone,"Электронная почта" to info.email)
                        .filter{it.second.isNotBlank()}.forEach{(label,value)->
                            Column(verticalArrangement=Arrangement.spacedBy(3.dp)){
                                Text(label,style=MaterialTheme.typography.labelMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
                                SelectionContainer{Text(value,style=MaterialTheme.typography.bodyMedium)}
                            }
                        }
                }
            }
            if(website!=null)OutlinedButton(onClick={
                linkError=runCatching{context.startActivity(Intent(Intent.ACTION_VIEW,Uri.parse(website+"/#/company")))}.isFailure
            },modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Официальный сайт")}
            if(linkError)Text("Не удалось открыть сайт",style=MaterialTheme.typography.bodySmall)
            if(website!=null)TextButton(onClick={retry++},enabled=!busy,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Обновить сведения")}
    }
}
