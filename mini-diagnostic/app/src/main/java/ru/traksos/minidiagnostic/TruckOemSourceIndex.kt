package ru.traksos.minidiagnostic

data class TruckOemSource(val maker:String,val title:String,val url:String,val note:String)

// Navigation references only; this index does not contain licensed diagnostic data.
object TruckOemSourceIndex {
    val entries=listOf(
        TruckOemSource("Volvo","Independent Operator","https://www.independentoperator.eu/",
            "Адрес по каталогу RMI изготовителей кузовов; проверить доступ и актуальность для региона."),
        TruckOemSource("Scania","RMI / SDP3","https://www.scania.com/group/en/home/products-and-services/services/rmi/diagnostics.html",
            "Диагностические сведения по конкретному ТС; условия доступа уточнять."),
        TruckOemSource("MAN","MAN Service Portal / MAN-cats","https://public.man.eu/portal/asp/en",
            "Регистрация для технических документов; проверить условия использования."),
        TruckOemSource("Mercedes-Benz","Daimler Truck Technical Publishing","https://service-info-int.mercedes-benz-trucks.com/eu/en/technical-publishing.html",
            "Канал получения данных для сторонних технических решений; требуется согласовать лицензию."),
        TruckOemSource("DAF","DAF RMI / DAVIE4","https://rmi.daf.com/en/standard-navigation/info-davie-4/diagnostic-tool-davie4",
            "Заводская диагностика и доступ к RMI; совместимость Autocom не установлена."),
        TruckOemSource("Renault Trucks","Independent Operator RMI","https://www.renault-trucks-independentoperator.net/rmi",
            "Адрес указан Renault Trucks; регистрация и условия доступа отдельно.")
    )
    fun find(maker:String):TruckOemSource?=entries.singleOrNull { it.maker==maker }
}
