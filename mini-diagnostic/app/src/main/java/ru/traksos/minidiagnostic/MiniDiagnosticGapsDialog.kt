package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

@Composable
internal fun MiniDiagnosticGapsButton(){
    var open by rememberSaveable { mutableStateOf(false) }
    TextButton(onClick={open=true},modifier=Modifier.fillMaxWidth()){
        Text("Что нужно для чтения ошибок")
    }
    if(open)MiniDiagnosticGapsDialog{open=false}
}

@Composable
private fun MiniDiagnosticGapsDialog(close:()->Unit){
    var query by rememberSaveable { mutableStateOf("") }
    var sourcesOnly by rememberSaveable { mutableStateOf(false) }
    var make by rememberSaveable { mutableStateOf<String?>(null) }
    var model by rememberSaveable { mutableStateOf<String?>(null) }
    var year by rememberSaveable { mutableStateOf<Int?>(null) }
    val selected=remember(make,model){
        (MiniDiagnosticGaps.trailers+MiniDiagnosticGaps.trucks).firstOrNull{it.make==make && it.model==model}
    }
    val trailer=selected!=null && selected in MiniDiagnosticGaps.trailers
    val currentYear=year
    fun back(){
        if(year!=null)year=null
        else if(selected!=null){make=null;model=null}
        else close()
    }
    MiniFullscreenDialog("Проверка подключения",{back()},showConnection=false){
        Column(Modifier.weight(1f).fillMaxWidth().padding(horizontal=16.dp),
            verticalArrangement=Arrangement.spacedBy(6.dp)){
            TextButton(onClick={back()}){Text("‹ Назад")}
            if(selected==null){
                OutlinedTextField(query,{query=it.take(80)},singleLine=true,modifier=Modifier.fillMaxWidth(),
                    label={Text("Марка, модель, блок или кабель")})
                FilterChip(selected=sourcesOnly,onClick={sourcesOnly=!sourcesOnly},
                    label={Text("Только с дополнительной справкой")})
                val matches=remember(query,sourcesOnly){MiniDiagnosticGaps.search(query,sourcesOnly)}
                Text("Найдено "+matches.size+" · Просмотр без подключения",style=MaterialTheme.typography.labelMedium)
                LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(6.dp)){
                    if(matches.isEmpty())item { Text("Уточните запрос или отключите фильтр.") }
                    items(matches,key={it.title}){key->
                        OutlinedCard(onClick={make=key.make;model=key.model;year=null},modifier=Modifier.fillMaxWidth()){
                            Column(Modifier.padding(12.dp)){
                                Text(key.title,fontWeight=FontWeight.SemiBold)
                                key.service?.let{row->
                                    Text("По схеме · "+row.years.first+"–"+row.years.last,style=MaterialTheme.typography.bodySmall)
                                }
                                if(key.guide!=null && key.refs.isEmpty() && key.service==null)
                                    Text("Где уточнить исполнение · по марке",style=MaterialTheme.typography.bodySmall)
                                if(key.refs.isNotEmpty())Text(key.refs.map{it.kind.title}.distinct().joinToString(" · "),
                                    style=MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                }
            }else if(!trailer && currentYear==null){
                Text(selected.title,fontWeight=FontWeight.SemiBold)
                Text("Выберите год для проверки профиля Mini. Исполнение уточняется отдельно.")
                LazyColumn(Modifier.weight(1f)){
                    items(selected.years){y->
                        TextButton(onClick={year=y},modifier=Modifier.fillMaxWidth()){Text(y.toString())}
                    }
                }
            }else{
                val info=remember(selected,currentYear){
                    currentYear?.let { MiniDiagnosticGaps.inspect(selected.make,selected.model,it) }
                }
                val refs=if(trailer)selected.refs else info?.refs.orEmpty()
                LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(10.dp),
                    contentPadding=PaddingValues(bottom=20.dp)){
                    item { Text(selected.title+(currentYear?.let{" · "+it} ?: ""),style=MaterialTheme.typography.titleMedium) }
                    if(info!=null){
                        item { GapCard(info.step.title,info.step.detail) }
                        info.field?.let{result->item{GapCard("История проверки",result)}}
                        if(info.blocks.isNotEmpty())item{GapCard("Фирменная диагностика",info.blocks.joinToString("\n"))}
                        info.network?.let{network->
                            item { GapCard("SAE J1939 · сверить схему",network,
                                if(info.step==MiniDiagnosticGaps.Step.MANUAL)selected.service?.sources?.joinToString("\n").orEmpty() else "") }
                        }
                    }
                    if(trailer)item { Text("Сверьте версию модуля, тип колодки и интерфейс кабеля. Ниже приведены сведения по оборудованию.") }
                    item { Text("Таймаут или ответ только с названием блока не подтверждает отсутствие ошибок. Схемы и перечни систем требуют сверки с конкретным исполнением.",
                        style=MaterialTheme.typography.bodySmall) }
                    items(refs){ref->GapCard(ref.kind.title+" · "+ref.scope,ref.fact,ref.url)}
                    if(info!=null){
                        selected.guide?.let{guide->
                            item { GapCard("Где уточнить исполнение · "+selected.make,
                                guide.note+"\nСправка по марке. Проверьте рынок и применимость к своему шасси. Часть источников требует регистрации или подписки.",
                                guide.references) }
                        }
                        if(info.chassis.isNotBlank())item{GapCard("Другие схемы в Mini",info.chassis)}
                        items(info.civil){doc->
                            GapCard(doc.configuration,doc.period+"\n"+doc.finding+"\n"+doc.limitation,doc.sources.joinToString("\n"))
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun GapCard(title:String,detail:String,source:String=""){
    OutlinedCard(Modifier.fillMaxWidth()){
        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            Text(title,fontWeight=FontWeight.SemiBold)
            SelectionContainer { Text(detail) }
            if(source.isNotBlank()){
                var expanded by remember(source){mutableStateOf(false)}
                TextButton(onClick={expanded=!expanded}){Text(if(expanded)"Скрыть источник" else "Показать источник")}
                if(expanded)SelectionContainer{ Text(source,style=MaterialTheme.typography.bodySmall) }
            }
        }
    }
}
