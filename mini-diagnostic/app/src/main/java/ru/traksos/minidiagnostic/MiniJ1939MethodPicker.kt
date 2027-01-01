package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp

@Composable
internal fun MiniJ1939MethodPicker(method:CdpJ1939Connection, choose:(CdpJ1939Connection)->Unit) {
    Column(Modifier.fillMaxWidth().selectableGroup()) {
        for(option in CdpJ1939Connection.entries) {
            Row(Modifier.fillMaxWidth().heightIn(min=48.dp)
                    .selectable(selected=option==method,role=Role.RadioButton,onClick={choose(option)})
                    .padding(vertical=6.dp),verticalAlignment=Alignment.CenterVertically) {
                RadioButton(selected=option==method,onClick=null)
                Spacer(Modifier.width(12.dp))
                Text(option.label)
            }
        }
    }
    if(method.usesSearch) {
        Text("Вы разрешаете Autocom проверить ISO CAN и J1939 на 6/14 при 250 и 500 кбит/с. Для поиска нужна версия eOBD 128. Только активные ошибки DM1. При автопоиске ответ SAE J1939-21 не сообщает скорость.")
        if(method==CdpJ1939Connection.AUTO)
            Text("Если Autocom отклонил прямое подключение или явно сообщил об отсутствии данных DM1, Mini после подтверждения закрытия попробует способ 2 один раз. При тайм-ауте или получении списка, даже пустого, повтора нет.")
    }
    Text("Ожидание ответа на подключение и чтение DM1 — до 12 секунд на каждый запрос.",
        style=MaterialTheme.typography.bodySmall)
}
