package ru.traksos.minidiagnostic

import android.content.Intent
import android.net.Uri
import androidx.compose.ui.platform.LocalContext
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.expandVertically
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

// No license/tier gate: all available content is displayed on explicit expansion.
@Composable
internal fun MiniExpandedFaultCard(help:MiniFaultHelp,contextLine:String?=null,
    extra:@Composable ()->Unit={},image:@Composable ()->Unit={},repair:MiniRepairReference?=null,
    materials:List<MiniRepairMaterial> = emptyList(),downloadedKey:MiniRepairKey?=null){
    var expanded by rememberSaveable(help.code,contextLine){mutableStateOf(false)}
    val active=help.status.startsWith("Активная")
    OutlinedCard(onClick={expanded=!expanded},modifier=Modifier.fillMaxWidth(),shape=RoundedCornerShape(16.dp)){
        Column(Modifier.fillMaxWidth().padding(14.dp),verticalArrangement=Arrangement.spacedBy(7.dp)){
            Row(verticalAlignment=Alignment.CenterVertically){
                Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(3.dp)){
                    Text(help.code,color=MaterialTheme.colorScheme.primary,fontWeight=FontWeight.Bold,
                        style=MaterialTheme.typography.labelLarge)
                    Text(help.title,fontWeight=FontWeight.Bold,style=MaterialTheme.typography.titleMedium)
                }
                Text(if(expanded)"⌃" else "⌄",color=MaterialTheme.colorScheme.primary,
                    style=MaterialTheme.typography.titleLarge)
            }
            Surface(shape=RoundedCornerShape(8.dp),
                color=if(active)MaterialTheme.colorScheme.errorContainer else MaterialTheme.colorScheme.surfaceVariant){
                Text(help.status,modifier=Modifier.padding(horizontal=9.dp,vertical=5.dp),
                    color=if(active)MaterialTheme.colorScheme.onErrorContainer else MaterialTheme.colorScheme.onSurfaceVariant,
                    style=MaterialTheme.typography.labelMedium)
            }
            if(contextLine!=null)Text(contextLine,style=MaterialTheme.typography.bodySmall)
            Text(help.meaning,style=MaterialTheme.typography.bodyMedium)
            Text(if(expanded)"Свернуть подробности" else "Подробнее · что это значит",color=MaterialTheme.colorScheme.primary,
                style=MaterialTheme.typography.labelMedium)
            AnimatedVisibility(visible=expanded,
                enter=expandVertically(tween(260))+fadeIn(tween(180,delayMillis=50)),
                exit=shrinkVertically(tween(200))+fadeOut(tween(150))){
                Column(verticalArrangement=Arrangement.spacedBy(9.dp)){
                    HorizontalDivider()
                    image()
                    Text("Простыми словами",fontWeight=FontWeight.Bold)
                    Text(help.plain)
                    Text("Что делать дальше",fontWeight=FontWeight.Bold)
                    Text(help.next)
                    MiniRepairDetails(repair,materials)
                    MiniDownloadedRepairSupplement(downloadedKey,repair)
                    Text("Справка и материалы",fontWeight=FontWeight.Bold)
                    if(help.source!=null)Text(help.source,style=MaterialTheme.typography.bodySmall)
                    else Text("Точная заводская инструкция или схема для этого кода не подключена.",style=MaterialTheme.typography.bodySmall)
                    extra()
                }
            }
        }
    }
}
@Composable
internal fun MiniImportedFaultCards(cards:List<MiniFaultHelp>,details:List<String>){
    var showTechnical by remember(cards,details){mutableStateOf(false)}
    var page by remember(cards){mutableIntStateOf(0)}
    if(cards.isNotEmpty()){
        Text("Коды из сохранённой записи",fontWeight=FontWeight.Bold)
        cards.drop(page*12).take(12).forEachIndexed{i,help->
            key(page*12+i,help.code){MiniExpandedFaultCard(help)}
        }
        if(cards.size>12){
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                OutlinedButton(onClick={page--},enabled=page>0,modifier=Modifier.weight(1f)){Text("Назад")}
                OutlinedButton(onClick={page++},enabled=(page+1)*12<cards.size,modifier=Modifier.weight(1f)){Text("Далее")}
            }
            Text("Страница "+(page+1)+" / "+((cards.size+11)/12))
        }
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
    val context=LocalContext.current
    var notice by remember(repair,materials){mutableStateOf("")}
    if(repair!=null){
        HorizontalDivider()
        Text("Где искать",fontWeight=FontWeight.Bold)
        Text(repair.location)
        Text("Что проверить",fontWeight=FontWeight.Bold)
        repair.checks.forEach{Text("• "+it)}
        Text("Контрольные значения / условия DTC",fontWeight=FontWeight.Bold)
        if(repair.measurements.isEmpty())Text("Точные контрольные значения пока не внесены.",style=MaterialTheme.typography.bodySmall)
        repair.measurements.forEach{value->
            Surface(color=MaterialTheme.colorScheme.surfaceVariant,shape=RoundedCornerShape(8.dp),modifier=Modifier.fillMaxWidth()){
                Text(value,modifier=Modifier.padding(10.dp),style=MaterialTheme.typography.bodyMedium)
            }
        }
        Text("Цепь и проводка",fontWeight=FontWeight.Bold)
        Text(repair.wiring?:"Распиновка не подтверждена.")
        Text(repair.scope,style=MaterialTheme.typography.bodySmall)
        Text(if(repair.originalPageReviewed)"Таблицы оригинального руководства визуально сверены. Перед измерениями подтвердите исполнение и конфигурацию." else "Справочная ориентировка; точные заводские страницы требуют дополнительной сверки. Перед измерениями откройте руководство и подтвердите конфигурацию.",style=MaterialTheme.typography.bodySmall)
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
            },modifier=Modifier.fillMaxWidth()){Text(item.title)}
        }
        if(notice.isNotEmpty())Text(notice,style=MaterialTheme.typography.bodySmall)
    }
}

@Composable
internal fun MiniDownloadedRepairSupplement(key:MiniRepairKey?,bundled:MiniRepairReference?){
    if(key==null)return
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
