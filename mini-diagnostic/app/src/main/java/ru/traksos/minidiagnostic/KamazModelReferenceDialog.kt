package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
internal fun KamazModelReferenceDialog(model:String,onClose:()->Unit) {
    var filter by remember(model){mutableStateOf("")}
    val exact=KamazModelReference.documentedModelCandidates(model)
    val engines=KamazFleetEngineReference.forModel(model)
    var showSensors by remember(model){mutableStateOf(false)}
    var showM240 by remember(model){mutableStateOf(false)}
    var showEdc7 by remember(model){mutableStateOf(false)}
    if(showEdc7){KamazEdc7P702LookupDialog{showEdc7=false};return}
    if(showM240){KamazM240LookupDialog{showM240=false};return}
    AlertDialog(onDismissRequest=onClose,title={Text("КАМАЗ · "+model+" · блоки ЭБУ")},text={
        Column(Modifier.heightIn(max=530.dp).verticalScroll(rememberScrollState()),
            verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text("Справочник блоков, не результат сканирования. Прямое чтение Autocom не подтверждено.")
            if(exact.isNotEmpty()){
                Text("Указаны в документации для модели / семейства")
                exact.forEach{Text("• "+it)}
            }else Text("Точная комплектация неизвестна. Сверьте шильдик ЭБУ, двигатель, год и кабель.")
            Text("Двигатели по конкретным комплектациям",style=MaterialTheme.typography.titleSmall)
            if(engines.isEmpty())Text("Для этой модели конкретная комплектация пока не установлена.")
            engines.forEach{ref->Text(ref.engine+" · "+ref.scope);Text(ref.source,style=MaterialTheme.typography.bodySmall)}
            Text("Не выбирайте ЭБУ только по модели машины. Сверьте двигатель, маркировку блока и ПО.")
            OutlinedButton(onClick={showSensors=!showSensors},modifier=Modifier.fillMaxWidth()){Text(if(showSensors)"Скрыть данные датчиков" else "Датчики ДПКВ / ДПРВ Bosch DG6P")}
            if(showSensors){
                Text(KamazSensorReference.scope)
                KamazSensorReference.values.forEach{Text(it)}
                Text(KamazSensorReference.source,style=MaterialTheme.typography.bodySmall)
            }
            OutlinedButton(onClick={showM240=true},modifier=Modifier.fillMaxWidth()){Text("Справочник М240 · коды и проверки ("+KamazM240Reference.entries.size+")")}
            OutlinedButton(onClick={showEdc7=true},modifier=Modifier.fillMaxWidth()){Text("Bosch EDC7 P702V141 · коды и проверки ("+KamazEdc7P702Reference.entries.size+")")}
            OutlinedTextField(filter,{if(it.length<=80)filter=it},label={Text("Поиск по названию или артикулу")},singleLine=true,modifier=Modifier.fillMaxWidth())
            Text("Общий справочник блоков КАМАЗ. Не все перечисленные блоки устанавливаются на эту машину.")
            KamazModelReference.blockGroups.forEach{(category,items)->
                val matches=items.filter{it.contains(filter,ignoreCase=true)||category.contains(filter,ignoreCase=true)}
                if(matches.isNotEmpty()){
                    Text(category,style=MaterialTheme.typography.titleSmall)
                    matches.forEach{Text("• "+it)}
                }
            }
            Text("Источник: таблица применяемости Сканматик 2.22.4, страницы 1–3. Это не список поддерживаемых нами ЭБУ.",style=MaterialTheme.typography.bodySmall)
        }
    },confirmButton={TextButton(onClick=onClose){Text("Закрыть")}})
}
