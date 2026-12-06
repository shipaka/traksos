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
                Row(Modifier.fillMaxWidth().padding(horizontal=8.dp,vertical=4.dp),
                    verticalAlignment=Alignment.CenterVertically){
                    TextButton(onClick=onClose,enabled=canClose,modifier=Modifier.heightIn(min=48.dp)){
                        Text("‹ Назад")
                    }
                    Text(title,modifier=Modifier.weight(1f).padding(horizontal=8.dp),
                        style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                }
                HorizontalDivider()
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
