package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
internal fun MiniUdsPicker(search:MiniDriverSearch,available:Boolean,back:()->Unit){
    var query by remember{mutableStateOf("")}
    val choices=remember(query){MiniUdsAuto.find(query)}
    MiniFullscreenDialog("Блоки по UDS и WWH-OBD",back,showConnection=false){
        Column(Modifier.weight(1f).fillMaxWidth().padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text("Выберите свою машину и поколение. Для опроса одного блока введите его название или адрес.")
            OutlinedTextField(query,{query=it.take(60)},singleLine=true,modifier=Modifier.fillMaxWidth(),
                label={Text("Например, Actros EBS или 18DAF210")})
            if(choices.isEmpty())Text("Совпадений нет. Попробуйте часть названия или адреса.")
            LazyColumn(Modifier.weight(1f).fillMaxWidth(),verticalArrangement=Arrangement.spacedBy(6.dp)){
                items(choices){plan->
                    MiniGuidedChoiceRow(plan.title,available){
                        search.garage=null
                        search.direct=true
                        search.tuning=true
                        search.tap(if(plan.block==null)MiniTap.PROFILE else MiniTap.BLOCK)
                        search.select(plan)
                    }
                }
            }
        }
    }
}
