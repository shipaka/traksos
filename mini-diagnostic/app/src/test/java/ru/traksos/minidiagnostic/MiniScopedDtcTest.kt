package ru.traksos.minidiagnostic

import org.junit.Test

class MiniScopedDtcTest {
    @Test fun engineVariants(){
        val rows=MiniScopedDtc.search("ЯМЗ EDC7 190/12")
        check(rows.size==2)
        for(alias in listOf("1-1-2","KTS 103","АСКАН 52")){
            check(rows.first() in MiniScopedDtc.search("ЯМЗ EDC7 "+alias))
        }
        check(MiniScopedDtc.search("SPN 190 / FMI 12","МАЗ · 5440")==rows)
        check(MiniScopedDtc.search("SPN 190 / FMI 12","МАЗ · EDC17").isEmpty())
    }

    @Test fun distinctNamespaces(){
        val index=MiniFleetIndex.bundled
        fun guides(key:String,vehicle:String)=MiniCardLookup.find(index,key,vehicle).filter{it.family.startsWith("guide:")}
        check(guides("SPN 520216 / FMI 31","Freightliner · New Cascadia").size==1)
        check(guides("SPN 520216 / FMI 3","Freightliner · New Cascadia").isEmpty())
        check(guides("SPN 520216 / FMI 31","Урал").isEmpty())
        check(guides("P203B31","Mercedes-Benz · Actros").isEmpty())
        check(guides("P203B31","Mercedes-Benz · Sprinter 907").size==1)
        check(guides("P203B","Mercedes-Benz · Sprinter 907").isEmpty())
        check(guides("P207F00","Volvo").single().code=="P207F-00")
        check(guides("207F00","Volvo").isEmpty())
        check(guides("791","Freightliner · New Cascadia").isEmpty())
        check(guides("SPN 791 / FMI 32","Freightliner · New Cascadia").isEmpty())
    }
}
