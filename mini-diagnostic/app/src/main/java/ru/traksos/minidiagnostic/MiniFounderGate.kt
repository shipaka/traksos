package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.Image
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
internal fun MiniFounderGate(content:@Composable ()->Unit){
    if(!MiniFounderGrant.enabled()){content();return}
    val context=LocalContext.current
    var access by remember{mutableStateOf<Boolean?>(null)}
    LaunchedEffect(Unit){access=withContext(Dispatchers.IO){MiniFounderGrant.active(context)}}
    if(access==true){content();return}
    var phone by remember{mutableStateOf("+7")}
    var code by remember{mutableStateOf("")}
    var busy by remember{mutableStateOf(false)}
    var error by remember{mutableStateOf(false)}
    val scope=rememberCoroutineScope()
    Column(Modifier.fillMaxSize().systemBarsPadding().verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement=Arrangement.spacedBy(12.dp),horizontalAlignment=Alignment.CenterHorizontally){
        Image(painterResource(R.drawable.traksos_logo),"TrakSOS",Modifier.fillMaxWidth().height(64.dp),contentScale=ContentScale.Fit)
        Text("Mini Diagnostic",style=MaterialTheme.typography.headlineSmall)
        if(access==null){CircularProgressIndicator();return@Column}
        Text("Активация устройства",style=MaterialTheme.typography.titleLarge)
        Text("Введите номер и персональный код. SMS не требуется.")
        OutlinedTextField(phone,{phone=it.take(16);error=false},label={Text("Номер телефона")},singleLine=true,
            enabled=!busy,keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Phone),modifier=Modifier.fillMaxWidth())
        OutlinedTextField(code,{code=it.take(28);error=false},label={Text("Код активации")},singleLine=true,
            enabled=!busy,visualTransformation=PasswordVisualTransformation(),modifier=Modifier.fillMaxWidth())
        val normalized=phone.filter{it=='+'||it.isDigit()}
        val clean=code.trim().replace("-","").uppercase(java.util.Locale.ROOT)
        Button(onClick={
            busy=true;error=false
            scope.launch{
                try{withContext(Dispatchers.IO){MiniFounderGrant.activate(context,normalized,clean)};code="";access=true}
                catch(e:CancellationException){throw e}
                catch(_:Exception){error=true}
                finally{busy=false}
            }
        },enabled=!busy&&normalized.matches(Regex("\\+79[0-9]{9}"))&&clean.matches(Regex("[A-Z2-7]{20}")),modifier=Modifier.fillMaxWidth()){Text(if(busy)"Активация…" else "Активировать")}
        if(error)Text("Не удалось активировать. Проверьте код, номер и подключение. Если лицензия уже привязана к другому телефону, обратитесь к администратору.",color=MaterialTheme.colorScheme.error)
        Text("После активации доступ сохраняется при обновлениях. Не удаляйте приложение при замене телефона.")
        MiniPilotUpdatePanel(enabled=!busy,settings=true)
    }
}
