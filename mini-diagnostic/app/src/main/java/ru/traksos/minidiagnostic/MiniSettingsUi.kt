package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp

@Composable
internal fun MiniSettingsHeading(title:String){
    Text(title,modifier=Modifier.semantics{heading()},style=MaterialTheme.typography.titleMedium,
        fontWeight=FontWeight.SemiBold)
}

@Composable
internal fun MiniSettingsAction(title:String,description:String,enabled:Boolean,onClick:()->Unit){
    OutlinedCard(onClick=onClick,enabled=enabled,modifier=Modifier.fillMaxWidth().heightIn(min=64.dp)){
        Row(Modifier.fillMaxWidth().padding(12.dp),verticalAlignment=Alignment.CenterVertically,
            horizontalArrangement=Arrangement.spacedBy(12.dp)){
            Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(4.dp)){
                Text(title,fontWeight=FontWeight.SemiBold,style=MaterialTheme.typography.titleMedium)
                Text(description,style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if(enabled)Text("›",color=MaterialTheme.colorScheme.primary,style=MaterialTheme.typography.titleLarge)
            else Text("Недоступно",color=MaterialTheme.colorScheme.onSurfaceVariant,
                style=MaterialTheme.typography.labelSmall)
        }
    }
}

// Navigation into optional settings must not interrupt a running task.
// Emergency cancellation remains a separate explicit action.
internal fun miniSettingsCanNavigate(busy:Boolean,recording:Boolean,exporting:Boolean):Boolean =
    !busy&&!recording&&!exporting

internal enum class MiniSettingsPage(val title:String) {
    ROOT("Настройки"),
    KNOWLEDGE("Техническая база"),
    APP("О приложении"),
    JOURNAL("Технический журнал"),
    TOOLS("Инструменты Autocom"),
    BENCH("Стендовые проверки"),
    ANALYSIS("Разбор данных");

    fun previous():MiniSettingsPage? = when(this){
        ROOT -> null
        BENCH, ANALYSIS -> TOOLS
        else -> ROOT
    }
}

// A restored page is a navigation preference, never a permission.
internal data class MiniSettingsAccess(
    val linked:Boolean, val hasServer:Boolean, val founder:Boolean,
    val manualAccess:Boolean, val autocom:Boolean, val advanced:Boolean
){
    val canSend get() = linked && hasServer
    val canToggleTools get() = manualAccess && autocom
    fun allows(page:MiniSettingsPage):Boolean = when(page){
        MiniSettingsPage.JOURNAL -> founder || canSend
        MiniSettingsPage.TOOLS, MiniSettingsPage.BENCH, MiniSettingsPage.ANALYSIS -> canToggleTools && advanced
        else -> true
    }
}

@Composable
internal fun MiniSettingsMenu(
    access:MiniSettingsAccess, enabled:Boolean, link:String,
    connect:()->Unit, account:()->Unit, navigate:(MiniSettingsPage)->Unit, setAdvanced:(Boolean)->Unit
){
    Text(MiniSettingsPage.ROOT.title,modifier=Modifier.semantics{heading()},
        style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
    MiniSettingsAction("Адаптер и Bluetooth",link,enabled,connect)
    MiniSettingsAction("Личный кабинет",when{
        access.linked -> "Подписка и синхронизация отчётов"
        access.founder -> "Доступ владельца · личная история отдельно"
        access.hasServer -> "Вход по ключу подписки"
        else -> "Сведения об активации"
    },enabled,account)
    MiniSettingsAction(MiniSettingsPage.KNOWLEDGE.title,
        if(BuildConfig.MINI_PILOT_BUILD)"Офлайн-данные и обновления" else "Коды и расшифровки без интернета",
        enabled){navigate(MiniSettingsPage.KNOWLEDGE)}
    if(access.allows(MiniSettingsPage.JOURNAL)){
        MiniSettingsAction(MiniSettingsPage.JOURNAL.title,when{
            access.founder && access.canSend -> "Сохранение архива и отправка данных"
            access.founder -> "Сохранение архива на телефон"
            else -> "Настройки отправки данных"
        },enabled){navigate(MiniSettingsPage.JOURNAL)}
    }
    MiniSettingsAction(MiniSettingsPage.APP.title,
        if(access.hasServer)"Версия, обновления и разработчик" else "Версия и разработчик",
        enabled){navigate(MiniSettingsPage.APP)}
    if(access.canToggleTools){
        HorizontalDivider()
        OutlinedCard(Modifier.fillMaxWidth()){
            Row(Modifier.fillMaxWidth().heightIn(min=64.dp)
                .toggleable(value=access.advanced,enabled=enabled,role=Role.Switch,onValueChange=setAdvanced)
                .padding(12.dp),verticalAlignment=Alignment.CenterVertically,
                horizontalArrangement=Arrangement.spacedBy(12.dp)){
                Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(4.dp)){
                    Text("Технический раздел",fontWeight=FontWeight.SemiBold,style=MaterialTheme.typography.titleMedium)
                    Text("Дополнительные инструменты в диагностике и настройках",
                        style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                }
                Switch(checked=access.advanced,onCheckedChange=null,enabled=enabled)
            }
        }
        if(access.allows(MiniSettingsPage.TOOLS)){
            MiniSettingsAction(MiniSettingsPage.TOOLS.title,"Проверка адаптера, стенд и разбор данных",enabled){
                navigate(MiniSettingsPage.TOOLS)
            }
        }
    }
}

@Composable
internal fun MiniAboutSettings(enabled:Boolean,developer:()->Unit,credits:()->Unit){
    when{
        BuildConfig.MINI_PILOT_BUILD -> MiniPilotUpdatePanel(enabled=enabled,settings=true)
        BuildConfig.MINI_API_URL.isNotBlank() -> MiniReleaseButton(enabled=enabled)
        else -> Text("Mini Diagnostic · версия "+BuildConfig.VERSION_NAME+" · сборка "+BuildConfig.VERSION_CODE)
    }
    MiniSettingsAction("О разработчике","Контакты и реквизиты",enabled,developer)
    MiniSettingsAction("Источники данных","Vehicle data by VehiclesDB (vehiclesdb.com) · CC BY 4.0",enabled,credits)
}
