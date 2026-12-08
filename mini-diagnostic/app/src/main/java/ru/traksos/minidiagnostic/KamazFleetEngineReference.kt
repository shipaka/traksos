package ru.traksos.minidiagnostic

// Examples of installed engines, never an automatic ECU assignment.
internal data class KamazFleetEngine(val model:String,val engine:String,val scope:String,val source:String)
internal object KamazFleetEngineReference {
    val entries=listOf(
        KamazFleetEngine("4308","Cummins ISB6.7E5 250","Пример комплектации Евро-5.","https://kamaz.kz/inform/spravochnik/4308/"),
        KamazFleetEngine("43118","740.705-300","Комплектации -50, Евро-5.","https://kamaz.kz/inform/spravochnik/43118/"),
        KamazFleetEngine("65115","740.705-300","Комплектации -50, Евро-5.","https://kamaz.kz/inform/spravochnik/65115/"),
        KamazFleetEngine("6520","740.735-400","Комплектации из ведомости Евро-5.","https://kamaz.kz/inform/spravochnik/6520/"),
        KamazFleetEngine("65224","740.735-400","65224-3971-53.","https://kamaz.kz/inform/spravochnik/65224/"),
        KamazFleetEngine("5490","Mercedes-Benz OM457LA","Примеры 401 и 428 л.с.; не все исполнения.","https://kamaz.kz/inform/spravochnik/5490/"),
        KamazFleetEngine("65206","Mercedes-Benz OM457LA","Примеры 401 и 428 л.с., Евро-5.","https://kamaz.kz/inform/spravochnik/65206/"),
        KamazFleetEngine("65207","Mercedes-Benz OM457LA","Пример 401 л.с., Евро-5.","https://kamaz.kz/inform/spravochnik/65207/"),
        KamazFleetEngine("65952","КАМАЗ 910","Лесовоз К5, точная модификация по спецификации.","https://kamaz.ru/catalog/models/lesozagotovitelnaya-tekhnika/kamaz-65952/"),
        KamazFleetEngine("6595","КАМАЗ 910 / Р6","КДМ К5, конкретная модификация по спецификации.","https://kamaz.ru/catalog/models/kombinirovannye-dorozhnye-mashiny/kamaz-6595/"),
        KamazFleetEngine("Компас 5","КАМАЗ 580.10-120","Пример шасси промтоварного фургона.","https://compasstrucks.ru/product/bodies/furgon-promtovarnyy/"),
        KamazFleetEngine("Компас 9","Cummins ISF3.8S5154","Вариант по каталогу поставщика.","https://compasstrucks.ru/product/bodies/furgon-promtovarnyy/"),
        KamazFleetEngine("Компас 9","КАМАЗ 590.11-150","Альтернативный вариант по каталогу поставщика.","https://compasstrucks.ru/product/bodies/furgon-promtovarnyy/"),
        KamazFleetEngine("Компас 12","Cummins ISF3.8S5168","Вариант шасси 11,99 т; сверить комплектацию.","https://compasstrucks.ru/product/bodies/furgon-promtovarnyy/")
    )
    fun forModel(model:String)=entries.filter{it.model==model}
}
