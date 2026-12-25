package ru.traksos.minidiagnostic

import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable

// Pure reference navigation. Never touches the selected diagnostic vehicle,
// connection state, live session or adapter commands.
@Composable
internal fun MiniEncyclopediaDialog(byVehicle:Boolean,onClose:()->Unit){
    var kind by rememberSaveable { mutableStateOf<VehicleKind?>(null) }
    var maker by rememberSaveable { mutableStateOf<String?>(null) }
    var model by rememberSaveable { mutableStateOf<String?>(null) }
    val selectedKind=kind
    val selectedMaker=maker
    val selectedModel=model
    if(selectedKind==null){
        MiniSelectionDialog(if(byVehicle)"Энциклопедия · по машинам" else "Энциклопедия · по блокам",
            VehicleKind.entries,null,{it.title},onSelect={kind=it;maker=null;model=null},onClose=onClose)
    }else if(!byVehicle){
        MiniModelWorkshopDialog(selectedKind,null,null,TruckSystem.UNKNOWN){kind=null}
    }else if(selectedMaker==null){
        val makers=remember(selectedKind){
            if(selectedKind==VehicleKind.TRUCK)MiniTruckPicker.candidates.map{it.maker}
            else MiniTrailerModelCatalog.makes.map{it.maker}
        }
        MiniSelectionDialog(selectedKind.title+" · марка",makers,null,{it},
            onSelect={maker=it;model=null},onClose={kind=null})
    }else if(selectedModel==null){
        val models=remember(selectedKind,selectedMaker){
            if(selectedKind==VehicleKind.TRUCK)MiniTruckPicker.candidates.firstOrNull{it.maker==selectedMaker}?.families.orEmpty()
            else MiniTrailerModelCatalog.makes.firstOrNull{it.maker==selectedMaker}?.models.orEmpty()
        }
        MiniSelectionDialog(selectedKind.title+" › "+selectedMaker+" · модель",models,null,{it},
            onSelect={model=it},onClose={maker=null})
    }else{
        MiniModelWorkshopDialog(selectedKind,selectedMaker,selectedModel,TruckSystem.UNKNOWN){model=null}
    }
}
