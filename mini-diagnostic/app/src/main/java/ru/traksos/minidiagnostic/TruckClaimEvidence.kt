package ru.traksos.minidiagnostic

// One finite capture. NAME is an observed address claim, not authenticated identity.
// Keep raw NAME only inside this transient tracker; summaries expose no unique number.
internal class TruckClaimEvidence {
    private val claims = mutableMapOf<Int, MutableMap<List<Byte>, TruckJ1939Name>>()
    private val invalid = mutableSetOf<Int>()
    private val cannotClaimNames = mutableSetOf<List<Byte>>()
    private var invalidCannotClaim = false

    fun accept(id: Int, payload: ByteArray) {
        if (id and 0x03FFFF00 != 0x00EEFF00) return
        val sa = id and 255
        if (sa == 255) return
        val name = TruckJ1939Inventory.decodeName(payload)
        if (sa == 254) {
            if (name == null) invalidCannotClaim = true
            else cannotClaimNames.add(payload.toList())
            return
        }
        if (name == null) invalid.add(sa)
        else claims.getOrPut(sa) { linkedMapOf() }[payload.toList()] = name
    }

    private fun ambiguous(sa:Int):Boolean {
        val own=claims[sa].orEmpty()
        return sa in invalid || own.size>1 || own.keys.any { key ->
            key in cannotClaimNames || claims.any { (other,names)->other!=sa && key in names }
        }
    }
    fun hasAmbiguity():Boolean = invalidCannotClaim || cannotClaimNames.isNotEmpty() ||
        invalid.isNotEmpty() || claims.keys.any(::ambiguous)
    fun lines(sa: Int): List<String> {
        val own = claims[sa].orEmpty()
        if (ambiguous(sa)) return listOf("NAME: конфликт, смена адреса или некорректная заявка; принадлежность кодов конкретному ЭБУ не установлена.")
        val name = own.values.singleOrNull()
            ?: return listOf("NAME: заявка адреса не наблюдалась; назначение блока неизвестно.")
        val hint=if(invalidCannotClaim) "" else MiniJ1939NameIndex.summary(name)
        return listOf(
            "NAME: одна наблюдаемая заявка; модель ЭБУ не подтверждена, принадлежность ошибок не установлена.",
            "NAME: код производителя ${name.manufacturerCode}; функция ${name.function}; экземпляр функции ${name.functionInstance}; ECU instance ${name.ecuInstance}; система ${name.vehicleSystem}; группа ${name.industryGroup}." +
                if(hint.isEmpty()) "" else " По NAME · $hint"
        )
    }

    fun globalLines(): List<String> =
        if (cannotClaimNames.isNotEmpty() || invalidCannotClaim)
            listOf("Наблюдались Cannot Claim (SA 254): адреса могут быть неполными или неоднозначными.")
        else emptyList()
}
