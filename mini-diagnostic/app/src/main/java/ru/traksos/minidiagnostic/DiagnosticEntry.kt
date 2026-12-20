package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

internal enum class DiagnosticPage {
    TYPE, MODE, GENERAL, MANUAL, BLOCK, BRAND, MODEL, YEAR, REVIEW;
    fun parent(byBlock:Boolean,trailer:Boolean)=when(this){
        TYPE -> null
        MODE -> TYPE
        GENERAL, MANUAL -> MODE
        BLOCK -> MANUAL
        BRAND -> if(byBlock) BLOCK else MANUAL
        MODEL -> BRAND
        YEAR -> MODEL
        REVIEW -> if(trailer) TYPE else YEAR
    }
}

@Composable
internal fun DiagnosticChoice(title:String,detail:String,icon:String,enabled:Boolean=true,click:()->Unit){
    OutlinedCard(onClick=click,enabled=enabled,modifier=Modifier.fillMaxWidth()){
        Row(Modifier.fillMaxWidth().padding(14.dp),verticalAlignment=Alignment.CenterVertically,
            horizontalArrangement=Arrangement.spacedBy(12.dp)){
            MiniTileScene(icon,Modifier.size(54.dp))
            Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(5.dp)){
                Text(title,fontWeight=FontWeight.Bold,style=MaterialTheme.typography.titleMedium)
                Text(detail,style=MaterialTheme.typography.bodyMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Text("›",color=MaterialTheme.colorScheme.primary,style=MaterialTheme.typography.headlineSmall)
        }
    }
}

@Composable
internal fun DiagnosticGrid(items:List<String>,columns:Int=2,choose:(String)->Unit){
    val count=if(LocalDensity.current.fontScale>1.3f) (columns-1).coerceAtLeast(1) else columns
    for(chunk in items.chunked(count)){
        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(9.dp)){
            for(item in chunk){
                OutlinedCard(onClick={choose(item)},modifier=Modifier.weight(1f).fillMaxHeight()){
                    Box(Modifier.fillMaxWidth().heightIn(min=60.dp).padding(horizontal=8.dp,vertical=10.dp),contentAlignment=Alignment.Center){
                        Text(item,fontWeight=FontWeight.SemiBold,style=MaterialTheme.typography.titleSmall,
                            textAlign=androidx.compose.ui.text.style.TextAlign.Center)
                    }
                }
            }
            repeat(count-chunk.size){Spacer(Modifier.weight(1f))}
        }
    }
}

@Composable
internal fun DiagnosticMakes(choose:(TruckCandidate)->Unit){
    val all=TruckCatalog.candidates
    val preferred=listOf("Scania","Volvo","Mercedes-Benz","MAN","DAF","IVECO","Renault Trucks","КамАЗ","МАЗ","Hyundai")
    var query by rememberSaveable { mutableStateOf("") }
    val makes=remember(query){all.filter{query.isBlank() || miniMakeTerms(it.maker).contains(query.trim(),true)}.sortedBy{it.maker.lowercase()}}
    OutlinedTextField(query,{query=it.take(60)},modifier=Modifier.fillMaxWidth(),singleLine=true,label={Text("Поиск марки")})
    val popular=if(query.isBlank()) preferred.mapNotNull { name->all.firstOrNull{it.maker==name} } else emptyList()
    if(popular.isNotEmpty()){
        Text("Часто используемые",style=MaterialTheme.typography.titleSmall,color=MaterialTheme.colorScheme.primary)
        DiagnosticGrid(popular.map{it.maker}){name->choose(all.first{it.maker==name})}
    }
    if(makes.isEmpty())Text("Марка не найдена")
    for((letter,group) in (makes-popular.toSet()).groupBy{it.maker.take(1).uppercase()}){
        Text(letter,style=MaterialTheme.typography.titleMedium,color=MaterialTheme.colorScheme.primary)
        DiagnosticGrid(group.map{it.maker}){name->choose(group.first{it.maker==name})}
    }
}

@Composable
internal fun DiagnosticModels(maker:TruckCandidate,choose:(String)->Unit){
    var query by rememberSaveable(maker.maker){mutableStateOf("")}
    var limit by remember(query){mutableStateOf(24)}
    val models=remember(query,maker){maker.families.filter{miniSelectionMatches(it,query)}}
    OutlinedTextField(query,{query=it.take(80)},singleLine=true,modifier=Modifier.fillMaxWidth(),label={Text("Поиск модели")})
    if(models.isEmpty())Text("Модель не найдена")
    DiagnosticGrid(models.take(limit),choose=choose)
    if(limit<models.size)OutlinedButton(onClick={limit+=24},modifier=Modifier.fillMaxWidth()){Text("Ещё модели")}
}

internal fun ExtraSnapshot.driverTitle()=when(this){
    ExtraSnapshot.FULL -> "Основные системы"
    ExtraSnapshot.EXTENDED -> "Все доступные системы"
    ExtraSnapshot.COMMON -> "Двигатель и питание"
    ExtraSnapshot.ENGINE -> "Двигатель · Mercedes и Scania"
    ExtraSnapshot.STANDARD -> "Питание, моточасы и воздух"
    ExtraSnapshot.POWER -> "Аккумулятор и питание ЭБУ"
    ExtraSnapshot.IDENTITY -> "Идентификация блоков"
    ExtraSnapshot.SCANIA -> "Scania EMS S8"
    else -> title
}

internal fun ExtraSnapshot.section()=when(name){
    "COMMON","ENGINE","FUEL","INJECTION","INTAKE","GAS","SCANIA" -> "Двигатель и топливо"
    "GEAR","RETARDER","LOCKS","PTO","DRIVE" -> "Трансмиссия"
    "BRAKE","WHEELS","LININGS","TIRES","STEER","SUSPENSION","JOINT" -> "Тормоза и ходовая"
    "SCR","NOX","DOSING1","DOSING2" -> "Выхлоп и AdBlue"
    "STANDARD","POWER","TRACTION" -> "Электропитание"
    "ASSIST","PASSIVE","COURSE","TACHO" -> "Безопасность и движение"
    "FULL","EXTENDED","IDENTITY" -> "Общая проверка"
    else -> "Кузов и оборудование"
}

@Composable
internal fun DiagnosticParameters(current:ExtraSnapshot?,onSelect:(ExtraSnapshot)->Unit,onClose:()->Unit){
    var category by rememberSaveable{mutableStateOf<String?>(null)}
    val groups=ExtraSnapshot.entries.groupBy{it.section()}
    MiniFullscreenDialog("Выбор параметров",onClose){
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement=Arrangement.spacedBy(10.dp)){
            if(category==null){
                Text("Выберите систему",style=MaterialTheme.typography.titleMedium)
                for((name,items) in groups)OutlinedCard(onClick={category=name},modifier=Modifier.fillMaxWidth()){
                    Row(Modifier.padding(14.dp),verticalAlignment=Alignment.CenterVertically){
                        Column(Modifier.weight(1f)){
                            Text(name,fontWeight=FontWeight.Bold)
                            Text(items.take(2).joinToString(" • "){it.driverTitle().substringBefore(" · ")},
                                style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Text("›",style=MaterialTheme.typography.headlineSmall,color=MaterialTheme.colorScheme.primary)
                    }
                }
            }else{
                TextButton(onClick={category=null}){Text("‹ Все системы")}
                Text(category.orEmpty(),style=MaterialTheme.typography.titleLarge)
                for(item in groups[category.orEmpty()].orEmpty())OutlinedButton(onClick={onSelect(item)},modifier=Modifier.fillMaxWidth().heightIn(min=54.dp)){
                    Text((if(current==item)"✓ " else "")+item.driverTitle())
                }
            }
        }
    }
}
