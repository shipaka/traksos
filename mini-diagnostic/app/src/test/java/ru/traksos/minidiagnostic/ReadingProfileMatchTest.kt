package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class ReadingProfileMatchTest {
    @Test fun onlyNumeric(){
        val rows=ReadingProfileMatch.links("PGN 61444 · SA 00\nSPN 190 · Обороты · 1600 об/мин\nSPN 513 · Момент · недоступно\nSPN 100 · Давление · 1 бар")
        assertEquals("pgn=61444 spn=190",rows.single().second)
        assertTrue(ReadingProfileMatch.links("PGN 61444 · SPN 190 · Обороты · NaN").isEmpty())
    }
    @Test fun additional(){
        val rows=ExtraSnapshot.BRAKE.decode(65198,"0B FF FF 64 FF FF FF FF FF",setOf(11))!!
        assertEquals("pgn=65198 spn=1087",rows.flatMap{ReadingProfileMatch.links(it)}.single().second)
        assertTrue(ReadingProfileMatch.links("PGN 65415 · SA 00 · Уровень AdBlue · 50.0%").isEmpty())
    }
}