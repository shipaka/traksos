package ru.traksos.minidiagnostic

// The scan plan is a set of addresses. Only a *finished* probe with no data
// and no evidence of an ECU may be treated as an unconfirmed option.
// In particular an ECU may give an ID and then return *255 for the DTC list.
internal fun MiniScanBlock.silentProbe() = !responded && !refused && !complete &&
    !linkOnly && codes.isEmpty() && ecuIdentity==null && networkSystem==null &&
    !title.endsWith("отказ открытия") && activeResult==null && storedResult==null

internal fun MiniScanBlock.equipmentCandidate():Boolean {
    if(!silentProbe())return false
    if(id.startsWith("S6_")){
        val equipment=miniEquipment(id) ?: return false
        return readNote==CdpReadObservation.NO_DATA.label && equipment.kind!=MiniEquipmentKind.CORE
    }
    return catalogSilence
}

// Only explicit catalogue groups. Never infer absence from an unrecognized
// opening, a refused request, a normal timeout after identification or a failed link.
internal fun MiniDriverStep.canBeOption():Boolean=when(this){
    is MiniDriverStep.Catalog500 -> profile in setOf(MiniScania500.ELC4,MiniScania500.INL2,
        MiniScania500.ACC3,MiniScania500.WTA2,MiniScania500.AUS4,MiniScania500.ALM1,
        MiniScania500.OCS,MiniScania500.BCI2,MiniScania500.CSS2,MiniScania500.DIS2,MiniScania500.FLC1)
    is MiniDriverStep.Volvo -> Routes15.get(key).mid in setOf(129,143,150,166,173,177,184,186,187,209,222,223)
    else -> false
}

internal val miniGearAlternatives=setOf("S6_03","S6_DC")

/** Collapse alternate openings only when silent. Two actual answers always stay separate. */
internal fun miniEquipmentScope(items:List<MiniBlockItem>,known:Set<String>,previous:Boolean):List<MiniBlockItem>{
    val current=items.filter{previous || !it.earlier}
    if(current.size<2)return items
    val gear=current.filter{it.id in miniGearAlternatives}
    val gearFound=gear.any{it.block?.responded==true || it.hasCodes}
    // A gearbox selection does not identify a particular address. Without prior
    // evidence the UI gives one system warning and keeps both addresses as variants.
    val expectedGear=if(gearFound)null else gear.firstOrNull{it.id in known}?.id
    return items.map{item->
        if(item.earlier && !previous || item.block?.equipmentCandidate()!=true)item
        else {
            val expected=if(item.id in miniGearAlternatives)item.id==expectedGear else item.id in known
            item.copy(option=!expected,seenBefore=expected && item.id in known)
        }
    }
}

internal fun miniOptionCaption(item:MiniBlockItem,gearbox:MiniGearbox,items:List<MiniBlockItem>):String=when{
    item.id in miniGearAlternatives && items.any{it.id in miniGearAlternatives && it.block?.listRead==true && it.earlier==item.earlier} ->
        "КПП уже прочитана по другому адресу"
    item.id in miniGearAlternatives && gearbox==MiniGearbox.MANUAL -> "Выбрана механическая КПП"
    item.id in miniGearAlternatives -> "Вариант подключения КПП"
    else -> "Наличие не подтверждено"
}
