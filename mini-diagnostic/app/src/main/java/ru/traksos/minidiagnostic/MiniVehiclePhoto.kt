package ru.traksos.minidiagnostic

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp

// Bundled illustrations for a series, independent from the ECU catalogue.
// The credits are available offline by tapping the image.
internal enum class MiniVehiclePhoto(val res:Int,val example:String,val author:String,val work:String,
    val source:String,val publicDomain:Boolean=false) {
    SCANIA_G(R.drawable.mini_scania_g,"Scania G 400","Lav Ulv","AA15293 (14.02.28)_Balancer",
        "https://commons.wikimedia.org/wiki/File:AA15293_(14.02.28)_Balancer_(43903450622).jpg"),
    SCANIA_P(R.drawable.mini_scania_p,"Scania P 400","Lav Ulv","XN92129 (13.04.08)_Balancer",
        "https://commons.wikimedia.org/wiki/File:XN92129_(13.04.08)_Balancer_(39283395730).jpg"),
    SCANIA_R(R.drawable.mini_scania_r,"Scania R 440","Alf van Beem","SCANIA R 440 A 4X2, De Koeijer",
        "https://commons.wikimedia.org/wiki/File:SCANIA_R_440_A_4X2,_De_Koeijer.JPG",true),
    ACTROS(R.drawable.mini_actros_mp3,"Mercedes-Benz Actros MP3","NotrucksNolife","Sertrans Mercedes-Benz Actros",
        "https://commons.wikimedia.org/wiki/File:Sertrans_Mercedes-Benz_Actros.jpg")
}

internal fun miniSeriesPhoto(vehicle:String):MiniVehiclePhoto?{
    val parts=vehicle.split(" · ")
    if(parts.size<3)return null
    val year=parts[2].toIntOrNull() ?: return null
    val model=parts[1]
    if(parts[0]=="Mercedes-Benz" && model=="Actros MP3" && year in 2008..2013)
        return MiniVehiclePhoto.ACTROS
    if(parts[0]!="Scania" || !ScaniaS6.supports("Scania",model,year))return null
    val series=Regex("([GPR])(?: Series|[0-9]{3}(?: Euro 6 до 2017)?)?").matchEntire(model)?.groupValues?.get(1)
    return when(series){
        "G" -> MiniVehiclePhoto.SCANIA_G
        "P" -> MiniVehiclePhoto.SCANIA_P
        "R" -> MiniVehiclePhoto.SCANIA_R.takeIf{year in 2009..2013}
        else -> null
    }
}

@Composable
internal fun MiniSeriesImage(photo:MiniVehiclePhoto,modifier:Modifier){
    var info by remember(photo){mutableStateOf(false)}
    Box(modifier.clip(RoundedCornerShape(14.dp)).clickable(role=Role.Button,
        onClickLabel="Об этой фотографии"){info=true}){
        Image(painterResource(photo.res),contentDescription="Пример серии · "+photo.example,
            modifier=Modifier.matchParentSize(),contentScale=ContentScale.Crop,alignment=Alignment.CenterEnd)
        Box(Modifier.matchParentSize().background(Brush.verticalGradient(
            0f to Color.Transparent,.57f to Color.Transparent,.88f to Color(0xE8171D24),1f to Color(0xFF171D24))))
        Text("Фото серии ⓘ",Modifier.align(Alignment.BottomEnd).padding(horizontal=8.dp,vertical=5.dp),
            color=Color.White,style=MaterialTheme.typography.labelSmall)
    }
    if(info)AlertDialog(onDismissRequest={info=false},title={Text(photo.example)},text={
        SelectionContainer{
            Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(10.dp)){
                Text("Пример той же серии. Год, кабина и комплектация могут отличаться от вашей машины.")
                Text(photo.work+" · "+photo.author)
                Text(photo.source,style=MaterialTheme.typography.bodySmall)
                Text(if(photo.publicDomain)"CC0 1.0 · https://creativecommons.org/publicdomain/zero/1.0/"
                    else "CC BY 2.0 · https://creativecommons.org/licenses/by/2.0/",style=MaterialTheme.typography.bodySmall)
                Text("Для экрана изменены масштаб и кадрирование. На отдельных фото скрыты номера.",
                    style=MaterialTheme.typography.bodySmall)
            }
        }
    },confirmButton={TextButton(onClick={info=false}){Text("Закрыть")}})
}
