package ru.traksos.minidiagnostic

// Exact engine and serial-number conditions from WIS, not universal PLD specifications.
internal object MercedesPldFuelReference {
    private const val WIS="https://emdi.app/en/documents/"
    private val early904=setOf("904.904","904.905","904.906","904.907","904.908","904.921")
    private val later=setOf("904.909","904.910","904.911","904.914","904.915","904.916","904.917","904.922","904.923","904.936","904.941","906.910","906.911","906.915","906.916","906.919","906.920","906.921","906.922","906.923","906.925","906.926","906.927","906.928","906.939","906.940","906.941","906.942","906.943","906.951","906.952")
    data class Pressure(val idleBar:Double,val governedMin:Double,val governedMax:Double,val source:String)
    data class Return(val idleMin:Double,val idleMax:Double,val governedMin:Double,val governedMax:Double,val source:String)
    fun pressure(engine:String,endNumber:Int?):Pressure? {
        if(engine in early904){
            if(endNumber==null||endNumber<=0)return null
            return if(endNumber<=2604)Pressure(6.0,6.2,7.5,WIS+"ad0715w700101d") else Pressure(4.3,4.0,6.5,WIS+"ad0715w700101f")
        }
        return if(engine in later)Pressure(4.3,4.0,6.5,WIS+"ad0715w700101f")else null
    }
    fun returnFlow(engine:String,endNumber:Int?):Return? {
        if(engine in early904){
            if(endNumber==null||endNumber<=0)return null
            val limit=if(engine in setOf("904.904","904.908"))27210 else 27673
            return if(endNumber<=limit)Return(0.9,1.4,2.0,4.0,WIS+"ad0715w700106d") else Return(0.9,1.7,2.7,7.5,WIS+"ad0715w700106f")
        }
        return if(engine in later)Return(0.9,1.7,2.7,7.5,WIS+"ad0715w700106f")else null
    }
    val measurements=listOf(
        "WIS AD07.15-W-7001-01D: только 904.904–908 и 904.921 до №002604 включительно — давление за фильтром 6,0 бар при 600–650 об/мин, 6,2–7,5 бар при 2500 об/мин.",
        "WIS AD07.15-W-7001-01F: те же исполнения от №002605 и только перечисленные в документе 904/906 — 4,3 бар на холостом ходу 600–650 об/мин, 4,0–6,5 бар при 2500 об/мин.",
        "WIS AD07.15-W-7001-06D: 904.904/908 до №027210, 904.905/906/907/921 до №027673 — обратный поток через перепускной клапан 0,9–1,4 л/мин при 600–650 об/мин, 2,0–4,0 л/мин при 2500 об/мин.",
        "WIS AD07.15-W-7001-06F: указанные 904 после этих серийных границ и перечисленные 904/906 — обратный поток через перепускной клапан 0,9–1,7 л/мин на холостом ходу, 2,7–7,5 л/мин при 2500 об/мин. Условия и точка измерения по WIS.",
        "Это низконапорные измерения конкретного исполнения PLD, не давление впрыска; применять только специалистом с подходящими приборами и после проверки точного номера двигателя. Не применять к OM457/501/502, Common Rail или неизвестной версии."
    )
    val materials=listOf(
        MiniRepairMaterial("WIS · ранний OM904, давление",WIS+"ad0715w700101d"),
        MiniRepairMaterial("WIS · OM904/906, давление",WIS+"ad0715w700101f"),
        MiniRepairMaterial("WIS · ранний OM904, обратный поток",WIS+"ad0715w700106d"),
        MiniRepairMaterial("WIS · OM904/906, обратный поток",WIS+"ad0715w700106f"),
        MiniRepairMaterial("WIS · проверка утечки у форсунок",WIS+"ad0715w700107f"))
}
