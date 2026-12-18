package ru.traksos.minidiagnostic

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import ru.traksos.minidiagnostic.CdpActrosMp3RecordedReply.Profile
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
internal fun MiniOfflineDiagnosticSources(kind:VehicleKind,onClose:()->Unit){
    val context=LocalContext.current
    val job=rememberCoroutineScope()
    var loading by remember{mutableStateOf(false)}
    var showTrace by remember{mutableStateOf(false)}
    var catalog by remember{mutableStateOf<AutocomOfflineCatalog?>(null)}
    var catalogMessage by remember{mutableStateOf("")}
    var systemId by remember{mutableStateOf("")}
    var section by remember{mutableStateOf("")}
    var selected by remember{mutableStateOf<AutocomSelection?>(null)}
    var from by remember{mutableStateOf(AutocomOfflineTransport.USB_EXPORT)}
    var modelPair by remember{mutableStateOf("")}
    var firmwarePair by remember{mutableStateOf("")}
    var diagnosticPair by remember{mutableStateOf("")}
    var module by remember{mutableStateOf(Profile.MR)}
    var trace by remember{mutableStateOf<MiniTraceReviewResult?>(null)}

    val catalogPicker=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){ uri ->
        if(uri!=null && !loading){
            // A failed replacement must not leave the previous private catalogue selected.
            catalog=null;selected=null;catalogMessage="";loading=true
            job.launch{
                try{
                    catalog=withContext(Dispatchers.IO){
                        context.contentResolver.openInputStream(uri)?.use{ stream -> AutocomOfflineCatalog.inspectUnpinned(stream) }
                    }
                    catalogMessage=if(catalog==null) "Не удалось открыть CSV." else "Каталог открыт локально, без проверенных привязок."
                }catch(e:CancellationException){throw e}
                catch(_:Exception){catalogMessage="CSV отклонён: нужен каталог Autocom поддерживаемого формата."}
                finally{loading=false}
            }
        }
    }

    MiniScrollableDialog("Источники диагностики",onClose,canClose=!loading,showConnection=false,spacing=8){
        Text("Только разбор на телефоне. Экран не подключается к адаптеру, не отправляет команды и не меняет историю машины.")
        Text("Текущее разрешение и канал Bluetooth проверяйте отдельно в отчёте о соединении. Записанные ответы не означают, что канал или ЭБУ доступны сейчас.")
        if(kind==VehicleKind.TRUCK){
            TextButton(onClick={showTrace=!showTrace},enabled=!loading,modifier=Modifier.fillMaxWidth()){
                Text(if(showTrace)"Открыть каталог кандидатов" else "Открыть стадии записи Actros MP3")
            }
        }
        if(!showTrace){
            Text("Каталог кандидатов Autocom: грузовики и прицепы. Текстовый ID каталога не является адресом ЭБУ.")
            OutlinedButton(onClick={catalogPicker.launch(arrayOf("text/csv","text/plain","application/octet-stream","application/vnd.ms-excel"))},
                enabled=!loading,modifier=Modifier.fillMaxWidth()){Text("Открыть CSV каталога")}
            if(loading)Text("Проверяем CSV…")
            if(catalogMessage.isNotEmpty())Text(catalogMessage)
            catalog?.let { current ->
                Text("Рядов в файле: "+current.rows.size+" · разделов: "+current.rows.map{it.sectionCode}.toSet().size)
                OutlinedTextField(systemId,{ v -> if(v.length<=16){systemId=v;selected=null} },
                    label={Text("SystemId из каталога, с исходными нулями")},singleLine=true,modifier=Modifier.fillMaxWidth())
                OutlinedTextField(section,{ v -> if(v.length<=3){section=v;selected=null} },
                    label={Text("Код раздела, если известен")},singleLine=true,modifier=Modifier.fillMaxWidth())
                Button(onClick={
                    selected=AutocomOfflineProfileSelector(current)
                        .select(AutocomCatalogQuery(systemId,section.takeIf{it.isNotBlank()}))
                },enabled=CATALOG_SYSTEM.matches(systemId) && (section.isEmpty() || CATALOG_SECTION.matches(section)),
                    modifier=Modifier.fillMaxWidth()){Text("Найти кандидатов")}
                selected?.let { r ->
                    Text(when(r.status){
                        AutocomSelectionStatus.NOT_SUPPORTED -> "В этой копии каталога совпадений нет. Поддержка автомобиля не определена."
                        AutocomSelectionStatus.MANUAL_REQUIRED -> "Кандидатов: "+r.candidateCount+". Нужна проверенная привязка модели, поколения и версии блока."
                        AutocomSelectionStatus.REVIEWED_OFFLINE -> "Есть проверенная офлайн-привязка. Живой доступ к блоку не подтверждён."
                    })
                }
            }
        }else{
            Text("Actros MP3 2013 · сохранённые пары из одного сеанса, в порядке кадров. Выбор здесь задаёт заявленный контекст, а не определяет автомобиль.")
            AutocomOfflineTransport.entries.forEach{ option ->
                TextButton(onClick={from=option;trace=null},modifier=Modifier.fillMaxWidth()){
                    Text((if(from==option)"✓ " else "")+(if(option==AutocomOfflineTransport.USB_EXPORT)"USB-запись" else "Bluetooth-запись"))
                }
            }
            Profile.values().forEach{ option ->
                TextButton(onClick={module=option;trace=null},modifier=Modifier.fillMaxWidth()){
                    Text((if(module==option)"✓ " else "")+option.block)
                }
            }
            Text("Каждая пара: TX номер запрос, следующей строкой RX номер ответ. Для модели и прошивки нужны отдельные исходные пары.")
            OutlinedTextField(modelPair,{v->if(v.length<=640){modelPair=v;trace=null}},
                label={Text("Пара: модель адаптера")},minLines=2,maxLines=3,modifier=Modifier.fillMaxWidth())
            OutlinedTextField(firmwarePair,{v->if(v.length<=640){firmwarePair=v;trace=null}},
                label={Text("Пара: прошивка адаптера")},minLines=2,maxLines=3,modifier=Modifier.fillMaxWidth())
            OutlinedTextField(diagnosticPair,{v->if(v.length<=640){diagnosticPair=v;trace=null}},
                label={Text("Пара: обмен с блоком (необязательно)")},minLines=2,maxLines=3,modifier=Modifier.fillMaxWidth())
            Button(onClick={trace=MiniOfflineTraceReview.review(from,modelPair,firmwarePair,module,diagnosticPair)},
                enabled=modelPair.isNotBlank() && firmwarePair.isNotBlank(),modifier=Modifier.fillMaxWidth()){
                Text("Сверить стадии записи")
            }
            trace?.let{ result ->
                if(result.adapterModel!=null && result.adapterFirmware!=null)
                    Text("В записи: адаптер "+result.adapterModel+" · прошивка "+result.adapterFirmware+".")
                Text(when(result.status){
                    MiniTraceReviewStatus.ADAPTER_EVIDENCE_MISSING -> "Метаданные адаптера не подтверждены этими парами."
                    MiniTraceReviewStatus.ADAPTER_ONLY -> "Есть ответы адаптера. Обмен с ЭБУ не проверялся."
                    MiniTraceReviewStatus.TRANSPORT_UNSUPPORTED -> "Для этого транспорта или версии адаптера нет подтверждённого офлайн-профиля чтения ЭБУ."
                    MiniTraceReviewStatus.REJECTED_TRACE -> "Пара не соответствует выбранному блоку или формату. Это не означает, что кодов нет."
                    MiniTraceReviewStatus.ECU_REPLY_NOT_ESTABLISHED -> "В записи маркер адаптера. Ответ ЭБУ и наличие кодов не установлены."
                    MiniTraceReviewStatus.ADAPTER_ACK -> "Адаптер подтвердил этап открытия; ответ ЭБУ по этой паре не установлен."
                    MiniTraceReviewStatus.IDENTIFIER_ECHO -> "Получен ответ с ожидаемым эхом идентификатора. Точная аппаратная версия не определена."
                    MiniTraceReviewStatus.DTC_LIST -> if(result.codes.isEmpty())"Подтверждён пустой список кодов в записи."
                        else "Коды в записанном ответе: "+result.codes.joinToString(", ")+"."
                })
            }
        }
    }
}
