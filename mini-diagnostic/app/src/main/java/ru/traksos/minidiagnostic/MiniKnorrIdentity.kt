package ru.traksos.minidiagnostic

/** Project the response from this 66C attempt only. The observed one-byte
 * values are not mapped to SPNs or named faults. An interrupted read can
 * still carry useful observations from before the interruption. */
internal fun miniKnorrBlocks(
    state:String,identifier:String,variantId:Boolean,values:List<Int>
):List<MiniScanBlock>{
    val hex=identifier.removePrefix("\nИдентификатор блока · ")
    if(!Regex("09 02 [0-9A-F]{2} [0-9A-F]{2}").matches(hex))return emptyList()
    val reply="*98 0 0 "+hex.split(' ').joinToString(" "){it.toInt(16).toString()}
    if(!KnorrRead.candidate(reply))return emptyList()
    val variant=variantId || hex!="09 02 11 0A"
    if(values.size>6 || values.any{it !in 0..255})return emptyList()
    val infoOnly=state=="IDENTIFIED" && values.isEmpty()
    // At most six requests. The final marker occupies its own slot. A
    // first-slot marker alone has not been verified as a fault-free ECU.
    val complete=state=="COMPLETE" && values.size in 1..5
    val records=values.mapIndexed{i,v->"Запись "+(i+1)+" · значение "+v}
    val note=when{
        complete || infoOnly -> null
        state=="EMPTY_MARKER" -> "Получен признак конца списка без записей. Отсутствие ошибок не подтверждено."
        records.isEmpty() -> "Блок ответил на идентификацию. Список ошибок не получен."
        else -> "Чтение не завершено. Получено записей · "+records.size
    }
    val row=MiniScanBlock("KNORR_TEBS",if(variant)"TEBS · другой идентификатор" else "Knorr TEBS",
        records,complete,responded=true,linkOnly=infoOnly,readNote=note,ecuIdentity=hex)
    return listOf(MiniFaultOrigins.knorr(row))
}
