package ru.traksos.minidiagnostic

import org.junit.Test

class MiniWorkshopIndexTest {
    private val picks=MiniTruckPick.all.mapIndexed { i,p -> MiniSelectionEntry(i,p,p.title) }

    @Test fun allTruckKeysSurviveAndNoCompatibilityIsInferred(){
        check(picks.map{it.item.make to it.item.model}==
            TruckCatalog.candidates.flatMap { truck -> truck.families.map { truck.maker to it } })
        check(miniSelectionResults(picks,"",null)==picks)
        check(miniSelectionResults(picks,"несуществующий грузовик",null).isEmpty())
    }

    @Test fun mixedAliasesAndModelPunctuation(){
        fun results(q:String)=miniSelectionResults(picks,q,null).map{it.title}
        check("Hyundai · HD78" in results("HD-78 хёндай"))
        check("Mercedes-Benz · Actros MP3" in results("Мерседес Актрос MP3"))
        check("IVECO · Daily" in results("ивеко дейли"))
        check("SITRAK · C7H" in results("ситрак C7H"))
        check("Scania · NTG" in results("скания ntg"))
        check(results("HD78").first()=="Hyundai · HD78")
        check("Hyundai · HD78" !in results("скания HD78"))
    }

    @Test fun groupLookupKeepsWireProfile(){
        val rows=ExtraSnapshot.entries.mapIndexed { i,p -> MiniSelectionEntry(i,p,p.title) }
        val found=miniSelectionResults(rows,"Тормоза 65198",null)
        check(found.any{it.item==ExtraSnapshot.BRAKE})
        check(found.none{it.item==ExtraSnapshot.SCANIA})
    }

    @Test fun longReportFilterKeepsDuplicatesPositionsAndOrder(){
        val raw=(1..3000).joinToString("\n"){ if(it%100==0)"SA 0B · SPN 190 · 800" else "PGN 65271 · SA 00 · $it" }
        val rows=workshopLines(raw)
        check(workshopFilter(rows," ").joinToString("\n"){it.text}==raw)
        check(workshopFilter(rows,"190  sa  0b").map{it.number}==(100..3000 step 100).toList())
        check(workshopFilter(rows,"PGN 0B").isEmpty())
        check(workshopLines("A\n\nB\n").size==4)
    }
}
