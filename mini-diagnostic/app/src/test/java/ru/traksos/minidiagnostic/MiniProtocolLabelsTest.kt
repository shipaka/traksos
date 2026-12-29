package ru.traksos.minidiagnostic

import org.junit.Test

class MiniProtocolLabelsTest {
    private fun frame(mid:Int,id:Int,flags:Int):String{
        val b=listOf(mid,194,2,id,flags)
        return (b+((-b.sum()) and 255)).joinToString(""){it.toString(16).padStart(2,'0')}
    }
    @Test fun partialMode(){
        val partial=MiniProtocolLabels.card("MID 144 SID 1 FMI 5")!!
        check("узел не определён" in partial && "FMI 5" in partial && "Форсунка" !in partial)
        check(MiniProtocolLabels.card("MID 128 SID 1 FMI 5")==MiniProtocolLabels.manual("MID 128 SID 1 FMI 5"))
        for(key in listOf("SID 1 FMI 16","MID 127 SID 1 FMI 5","SID 256 FMI 5","SID 1 FMI 10","SPN 1 / FMI 5")){
            check(MiniProtocolLabels.card(key)==null)
        }
    }
    @Test fun namespaces(){
        val sid=LegacyIdKind.SID
        val pid=LegacyIdKind.PID
        fun count(mid:Int,k:LegacyIdKind)=(0..255).count{MiniProtocolLabels.label(mid,k,it)!=null}
        check(count(128,pid)==157 && count(128,sid)==88 && count(130,sid)==64 && count(136,sid)==70)
        check(MiniProtocolLabels.label(null,sid,1)==null)
        check(MiniProtocolLabels.label(144,sid,1)==null)
        check(MiniProtocolLabels.manual("MID 136 SID 1 FMI 16")==null)
        check(MiniProtocolLabels.manual("MID 136 SID 1 FMI 5 extra")==null)
        check(MiniProtocolLabels.manual("SID 1 FMI 5")==null)
        check(MiniProtocolLabels.manual("100")==null)
        for((mid,word) in mapOf(128 to "Форсунка",130 to "Электроклапан",136 to "ABS")){
            val key="MID $mid SID 1 FMI 5"
            check(word in requireNotNull(MiniLocalCodes.lookup(MiniDtcQuery(false,key))))
            val card=MiniFaultPresentation.direct(TruckOfflineProtocol.J1587,frame(mid,1,0x35),null).single()
            check(word in card.title && card.legacyMid==mid && "обрыв" in card.meaning)
            check(TruckOfflineReview.decode(TruckOfflineProtocol.J1587,frame(mid,1,0x35)).details.any{word in it})
        }
        check(MiniFaultPresentation.direct(TruckOfflineProtocol.J1587,frame(128,1,0x15),null).single().source==null)
    }
    @Test fun everyMake(){
        for(make in TruckCatalog.candidates.map{it.maker}.distinct()){
            val vehicle=make+" · test"
            check(MiniCardLookup.find(MiniFleetIndex.bundled,"U0121",vehicle).isNotEmpty())
            check(MiniCardLookup.find(MiniFleetIndex.bundled,"SPN 100 / FMI 3",vehicle).isNotEmpty())
        }
        val oil=MiniFaultPresentation.direct(TruckOfflineProtocol.J1587,frame(128,100,0x21),null).single()
        check("масла" in oil.title)
        for((p,name) in listOf(TruckOfflineProtocol.DM1 to "Активная",TruckOfflineProtocol.DM2 to "Сохранённая")){
            val r=MiniFaultPresentation.direct(p,"00FFEB0A0301","SA 0").single()
            check("турбины" in r.title && name in r.status)
        }
    }
    @Test fun udsMask(){
        fun decode(hex:String)=MiniFaultPresentation.direct(TruckOfflineProtocol.UDS,hex,null).single()
        val a=decode("5902FF1234568C")
        check(a.code=="123456" && "Запрос индикатора" in a.plain && "Ожидающий" in a.plain)
        check("Запрос индикатора" !in decode("59020F1234568C").plain)
        check("Подтверждённый" in decode("594201FF00021212345608").plain)
    }
}
