package ru.traksos.minidiagnostic

import java.util.Locale

enum class PartEvidence(val title:String) { OEM("Документация изготовителя"), SECONDARY("Вторичный источник — проверить") }
enum class PartRole(val title:String) { ECU("Электронный блок"), ASSEMBLY("Модулятор / узел в сборе"), SLAVE("Ведомый узел"), KIT("Комплект") }
data class EcuPartReference(val maker:String,val vehicle:VehicleKind,val part:String,val family:String,
    val role:PartRole,val variant:String,val source:String,val evidence:PartEvidence)

// Exact manual parts reference, NOT a signature, substitution list, wiring instruction or live profile.
object MiniPartCatalog {
    private fun row(m:String,k:VehicleKind,p:String,f:String,r:PartRole,v:String,s:String,e:PartEvidence)=EcuPartReference(m,k,p,f,r,v,s,e)
    val entries=listOf(
        row("Haldex",VehicleKind.TRAILER,"810003101","EB+ Gen1",PartRole.ASSEMBLY,"1M, 1 AUX","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"810005101","EB+ Gen1",PartRole.ASSEMBLY,"1M, 1 AUX, DCV","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"810004101","EB+ Gen1",PartRole.ASSEMBLY,"1M, 3 AUX","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"810006101","EB+ Gen1",PartRole.ASSEMBLY,"1M, 3 AUX, DCV","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"810001102","EB+ Gen1",PartRole.ASSEMBLY,"1M, 5 AUX","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"810001101","EB+ Gen1",PartRole.ASSEMBLY,"1M, 5 AUX, прежняя версия","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"810007101","EB+ Gen1",PartRole.ASSEMBLY,"1M, 5 AUX, DCV","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"810005302","EB+ Gen1",PartRole.ASSEMBLY,"2M, 3 AUX","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"810007301","EB+ Gen1",PartRole.ASSEMBLY,"2M, 3 AUX, Stability","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"810008303","EB+ Gen1",PartRole.ASSEMBLY,"2M, 3 AUX, DCV","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"810008301","EB+ Gen1",PartRole.ASSEMBLY,"2M, 3 AUX, Stability/DCV","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"810001303","EB+ Gen1",PartRole.ASSEMBLY,"2M, 5 AUX","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"810001302","EB+ Gen1",PartRole.ASSEMBLY,"2M, 5 AUX, прежняя версия","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"810001301","EB+ Gen1",PartRole.ASSEMBLY,"2M, 5 AUX, прежняя версия","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"810006301","EB+ Gen1",PartRole.ASSEMBLY,"2M, 5 AUX, Stability","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"810009302","EB+ Gen1",PartRole.ASSEMBLY,"2M, 5 AUX, DCV","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"810009301","EB+ Gen1",PartRole.ASSEMBLY,"2M, 5 AUX, Stability/DCV","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"810016001","EB+ Gen1",PartRole.ASSEMBLY,"Master 1M","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"810010002","EB+ Gen1",PartRole.ASSEMBLY,"Master 2M","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"810010001","EB+ Gen1",PartRole.ASSEMBLY,"Master 2M, прежняя версия","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"810017001","EB+ Gen1",PartRole.ASSEMBLY,"Master 2M, DCV","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"812001101","EB+ Gen1",PartRole.ECU,"1 AUX","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"812001201","EB+ Gen1",PartRole.ECU,"3 AUX","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"812001301","EB+ Gen1",PartRole.ECU,"5 AUX","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"812001202","EB+ Gen1",PartRole.ECU,"2M, 3 AUX","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"812012001","EB+ Gen1",PartRole.ECU,"3 AUX Stability","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"812013001","EB+ Gen1",PartRole.ECU,"5 AUX Stability","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"812010001","EB+ Gen1",PartRole.ECU,"Master","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"810020001","EB+ Gen1",PartRole.KIT,"Master + Slave 2M","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"810014002","EB+ Gen1",PartRole.KIT,"Master + Slave 3M","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"810021001","EB+ Gen1",PartRole.KIT,"Master + Slave 3M, DCV","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"810011001","EB+ Gen1",PartRole.SLAVE,"Slave 1M","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"812011001","EB+ Gen1",PartRole.SLAVE,"Slave ECU","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"820023001","EB+ Gen2",PartRole.ASSEMBLY,"DCV Basic","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen2-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"820019001","EB+ Gen2",PartRole.ASSEMBLY,"DCV QRV","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen2-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"820011001","EB+ Gen2",PartRole.ASSEMBLY,"DCV Stability","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen2-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"820007001","EB+ Gen2",PartRole.ASSEMBLY,"DCV QRV Stability","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen2-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"820008001","EB+ Gen2",PartRole.ASSEMBLY,"2M DCV, Stability · вариант 001","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen2-series/820-008-001/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"820008101","EB+ Gen2",PartRole.ASSEMBLY,"2M DCV, Stability · вариант 101","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen2-series/820-008-001/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"820008111","EB+ Gen2",PartRole.ASSEMBLY,"2M DCV, Stability · вариант 111","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen2-series/820-008-001/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"820008121","EB+ Gen2",PartRole.ASSEMBLY,"2M DCV, Stability · вариант 121","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen2-series/820-008-001/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"820008131","EB+ Gen2",PartRole.ASSEMBLY,"2M DCV, Stability · вариант 131","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen2-series/820-008-001/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"820019101","EB+ Gen2",PartRole.ASSEMBLY,"DCV QRV · вариант 101","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen2-series/820-019-xxx/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"820019111","EB+ Gen2",PartRole.ASSEMBLY,"DCV QRV · вариант 111","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen2-series/820-019-xxx/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"820019121","EB+ Gen2",PartRole.ASSEMBLY,"DCV QRV · вариант 121","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen2-series/820-019-xxx/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"820011101","EB+ Gen2",PartRole.ASSEMBLY,"DCV Stability · вариант 101","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen2-series/820-011-xxx/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"820011111","EB+ Gen2",PartRole.ASSEMBLY,"DCV Stability · вариант 111","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen2-series/820-011-xxx/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"820011121","EB+ Gen2",PartRole.ASSEMBLY,"DCV Stability · вариант 121","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen2-series/820-011-xxx/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"820011131","EB+ Gen2",PartRole.ASSEMBLY,"DCV Stability · вариант 131","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen2-series/820-011-xxx/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"823008001","EB+ Gen3",PartRole.ASSEMBLY,"Standard · вариант 001","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen3/valves/eb-gen3-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"823008101","EB+ Gen3",PartRole.ASSEMBLY,"Standard · вариант 101","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen3/valves/eb-gen3-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"823008111","EB+ Gen3",PartRole.ASSEMBLY,"Standard · вариант 111","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen3/valves/eb-gen3-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"823008213","EB+ Gen3",PartRole.ASSEMBLY,"Standard · вариант 213","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen3/valves/eb-gen3-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"823008291","EB+ Gen3",PartRole.ASSEMBLY,"Standard · вариант 291","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen3/valves/eb-gen3-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"823034001","EB+ Gen3",PartRole.ASSEMBLY,"Premium · вариант 001","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen3/valves/eb-gen3-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"823034101","EB+ Gen3",PartRole.ASSEMBLY,"Premium · вариант 101","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen3/valves/eb-gen3-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"823034111","EB+ Gen3",PartRole.ASSEMBLY,"Premium · вариант 111","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen3/valves/eb-gen3-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"823034213","EB+ Gen3",PartRole.ASSEMBLY,"Premium · вариант 213","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen3/valves/eb-gen3-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"823034291","EB+ Gen3",PartRole.ASSEMBLY,"Premium · вариант 291","https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen3/valves/eb-gen3-series/",PartEvidence.OEM),
        row("Haldex",VehicleKind.TRAILER,"842001001","EB+ 4.0",PartRole.ASSEMBLY,"Система EB+ 4.0; комплектация по каталогу","https://www.haldex.com/en/eu/ebs-system/eb-system/842001001/",PartEvidence.OEM),
        row("WABCO / ZF",VehicleKind.TRAILER,"4801020620","TEBS E",PartRole.ASSEMBLY,"24 В","https://www.wabco-customercentre.com/catalog/en_US/4801020620",PartEvidence.OEM),
        row("WABCO / ZF",VehicleKind.TRAILER,"4801020320","TEBS E",PartRole.ASSEMBLY,"24 В","https://www.wabco-customercentre.com/catalog/en_US/4801020320",PartEvidence.OEM),
        row("WABCO / ZF",VehicleKind.TRAILER,"4801020660","TEBS E",PartRole.ASSEMBLY,"24 В","https://www.wabco-customercentre.com/catalog/en_US/4801020660",PartEvidence.OEM),
        row("WABCO / ZF",VehicleKind.TRAILER,"4801020840","TEBS E",PartRole.ASSEMBLY,"Мультивольтаж","https://www.wabco-customercentre.com/catalog/en_US/4801020840",PartEvidence.OEM),
        row("WABCO / ZF",VehicleKind.TRAILER,"4461080850","VCS II",PartRole.ECU,"4S/3M","https://www.wabco-customercentre.com/catalog/en/4461080850",PartEvidence.OEM),
        row("WABCO / ZF",VehicleKind.TRAILER,"4005000810","VCS II",PartRole.ASSEMBLY,"ABS прицепа, Premium (семейство по каталогу)","https://www.wabco-customercentre.com/catalog/en/4005000810",PartEvidence.OEM),
        row("WABCO / ZF",VehicleKind.TRAILER,"4801022010","iEBS",PartRole.ASSEMBLY,"24 В, 2S/2M","https://www.wabco-customercentre.com/catalog/en_GB/4801022010",PartEvidence.OEM),
        row("Bosch",VehicleKind.TRUCK,"0281020114","EDC7UC31",PartRole.ECU,"Контроллер двигателя; применение к конкретному грузовику не установлено","https://www.bosch-repair-service.com/en/engine-control-unit/bosch/edc7uc31-0281020114001/",PartEvidence.OEM),
        row("Bosch",VehicleKind.TRUCK,"0281020111","EDC7UC31",PartRole.ECU,"Контроллер двигателя; применение к конкретному грузовику не установлено","https://www.bosch-repair-service.com/en/engine-control-unit/bosch/edc7uc31-0281020111001/",PartEvidence.OEM),
        row("Bosch",VehicleKind.TRUCK,"0281020071","EDC7UC31",PartRole.ECU,"Контроллер двигателя; применение к конкретному грузовику не установлено","https://www.bosch-repair-service.com/en/engine-control-unit/bosch/edc7uc31-0281020071001/",PartEvidence.OEM),
        row("Bosch",VehicleKind.TRUCK,"0281020075","EDC7UC31",PartRole.ECU,"Контроллер двигателя; применение к конкретному грузовику не установлено","https://www.bosch-repair-service.com/en/engine-control-unit/bosch/edc7uc31-0281020075001/",PartEvidence.OEM),
        row("Bosch",VehicleKind.TRUCK,"0281020112","EDC7UC31",PartRole.ECU,"Контроллер двигателя; применение к конкретному грузовику не установлено","https://www.bosch-repair-service.com/en/engine-control-unit/bosch/edc7uc31-0281020112001/",PartEvidence.OEM),
        row("Bosch",VehicleKind.TRUCK,"0281020128","EDC7UC31",PartRole.ECU,"Контроллер двигателя; применение к конкретному грузовику не установлено","https://www.bosch-repair-service.com/en/engine-control-unit/bosch/edc7uc31-0281020128001/",PartEvidence.OEM),
        row("Bosch",VehicleKind.TRUCK,"0281020048","EDC7UC31",PartRole.ECU,"Контроллер двигателя; применение к конкретному грузовику не установлено","https://www.bosch-repair-service.com/en/engine-control-unit/bosch/edc7uc31-0281020048001/",PartEvidence.OEM),
        row("Bosch",VehicleKind.TRUCK,"0281020076","EDC7UC31",PartRole.ECU,"Контроллер двигателя; применение к конкретному грузовику не установлено","https://www.bosch-repair-service.com/en/engine-control-unit/bosch/edc7uc31-0281020076001/",PartEvidence.OEM),
        row("Bosch",VehicleKind.TRUCK,"0281020074","EDC7UC31",PartRole.ECU,"Контроллер двигателя; применение к конкретному грузовику не установлено","https://www.bosch-repair-service.com/en/engine-control-unit/bosch/edc7uc31-0281020074001/",PartEvidence.OEM),
        row("Bosch",VehicleKind.TRUCK,"0281020127","EDC7UC31",PartRole.ECU,"Контроллер двигателя; применение к конкретному грузовику не установлено","https://www.bosch-repair-service.com/en/engine-control-unit/bosch/edc7uc31-0281020127001/",PartEvidence.OEM),
        row("Bosch",VehicleKind.TRUCK,"0281020183","EDC7UC31",PartRole.ECU,"Контроллер двигателя; применение к конкретному грузовику не установлено","https://www.bosch-repair-service.com/en/engine-control-unit/bosch/edc7uc31-0281020183001/",PartEvidence.OEM),
        row("Bosch",VehicleKind.TRUCK,"0281020059","EDC7UC31",PartRole.ECU,"Контроллер двигателя; применение к конкретному грузовику не установлено","https://www.bosch-repair-service.com/en/engine-control-unit/bosch/edc7uc31-0281020059001/",PartEvidence.OEM),
        row("Knorr-Bremse",VehicleKind.TRAILER,"K019309B90","TEBS G2.0",PartRole.ASSEMBLY,"Сервисный артикул","https://www.scribd.com/document/365353267/European-Braking-Systems-Ltd-2015-Product-Catalogue-SECURED-VERSION",PartEvidence.SECONDARY),
        row("Knorr-Bremse",VehicleKind.TRAILER,"K019319B90","TEBS G2.1",PartRole.ASSEMBLY,"Premium","https://webshop.motoral.fi/tuote/162571/",PartEvidence.SECONDARY),
        row("Knorr-Bremse",VehicleKind.TRAILER,"K055369B90","TEBS G2.2",PartRole.ASSEMBLY,"Standard","https://www.drakefield.co.uk/product-category/abs-ebs/page/59/",PartEvidence.SECONDARY),
        row("Knorr-Bremse",VehicleKind.TRAILER,"K055369V04N50","TEBS G2.2",PartRole.ASSEMBLY,"Standard","https://www.krone-trailerparts.com/modulator-tebs-g22-standard-knorr",PartEvidence.SECONDARY),
        row("Knorr-Bremse",VehicleKind.TRAILER,"K055369V01N50","TEBS G2.2",PartRole.ASSEMBLY,"Standard","https://webshop.motoral.fi/tuote/121098/",PartEvidence.SECONDARY),
        row("Knorr-Bremse",VehicleKind.TRAILER,"K055372V06N49","TEBS G2.2",PartRole.ASSEMBLY,"Сервисный вариант","https://www.ttcukltd.com/product/K055372V06N49/",PartEvidence.SECONDARY),
        row("Knorr-Bremse",VehicleKind.TRAILER,"K110619V06N50","TEBS G2.2",PartRole.ASSEMBLY,"Premium","https://www.ak24.se/sv/marken/knorr-bremse/k/",PartEvidence.SECONDARY),
        row("Knorr-Bremse",VehicleKind.TRAILER,"II39782PG","TEBS4",PartRole.ASSEMBLY,"ES2053","https://www.trucksystems.de/KNORR-EBS-Anhaengermodul-II39782PG-ES2053",PartEvidence.SECONDARY),
        row("SORL",VehicleKind.TRAILER,"35503100090","TABS+RSS",PartRole.ASSEMBLY,"4S/2M; модулятор в сборе","https://sorl.ru/catalog/35503100090",PartEvidence.OEM),
        row("SORL",VehicleKind.TRAILER,"35682030050","TEBS",PartRole.ECU,"2S/2M, 4S/2M — описание поставщика","https://optipart.ru/product/sorl/35682030050/",PartEvidence.SECONDARY)
    ) + MiniBoschPartExtension.entries + MiniCommercialPartExtension.entries + MiniTransmissionPartExtension.entries + EkranPartReference.entries
    fun normalize(input:String):String? {
        if(input.length !in 1..96 || input.any { it.isISOControl() })return null
        // Printed spacing is ignored; leading zeros and all suffixes are retained.
        val key=input.trim().replace(" ","").uppercase(Locale.ROOT)
        // Only the documented Cyrillic manufacturer numbering scheme, no transliteration.
        if(key.matches(Regex("АДЮИ[.]453633[.][0-9]{3}(-[0-9]{2})?")))return key
        return key.takeIf { it.matches(Regex("[A-Z0-9]{5,32}|[A-Z0-9]{2,16}-[A-Z0-9]{2,15}")) }
    }
    fun lookup(kind:VehicleKind,input:String):List<EcuPartReference> {
        val key=normalize(input)?:return emptyList()
        return entries.filter { it.vehicle==kind && it.part==key }
    }
    // Only printable ASCII, and no removal of zero bytes or inferred string boundaries.
    // Called only for a documented single part-number field, not arbitrary hex or VIN.
    fun asciiPartCandidate(kind:VehicleKind,hex:String):List<EcuPartReference> {
        if(hex.length !in 10..192 || hex.length%2!=0 || !hex.matches(Regex("[0-9A-Fa-f]+")))return emptyList()
        val bytes=hex.chunked(2).map{it.toInt(16)}
        if(bytes.any{it !in 32..126})return emptyList()
        return lookup(kind,bytes.map{it.toChar()}.joinToString(""))
    }
}
