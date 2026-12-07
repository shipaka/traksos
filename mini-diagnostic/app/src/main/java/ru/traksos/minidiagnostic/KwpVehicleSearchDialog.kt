package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

@Composable
internal fun KwpVehicleSearchDialog(onDismiss:()->Unit) {
    var make by remember { mutableStateOf("") }
    var model by remember { mutableStateOf("") }
    var year by remember { mutableStateOf("") }
    var editionId by remember { mutableStateOf("") }
    val candidates=KwpVehicleRouteReference.candidates(make,model,year.toIntOrNull())
    val edition=candidates.singleOrNull{it.id==editionId}
    AlertDialog(onDismissRequest=onDismiss,title={Text("Поиск по K-Line")},text={
        Column(Modifier.heightIn(max=480.dp).verticalScroll(rememberScrollState()),
            verticalArrangement=Arrangement.spacedBy(8.dp)) {
            Text("Справочный подбор. Выберите автомобиль и фактический разъём. Передача на ЭБУ пока не доступна.")
            KwpChoice("Марка",make,KwpVehicleRouteReference.makes){make=it;model="";editionId=""}
            if(make.isNotEmpty()){
                val models=KwpVehicleRouteReference.models(make)
                if(models.isEmpty()) Text("Для этой марки подтверждённых справочных вариантов пока нет.")
                else KwpChoice("Модель",model,models){model=it;editionId=""}
            }
            OutlinedTextField(value=year,onValueChange={year=it.filter{c->c in '0'..'9'}.take(4);editionId=""},
                label={Text("Год выпуска")},singleLine=true,modifier=Modifier.fillMaxWidth(),
                isError=year.length==4 && (year.toIntOrNull() ?: 0) !in 1990..2026)
            if(make.isNotEmpty() && model.isNotEmpty() && year.length==4){
                if(candidates.isEmpty()) Text("Нет применимого справочного варианта.")
                else {
                    Text("Сверьте разъём и исполнение по схеме автомобиля. Год выпуска не подтверждает распиновку.")
                    for(e in candidates) {
                        OutlinedButton(onClick={editionId=e.id},modifier=Modifier.fillMaxWidth()){
                            Text((if(editionId==e.id)"Выбрано: " else "")+e.connector)
                        }
                    }
                }
            }
            if(edition!=null){
                Text(edition.scope,style=MaterialTheme.typography.bodySmall)
                if(year.toIntOrNull()!=edition.sourceYear) Text("Выбранный год $year отличается от ориентира справочника ${edition.sourceYear}. Применимость не установлена.",color=MaterialTheme.colorScheme.error)
                for(line in edition.lines){
                    Card(Modifier.fillMaxWidth()){
                        Column(Modifier.padding(10.dp),verticalArrangement=Arrangement.spacedBy(3.dp)){
                            Text("Контакт "+line.pin+" · "+line.name,fontWeight=FontWeight.Bold)
                            line.wire?.let{Text("Провод: "+it)}
                            line.endpoint?.let{Text("По схеме: "+it)}
                        }
                    }
                }
                Text(edition.excluded,style=MaterialTheme.typography.bodySmall)
                Text("Контакты указаны со стороны автомобиля, не Autocom. Не подавать напряжение; проверять по VIN и схеме. Молчание линии не доказывает её назначение.")
                Button(onClick={},enabled=false,modifier=Modifier.fillMaxWidth()){Text("Начать чтение K-Line")}
                Text("Нет проверенного физического профиля и режима приёма без передачи.",color=MaterialTheme.colorScheme.error)
            }
        }
    },confirmButton={TextButton(onClick=onDismiss){Text("Закрыть")}})
}
@Composable
private fun KwpChoice(label:String,value:String,options:List<String>,select:(String)->Unit){
    var expanded by remember { mutableStateOf(false) }
    Box {
        OutlinedButton(onClick={expanded=true},modifier=Modifier.fillMaxWidth()){Text(value.ifBlank{label})}
        DropdownMenu(expanded=expanded,onDismissRequest={expanded=false}){
            options.forEach{option->DropdownMenuItem(text={Text(option)},onClick={expanded=false;select(option)})}
        }
    }
}
