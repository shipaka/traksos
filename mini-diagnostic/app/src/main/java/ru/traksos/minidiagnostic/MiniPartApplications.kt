package ru.traksos.minidiagnostic

import java.util.Locale

data class MiniPartApplication(val part:String,val application:String,val label:String,val limitation:String,val source:String)

// Separate from OEM hardware catalog: application evidence is secondary or a manual copy.
// Multiple applications are displayed side by side, never merged into one exact profile.
object MiniPartApplications {
    val entries=listOf(
        MiniPartApplication("0281020111","ЯМЗ-530 / 5340 / 536","650.3763010","Руководство, раздел 1.2: EDC7UC31-14.HO. Копия документа, просмотр страницы недоступен.","https://www.vk-sto.by/DOC/MAZ/instr_diag_yamz5340-536.pdf"),
        MiniPartApplication("0281020114","КАМАЗ, двигатель Common Rail","","Каталог поставщика; точная калибровка и экологический класс не установлены.","https://www.autoopt.ru/catalog/136785-blok_upravlenija_kamaz_dvigatelem_edc7uc31_bosch__oao_kamaz"),
        MiniPartApplication("0281020190","FAW CA6DM2","3601115-L50-0000","Каталог сервисного центра; не все CA6DM2.","https://service-faw.ru/spares-parts/"),
        MiniPartApplication("0281020401","FAW J6 / CA6DM2-39E51","","Объявление о снятом блоке; не считать полной применяемостью.","https://baza.drom.ru/g18514164083.html"),
        MiniPartApplication("0281020410","Weichai","","Поставщик указывает Euro V; точный двигатель не установлен.","https://www.sino-ctot.com/products/weichai-engine-ecu-612630080007.html"),
        MiniPartApplication("0281020248","SINOTRUK","","Поставщик указывает Euro IV, другой поставщик — Euro V. Класс не определён.","https://www.sino-ctot.com/products/weichai-engine-ecu-612630080007.html"),
        MiniPartApplication("0281020248","SITRAK C7H / MC13","","Вторичный каталог указывает Euro V, противоречит другому источнику. Проверить по шильдику.","https://ecu-facile.com/en/product/module-electronique-reference-0-281-020-248/"),
        MiniPartApplication("0281020446","ЯМЗ / ГАЗон NEXT","","Поставщик указывает EDC-17. Не переносить на все ЯМЗ-530.","https://din76.ru/catalog/products/elektronnyy_blok_upravleniya_yamz.html"),
        MiniPartApplication("0281020075","Weichai","","Поставщик указывает Euro III; точный двигатель не установлен.","https://www.sino-ctot.com/products/weichai-engine-ecu-612630080007.html"),
        MiniPartApplication("0281020074","FAW","","Вторичный перечень EDC7; модель и версия не установлены.","https://www.sino-ctot.com/products/weichai-engine-ecu-612630080007.html"),
        MiniPartApplication("0281020076","Yuchai","","Вторичный перечень EDC7; модель и версия не установлены.","https://www.sino-ctot.com/products/weichai-engine-ecu-612630080007.html"),
        MiniPartApplication("0281020128","Dongfeng Cummins","","Вторичный перечень EDC7; точная применяемость не установлена.","https://www.sino-ctot.com/products/weichai-engine-ecu-612630080007.html"),
        MiniPartApplication("A2C90478000","Mercedes-Benz CPC4","A0034468802","Маркировка из каталога ремонтного центра; не подтверждает заменяемость.","https://ecu.de/nutzfahrzeuge/fahrantrieb-steuerung/electronic-cpc4-7427"),
        MiniPartApplication("A2C90478002","Mercedes-Benz CPC4","A0034469002","Маркировка из каталога ремонтного центра; не подтверждает заменяемость.","https://ecu.de/nutzfahrzeuge/fahrantrieb-steuerung/electronic-cpc4-7427"),
        MiniPartApplication("A2C90478003","Mercedes-Benz CPC4","A0034469102","Маркировка из каталога ремонтного центра; не подтверждает заменяемость.","https://ecu.de/nutzfahrzeuge/fahrantrieb-steuerung/electronic-cpc4-7427"),
        MiniPartApplication("A2C90478004","Mercedes-Benz CPC4","A0034469202","Маркировка из каталога ремонтного центра; не подтверждает заменяемость.","https://ecu.de/nutzfahrzeuge/fahrantrieb-steuerung/electronic-cpc4-7427"),
        MiniPartApplication("A2C90478005","Mercedes-Benz CPC4","A0034469302","Маркировка из каталога ремонтного центра; не подтверждает заменяемость.","https://ecu.de/nutzfahrzeuge/fahrantrieb-steuerung/electronic-cpc4-7427")
    )
    fun forPart(part:String)=entries.filter{it.part==part}
    fun byPrintedLabel(kind:VehicleKind,input:String):List<MiniPartApplication> {
        if(kind!=VehicleKind.TRUCK || input.length !in 1..96 || input.any{it.isISOControl()})return emptyList()
        val key=input.trim().uppercase(Locale.ROOT)
        if(!key.matches(Regex("[A-Z0-9.-]{5,32}")))return emptyList()
        return entries.filter{it.label.isNotEmpty() && it.label==key}
    }
}
