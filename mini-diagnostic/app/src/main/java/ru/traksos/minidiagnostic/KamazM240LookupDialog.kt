package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
internal fun KamazM240LookupDialog(onClose:()->Unit){
    var query by remember{mutableStateOf("")}
    var confirmed by remember{mutableStateOf(false)}
    var page by remember{mutableIntStateOf(0)}
    var section by remember{mutableIntStateOf(0)}
    val rows=remember(query){KamazM240Reference.entries.filter{
        val q=query.trim()
        q.isEmpty()||listOf(it.pCode,it.label,"SPN "+it.spn+" FMI "+it.fmi,it.spn.toString()+":"+it.fmi,it.spn.toString()).any{s->s.contains(q,ignoreCase=true)}
    }}
    AlertDialog(onDismissRequest=onClose,title={Text("М240 · коды и проверки")},text={
        Column(Modifier.heightIn(max=530.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text("Справочник АБИТ AEC 07.05.119 от 11.04.2018. Не определяет установленный ЭБУ; рекомендации справочные, не заводские допуски.")
            Row{Checkbox(confirmed,{confirmed=it});Text("Сверены маркировка и версия документации")}
            if(confirmed){
                OutlinedButton(onClick={section=0;query="";page=0},modifier=Modifier.fillMaxWidth()){Text("SPN/FMI · "+KamazM240Reference.entries.size)}
                OutlinedButton(onClick={section=1;query="";page=0},modifier=Modifier.fillMaxWidth()){Text("Блинк-коды · "+KamazM240AuxReference.blink.size)}
                OutlinedButton(onClick={section=2;query="";page=0},modifier=Modifier.fillMaxWidth()){Text("Параметры стоп-кадра")}
                if(section==0){
                OutlinedTextField(query,{query=it.take(100);page=0},label={Text("SPN, SPN:FMI, P-код или название")},singleLine=true,modifier=Modifier.fillMaxWidth())
                Text("Найдено: "+rows.size)
                rows.drop(page*8).take(8).forEach{ref->
                    Text("SPN "+ref.spn+" FMI "+ref.fmi,style=MaterialTheme.typography.titleSmall)
                    Text(KamazM240Reference.format(ref))
                    if(KamazM240SourceComparison.hasConflict(ref.spn,ref.fmi)){
                        Text("Неоднозначная расшифровка в разных источниках",color=MaterialTheme.colorScheme.error)
                        KamazM240SourceComparison.format(ref.spn,ref.fmi)?.let{Text(it)}
                    }
                    HorizontalDivider()
                }
                if(rows.size>8)Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    OutlinedButton(onClick={page--},enabled=page>0){Text("Назад")}
                    Text((page+1).toString()+" / "+((rows.size+7)/8))
                    OutlinedButton(onClick={page++},enabled=(page+1)*8<rows.size){Text("Далее")}
                }
                if(rows.isEmpty())Text("В текущей выборке совпадений нет. Не подставляйте похожий код.")
                }else if(section==1){
                    Text("Код лампы — группа неисправностей, не точная пара SPN/FMI.")
                    OutlinedTextField(query,{query=it.take(100)},label={Text("Поиск блинк-кода")},singleLine=true,modifier=Modifier.fillMaxWidth())
                    KamazM240AuxReference.blink.filter{it.code.toString().contains(query.trim())||it.label.contains(query.trim(),ignoreCase=true)}.forEach{ref->
                        Text(ref.code.toString()+" · "+ref.label,style=MaterialTheme.typography.titleSmall)
                        Text(ref.check+" (стр. "+ref.page+")")
                        HorizontalDivider()
                    }
                }else{
                    Text("Определения из стр. 19: масштаб и смещение, НЕ рабочий допуск. Формат байтов и служебные значения требуют подтверждения; автоматического декодирования нет.")
                    KamazM240AuxReference.freeze.forEach{ref->
                        Text(ref.id+" · "+ref.title+" ("+ref.unit+")",style=MaterialTheme.typography.titleSmall)
                        Text(ref.bytes.toString()+" байт · масштаб "+ref.scale+" · смещение "+ref.offset+" · FF "+ref.groups.toCharArray().joinToString(", "))
                        HorizontalDivider()
                    }
                }
            }
        }
    },confirmButton={TextButton(onClick=onClose){Text("Закрыть")}})
}
