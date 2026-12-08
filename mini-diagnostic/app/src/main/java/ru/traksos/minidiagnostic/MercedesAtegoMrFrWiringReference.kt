package ru.traksos.minidiagnostic

import java.time.LocalDate

// WIS legend coordinates, not electrical contacts. Exact vehicle and diagram edition required.
internal object MercedesAtegoMrFrWiringReference {
    enum class System { MR, FR }
    data class Edition(val system:System,val sheet:Int,val from:LocalDate?,val until:LocalDate?,val id:String,val coordinates:Map<String,String>) {
        val material get()=MiniRepairMaterial("WIS "+id+" · координаты схемы, не распиновка","https://emdi.app/en/documents/"+id)
    }
    private fun date(value:String)=LocalDate.parse(value)
    private fun points(raw:String)=raw.split(";").associate { it.substringBefore("=") to it.substringAfter("=") }
    val editions=listOf(
        Edition(System.MR,1,null,date("1999-02-28"),"pe0715w200260a",points("A3=8M;A6=2A 16A 27A 39A 51A 62A;A7=12M;B10=44M;B12=35M;B14=23M;B15=46M;B16=47M;B65=39M;B110=26M;B111=33M;W3=1M 2M;X2.1=5G 10G 11G;X6.1=11I;X13=10M;Y6=50H 50L;Y7=52L 53H;Y8=52H 57L;Y9=58L 60H;Y10=57H;Y11=58H")),
        Edition(System.MR,1,date("1999-03-01"),date("2001-04-30"),"pe0715w200260aa",points("A3=8M;A6=2A 16A 28A 39A 51A 62A;A7=12M;B10=45M;B12=37M;B14=25M;B15=47M;B16=49M;B65=40M;B110=27M;B111=35M;J52=5I;K24=5M;W3=1M 2M;X2.1=5F 11G 12G;X6.1=12I;X13=11M")),
        Edition(System.MR,1,date("2001-05-01"),date("2003-02-28"),"pe0715w200260ab",points("A3=8M;A6=2A 17A 30A 41A 51A 62A;A7=12M;B10=45M;B14=28M;B15=47M;B16=49M;B65=42M;B110=30M;B111=38M;J52=5I;K24=5M;W3=1M 2M;X2.1=5F 11G 12G;X6.1=12I;X13=11M")),
        Edition(System.MR,1,date("2003-03-01"),null,"pe0715w200260ac",points("A3=13L;A4=10K;A6=7A 20A 33A 45A 58A;A7=18L;B10=48L;B14=32L;B15=50L;B16=51L;B65=45L;B110=34L;B111=41L;K24=6K;W3=2L;X2.1=7F 16F;X2.2=9H;X6.1=17H;X13=16K;Y70=27L;Y71=28L;CAN4=10F 13E")),
        Edition(System.FR,1,date("2000-05-01"),date("2003-02-28"),"pe3035w200160ab",points("A3=8A 21A 34A 46A 59A 72A;A6=61M;A7=17M 35M;A47=50M;A49=74M;B1=12M;B3=63M;B4=65M;B5=52H;B6=45M;B7=43M;K5=39M;K24=37M;K28=52M;K32=77M;K37=71M;K46=53M;K56=4G;K57=66M;S4=3F;S85=4F;S89=2F;W2=18M;W2.1=33M;W3=55M")),
        Edition(System.FR,2,date("2000-05-01"),date("2003-02-28"),"pe3035w200160bb",points("A3=3M 18M 26M;A6=2A 15A;A7=11M 21M;A49=27M;B84=23L;F47=28L;K24=16M;K37=23D;K55=30M;W2=20M;W3=8M 9M 23M 24M;X13=9M;X62=27H;X63=31M")),
        Edition(System.FR,1,date("2003-03-01"),date("2003-08-31"),"pe3035w200160ac",points("A3=8A 21A 34A 47A 59A 72A;A6=68L;A7=18L 36L;A47=48L;A49=65L;A92=55L;A93=7L 74L;B1=2L;B3=77L;B4=79L;B5=52K;B6=46L;B7=45L;K5=39L;K24=38L;K28=50K;K32=63L;K55=40K;K56=11L;S4=9G;S85=9G;S89=8G;W2=20L;W2.1=35L")),
        Edition(System.FR,1,date("2003-09-01"),null,"pe3035w200160ad",points("A3=8A 21A 34A 47A 59A 72A;A6=68L;A7=18L 36L;A49=65L;A92=55L;A93=7L 74L;B1=2L;B3=77L;B4=79L;B5=52K;B6=46L;B7=45L;K5=39L;K24=38L;K32=63L;K55=40K;K56=11L;S4=9G;S85=9G;S89=8G;W2=20L;W2.1=35L"))
    )
    fun candidates(series:Int?,engine:Int?,built:LocalDate?,system:System):List<Edition>{
        if(series !in setOf(970,972,974,975,976)||engine !in setOf(904,906)||built==null||series==974&&engine!=906)return emptyList()
        return editions.filter { it.system==system && (it.from==null||!built.isBefore(it.from)) && (it.until==null||!built.isAfter(it.until)) }
    }
    fun supplement(row:TruckBulletinCode,card:MiniRepairReference):MiniRepairReference {
        val system=when(row.family){BulletinFamily.MB_LEGACY_MR->System.MR;BulletinFamily.MB_LEGACY_FR->System.FR;else->return card}
        val checks=mutableListOf("Условно для Atego BM970/972/974/975/976 с OM904/906: выбрать редакцию MR/FR по VIN, дате выпуска и двигателю (BM974 — OM906 в указанных легендах). Не переносить на Axor BM950–954 или Actros OM501/502. Приведены только координаты элементов на листе WIS, не номера контактов.")
        if(system==System.MR){
            checks+="В указанных схемах A6 — MR/PLD, A3 — FR/FMR, B15 — датчик коленвала, B16 — датчик ВМТ; B65 — температура ОЖ, B10 — температура топлива, B110/B111 — комбинированные датчики масла/наддува. W3 — масса двигателя на раме позади правого переднего клапана ABS. Проверить фактическую комплектацию."
            checks+="Например, B65 расположен на листе 39M до 28.02.1999, 40M с 01.03.1999, 42M с 01.05.2001, 45L в редакции с 01.03.2003. Это координаты схемы, не распиновка. K24 — реле клеммы 15 в редакциях с 01.03.1999; X13 — диагностическая розетка."
        }else{
            checks+="В указанных схемах B1 — педаль газа, B3 — обороты промежуточного вала, B5 — стояночный тормоз, B6 — уровень ОЖ, B7 — контроль воздушного фильтра; W2/W2.1 — массы кабины у ног пассажира. Сравнить схему I и II при наличии обоих листов. Проверить наличие Allison или AGS до выбора цепи."
        }
        return card.copy(checks=card.checks+checks,materials=(card.materials+editions.filter{it.system==system}.map{it.material}).distinctBy{it.url})
    }
}
