package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties

// Long diagnostic forms and result lists need the whole window. Small
// destructive confirmations remain AlertDialog. Use the same inset policy
// as existing reference screens, including the API 35 navigation fallback.
@Composable
internal fun MiniFullscreenDialog(
    title:String,onClose:()->Unit,canClose:Boolean=true,showConnection:Boolean=false,
    content:@Composable ColumnScope.()->Unit
){
    Dialog(onDismissRequest={if(canClose)onClose()},
        properties=DialogProperties(usePlatformDefaultWidth=false,decorFitsSystemWindows=false,
            dismissOnBackPress=canClose,dismissOnClickOutside=false)){
        Surface(Modifier.fillMaxSize(),color=MaterialTheme.colorScheme.background){
            Column(Modifier.fillMaxSize().miniDialogSafeArea()){
                if(showConnection)LocalMiniConnectionUi.current?.let{MiniConnectionBanner(it,compact=true)}
                MiniDialogHeader(title,onClose,canClose)
                content()
            }
        }
    }
}

@Composable
internal fun MiniScrollableDialog(
    title:String,onClose:()->Unit,canClose:Boolean=true,showConnection:Boolean=false,
    spacing:Int=8,content:@Composable ColumnScope.()->Unit
){
    MiniFullscreenDialog(title,onClose,canClose,showConnection){
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement=Arrangement.spacedBy(spacing.dp),content=content)
    }
}

internal fun miniCompactDialogBack(widthDp:Float,fontScale:Float):Boolean =
    widthDp/fontScale.coerceAtLeast(1f)<290f

// Keep the full title readable in large-font and narrow-window configurations.
@Composable
internal fun MiniDialogHeader(title:String,onBack:()->Unit,enabled:Boolean=true){
    BoxWithConstraints(Modifier.fillMaxWidth()){
        val compact=miniCompactDialogBack(maxWidth.value,LocalDensity.current.fontScale)
        Row(Modifier.fillMaxWidth().padding(horizontal=8.dp,vertical=4.dp),
            verticalAlignment=Alignment.CenterVertically){
            TextButton(onClick=onBack,enabled=enabled,modifier=Modifier.heightIn(min=48.dp).widthIn(min=48.dp),
                contentPadding=PaddingValues(horizontal=if(compact)8.dp else 12.dp,vertical=8.dp)){
                Text(if(compact)"‹" else "‹ Назад",modifier=Modifier.semantics{
                    if(compact)contentDescription="Назад"
                },style=if(compact)MaterialTheme.typography.titleLarge else MaterialTheme.typography.labelLarge)
            }
            Text(title,modifier=Modifier.weight(1f).padding(horizontal=8.dp).semantics{heading()},
                style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
        }
    }
    HorizontalDivider()
}
