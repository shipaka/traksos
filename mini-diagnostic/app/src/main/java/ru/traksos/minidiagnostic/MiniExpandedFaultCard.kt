package ru.traksos.minidiagnostic

import androidx.compose.animation.AnimatedVisibility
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
    extra:@Composable ()->Unit={},image:@Composable ()->Unit={}){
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
            Text(help.status,color=if(active)MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                style=MaterialTheme.typography.labelMedium)
            if(contextLine!=null)Text(contextLine,style=MaterialTheme.typography.bodySmall)
            Text(help.meaning,style=MaterialTheme.typography.bodyMedium)
            Text(if(expanded)"Свернуть подробности" else "Подробнее · что это значит",color=MaterialTheme.colorScheme.primary,
                style=MaterialTheme.typography.labelMedium)
            AnimatedVisibility(visible=expanded){
                Column(verticalArrangement=Arrangement.spacedBy(9.dp)){
                    HorizontalDivider()
                    image()
                    Text("Простыми словами",fontWeight=FontWeight.Bold)
                    Text(help.plain)
                    Text("Что делать дальше",fontWeight=FontWeight.Bold)
                    Text(help.next)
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
