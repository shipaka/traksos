package ru.traksos.minidiagnostic

import java.util.Locale

// Unresolved spoken labels and separately documented non-ECU items.
// Neither is a diagnostic signature or a new manufacturer entry.
data class ChinaAccessoryReference(val part:String,val description:String,val source:String)

object ChinaLabelResearch {
    const val UNRESOLVED_MESSAGE="Маркировка Tepsee / Тепси не подтверждена. Не выбирайте производителя по звучанию. Сверьте шильдик, артикул и HW/SW; неизвестный блок можно сохранить в журнале."
    private val unresolved=setOf("tepsee","tepse","tepsi","тепси","тэпси","тепсе","тэпсе","тэпсэ")
    fun unresolvedName(input:String):Boolean {
        if(input.length>120 || input.any{it.isISOControl()})return false
        return input.trim().lowercase(Locale.ROOT) in unresolved
    }
    private const val CATALOG="https://sorl.ru/categories/upravlenie-tormoznoy-sistemoy"
    private const val MODULATOR="https://sorl.ru/catalog/35503100090"
    val accessories=listOf(
        ChinaAccessoryReference("36302900020","SORL: переносной тестер ABS прицепа","https://sorl.ru/catalog/36302900020"),
        ChinaAccessoryReference("35682030020","SORL: ремонтный корпус модулятора WABCO TEBS E",CATALOG),
        ChinaAccessoryReference("40002006283","SORL: жгут TABS+RSS",MODULATOR),
        ChinaAccessoryReference("40002010228","SORL: контрольная лампа с кабелем",MODULATOR),
        ChinaAccessoryReference("CM-11-02-2410","SORL: кабель питания TABS+RSS",CATALOG)
    )
    fun accessory(input:String):ChinaAccessoryReference? {
        if(input.length !in 1..96 || input.any{it.isISOControl()})return null
        val s=input.trim().uppercase(Locale.ROOT)
        val key=if(s.matches(Regex("[0-9]+(?:[ -][0-9]+)*"))) s.filter{it in '0'..'9'} else s
        return accessories.singleOrNull{it.part==key}
    }
}
