package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

@Composable
fun DisplayReferenceContent(targetId:String?=null) {
    val target=targetId?.let(CoverageRoadmap::byId)
    val suggested=ReferenceSelection.forTarget(targetId)
    var showAll by remember(targetId) { mutableStateOf(target==null) }
    var edition by remember(targetId) { mutableStateOf<DisplayReferenceEdition?>(null) }
    var code by remember { mutableStateOf("") }
    var batchMode by remember(targetId,edition) { mutableStateOf(false) }
    var batchText by remember(targetId,edition) { mutableStateOf("") }
    Text("Ручная расшифровка",fontWeight=FontWeight.Bold)
    Text("Выберите точное семейство и редакцию справочника. Вводите только отображаемый код; это не чтение ECU и не проверка исправности.")
    if(target!=null) {
        Text("Выбранный блок: "+target.maker+" · "+target.model,fontWeight=FontWeight.Bold)
        SorlDiagnosticEvidence.notes(targetId).forEach{Text(it,style=MaterialTheme.typography.bodySmall)}
        if(suggested.isEmpty()) Text("Для выбранного блока собственного справочника пока нет. Не используйте коды похожего поколения.",color=MaterialTheme.colorScheme.error)
        else Text("Доступные справочники выбранного семейства. Уточните редакцию по источнику кода.")
        OutlinedButton(onClick={ showAll=!showAll; edition=null; code="" },modifier=Modifier.fillMaxWidth()) {
            Text(if(showAll) "Только выбранное семейство" else "Все справочники")
        }
        if(showAll) Text("Другие справочники — только отдельный ручной поиск, не данные выбранного блока.")
    }
    val visible=if(showAll) DisplayReferenceEdition.entries else suggested
    MiniReferenceFamilyPicker(visible,edition,{it.title}){e->
        if(edition!=e){edition=e;code=""}
    }
    edition?.let { e ->
        if(target!=null && e !in suggested) Text("Выбран другой справочник. Результат не относится автоматически к выбранному модулятору.",color=MaterialTheme.colorScheme.error)
        if(e==DisplayReferenceEdition.HALDEX_UABS_INFO2) {
            Text("U-ABS Standard и Premium имеют CAN-диагностику по руководству производителя. U-ABS Basic не имеет электронной CAN-диагностики.",color=MaterialTheme.colorScheme.error)
            Text("Для полного набора функций Info Centre 2 производитель указывает ПО U-ABS A650 или новее. Это не подтверждение совместимости адаптера TrakSOS.")
        }
        val scope=ReeferAlarmReference.scope(e).ifBlank { HeaterReference.scope(e) }.ifBlank { TrailerOptiTirePlcReference.scope(e) }
        if(scope.isNotBlank()) Text(scope)
        val placeholder=when(e) {
            DisplayReferenceEdition.WEBASTO_AT2000STC_F -> "Например F01"
            DisplayReferenceEdition.WEBASTO_AT2000STC_HEX -> "Например 84 или 0x84"
            DisplayReferenceEdition.EBERSPACHER_AIRTRONIC2_CAN -> "Например P000310"
            DisplayReferenceEdition.EBERSPACHER_AIRTRONIC2_LIN -> "Например 010"
            DisplayReferenceEdition.THERMO_KING_ALARMS_NA -> "Например 02 или P2E"
            DisplayReferenceEdition.CARRIER_ADVANCE_REV_D, DisplayReferenceEdition.CARRIER_APX_REV_D -> "Например 00011"
            DisplayReferenceEdition.BENDIX_ADV_SINGLE -> "BLINK 2/1, SID 1/0 или SPN 789/0"
            DisplayReferenceEdition.BENDIX_ADV_MC2 -> "BLINK 2/1, SID 1/0 или 0x002A00"
            DisplayReferenceEdition.HALDEX_UABS_INFO2 -> "Например Power Low Voltage"
            DisplayReferenceEdition.HALDEX_GEN3_DIAG -> "Например ECU shutdown FET"
            DisplayReferenceEdition.SORL_ABS_TESTER_36302900020 -> "Номер с текстом, например 3.1 Нет Д №1"
            DisplayReferenceEdition.VIE_101 -> "Например 5/5"
            DisplayReferenceEdition.HALDEX_MODAL_MODULAR -> "Например 05, 91 или CF"
            DisplayReferenceEdition.HALDEX_EB4_DIAG_EXAMPLE -> "Например 0x01 или S1A continuity"
            DisplayReferenceEdition.HALDEX_SOFT_DOCKING_GEN3 -> "Например Sensor Error"
            DisplayReferenceEdition.HALDEX_TPMS2 -> "Например F002 или A1002"
            DisplayReferenceEdition.HALDEX_CAN_HUB -> "Например Shutdown FET"
            DisplayReferenceEdition.WABCO_VCS2_READER, DisplayReferenceEdition.WABCO_D_READER, DisplayReferenceEdition.WABCO_E_READER -> "SPN/FMI, например 3/7"
            DisplayReferenceEdition.WABCO_CD_BULLETIN -> "Например 077/03"
            DisplayReferenceEdition.WABCO_E_OEM_EXACT -> "Например 002/05"
            DisplayReferenceEdition.WABCO_CAN_ROUTER -> "Например 18312 или 7805"
            DisplayReferenceEdition.WABCO_ELEX -> "Например 1552-03 или 2483503"
            DisplayReferenceEdition.WABCO_OPTITIRE_SMARTBOARD_2020 -> "Только номер поля, например 639"
            DisplayReferenceEdition.HALDEX_PLC_SELECT_2M_NA_2021 -> "Например 23"
            DisplayReferenceEdition.HALDEX_PLC_SELECT_PLUS_2M_AUX_NA_2021 -> "Например 31"
            DisplayReferenceEdition.WABCO_E_HUMBAUR -> "Например 251/05"
            DisplayReferenceEdition.KNORR_G2_TD2077 -> "Шесть символов, например 002400"
            DisplayReferenceEdition.KNORR_G22_PRESSURE -> "Например 00ED00, 00F300 или 00F500"
            DisplayReferenceEdition.KNORR_G2_EXAMPLE -> "Шестизначный код ECUtalk, например 001200"
            DisplayReferenceEdition.KNORR_TEBS4 -> "Десятичный код, например 137"
            DisplayReferenceEdition.WABCO_COMPACT_TESTER -> "Три символа, например 411"
            DisplayReferenceEdition.HALDEX_GEN1_2005, DisplayReferenceEdition.HALDEX_GEN2_INFO1, DisplayReferenceEdition.HALDEX_GEN3_INFO1 -> "Например S1A CONT"
            else -> "Например 003/05"
        }
        OutlinedButton(onClick={batchMode=!batchMode},modifier=Modifier.fillMaxWidth()){
            Text(if(batchMode)"Одиночный код" else "Несколько кодов")
        }
        if(batchMode){
            Text("Один отображаемый код на строку, до 64 строк. Только выбранная редакция.")
            OutlinedTextField(value=batchText,onValueChange={if(it.length<=DisplayReferenceBatch.MAX_INPUT)batchText=it},
                modifier=Modifier.fillMaxWidth(),label={Text("Список кодов")},minLines=3,maxLines=6)
            val batch=remember(e,batchText,targetId){DisplayReferenceBatch.review(e,batchText,targetId)}
            if(batchText.isNotBlank()){
                if(batch==null)Text("Список не принят: проверьте число строк и длину кодов.",color=MaterialTheme.colorScheme.error)
                else{
                    when(batch.sourceClass){
                        DisplayBatchSourceClass.PRELIMINARY->Text("Предварительный источник — требуется сверка.",color=MaterialTheme.colorScheme.error)
                        DisplayBatchSourceClass.AUXILIARY->Text("Отдельный вспомогательный модуль, не общий справочник ABS/EBS.")
                        DisplayBatchSourceClass.SCOPED_REFERENCE->Unit
                    }
                    if(batch.outsideSelectedFamily)Text("Редакция не относится к выбранному семейству автоматически.",color=MaterialTheme.colorScheme.error)
                    Text("Точные совпадения: "+batch.exact+" · частичные: "+batch.partial+" · без совпадения: "+batch.unknown)
                    batch.rows.forEach{row->
                        Text(row.code+(if(row.occurrences>1)" ×"+row.occurrences else ""),fontWeight=FontWeight.Bold)
                        when(row.status){
                            DisplayBatchStatus.EXACT_REFERENCE->Text("Точное справочное совпадение")
                            DisplayBatchStatus.PARTIAL_FIELDS->Text("Только отдельные поля")
                            DisplayBatchStatus.NOT_FOUND->Text("Нет расшифровки в этой редакции",color=MaterialTheme.colorScheme.error)
                        }
                        if(row.lookup==null&&!batch.outsideSelectedFamily)MiniDownloadedRepairSupplement(MiniRepairKey.display(e,row.code),null)
                        row.lookup?.let{r->
                            MiniExpandedFaultCard(MiniFaultHelp(row.code,r.component?:"Компонент не определён",r.condition?:"Характер не определён",
                                "Ручной справочный результат; точная причина требует проверки.",
                                "Сверьте маркировку и руководство установленного блока; не заменяйте детали по одному коду.",
                                r.source,"Справка · статус не установлен"),
                                repair=if(r.exactPair&&!batch.outsideSelectedFamily)MiniFullRepairCatalog.display(e,row.code) else null,
                                downloadedKey=if(r.exactPair&&!batch.outsideSelectedFamily)MiniRepairKey.display(e,row.code)else null,
                                materials=if(!batch.outsideSelectedFamily&&e in suggested)MiniRepairCatalog.modelMaterials(targetId) else emptyList())
                        }
                    }
                    Text("Ручной справочный результат; не подтверждает модель, статус неисправности или исправность тормозной системы.")
                    MiniDisplayGapSave(batch,targetId)
                }
            }
        }else{
        OutlinedTextField(value=code,onValueChange={ code=it.take(64) },modifier=Modifier.fillMaxWidth(),
            label={ Text(placeholder) },singleLine=true)
        val r=DisplayReferenceLookup.find(e,code)
        if(code.isNotBlank()) {
            if(r==null){Text("Совпадение во встроенной базе не найдено.",color=MaterialTheme.colorScheme.error)
                if(target==null||e in suggested)MiniDownloadedRepairSupplement(MiniRepairKey.display(e,code),null)}
            else {
                MiniExpandedFaultCard(MiniFaultHelp(code,r.component?:"Компонент не найден",r.condition?:"Тип неисправности не найден",
                    "Описание из выбранной редакции; оно не доказывает текущую причину поломки.",
                    "Сверьте маркировку и руководство именно вашего блока. Тормозную систему проверяет специалист.",
                    r.source,"Ручной поиск · статус не установлен"),
                    repair=if(r.exactPair&&(target==null||e in suggested))MiniFullRepairCatalog.display(e,code) else null,
                    downloadedKey=if(r.exactPair&&(target==null||e in suggested))MiniRepairKey.display(e,code)else null,
                    materials=if(e in suggested)MiniRepairCatalog.modelMaterials(targetId)else emptyList(),
                    image={if(target!=null&&e in suggested)ModelPhoto(target,Modifier.fillMaxWidth().height(126.dp))})
                if(!r.exactPair) Text("Справочная информация ограничена указанными полями; точная причина неисправности не установлена.")
                Text(r.source.orEmpty(),style=MaterialTheme.typography.bodySmall)
                Text("Сверьте руководство именно вашего блока; ручной ввод не подтверждает текущее состояние системы. Не заменяйте детали и не допускайте прицеп к эксплуатации по одному коду.")
            }
        }
        }
    }
}
