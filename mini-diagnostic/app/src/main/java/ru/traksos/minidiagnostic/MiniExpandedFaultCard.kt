package ru.traksos.minidiagnostic

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.ui.platform.LocalContext
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

// Every entry point keeps its exact scope, materials, image and downloaded key.
// Full repair material is gated again inside its own composables so an alternate
// caller cannot bypass the professional-access decision.
@Composable
internal fun MiniExpandedFaultCard(help:MiniFaultHelp,contextLine:String?=null,
    extra:@Composable ()->Unit={},image:@Composable ()->Unit={},repair:MiniRepairReference?=null,
    materials:List<MiniRepairMaterial> = emptyList(),downloadedKey:MiniRepairKey?=null){
    var expanded by rememberSaveable(help.code,contextLine){mutableStateOf(false)}
    val context=LocalContext.current
    var copyNotice by remember(help.code,contextLine,expanded){mutableStateOf("")}
    OutlinedCard(onClick={expanded=true},modifier=Modifier.fillMaxWidth(),shape=RoundedCornerShape(16.dp)){
        Column(Modifier.fillMaxWidth().padding(14.dp),verticalArrangement=Arrangement.spacedBy(7.dp)){
            Row(verticalAlignment=Alignment.CenterVertically){
                Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(3.dp)){
                    Text(help.code,color=MaterialTheme.colorScheme.primary,fontWeight=FontWeight.Bold,
                        style=MaterialTheme.typography.labelLarge)
                    Text(help.title,fontWeight=FontWeight.Bold,style=MaterialTheme.typography.titleMedium)
                }
                Text("›",color=MaterialTheme.colorScheme.primary,style=MaterialTheme.typography.headlineSmall)
            }
            MiniFaultStateLabel(help.status)
            if(contextLine!=null)Text(contextLine,style=MaterialTheme.typography.bodySmall)
            Text(help.meaning,style=MaterialTheme.typography.bodyMedium,maxLines=2,overflow=TextOverflow.Ellipsis)
            Text("Подробнее: проверки и рекомендации",color=MaterialTheme.colorScheme.primary,
                style=MaterialTheme.typography.labelMedium,fontWeight=FontWeight.SemiBold)
        }
    }
    if(expanded){
        androidx.compose.ui.window.Dialog(onDismissRequest={expanded=false},
            properties=androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth=false,decorFitsSystemWindows=false)){
            Surface(Modifier.fillMaxSize(),color=MaterialTheme.colorScheme.background){
                Column(Modifier.fillMaxSize().miniDialogSafeArea()){
                    MiniDialogHeader("Неисправность",{expanded=false})
                    Column(Modifier.weight(1f).fillMaxWidth().miniScreenEnter()
                        .verticalScroll(androidx.compose.foundation.rememberScrollState()).padding(16.dp),
                        verticalArrangement=Arrangement.spacedBy(14.dp)){
                        Card(Modifier.fillMaxWidth()){
                            Column(Modifier.fillMaxWidth().padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                                Text("Код неисправности",style=MaterialTheme.typography.labelMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
                                SelectionContainer{
                                    Text(help.code,color=MaterialTheme.colorScheme.primary,fontWeight=FontWeight.Bold,
                                        style=MaterialTheme.typography.headlineSmall)
                                }
                                Text(help.title,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
                                MiniFaultStateLabel(help.status)
                                if(contextLine!=null)Text(contextLine,style=MaterialTheme.typography.bodySmall)
                                OutlinedButton(onClick={
                                    copyNotice=runCatching{
                                        val clipboard=context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                                        clipboard.setPrimaryClip(ClipData.newPlainText("Код неисправности",help.code))
                                    }.fold({"Код скопирован"},{"Не удалось скопировать код"})
                                },modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Копировать код")}
                                if(copyNotice.isNotEmpty())Text(copyNotice,style=MaterialTheme.typography.bodySmall)
                            }
                        }
                        MiniFaultSection("Расшифровка"){
                            Text(help.meaning)
                            Text(help.plain,style=MaterialTheme.typography.bodyMedium)
                        }
                        MiniFaultSection("Рекомендации и безопасность"){
                            Text(help.next)
                            if(repair==null)Text("Подробная инструкция для этого кода во встроенной базе отсутствует.",
                                color=MaterialTheme.colorScheme.onSurfaceVariant,style=MaterialTheme.typography.bodySmall)
                        }
                        MiniRepairDetails(repair,materials)
                        MiniDownloadedRepairSupplement(downloadedKey,repair)
                        if(downloadedKey==null)MiniLinkedReferenceSearch(help.code)
                        image()
                        MiniFaultSection("Источники и материалы"){
                            Text(help.source?:"Точная заводская инструкция или схема для этого кода не подключена.",
                                style=MaterialTheme.typography.bodySmall)
                        }
                        extra()
                    }
                }
            }
        }
    }
}

@Composable
private fun MiniFaultStateLabel(status:String){
    val active=status.startsWith("Активная")
    Surface(shape=RoundedCornerShape(8.dp),
        color=if(active)MaterialTheme.colorScheme.errorContainer else MaterialTheme.colorScheme.surfaceVariant){
        Text(status,modifier=Modifier.padding(horizontal=9.dp,vertical=5.dp),
            color=if(active)MaterialTheme.colorScheme.onErrorContainer else MaterialTheme.colorScheme.onSurfaceVariant,
            style=MaterialTheme.typography.labelMedium)
    }
}

@Composable
private fun MiniFaultSection(title:String,content:@Composable ColumnScope.()->Unit){
    OutlinedCard(Modifier.fillMaxWidth()){
        Column(Modifier.fillMaxWidth().padding(14.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(title,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.SemiBold)
            content()
        }
    }
}
@Composable
internal fun MiniImportedFaultCards(cards:List<MiniFaultHelp>,details:List<String>){
    var showTechnical by remember(cards,details){mutableStateOf(false)}
    var page by remember(cards){mutableIntStateOf(0)}
    if(cards.isNotEmpty()){
        Text("Коды из сохранённой записи",fontWeight=FontWeight.Bold)
        val safePage=miniObservedFaultPage(page,cards.size,12)
        cards.drop(safePage*12).take(12).forEachIndexed{i,help->
            key(safePage*12+i,help.code){MiniExpandedFaultCard(help)}
        }
        MiniReferencePager(safePage,cards.size){page=it}
    }else{
        Text("Отдельные карточки для этого формата пока не сформированы. Доступен исходный результат разбора.")
    }
    TextButton(onClick={showTechnical=!showTechnical}){Text(if(showTechnical)"Скрыть технические данные" else "Подробности исходной записи")}
    if(showTechnical){
        details.take(80).forEach{Text(it,style=MaterialTheme.typography.bodySmall)}
        if(details.size>80)Text("Остальные данные находятся в исходной записи.")
    }
}

@Composable
internal fun MiniRepairDetails(repair:MiniRepairReference?,materials:List<MiniRepairMaterial> = emptyList()){
    val access=rememberMiniProfessionalAccess()
    if(!access.allowed()){
        MiniProfessionalRepairLocked(access)
        return
    }
    val context=LocalContext.current
    var notice by remember(repair,materials){mutableStateOf("")}
    if(repair!=null){
        MiniFaultSection("Применимость инструкции"){
            Text(repair.scope)
            Text(if(repair.originalPageReviewed)"Таблицы оригинального руководства визуально сверены. Перед измерениями подтвердите исполнение и конфигурацию." else "Справочная ориентировка; точные заводские страницы требуют дополнительной сверки. Перед измерениями откройте руководство и подтвердите конфигурацию.",style=MaterialTheme.typography.bodySmall)
        }
        MiniFaultSection("Где искать"){Text(repair.location)}
        MiniFaultSection("Что проверить"){
            repair.checks.forEachIndexed{i,check->Text("${i+1}. "+check)}
        }
        MiniFaultSection("Контрольные значения / условия DTC"){
            if(repair.measurements.isEmpty())Text("Точные контрольные значения пока не внесены.",style=MaterialTheme.typography.bodySmall)
            repair.measurements.forEach{value->
                Surface(color=MaterialTheme.colorScheme.surfaceVariant,shape=RoundedCornerShape(8.dp),modifier=Modifier.fillMaxWidth()){
                    Text(value,modifier=Modifier.padding(10.dp),style=MaterialTheme.typography.bodyMedium)
                }
            }
        }
        MiniFaultSection("Цепь и проводка"){Text(repair.wiring?:"Распиновка не подтверждена.")}
    }else{
        Text("Точные контрольные значения и контакты для этой ошибки ещё не внесены.",style=MaterialTheme.typography.bodySmall)
    }
    val links=(repair?.materials.orEmpty()+materials).filter{MiniRepairLocal.validUrl(it.url)}.distinctBy{it.url}
    if(links.isNotEmpty()){
        Text("Документы производителя",fontWeight=FontWeight.Bold)
        if(materials.isNotEmpty())Text("Схемы-примеры: сопоставьте число осей, конфигурацию тормозов и маркировку. Не схема именно вашего прицепа.",style=MaterialTheme.typography.bodySmall)
        links.forEach{item->
            OutlinedButton(onClick={
                runCatching{context.startActivity(Intent(Intent.ACTION_VIEW,Uri.parse(item.url)))}
                    .onFailure{notice="Не удалось открыть документ. Проверьте интернет или PDF-просмотрщик."}
            },modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(item.title)}
        }
        if(notice.isNotEmpty())Text(notice,style=MaterialTheme.typography.bodySmall)
    }
}

@Composable
internal fun MiniDownloadedRepairSupplement(key:MiniRepairKey?,bundled:MiniRepairReference?){
    if(key==null)return
    val access=rememberMiniProfessionalAccess()
    if(!access.allowed())return
    val data by MiniRepairLocal.current.collectAsState()
    val row=remember(data,key){MiniRepairLocal.find(data,key)}?:return
    val repair=remember(row){MiniRepairLocal.help(row)}
    HorizontalDivider()
    Text("Дополнение из загруженной базы · версия "+data!!.release.version,fontWeight=FontWeight.Bold)
    Text("Исследовательская запись. Не заменяет заводскую инструкцию и не подтверждает применимость.",style=MaterialTheme.typography.bodySmall)
    Text(row.getString("description"))
    if(repair!=null&&repair!=bundled){
        Text("При расхождении данных сверяйте точную редакцию оригинального руководства.",style=MaterialTheme.typography.bodySmall)
        MiniRepairDetails(repair)
    }else if(repair==null)Text("Расширенная инструкция ещё не внесена.")
    else Text("Дополнение совпадает со встроенной справкой.",style=MaterialTheme.typography.bodySmall)
    Text(row.getString("source"),style=MaterialTheme.typography.bodySmall)
}

@Composable
internal fun MiniProfessionalRepairLocked(access:MiniProfessionalAccess){
    MiniFaultSection("Профессиональные материалы"){
        Text(when(access){
            MiniProfessionalAccess.CHECKING -> "Проверяем профессиональный доступ…"
            MiniProfessionalAccess.DENIED_SIGNED_OUT -> "Полные проверки, схемы и контрольные значения доступны после подтверждения профессионального доступа."
            MiniProfessionalAccess.DENIED_EXPIRED -> "Срок подключённого кабинета истёк. Полные ремонтные материалы скрыты."
            MiniProfessionalAccess.DENIED_TIER_UNCONFIRMED -> "Кабинет подключён, но профессиональный уровень не подтверждён сервером. Обычный ключ истории не открывает ремонтные материалы."
            MiniProfessionalAccess.ALLOWED_OWNER -> "Доступ владельца подтверждён."
        },style=MaterialTheme.typography.bodySmall)
    }
}
