package ru.traksos.minidiagnostic

import java.io.InputStream
import java.security.MessageDigest

/** Read-only interpretation of an explicitly selected PGN or one recorded CAN frame. */
internal class J1939BitCatalog private constructor(val fields: List<Field>) {
    data class Field(val pgn:Int, val spn:Int, val byte1:Int, val shift:Int, val width:Int,
        val group:String, val name:String, val states:List<String>) {
        val mask = (1 shl width) - 1
        init {
            require(pgn in 0..0x3ffff && spn in 0..0x7ffff && byte1 in 1..1785)
            require(width in 1..8 && shift in 0..8-width && states.size==mask+1)
            require(name.isNotBlank() && group.isNotBlank() && states.none { it.isBlank() })
        }
        fun raw(bytes:ByteArray):Int? = bytes.getOrNull(byte1-1)?.let {
            (it.toInt() ushr shift) and mask
        }
        fun describe(bytes:ByteArray):String {
            val value=raw(bytes) ?: return "Нет байта $byte1 в записи"
            return "${states[value]} · код $value"
        }
    }

    data class Frame(val pgn:Int, val bytes:ByteArray, val source:Int?=null)

    fun search(query:String,pgn:Int?=null):List<Field> {
        val parts=query.trim().split(Regex("\\s+")).filter { it.isNotBlank() }
        return fields.filter { f ->
            (pgn==null || pgn==f.pgn) && parts.all { key ->
                when {
                    key.startsWith("pgn=",true) -> key.drop(4).toIntOrNull()==f.pgn
                    key.startsWith("spn=",true) -> key.drop(4).toIntOrNull()==f.spn
                    key.all { it in '0'..'9' } -> key==f.pgn.toString() || key==f.spn.toString()
                    else -> f.name.contains(key,true) || f.group.contains(key,true)
                }
            }
        }
    }

    companion object {
        const val FILE="Mini-J1939-1493.tsv"
        private const val SIZE=398666
        private const val DIGEST="be57075138c19e9eeb764a2bcff3371e1772698c55352ddb9688ab85c8371e2a"
        private val hex=Regex("[0-9A-Fa-f]+")
        private val can=Regex("([0-9A-Fa-f]{8})#([0-9A-Fa-f]{16})")
        private val number=Regex("[0-9]{1,6}")
        private val basicStates=listOf("Ошибка сигнала","Нет данных")
        private fun basic(spn:Int,byte:Int,shift:Int,name:String,off:String,on:String)=
            Field(65265,spn,byte,shift,2,"CCVS1",name,listOf(off,on)+basicStates)
        val builtIn=J1939BitCatalog(listOf(
            basic(70,1,2,"Стояночный тормоз","Отпущен","Включён"),
            basic(595,4,0,"Круиз-контроль","Выключен","Включён"),
            basic(597,4,4,"Педаль тормоза","Педаль отпущена","Педаль нажата"),
            basic(598,4,6,"Педаль сцепления","Педаль отпущена","Педаль нажата")
        ))

        fun read(input:InputStream):J1939BitCatalog {
            val bytes=ByteArray(SIZE)
            var cursor=0
            while(cursor<SIZE) {
                val n=input.read(bytes,cursor,SIZE-cursor)
                require(n>0)
                cursor+=n
            }
            require(input.read()==-1)
            val digest=MessageDigest.getInstance("SHA-256").digest(bytes)
                .joinToString(""){ (it.toInt() and 255).toString(16).padStart(2,'0') }
            require(digest==DIGEST)
            val rows=String(bytes,Charsets.UTF_8).trimEnd('\n').lineSequence().drop(1).map(::parseRow).toList()
            require(rows.size==1493 && rows.map { it.pgn to it.spn }.distinct().size==1493)
            return J1939BitCatalog(rows)
        }

        internal fun parseRow(line:String):Field {
            val p=line.split('\t')
            require(p.size in 9..263)
            return Field(p[0].toInt(),p[1].toInt(),p[2].toInt(),p[3].toInt(),p[4].toInt(),
                p[5],p[6],p.drop(7))
        }

        fun frame(pgnText:String,input:String):Frame? {
            if(input.length !in 1..5400)return null
            val text=input.trim()
            val idFrame=can.matchEntire(text)
            val source:Int?
            val pgn:Int
            val data:String
            if(idFrame!=null) {
                val id=idFrame.groupValues[1].toLong(16)
                if(id>0x1fffffffL)return null
                source=(id and 255L).toInt()
                if(source>=254)return null
                val field=(id ushr 8).toInt() and 0x3ffff
                pgn=if(((field ushr 8) and 255)<240) field and 0x3ff00 else field
                if(pgnText.isNotBlank() && (!number.matches(pgnText) || pgnText.toInt()!=pgn))return null
                data=idFrame.groupValues[2]
            } else {
                if(!number.matches(pgnText))return null
                pgn=pgnText.toInt()
                if(pgn !in 0..0x3ffff || (((pgn ushr 8) and 255)<240 && (pgn and 255)!=0))return null
                source=null
                val tokens=text.split(Regex("\\s+"))
                if(tokens.size>1 && tokens.any { it.length!=2 })return null
                data=tokens.joinToString("")
                if(data.length !in 2..3570 || data.length%2!=0 || !hex.matches(data))return null
            }
            return Frame(pgn,ByteArray(data.length/2){i->data.substring(i*2,i*2+2).toInt(16).toByte()},source)
        }
    }
}
