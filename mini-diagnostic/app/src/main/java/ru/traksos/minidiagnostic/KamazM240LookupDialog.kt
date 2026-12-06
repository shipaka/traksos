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
    val rows=remember(query){KamazM240Reference.entries.filter{
        val q=query.trim()
        q.isEmpty()||listOf(it.pCode,it.label,"SPN "+it.spn+" FMI "+it.fmi,it.spn.toString()+":"+it.fmi,it.spn.toString()).any{s->s.contains(q,ignoreCase=true)}
    }}
    AlertDialog(onDismissRequest=onClose,title={Text("М240 · коды и проверки")},text={
        Column(Modifier.heightIn(max=530.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text("Справочник АБИТ AEC 07.05.119 от 11.04.2018. Не определяет установленный ЭБУ; рекомендации справочные, не заводские допуски.")
            Row{Checkbox(confirmed,{confirmed=it});Text("Сверены маркировка и версия документации")}
            if(confirmed){
                OutlinedTextField(query,{query=it.take(100);page=0},label={Text("SPN, SPN:FMI, P-код или название")},singleLine=true,modifier=Modifier.fillMaxWidth())
                Text("Найдено: "+rows.size)
                rows.drop(page*8).take(8).forEach{ref->
                    Text("SPN "+ref.spn+" FMI "+ref.fmi,style=MaterialTheme.typography.titleSmall)
                    Text(KamazM240Reference.format(ref))
                    HorizontalDivider()
                }
                if(rows.size>8)Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    OutlinedButton(onClick={page--},enabled=page>0){Text("Назад")}
                    Text((page+1).toString()+" / "+((rows.size+7)/8))
                    OutlinedButton(onClick={page++},enabled=(page+1)*8<rows.size){Text("Далее")}
                }
                if(rows.isEmpty())Text("В текущей выборке совпадений нет. Не подставляйте похожий код.")
            }
        }
    },confirmButton={TextButton(onClick=onClose){Text("Закрыть")}})
}
