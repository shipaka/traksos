package ru.traksos.minidiagnostic

import android.content.Intent
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

// Fixed visual fixture. Only the counts match the field case. No imported
// identities, observations, app history, transport or diagnostic actions.
private fun previewRows(plan: List<Pair<String, String>>): List<MiniScanBlock> {
    val replies = mapOf(
        "S6_00" to ("Двигатель EMS S6" to 9),
        "S6_0B" to ("Тормоза Knorr-Bremse BMS EBS5" to 13),
        "S6_17" to ("Комбинация приборов ICL2 C" to 2),
        "S6_2F" to ("Задняя пневмоподвеска WABCO ECAS CAN2" to 1),
        "S6_30" to ("Подготовка сжатого воздуха WABCO APS" to 0),
        "S6_1E" to ("Управление освещением и обзорностью CUV" to 5),
        "S6_27" to ("Координатор COO7x" to 3),
        "S6_19" to ("Климатическая установка ACC" to 6)
    )
    return plan.mapIndexed { index, (id, _) ->
        val answer = replies[id]
        if (answer == null) {
            MiniScanBlock(id, "ЭБУ " + id.removePrefix("S6_"), emptyList(), complete = false,
                responded = false, readNote = CdpReadObservation.NO_DATA.label)
        } else {
            val codes = List(answer.second) {
                val example = if (id=="S6_00") when (it) {
                    0 -> "Блок временно потерял связь с датчиком."
                    1 -> "Двигатель получил нестабильный сигнал от датчика температуры."
                    2 -> "Питание блока прерывалось."
                    else -> "Пример записи без расшифровки."
                } else if(id=="S6_17" && it==0)"На панели приборов было низкое напряжение питания."
                    else "Учебная запись блока."
                "Демо-код ${1000 + index * 100 + it}\n"+example
            }
            MiniScanBlock(id, answer.first, codes, complete = true)
        }
    }
}

@Composable
internal fun MiniScanPreview(intent: Intent?, content: @Composable () -> Unit) {
    if (!BuildConfig.DEBUG || intent?.getBooleanExtra("mini_ui_scan_preview", false) != true) {
        content()
        return
    }
    val plan = remember { miniScaniaPlan() }
    val example=intent?.getStringExtra("mini_ui_equipment")
    val rows = remember(plan,example) {
        previewRows(plan).map{row->
            if(example=="core" && row.id=="S6_00")MiniScanBlock(row.id,"ЭБУ 00",emptyList(),false,
                readNote=CdpReadObservation.NO_DATA.label) else row
        }
    }
    if(example=="archive"){
        val saved=remember(rows){MiniSavedReading("Scania · G · 2011",rows,false)}
        var archiveOpen by remember{mutableStateOf(true)}
        if(archiveOpen){
            MiniSavedReadingDialog(saved,"25.12.2026 10:00",{archiveOpen=false},report=null,demo=true)
            return
        }
    }
    val connection = remember {
        MiniConnectionUi("Autocom / Delphi", "Не подключён", "ЭБУ: не подключён",
            "Проверка завершена", MiniConnectionTone.NEUTRAL, historical = true,
            bluetoothHealth = MiniBluetoothHealth.READY)
    }
    var selected by remember(rows,example) {
        mutableStateOf(rows.firstOrNull{example=="short" && it.id=="S6_17"})
    }
    val scroll = rememberScrollState()
    val page=remember{mutableIntStateOf(0)}
    val filter=remember { mutableStateOf(MiniBlockFilter.ALL) }
    val gearbox=remember { mutableStateOf(MiniGearbox.UNKNOWN) }
    val block = selected
    BackHandler(enabled = block != null) { selected = null }
    Column(Modifier.fillMaxSize().systemBarsPadding().padding(horizontal = 16.dp)) {
        // Keep the demo badge outside the scrollable area, also in block detail.
        Text("ДЕМО · без подключения", Modifier.padding(vertical = 8.dp),
            color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelLarge)
        if (block == null) {
            Column(Modifier.fillMaxWidth().weight(1f).verticalScroll(scroll).padding(bottom = 16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)) {
                MiniBlockLink(connection)
                MiniBlockVehicle("Scania · G · 2011", MiniReadBranch.OEM.title)
                MiniBlockOverview(rows, plan, currentId = null, reading = false, previous = false,
                    select = { id -> selected = rows.firstOrNull { it.id == id } }, filterState = filter, gearboxState = gearbox, pageState=page)
            }
        } else {
            TextButton(onClick = { selected = null }) { Text("К списку блоков") }
            Column(Modifier.fillMaxWidth().weight(1f).verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(12.dp)) {
                MiniBlockLink(connection)
                Text("Scania · G · 2011", style = MaterialTheme.typography.titleMedium)
                val item = miniBlockBoard(rows, plan, null, false, false).items.first { it.id == block.id }
                MiniBlockDetail(item)
                MiniBlockCodes(item, "Scania · G · 2011", demo = true)
            }
        }
    }
}
