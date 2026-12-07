package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
internal fun KamazEdc7P702LookupDialog(onClose:()->Unit){
    var confirmed by remember{mutableStateOf(false)}
    var query by remember{mutableStateOf("")}
    var page by remember{mutableIntStateOf(0)}
    val rows=remember(query){KamazEdc7P702Reference.entries.filter{
        val q=query.trim()
        q.isEmpty()||listOf(it.detail,it.spn.toString()+":"+it.fmi,"SPN "+it.spn+" FMI "+it.fmi,it.spn.toString()).any{s->s.contains(q,ignoreCase=true)}
    }}
    AlertDialog(onDismissRequest=onClose,title={Text("Bosch EDC7 · P702V141")},text={
        Column(Modifier.heightIn(max=530.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(KamazEdc7P702Reference.SCOPE)
            Row{Checkbox(confirmed,{confirmed=it});Text("Сверены маркировка и версия ПО")}
            if(confirmed){
                OutlinedTextField(query,{query=it.take(100);page=0},label={Text("SPN:FMI, P-код, блинк-код, название")},singleLine=true,modifier=Modifier.fillMaxWidth())
                Text("Найдено: "+rows.size)
                rows.drop(page*8).take(8).forEach{ref->
                    Text("SPN "+ref.spn+" FMI "+ref.fmi,style=MaterialTheme.typography.titleSmall)
                    Text(KamazEdc7P702Reference.format(ref))
                    HorizontalDivider()
                }
                if(rows.size>8)Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    OutlinedButton(onClick={page--},enabled=page>0){Text("Назад")}
                    Text((page+1).toString()+" / "+((rows.size+7)/8))
                    OutlinedButton(onClick={page++},enabled=(page+1)*8<rows.size){Text("Далее")}
                }
                if(rows.isEmpty())Text("Нет подтверждённого совпадения в этой выборке.")
            }
        }
    },confirmButton={TextButton(onClick=onClose){Text("Закрыть")}})
}
