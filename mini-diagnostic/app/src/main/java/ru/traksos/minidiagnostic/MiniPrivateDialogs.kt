package ru.traksos.minidiagnostic

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.CancellationSignal
import android.os.SystemClock
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.*
import kotlin.coroutines.resume

@Composable
fun MiniAccountDialog(onClose:()->Unit){
    val context=LocalContext.current;val scope=rememberCoroutineScope()
    val hasServer=BuildConfig.MINI_API_URL.isNotBlank()
    var key by remember{mutableStateOf("")};var busy by remember{mutableStateOf(false)}
    var showKey by remember{mutableStateOf(false)}
    var unlinkConfirm by remember{mutableStateOf(false)}
    var message by remember{mutableStateOf("")}
    var expiry by remember{mutableLongStateOf(0L)}
    var linked by remember{mutableStateOf(false)}
    var count by remember{mutableIntStateOf(0)}
    var founder by remember{mutableStateOf<Boolean?>(null)}
    var accountLoaded by remember{mutableStateOf(false)}
    var revision by remember{mutableIntStateOf(0)}
    val accountPrefs=remember(context){context.getSharedPreferences("mini_private_history_v1",Context.MODE_PRIVATE)}
    DisposableEffect(accountPrefs){
        val listener=android.content.SharedPreferences.OnSharedPreferenceChangeListener{_,_->revision++}
        accountPrefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose{accountPrefs.unregisterOnSharedPreferenceChangeListener(listener)}
    }
    LaunchedEffect(revision){
        val snapshot=withContext(Dispatchers.IO){
            Triple(MiniPrivateHistory.linked(context),MiniPrivateHistory.expiry(context),MiniPrivateHistory.pending(context))
        }
        linked=snapshot.first;expiry=snapshot.second;count=snapshot.third
        accountLoaded=true
    }
    LaunchedEffect(Unit){founder=withContext(Dispatchers.IO){MiniFounderGrant.enabled()&&MiniFounderGrant.active(context)}}
    MiniScrollableDialog("Личный кабинет",onClose,canClose=!busy,spacing=12){
            OutlinedCard(Modifier.fillMaxWidth()){
                Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                    Text("Активация приложения",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                    Text(when{
                        founder==null -> "Проверка доступа…"
                        founder==true -> "Телефон активирован · доступ владельца"
                        !BuildConfig.MINI_FOUNDER_REQUIRED -> "Тестовая сборка без активации"
                        else -> "Доступ владельца не подтверждён"
                    })
                    if(founder==true)Text("Профессиональный доступ владельца бессрочный. Подключение личной истории выполняется отдельно.",style=MaterialTheme.typography.bodySmall)
                }
            }
            if(!accountLoaded){MiniLoadingLine();return@MiniScrollableDialog}
            if(!hasServer){
                Text("В этой версии вход и синхронизация с личным кабинетом недоступны.")
                Text("Сохранённые на телефоне диагностики открываются во вкладке «История».",
                    style=MaterialTheme.typography.bodyMedium)
            }
            if(hasServer || linked || count>0)OutlinedCard(Modifier.fillMaxWidth()){
                Column(Modifier.fillMaxWidth().padding(14.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                    Text("Подписка и личная история",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                    val subscription=miniAccountSubscriptionStatus(linked,expiry,System.currentTimeMillis())
                    Text(subscription,fontWeight=FontWeight.SemiBold,
                        color=if(linked&&expiry>System.currentTimeMillis())MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
                    if(linked&&expiry>0)Text("Срок действия: "+java.text.DateFormat.getDateTimeInstance().format(java.util.Date(expiry)),style=MaterialTheme.typography.bodyMedium)
                    if(hasServer){
                        if(!linked)Text("Получите ключ в личном кабинете TrakSOS.",style=MaterialTheme.typography.bodyMedium)
                        Text("После входа в поиске появится ваша техника. Отчёты об опросах сохраняются в личной истории автоматически. Отправка технического журнала включается отдельно в настройках.",style=MaterialTheme.typography.bodySmall)
                    }
                    HorizontalDivider()
                    Text(if(count==0)"Нет отчётов в очереди отправки" else "Ожидают отправки: "+count,style=MaterialTheme.typography.bodyMedium)
                }
            }
            if(!linked && hasServer){
            Text("Вход по ключу подписки",fontWeight=FontWeight.SemiBold)
            Text("Это отдельный 64-символьный ключ кабинета, не персональный код активации телефона.",style=MaterialTheme.typography.bodySmall)
            OutlinedTextField(key,{if(it.length<=64)key=it},label={Text("Ключ подписки")},singleLine=true,
                visualTransformation=if(showKey)VisualTransformation.None else PasswordVisualTransformation(),
                enabled=!busy,modifier=Modifier.fillMaxWidth(),supportingText={Text(key.length.toString()+" / 64")},
                trailingIcon={TextButton(onClick={showKey=!showKey},enabled=!busy){Text(if(showKey)"Скрыть" else "Показать")}})
            Button(enabled=!busy&&key.matches(Regex("[0-9a-f]{64}")),modifier=Modifier.fillMaxWidth().heightIn(min=48.dp),onClick={
                busy=true;message=""
                val entered=key.trim()
                scope.launch{
                    try{
                        val ok=withContext(Dispatchers.IO){MiniPrivateHistory.activate(context,entered)}
                        message=if(ok)"Кабинет подключён" else "Подписка неактивна или есть очередь другого аккаунта"
                        if(ok){key="";showKey=false;linked=true;expiry=MiniPrivateHistory.expiry(context)}
                    }catch(e:CancellationException){throw e}
                    catch(_:Exception){message="Не удалось проверить ключ"}
                    finally{busy=false;count=MiniPrivateHistory.pending(context)}
                }
            }){Text(if(busy)"Проверяем ключ…" else "Войти по ключу")}
            }else if(linked){
            if(hasServer)OutlinedButton(enabled=!busy,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp),onClick={
                MiniPrivateHistory.schedule(context);count=MiniPrivateHistory.pending(context);expiry=MiniPrivateHistory.expiry(context)
                message="Отправка запланирована. Отчёты останутся в очереди до подтверждения сервера."
                revision++
            }){Text("Синхронизировать")}
            if(!hasServer && count>0)Text("Чтобы не потерять отчёты, отключить кабинет можно после синхронизации в версии с доступом к серверу.")
            else OutlinedButton(enabled=!busy,onClick={unlinkConfirm=true},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Отключить кабинет")}
            }
            if(busy)MiniLoadingLine()
            if(message.isNotEmpty())Text(message,style=MaterialTheme.typography.bodySmall)
    }
    if(unlinkConfirm)AlertDialog(onDismissRequest={unlinkConfirm=false},title={Text("Отключить кабинет?")},
        text={Text("Подписка будет отвязана от этого приложения. Неотправленные отчёты нужно сначала синхронизировать.")},
        confirmButton={TextButton(onClick={
            unlinkConfirm=false
            if(MiniPrivateHistory.unlink(context)){linked=false;expiry=0;message="Кабинет отключён"}
            else message="Сначала отправьте накопленные отчёты"
        }){Text("Отключить")}},dismissButton={TextButton(onClick={unlinkConfirm=false}){Text("Отмена")}})
}
internal fun miniAccountSubscriptionStatus(linked:Boolean,expiry:Long,now:Long):String=when{
    !linked -> "Кабинет не подключён"
    expiry<=0L -> "Кабинет подключён · срок не подтверждён"
    expiry<=now -> "Кабинет подключён · срок истёк"
    else -> "Кабинет подключён · подписка действует"
}

private val trailerChoices=listOf(
    TruckCandidate("Schmitz Cargobull",listOf("S.CS","S.KO","S.KI")),
    TruckCandidate("Krone",listOf("Profi Liner","Cool Liner","Mega Liner")),
    TruckCandidate("Kögel",listOf("Cargo","Mega","Cool")),
    TruckCandidate("Wielton",listOf("Шторный","Самосвальный","Рефрижератор")),
    TruckCandidate("Тонар",listOf("Шторный","Самосвальный","Рефрижератор")),
    TruckCandidate("НЕФАЗ",listOf("Полуприцеп","Прицеп")),
    TruckCandidate("МАЗ",listOf("Полуприцеп","Прицеп")),
    TruckCandidate("Другой производитель",listOf("Модель неизвестна"))
)
@SuppressLint("MissingPermission")
private suspend fun foregroundPoint(context:Context):MiniReportPoint? {
    if(context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)!=PackageManager.PERMISSION_GRANTED)return null
    val lm=context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager?:return null
    fun fresh(l:Location?):MiniReportPoint?{
        if(l==null||!l.hasAccuracy()||l.accuracy !in 0f..100000f||
            l.latitude !in -90.0..90.0||l.longitude !in -180.0..180.0)return null
        val age=(SystemClock.elapsedRealtimeNanos()-l.elapsedRealtimeNanos)/1000000L
        if(age !in 0L..120000L)return null
        return MiniReportPoint(l.latitude,l.longitude,l.time,l.accuracy.toDouble())
    }
    // Coarse foreground location only. No background permission or continuous tracking.
    if(Build.VERSION.SDK_INT>=30&&runCatching{lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)}.getOrDefault(false)){
        val value=withTimeoutOrNull(12000L){
            suspendCancellableCoroutine<Location?>{cont->
                val signal=CancellationSignal()
                cont.invokeOnCancellation{signal.cancel()}
                try{lm.getCurrentLocation(LocationManager.NETWORK_PROVIDER,signal,context.mainExecutor){l->if(cont.isActive)cont.resume(l)}}
                catch(_:Exception){if(cont.isActive)cont.resume(null)}
            }
        }
        fresh(value)?.let{return it}
    }
    return fresh(runCatching{lm.getLastKnownLocation(LocationManager.NETWORK_PROVIDER)}.getOrNull())
}
@Composable
fun MiniPrivateReportDialog(kind:VehicleKind,route:AutocomRecordedRoute,format:AutocomRecordedFormat,
    origin:MiniCaptureOrigin,result:AutocomRecordedResult,observedAt:Long,initialVehicle:String,
    onSaved:()->Unit,onClose:()->Unit,diagnosticEvidence:MiniImportedDmEvidence?=null){
    val context=LocalContext.current;val scope=rememberCoroutineScope()
    val hasServer=BuildConfig.MINI_API_URL.isNotBlank()
    if(!hasServer && !MiniPrivateHistory.linked(context)){
        AlertDialog(onDismissRequest=onClose,title={Text("Личный кабинет недоступен")},
            text={Text("В этой версии можно сохранить сводку на телефоне. Вернитесь к результату и выберите «Сохранить сводку в общую историю».")},
            confirmButton={TextButton(onClick=onClose){Text("К результату")}})
        return
    }
    val choices=if(kind==VehicleKind.TRUCK)TruckCatalog.candidates else trailerChoices
    val initial=choices.firstOrNull{initialVehicle.startsWith(it.maker+" ·")||initialVehicle==it.maker}
    var maker by remember{mutableStateOf(initial?.maker.orEmpty())}
    var model by remember{mutableStateOf(initial?.families?.firstOrNull{initialVehicle.endsWith(" · "+it)}.orEmpty())}
    var orderRows by remember{mutableStateOf(emptyList<MiniAssignedOrder>())}
    var orderOpen by remember{mutableStateOf(false)};var loadingOrders by remember{mutableStateOf(false)}
    var order by remember{mutableStateOf<MiniAssignedOrder?>(null)}
    var garageRows by remember{mutableStateOf(emptyList<MiniGarageVehicle>())}
    var garageOpen by remember{mutableStateOf(false)};var loadingGarage by remember{mutableStateOf(false)}
    var garageVehicle by remember{mutableStateOf<MiniGarageVehicle?>(null)}
    var chooseMaker by remember{mutableStateOf(false)};var chooseModel by remember{mutableStateOf(false)}
    var block by remember{mutableStateOf("")};var part by remember{mutableStateOf("")}
    var point by remember{mutableStateOf<MiniReportPoint?>(null)}
    var busy by remember{mutableStateOf(false)};var locating by remember{mutableStateOf(false)}
    var msg by remember{mutableStateOf("")}
    val id=remember{java.util.UUID.randomUUID().toString()}
    fun locate(){
        locating=true;msg=""
        scope.launch{
            try{
                val p=foregroundPoint(context)
                point=p?.takeIf{kotlin.math.abs(it.capturedAt-observedAt)<=30*60000L}
                msg=if(point!=null)"Место привязано" else "Свежая геопозиция недоступна. Можно сохранить без места."
            }catch(e:CancellationException){throw e}
            catch(_:Exception){msg="Не удалось получить геопозицию"}
            finally{locating=false}
        }
    }
    val permission=rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()){granted->
        if(granted)locate() else msg="Разрешение не предоставлено. Сохранение без места доступно."
    }
    AlertDialog(onDismissRequest={if(!busy)onClose()},title={Text("Сохранить диагностику в личной истории")},text={
        Column(Modifier.heightIn(max=530.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(java.text.DateFormat.getDateTimeInstance().format(java.util.Date(observedAt))+" · "+kind.title)
            Text("Результат офлайн-разбора. Марка и блок указываются вручную; это не подтверждение идентификации.")
            if(diagnosticEvidence!=null)Text("В историю также сохраняются структурированные SPN/FMI, статус и счётчик ЭБУ при наличии. Время — дата наблюдения, не дата возникновения ошибки.")
            if(hasServer && MiniPrivateHistory.linked(context)){
                OutlinedButton(enabled=!busy&&!loadingOrders&&!loadingGarage,onClick={
                    loadingOrders=true;msg="";scope.launch{
                        try{
                            orderRows=withContext(Dispatchers.IO){MiniPrivateHistory.orders(context)}
                            orderOpen=true
                            if(orderRows.isEmpty())msg="Нет доступных активных заявок мастера"
                        }catch(e:CancellationException){throw e}
                        catch(_:Exception){orderRows=emptyList();orderOpen=false;msg="Заявки недоступны. Можно сохранить отчёт без связи."}
                        finally{loadingOrders=false}
                    }
                },modifier=Modifier.fillMaxWidth()){Text(if(loadingOrders)"Загрузка заявок…" else "Привязать к моей заявке")}
                if(orderOpen)orderRows.forEach{item->TextButton(enabled=!busy,onClick={
                    order=item;garageVehicle=null;orderOpen=false;garageOpen=false
                    if(kind==VehicleKind.TRUCK){maker=item.brand;model=item.model;chooseMaker=false;chooseModel=false}
                }){Text("№"+item.number+" · "+listOf(item.brand,item.model).filter{it.isNotBlank()}.joinToString(" "))}}
                order?.let{item->Text("Заявка №"+item.number+" · отчёт остаётся личным")
                    TextButton(enabled=!busy,onClick={order=null}){Text("Снять связь с заявкой")}}
            }
            if(hasServer && MiniPrivateHistory.linked(context)){
                OutlinedButton(enabled=!busy&&!loadingGarage,onClick={
                    loadingGarage=true;msg="";scope.launch{
                        try{
                            garageRows=withContext(Dispatchers.IO){MiniPrivateHistory.garage(context,kind)}
                            garageOpen=true
                            if(garageRows.isEmpty())msg="В вашем гараже нет доступных машин"
                        }catch(e:CancellationException){throw e}
                        catch(_:Exception){garageRows=emptyList();garageOpen=false;msg="Гараж недоступен. Выберите марку и модель вручную."}
                        finally{loadingGarage=false}
                    }
                },modifier=Modifier.fillMaxWidth()){Text(if(loadingGarage)"Загрузка гаража…" else if(kind==VehicleKind.TRAILER)"Выбрать прицеп из моего гаража" else "Выбрать машину из моего гаража")}
                if(garageOpen)garageRows.forEach{v->TextButton(enabled=!busy,onClick={
                    order=null;garageVehicle=v;maker=v.brand;model=v.model;garageOpen=false;chooseMaker=false;chooseModel=false
                }){Text(listOf(v.brand,v.model,v.plate).filter{it.isNotBlank()}.joinToString(" · "))}}
                garageVehicle?.let{v->Text("Выбрана машина: "+listOf(v.brand,v.model,v.plate).filter{it.isNotBlank()}.joinToString(" · "))
                    TextButton(enabled=!busy,onClick={garageVehicle=null;msg="Привязка снята"}){Text("Снять привязку")}}
            }
            OutlinedButton(enabled=!busy,onClick={garageVehicle=null;chooseMaker=!chooseMaker},modifier=Modifier.fillMaxWidth()){Text(maker.ifBlank{"Выбрать марку"})}
            if(chooseMaker){
                TextButton(onClick={maker="";model="";chooseMaker=false}){Text("Марка неизвестна")}
                choices.forEach{item->TextButton(onClick={maker=item.maker;model="";chooseMaker=false}){Text(item.maker)}}
            }
            OutlinedButton(enabled=!busy&&maker.isNotBlank(),onClick={garageVehicle=null;chooseModel=!chooseModel},modifier=Modifier.fillMaxWidth()){Text(model.ifBlank{"Выбрать модель / семейство"})}
            if(chooseModel){
                TextButton(onClick={model="";chooseModel=false}){Text("Модель неизвестна")}
                choices.firstOrNull{it.maker==maker}?.families.orEmpty().forEach{m->TextButton(onClick={model=m;chooseModel=false}){Text(m)}}
            }
            OutlinedTextField(block,{if(it.length<=120)block=it},label={Text("Название ЭБУ (если известно)")},enabled=!busy,singleLine=true,modifier=Modifier.fillMaxWidth())
            OutlinedTextField(part,{if(it.length<=120)part=it},label={Text("Артикул ЭБУ (не серийный номер)")},enabled=!busy,singleLine=true,modifier=Modifier.fillMaxWidth())
            Text(if(hasServer)"После синхронизации отчёт будет доступен в личном кабинете TrakSOS."
                else "Отчёт останется в очереди на телефоне. Для отправки нужна версия с доступом к серверу.")
            Text("Место указывать необязательно. В исследовательский журнал оно не передаётся.")
            OutlinedButton(enabled=!busy&&!locating&&!loadingGarage&&!loadingOrders,onClick={
                if(context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)==PackageManager.PERMISSION_GRANTED)locate()
                else permission.launch(Manifest.permission.ACCESS_COARSE_LOCATION)
            },modifier=Modifier.fillMaxWidth()){Text(if(locating)"Определяем место…" else "Привязать место диагностики")}
            point?.let{p->
                Text("Место привязано · точность около "+p.accuracyM.toInt()+" м")
                TextButton(enabled=!busy,onClick={point=null;msg="Место удалено из отчёта"}){Text("Убрать место")}
            }
            Text("Не вводите лишние персональные данные в описание ЭБУ.")
            if(msg.isNotEmpty())Text(msg)
        }
    },confirmButton={Button(enabled=!busy&&!locating&&!loadingGarage&&!loadingOrders,onClick={
        busy=true
        scope.launch{
            try{
                val saved=withContext(Dispatchers.IO){MiniPrivateHistory.save(context,id,observedAt,kind,route,format,origin,maker,model,block,part,result,point,garageVehicle?.id?.takeIf{kind==VehicleKind.TRUCK},order?.id,garageVehicle?.id?.takeIf{kind==VehicleKind.TRAILER},diagnosticEvidence)}
                when(saved){
                    MiniPrivateHistory.Saved.QUEUED->onSaved()
                    MiniPrivateHistory.Saved.NOT_LINKED->msg="Сначала подключите подписку в главном меню"
                    MiniPrivateHistory.Saved.EXPIRED->msg="Подписка истекла. Продлите её и проверьте ключ"
                    MiniPrivateHistory.Saved.FULL_OR_INVALID->msg="Очередь заполнена или отчёт слишком большой. Данные не отправлены."
                }
            }catch(e:CancellationException){throw e}
            catch(_:Exception){msg="Не удалось сохранить отчёт"}
            finally{busy=false}
        }
    }){Text("Сохранить в мою историю")}},dismissButton={TextButton(enabled=!busy,onClick=onClose){Text("Отмена")}})
}
