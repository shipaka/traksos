package ru.traksos.minidiagnostic

import java.time.LocalDate

// WIS component descriptions and diagram index. No inferred electrical pin assignments.
internal object MercedesEbsComponentReference {
    private const val BASE="https://emdi.app/en/documents/"
    private const val INDEX="https://emdi.app/en/series/963/einpas/21/15/1"
    enum class Supplier { WABCO, KNORR }
    data class Circuit(val supplier:Supplier,val edition:String,val document:String,val scope:String){
        val material get()=MiniRepairMaterial("EBS "+supplier.name+" · "+scope,BASE+document)
    }
    val circuits=listOf(
        Circuit(Supplier.KNORR,"EARLY","pe4225w2003sfa","BM963 до 31.05.2013 / BM964 до 31.03.2013"),
        Circuit(Supplier.WABCO,"EARLY","pe4225w2003sfb","BM963 до 31.05.2013 / BM964 до 31.03.2013"),
        Circuit(Supplier.KNORR,"GEN1","pe4225w2003sta","BM963 V2A/V2E с 01.06.2013 / BM964 V2I/V3K с 01.04.2013"),
        Circuit(Supplier.WABCO,"GEN1","pe4225w2003stb","BM963 V2A/V2E с 01.06.2013 / BM964 V2I/V3K с 01.04.2013"),
        Circuit(Supplier.WABCO,"GEN5","pe4225w2003f","BM963 V2B/V2F / BM964 V2J/V3L с 01.06.2019")
    )
    fun circuit(series:Int,option:String,built:LocalDate?,supplier:Supplier?):Circuit? {
        if(built==null||supplier==null)return null
        val first=when(series){963->setOf("V2A","V2E");964->setOf("V2I","V3K");else->return null}
        val fifth=if(series==963)setOf("V2B","V2F")else setOf("V2J","V3L")
        val cutoff=if(series==963)LocalDate.of(2013,6,1)else LocalDate.of(2013,4,1)
        val edition=when{
            option in fifth&& !built.isBefore(LocalDate.of(2019,6,1))->"GEN5"
            option in first->if(built.isBefore(cutoff))"EARLY" else "GEN1"
            else->return null
        }
        return circuits.singleOrNull{it.edition==edition&&it.supplier==supplier}
    }
    fun supplement(row:TruckBulletinCode,card:MiniRepairReference):MiniRepairReference {
        val w=row.family==BulletinFamily.MB_WIS_EBS_WABCO_BM963_964
        if(!w&&row.family!=BulletinFamily.MB_WIS_EBS_KNORR_BM963_964)return card
        val d=row.description
        fun has(vararg words:String)=words.any{d.contains(it,true)}
        fun token(id:String)=Regex("(?<![A-Z0-9])"+Regex.escape(id)+"(?![A-Z0-9])").containsMatchIn(d)
        val checks=mutableListOf("WIS GF42.25-W-3135H: ЭБУ EBS "+(if(w)"A10b WABCO" else "A10c Knorr")+" в электронном отсеке со стороны пассажира. В исходных DTC встречается обозначение A10; сверить фактическую маркировку. Не переносить DTC автоматически на поколение 5.")
        val values=mutableListOf<String>()
        val links=mutableListOf(MiniRepairMaterial("WIS · индекс схем EBS",INDEX),MiniRepairMaterial("WIS · EBS A10b/A10c, W42.25-1350-81",BASE+"gf4225w3135h"),MiniRepairMaterial("WIS · компоненты поколения 1",BASE+"gf4225w9998h"))
        links+=circuits.filter{it.supplier==(if(w)Supplier.WABCO else Supplier.KNORR)&&it.edition!="GEN5"}.map{it.material}
        if(listOf("B13","B14","B15","B16").any{token(it)}){
            checks+="В описании GF42.30-W-4552H датчики B13/B14 установлены на поворотных кулаках, B15/B16 — на картере задней оси. Это бесконтактные индуктивные датчики с магнитом и катушкой. Для заменённого датчика проверить артикул и электрический тип."
            values+="Переменный сигнал, частота пропорциональна скорости колеса. Амплитуда зависит от скорости, зазора и установленной детали. WIS не задаёт универсальное сопротивление или зазор."
            links+=MiniRepairMaterial("WIS · датчики скорости, W42.25-1273/1274/1275-81",BASE+"gf4230w4552h")
        }
        if(has("износ")||listOf("B1","B2","B7","B8").any{token(it)}){
            checks+="По GF42.25-W-3137H B1/B2 установлены в суппортах; поворотный потенциометр связан с автоматическим механизмом регулировки и отражает совокупный износ диска и накладок. Не считать показание только толщиной накладки."
            values+="Сигнал потенциометра и независимая оценка диска/накладок. B1/B2 — первая передняя ось, B7/B8 — первая задняя ось в соответствующей схеме. Физические оси многoосного автомобиля сверить по комплектации."
            links+=MiniRepairMaterial("WIS · B1/B2, W42.25-1294-01",BASE+"gf4225w3137h")
            links+=MiniRepairMaterial("WIS · соответствие осей и датчиков",BASE+"ah4210n100701a")
        }
        if(token("B17")||token("B17a")||has("тормозной запрос","стоп-сигнала","педали")){
            checks+="B17 WABCO и B17a Knorr находятся со стороны водителя под сервисной крышкой кабины. В узле есть электрическая и пневматическая части; не заменять его простой педальной кнопкой."
            values+="GF42.25-W-3134H: ход педали передаётся PWM или цифровым сигналом. Пневматические обозначения на схеме: 11/12 питание заднего/переднего контуров, 21/22 выход резервного давления, 3 выпуск. Это не электрические контакты и не инструкция по переподключению."
            links+=MiniRepairMaterial("WIS · B17/B17a, W42.25-1268/1269-81 и W42.25-1281-11",BASE+"gf4225w3134h")
        }
        if(token("A20")||token("A20a")||has("передний модулятор","торможения передней оси","резервирование тормозов передней")){
            checks+="A20/A20a в показанных исполнениях закреплён на поперечине рамы возле топливного бака. Сравнить команду, фактическое давление и сигналы колёс в штатной диагностике. Не активировать клапаны подачей питания."
            values+="GF42.25-W-3132H: пневматические обозначения 4 — резервное управление, 11 — питание, 21/22 — выходы, 31 — выпуск. Назначение конкретной магистрали подтвердить по VIN; это не номера электрических пинов."
            links+=MiniRepairMaterial("WIS · передний модулятор, W42.25-1264/1265-81 и W42.25-1279-11",BASE+"gf4225w3132h")
        }
        if(token("A21")||token("A21a")||has("задний модулятор","торможения задней оси","резервирование тормозов задней")){
            checks+="В примерах WIS A21a Knorr размещён на поперечине под седлом (963.4), A21 WABCO — над ведущей осью (963.0). У заднего модулятора раздельное регулирование сторон; расположение не универсально."
            values+="GF42.25-W-3133H: пневматические обозначения 4 — резервное управление, 11/12 — питание, 21/22 — выходы, 31/32 — выпуск. Подтвердить схему и не менять соединения по одному коду."
            links+=MiniRepairMaterial("WIS · задний модулятор, W42.25-1266/1267-81 и W42.25-1280-06",BASE+"gf4225w3133h")
        }
        if(token("Y1")||token("Y2")){
            checks+="Y1/Y2 расположены снаружи лонжерона над соответствующей стороной передней оси; регулируют давление передних тормозных камер. Различать входной и выпускной клапаны. Штатный тест только на оборудованном посту."
            values+="GF42.25-W-3138H: пневматические обозначения 1 — подача от модулятора, 2 — выход к камере, 3 — выпуск. Электрическое сопротивление и назначение пинов по артикулу."
            links+=MiniRepairMaterial("WIS · Y1/Y2, W42.25-1272-81 и W42.25-1283-11",BASE+"gf4225w3138h")
        }
        if(token("Y6")||token("Y6a")||has("прицепа","прицепом")){
            checks+="Различать клапан управления прицепом на тягаче ("+(if(w)"Y6 WABCO"else "Y6a Knorr")+") и ЭБУ прицепа. Интерфейс электронного управления прицепом ISO 11992 через X103.7; это не CAN 3 рамы и не CAN 6 модуляторов."
            links+=MiniRepairMaterial("WIS · клапан управления прицепом",BASE+"gf4225w3124h")
        }
        if(has("CAN")){
            checks+="Сверить точное обозначение шины по схеме: CAN 3 рама, CAN 6 тормоза, CAN 6c резервирование, CAN 11 прицеп. Для передней/задней оси в источниках встречается противоречие CAN 6a/6b; не выводить распиновку по названию шины."
        }
        if(!w&&row.code=="79F1E6")checks+="Исходная таблица EBS содержит здесь описание TCM со SPN/FMI. Не переносить код в TCM и не считать его подтверждённым отказом клапана EBS; нужна проверка редакции."
        if(!w&&row.code=="76F0FF")checks+="Зафиксировать диагностический режим резервирования и обратиться к штатной процедуре проверки; не включать или отключать резервирование для обхода защиты."
        return card.copy(checks=(card.checks+checks).distinct(),measurements=(card.measurements+values).distinct(),materials=(card.materials+links).distinctBy{it.url})
    }
}
