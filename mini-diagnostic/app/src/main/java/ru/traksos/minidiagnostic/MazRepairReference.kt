package ru.traksos.minidiagnostic

// Source-scoped preliminary guidance; no verified pinouts or automatic fitment.
internal data class MazRepairReference(
    private val repair: Map<Pair<MazCandidateTable, String>, List<String>>,
    private val wiring: Map<String, List<String>>
) {
    fun forFault(hit: MazCandidateRow): List<String> =
        if (hit.isFault) repair[hit.table to hit.code].orEmpty() else emptyList()

    fun wiringForExactModel(maker: String, model: String): List<String> =
        if (maker == "МАЗ") wiring[model].orEmpty() else emptyList()

    companion object {
        fun parse(text: String): MazRepairReference {
            val repair = mutableMapOf<Pair<MazCandidateTable, String>, MutableList<String>>()
            val wiring = mutableMapOf<String, MutableList<String>>()
            text.lineSequence().filter { it.isNotBlank() }.forEach { line ->
                val cells = line.split('\t', limit = 4)
                require(cells.size == 4 && cells.all { it.isNotBlank() })
                when (cells[0]) {
                    "REPAIR" -> repair.getOrPut(MazCandidateTable.valueOf(cells[1]) to cells[2]) { mutableListOf() }.add(cells[3])
                    "WIRING" -> {
                        require(cells[2] == "INDEX")
                        wiring.getOrPut(cells[1]) { mutableListOf() }.add(cells[3])
                    }
                    else -> error("Unknown MAZ reference record")
                }
            }
            return MazRepairReference(repair.mapValues { it.value.distinct() }, wiring.mapValues { it.value.distinct() })
        }
    }
}
