package ru.traksos.minidiagnostic

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import android.util.Base64

// A manually selected source is not authenticated ECU identity.
// Restrict each lookup to exactly one source on the current capture.
object MiniPublishedManualContext {
    fun create(source:String,kind:String,make:String,model:String,year:String,generation:String,variant:String,system:String):Pair<Int,MiniPublishedVehicle>? {
        val sa=source.trim().takeIf{it.matches(Regex("[0-9]{1,3}"))}?.toIntOrNull()?.takeIf{it in 0..253}?:return null
        val y=year.trim().takeIf{it.matches(Regex("[0-9]{4}"))}?.toIntOrNull()?.takeIf{it in 1980..2100}?:return null
        val fields=listOf(make.trim(),model.trim(),variant.trim(),system.trim())
        val gen=generation.trim().ifEmpty{null}
        if(kind !in listOf("truck","trailer")||fields.any{it.length>180||!MiniPublishedCatalogCodec.concrete(it)}||
            (gen!=null&&(gen.length>120||!MiniPublishedCatalogCodec.concrete(gen))))return null
        return sa to MiniPublishedVehicle(kind,fields[0],fields[1],y,gen,fields[2],fields[3])
    }
}
private data class ReferenceDisplay(val catalog:MiniPublishedCatalog,val rows:List<MiniPublishedDmReference>)

// Optional section within the existing offline review, without changing its navigation
// or persisting user-supplied ECU data, credentials, or reference matches in history.
@Composable
fun MiniPublishedReviewPanel(protocol:TruckOfflineProtocol,raw:String,sourceText:String,review:TruckReview?) {
    if(BuildConfig.MINI_CATALOG_PUBLIC_SPKI.isBlank())return
    val context=LocalContext.current
    val scope=rememberCoroutineScope()
    val store=remember(context){MiniPublishedCatalogStore(context,Base64.decode(BuildConfig.MINI_CATALOG_PUBLIC_SPKI,Base64.DEFAULT))}
    var open by remember{mutableStateOf(false)}
    var busy by remember{mutableStateOf(false)}
    var message by remember{mutableStateOf("")}
    var catalog by remember{mutableStateOf<MiniPublishedCatalog?>(null)}
    var now by remember{mutableLongStateOf(System.currentTimeMillis()/1000)}
    var display by remember(protocol,raw,sourceText,review){mutableStateOf<ReferenceDisplay?>(null)}
    var kind by remember{mutableStateOf("truck")}
    var sa by remember(protocol,sourceText){mutableStateOf(if(protocol==TruckOfflineProtocol.CAN_CAPTURE)"" else sourceText)}
    var make by remember{mutableStateOf("")}
    var model by remember{mutableStateOf("")}
    var year by remember{mutableStateOf("")}
    var generation by remember{mutableStateOf("")}
    var variant by remember{mutableStateOf("")}
    var system by remember{mutableStateOf("")}

    LaunchedEffect(open){
        if(!open)return@LaunchedEffect
        while(true){now=System.currentTimeMillis()/1000;delay(1000)}
    }
    LaunchedEffect(open){
        if(!open)return@LaunchedEffect
        busy=true;display=null
        try{catalog=withContext(Dispatchers.IO){store.current(System.currentTimeMillis()/1000)}}
        catch(e:CancellationException){throw e}
        catch(_:Exception){catalog=null;message="Действующий каталог недоступен"}
        finally{busy=false}
    }
    val picker=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){uri->
        if(uri!=null&&!busy){
            busy=true;display=null;message=""
            scope.launch{
                try{
                    catalog=withContext(Dispatchers.IO){
                        val bytes=context.contentResolver.openInputStream(uri)?.use{
                            MiniCatalogueDownloadPolicy.readBounded(it,-1)
                        }?:throw IllegalArgumentException("File unavailable")
                        store.install(bytes,System.currentTimeMillis()/1000)
                    }
                    now=System.currentTimeMillis()/1000
                    message="Подписанный каталог установлен"
                }catch(e:CancellationException){throw e}
                catch(_:Exception){message="Файл отклонён. Прежний каталог не заменён"}
                finally{busy=false}
            }
        }
    }
    OutlinedButton(onClick={open=!open;display=null},enabled=!busy,modifier=Modifier.fillMaxWidth()){
        Text("ТехБаза — опубликованные расшифровки")
    }
    if(!open)return
    val current=catalog?.takeIf{it.currentAt(now)}
    Text(current?.let{"Версия "+it.sequence+" · записей: "+it.rowCount}?: "Нет действующего подписанного каталога")
    Text("Выберите подписанный файл, полученный через разрешённый канал TrakSOS. Встроенный справочник не заменяется.")
    OutlinedButton(enabled=!busy,onClick={picker.launch(arrayOf("*/*"))},modifier=Modifier.fillMaxWidth()){
        Text(if(busy)"Проверка…" else "Установить обновление из файла")
    }
    if(message.isNotEmpty())Text(message)
    val supported=protocol in listOf(TruckOfflineProtocol.DM1,TruckOfflineProtocol.DM2,TruckOfflineProtocol.CAN_CAPTURE)
    if(!supported||review==null||review.outcome !in listOf(TruckReviewOutcome.RECORDS,TruckReviewOutcome.PARTIAL))return
    Text("Применимость задаётся вручную для одного адреса источника. Не угадывайте данные ЭБУ.")
    Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
        FilterChip(selected=kind=="truck",enabled=!busy,onClick={kind="truck";display=null},label={Text("Грузовик")})
        FilterChip(selected=kind=="trailer",enabled=!busy,onClick={kind="trailer";display=null},label={Text("Прицеп")})
    }
    if(protocol==TruckOfflineProtocol.CAN_CAPTURE)OutlinedTextField(sa,{if(it.length<=3){sa=it;display=null}},label={Text("SA (0–253)")},singleLine=true,enabled=!busy)
    else Text("SA: "+sourceText)
    OutlinedTextField(make,{if(it.length<=120){make=it;display=null}},label={Text("Марка")},singleLine=true,enabled=!busy)
    OutlinedTextField(model,{if(it.length<=120){model=it;display=null}},label={Text("Модель")},singleLine=true,enabled=!busy)
    OutlinedTextField(year,{if(it.length<=4){year=it;display=null}},label={Text("Год выпуска")},singleLine=true,enabled=!busy)
    OutlinedTextField(generation,{if(it.length<=120){generation=it;display=null}},label={Text("Поколение (если известно)")},singleLine=true,enabled=!busy)
    OutlinedTextField(variant,{if(it.length<=180){variant=it;display=null}},label={Text("Точный вариант ЭБУ")},singleLine=true,enabled=!busy)
    OutlinedTextField(system,{if(it.length<=120){system=it;display=null}},label={Text("Система")},singleLine=true,enabled=!busy)
    val assignment=MiniPublishedManualContext.create(sa,kind,make,model,year,generation,variant,system)
    Button(enabled=!busy&&current!=null&&assignment!=null,onClick={
        val checked=current?:return@Button
        val mapped=assignment?:return@Button
        val at=System.currentTimeMillis()/1000
        val result=TruckOfflineReview.decode(protocol,raw,sourceText,MiniPublishedDmContext(checked,mapOf(mapped),at))
        display=ReferenceDisplay(checked,result.publishedReferences)
    },modifier=Modifier.fillMaxWidth()){Text("Сопоставить с ТехБазой")}
    display?.takeIf{it.catalog.currentAt(now)&&it.catalog.sequence==current?.sequence}?.let{result->
        Text("Справочные совпадения: "+result.rows.size)
        if(result.rows.isEmpty())Text("Однозначных опубликованных совпадений нет.")
        result.rows.take(40).forEach{r->
            HorizontalDivider()
            Text("SA "+r.sourceAddress+" · "+r.kind.name+" · SPN/FMI "+r.code)
            Text(r.title)
            Text("Источник: "+r.source)
            Text("Версия "+r.sequence+" · ревизия "+r.revision.take(12))
        }
        if(result.rows.size>40)Text("Показано 40 совпадений.")
        Text("Это справка по введённым данным, не диагноз и не подтверждение исправности. Исходный ответ и счётчик неизвестных кодов не меняются.")
    }
}
