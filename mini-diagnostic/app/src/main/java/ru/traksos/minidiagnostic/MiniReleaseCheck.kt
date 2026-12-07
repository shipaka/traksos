package ru.traksos.minidiagnostic

import android.content.Intent
import android.net.Uri
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.foundation.layout.*
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.CancellationException
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

data class MiniRelease(val versionCode:Int,val versionName:String)
object MiniReleaseCheck {
    const val STORE="https://www.rustore.ru/catalog/app/ru.traksos.minidiagnostic"
    fun parse(body:JSONObject):MiniRelease? {
        if(body.opt("available")!=true)return null
        val code=body.opt("versionCode")
        val name=body.opt("versionName")
        if(code !is Int || code<1 || name !is String || !name.matches(Regex("[A-Za-z0-9._-]{1,48}")) ||
            body.optString("packageName")!="ru.traksos.minidiagnostic"||body.optString("url")!=STORE)
            throw IllegalArgumentException("Invalid release metadata")
        return MiniRelease(code,name)
    }
    fun fetch():MiniRelease? {
        check(BuildConfig.MINI_API_URL.isNotBlank())
        val c=URL(BuildConfig.MINI_API_URL+"/api/mini/release").openConnection() as HttpURLConnection
        try{
            c.instanceFollowRedirects=false;c.connectTimeout=10000;c.readTimeout=10000
            if(c.responseCode!=200)throw IllegalStateException("Release unavailable")
            val body=c.inputStream.use{stream->
                val out=java.io.ByteArrayOutputStream();val b=ByteArray(512)
                while(true){val n=stream.read(b);if(n<0)break;if(n==0||out.size()+n>4096)throw IllegalArgumentException("Release body");out.write(b,0,n)}
                JSONObject(out.toString("UTF-8"))
            }
            return parse(body)
        }finally{c.disconnect()}
    }
}
@Composable
fun MiniReleaseButton(enabled:Boolean){
    val context=LocalContext.current
    val scope=rememberCoroutineScope()
    var checking by remember{mutableStateOf(false)}
    var message by remember{mutableStateOf("")}
    var release by remember{mutableStateOf<MiniRelease?>(null)}
    OutlinedCard(Modifier.fillMaxWidth()){
        Column(Modifier.fillMaxWidth().padding(12.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
    Text("Обновления приложения",style=MaterialTheme.typography.titleMedium)
    Text("Установленная версия: "+BuildConfig.VERSION_NAME,style=MaterialTheme.typography.bodyMedium)
    OutlinedButton(enabled=enabled&&!checking,onClick={
        checking=true;release=null;message=""
        scope.launch{
            try{
                val latest=withContext(Dispatchers.IO){MiniReleaseCheck.fetch()}
                if(latest!=null&&latest.versionCode>BuildConfig.VERSION_CODE){release=latest;message="Доступна версия "+latest.versionName}
                else message=if(latest==null)"Опубликованный релиз пока не указан" else "Новая версия не требуется"
            }catch(e:CancellationException){throw e}
            catch(_:Exception){message="Не удалось проверить обновление. Повторите при доступном интернете."}
            finally{checking=false}
        }
    },modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(if(checking)"Проверка обновлений…" else "Проверить обновления")}
    if(checking)MiniLoadingLine()
    if(message.isNotEmpty())Text(message,style=MaterialTheme.typography.bodySmall)
    if(release!=null)OutlinedButton(enabled=enabled,onClick={
        runCatching{context.startActivity(Intent(Intent.ACTION_VIEW,Uri.parse(MiniReleaseCheck.STORE)))}
            .onFailure{message="Не удалось открыть RuStore"}
    },modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Открыть RuStore")}
        }
    }
}
