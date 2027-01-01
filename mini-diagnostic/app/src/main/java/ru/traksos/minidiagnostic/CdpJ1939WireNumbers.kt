package ru.traksos.minidiagnostic

/** Only for logical data replies on the existing 65B session.
 * The journal captures original RX before conversion. Never guess a radix
 * per token or accept an ambiguous all-two-digit decimal/hex observation.
 */
internal object CdpJ1939WireNumbers {
    private val spaces = Regex(" +")
    private val hex = Regex("[0-9A-Fa-f]{2}")
    private val decimal = Regex("0|[1-9][0-9]{0,2}")
    private val bytes = List(256) { it.toString(16).uppercase().padStart(2,'0') }

    // Use this same boundary for recorded replay and the live driver.
    // Handshakes are exact text; ambiguous data is a framed, invalid reply,
    // not a transport timeout. Never normalize the journal's original bytes.
    fun forCommand(command:String,logical:String):String {
        if(!command.startsWith("*608V"))return logical
        // Keep the exact negative/no-data marker. Trimming a padded response
        // here could spuriously permit a second attempt on the same pair.
        if(logical.length in 1..16384 && logical.all{it.code in 32..126}) {
            val text=logical.trim()
            if(text.startsWith("!") || text=="#")return logical
        }
        return canonical(logical) ?: ""
    }

    fun canonical(reply:String):String? {
        if (reply.length !in 1..16384 || reply.any { it.code !in 32..126 }) return null
        val text=reply.trim()
        if (text=="FF" || text=="255") return "FF"
        if (text.startsWith("!")) return text
        val pieces=text.split('&',limit=65)
        if (pieces.size>64) return null
        var canHex=true
        var canDecimal=true
        var seen=false
        val converted=StringBuilder()
        for ((index,piece) in pieces.withIndex()) {
            val part=piece.trim()
            if(index>0) converted.append('&')
            if(part=="#") {
                converted.append('#')
                continue
            }
            val tokens=part.removeSuffix("#").trimEnd().split(spaces,limit=1791)
            if(tokens.size !in 3..1790) return null
            for((i,token) in tokens.withIndex()) {
                seen=true
                canHex=canHex && hex.matches(token)
                if(canDecimal) {
                    val value=if(decimal.matches(token)) token.toInt() else 256
                    if(value>255) canDecimal=false
                    else {
                        if(i>0) converted.append(' ')
                        converted.append(bytes[value])
                    }
                }
                if(!canHex && !canDecimal) return null
            }
            if(part.endsWith('#')) converted.append('#')
        }
        return when {
            !seen -> text
            canHex && canDecimal -> null
            canHex -> text
            converted.length<=16384 -> converted.toString()
            else -> null
        }
    }
}
