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
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.unit.dp
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.foundation.shape.RoundedCornerShape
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
    if(access==true){Box(Modifier.fillMaxSize().miniScreenEnter()){content()};return}
    var phone by remember{mutableStateOf("+7")}
    var code by remember{mutableStateOf("")}
    var showCode by remember{mutableStateOf(false)}
    var busy by remember{mutableStateOf(false)}
    var error by remember{mutableStateOf(false)}
    val scope=rememberCoroutineScope()
    var updatesExpanded by remember{mutableStateOf(false)}
    Box(Modifier.fillMaxSize().safeDrawingPadding().imePadding(),contentAlignment=Alignment.TopCenter){
    Column(Modifier.widthIn(max=480.dp).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal=20.dp,vertical=20.dp),
        verticalArrangement=Arrangement.spacedBy(16.dp)){
        Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
            MiniLogo(Modifier.width(136.dp).height(32.dp))
            Text("Mini Diagnostic",style=MaterialTheme.typography.labelLarge,color=MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if(access==null){
            MiniLoadingLine(Modifier.padding(vertical=12.dp))
            return@Column
        }
        Spacer(Modifier.height(4.dp))
        Text("Вход в Mini Diagnostic",style=MaterialTheme.typography.headlineMedium,fontWeight=FontWeight.Bold)
        Text("Введите номер телефона и персональный код активации. SMS не требуется.",style=MaterialTheme.typography.bodyMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
        MiniPublicTechBaseEntry(enabled=!busy)
        OutlinedCard(Modifier.fillMaxWidth(),shape=RoundedCornerShape(20.dp)){
        Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
        OutlinedTextField(phone,{phone=it.take(16);error=false},label={Text("Номер телефона")},singleLine=true,
            enabled=!busy,keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Phone),modifier=Modifier.fillMaxWidth())
        OutlinedTextField(code,{code=it.take(28);error=false},label={Text("Код активации")},singleLine=true,
            enabled=!busy,visualTransformation=if(showCode)VisualTransformation.None else PasswordVisualTransformation(),
            modifier=Modifier.fillMaxWidth(),
            trailingIcon={TextButton(onClick={showCode=!showCode},enabled=!busy){Text(if(showCode)"Скрыть" else "Показать")}},
            supportingText={Text("20 символов без дефисов · не ключ подписки")})
        val normalized=phone.filter{it=='+'||it.isDigit()}
        val clean=code.trim().replace("-","").uppercase(java.util.Locale.ROOT)
        Button(onClick={
            busy=true;error=false
            scope.launch{
                try{withContext(Dispatchers.IO){MiniFounderGrant.activate(context,normalized,clean)};code="";showCode=false;access=true}
                catch(e:CancellationException){throw e}
                catch(_:Exception){error=true}
                finally{busy=false}
            }
        },enabled=!busy&&normalized.matches(Regex("\\+79[0-9]{9}"))&&clean.matches(Regex("[A-Z2-7]{20}")),modifier=Modifier.fillMaxWidth().heightIn(min=52.dp),shape=RoundedCornerShape(12.dp)){
            Text(if(busy)"Вход…" else "Войти")
        }
        if(busy)MiniLoadingLine()
        if(error)Text("Не удалось активировать. Проверьте код, номер и подключение. Если лицензия уже привязана к другому телефону, обратитесь к администратору.",color=MaterialTheme.colorScheme.error)
        }
        }
        Text("Активация сохраняется при обновлении приложения. При смене телефона обратитесь к администратору.",
            style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
        if(BuildConfig.MINI_PILOT_BUILD){
            HorizontalDivider()
            TextButton(onClick={updatesExpanded=!updatesExpanded},enabled=!busy,modifier=Modifier.fillMaxWidth()){
                Text(if(updatesExpanded)"Скрыть обновления" else "Обновления приложения")
            }
            MiniPilotUpdatePanel(enabled=!busy,settings=updatesExpanded)
            Text("Версия "+BuildConfig.VERSION_NAME,style=MaterialTheme.typography.labelSmall,
                color=MaterialTheme.colorScheme.onSurfaceVariant,modifier=Modifier.align(Alignment.CenterHorizontally))
        }
    }
    }
}
