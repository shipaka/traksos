package ru.traksos.minidiagnostic

import org.junit.Test

class MiniObdExpansionTest {
    @Test fun exactRows(){
        val rows=MiniCommonObd.rows
        val index=rows.associateBy{it.code}
        check(rows.size==index.size)
        val newCodes=mutableSetOf<String>()
        MiniObdExpansion.append{code,label->
            check(newCodes.add(code))
            check(code.matches(Regex("[PU][0-3][0-9A-F]{3}")))
            check(index[code]?.description==label)
            check(MiniCardLookup.obdSummary(code)==label)
            check(label.isNotBlank() && "undefined" !in label)
            if(code.startsWith("U")) check(index.getValue(code).source.contains("u-network"))
        }
        check(newCodes.size==974)
        check("U0075" !in newCodes && "U1140" !in newCodes && "P1950" !in newCodes)
        check(MiniCardLookup.obdSummary("P071500")==null)
    }

    @Test fun allLiveProfiles(){
        val sample=listOf("P0087","P0148","P0217","P0470","P2073","P2201","P2269","P2563","P2600","P0299","P0562","P0676","P0715","P0868","P2048","P2463","U0073","U0121")
        for(profile in MiniObdVehicle.entries){
            val labels=MiniObdCan.descriptions(profile,sample)
            check(labels.keys==sample.toSet()){profile.name}
            val row=MiniScanBlock("OBD_ENGINE","OBD",sample.map{it+"\nСохранённая"},true,obdDescriptions=labels)
            for(i in sample.indices){
                val card=requireNotNull(miniDriverFault(row,i))
                check(card.description==labels[sample[i]] && card.status=="Сохранённая")
            }
        }
        check("рампе" in requireNotNull(MiniCardLookup.obdSummary("P0087")))
        check("Flash 225" in requireNotNull(MiniCardLookup.obdSummary("P0087","Isuzu","6HK1")))
        check("LF4" in requireNotNull(MiniCardLookup.obdSummary("P2201","Mercedes-Benz")))
        check("LF4" !in requireNotNull(MiniCardLookup.obdSummary("P2201")))
        val replay=MiniIdentityPanelData.parse(0,"","","*01 43 03 07 15 C1 21 24 63\n*01 47 01 07 15")
        check("Разных кодов · 3" in replay && "ABS" in replay && "сажи" in replay && "входного вала" in replay)
    }
}
