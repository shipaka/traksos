package ru.traksos.minidiagnostic

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.zip.ZipInputStream

/** Read a bounded local document. Never forward a command or retain an original line in the report. */
internal object MiniRecordedFile {
    private const val FILE_LIMIT = 16 * 1024 * 1024
    private const val TEXT_LIMIT = 6 * 1024 * 1024
    private const val LINE_LIMIT = 8192
    private const val MAX_STREAMS = 32
    private fun bounded(source: InputStream, max: Int): ByteArray {
        val out = ByteArrayOutputStream()
        val block = ByteArray(16384)
        while (true) {
            val n = source.read(block)
            if (n == -1) return out.toByteArray()
            require(n > 0 && out.size() + n <= max)
            out.write(block, 0, n)
        }
    }

    fun read(source: InputStream): MiniRecordedExchange.Report {
        val data = bounded(source, FILE_LIMIT)
        require(data.size >= 4)
        val report = MiniRecordedExchange()
        val kind = when (ByteBuffer.wrap(data).int) {
            0xD4C3B2A1.toInt() -> {
                usb(data, report)
                "USBPcap · CDP+"
            }
            0x504B0304 -> {
                text(export(data), report)
                "Журнал Mini · ZIP"
            }
            else -> {
                text(data, report)
                "Журнал Mini · TXT"
            }
        }
        return report.finish(kind)
    }

    // Nothing is extracted to disk. Only the exact top-level autocom.txt is used.
    private fun export(data: ByteArray): ByteArray {
        var file: ByteArray? = null
        var left = FILE_LIMIT
        var entries = 0
        ZipInputStream(ByteArrayInputStream(data)).use { zip ->
            while (true) {
                val entry = zip.nextEntry ?: break
                require(++entries <= 100)
                if (entry.name == "autocom.txt") {
                    require(file == null && !entry.isDirectory)
                    file = bounded(zip, minOf(TEXT_LIMIT, left))
                    left -= file.size
                } else {
                    val scratch = ByteArray(16384)
                    while (true) {
                        val n = zip.read(scratch)
                        if (n == -1) break
                        left -= n
                        require(n > 0 && left >= 0)
                    }
                }
                zip.closeEntry()
            }
        }
        return requireNotNull(file)
    }

    private class Stream(val receiver: MiniRecordedExchange.Channel) {
        private var command: String? = null
        private var number = 0
        private val rx = StringBuilder()
        private var invalid = false

        fun next(no: Int, request: String?) {
            flush()
            if (request == null || request.length !in 3..512 || !request.startsWith('*') ||
                request.last() != '\r' || request.dropLast(1).any { it.code !in 32..126 }) {
                receiver.reset()
                return
            }
            command = request.dropLast(1)
            number = no
        }

        fun invalid() { invalid = true }

        fun append(value: Int) {
            if (command == null || invalid) return
            if (rx.length >= LINE_LIMIT || rx.lastOrNull() == '\r' ||
                (value !in 32..126 && value != 13)) invalid = true
            else rx.append(value.toChar())
        }

        fun flush() {
            command?.let { q ->
                val valid = !invalid && rx.startsWith("*") && rx.lastOrNull() == '\r'
                val response = if (valid) rx.substring(0, rx.length - 1).removeSuffix(" ") else null
                receiver.accept(number, q, response)
                if (invalid || (!valid && rx.isNotEmpty())) receiver.reset()
            }
            command = null
            rx.setLength(0)
            invalid = false
        }

        fun end() { flush(); receiver.reset() }
    }

    private fun text(data: ByteArray, result: MiniRecordedExchange) {
        require(data.size <= TEXT_LIMIT)
        var session = 0
        var stream: Stream? = null
        var lines = 0
        val rows = data.toString(Charsets.UTF_8).lineSequence()
        for (line in rows) {
            require(++lines <= 240000 && line.length <= 32768)
            if (line.startsWith("--- SESSION ") || line.startsWith("START ")) {
                stream?.end()
                stream = if (line.startsWith("START ")) Stream(result.channel(++session)) else null
                continue
            }
            val s = stream ?: continue
            val row = line.substringAfter(' ', "")
            if (row.startsWith("END ") || row == "END") {
                s.end()
                stream = null
                continue
            }
            val send = row.startsWith("TX_ATTEMPT ")
            if (!send && !row.startsWith("RX ")) {
                if (row.startsWith("EVENT TX_") && row != "EVENT TX_OK") s.end()
                continue
            }
            val packet = row.substringAfter(' ')
            if ((packet.length + 1) % 3 != 0 || packet.length > LINE_LIMIT * 3 || packet.isEmpty()) {
                s.end()
                continue
            }
            val tx = if (send) StringBuilder() else null
            var valid = true
            for (p in packet.indices step 3) {
                val a = packet[p].digitToIntOrNull(16)
                val b = packet[p + 1].digitToIntOrNull(16)
                if (a == null || b == null || (p > 0 && packet[p - 1] != ' ')) {
                    valid = false
                    break
                }
                if (tx != null) tx.append((16 * a + b).toChar()) else s.append(16 * a + b)
            }
            if (!valid) {
                if (!send) s.invalid()
                s.end()
            } else if (tx != null) s.next(lines, tx.toString())
        }
        stream?.end()
        require(session > 0)
    }

    // PCAP 2.4 LE, LINKTYPE_USBPCAP 249. Only observed FTDI full-speed CDP+ endpoints.
    private fun usb(data: ByteArray, result: MiniRecordedExchange) {
        val b = ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN)
        fun u(p: Int) = data[p].toInt() and 255
        fun word(p: Int) = b.getShort(p).toInt() and 65535
        require(data.size >= 24 && word(4) == 2 && word(6) == 4 && b.getInt(20) == 249)
        var offset = 24
        var frame = 0
        val links = mutableMapOf<Int, Stream>()
        val pending = mutableMapOf<Int, Long>()
        while (offset < data.size) {
            require(data.size - offset >= 16)
            val size = b.getInt(offset + 8)
            val original = b.getInt(offset + 12)
            val head = offset + 16
            require(size in 27..(data.size - head) && size == original)
            val headerSize = word(head)
            require(headerSize in 27..size)
            val start = head + headerSize
            offset = head + size
            frame++
            if (u(head + 22) != 3) continue
            val endpoint = u(head + 21)
            if (endpoint != 2 && endpoint != 129) continue
            val key = b.getInt(head + 17)
            val length = offset - start
            // USBD_STATUS is meaningful only on completion. Submissions may contain stale bytes.
            val complete = u(head + 16) == 1
            if (length != b.getInt(head + 23) || (complete && b.getInt(head + 10) != 0)) {
                pending.remove(key)
                links[key]?.invalid()
                links[key]?.end()
                continue
            }
            if (endpoint == 2 && complete) {
                val id = pending.remove(key)
                if (id != null && id != b.getLong(head + 2)) {
                    links[key]?.invalid()
                    links[key]?.end()
                }
                continue
            }
            if (length == 0) continue
            if (endpoint == 2 && u(head + 16) == 0) {
                if (length !in 3..512 || u(start) != 42) {
                    links[key]?.end()
                    continue
                }
                val stream = links.getOrPut(key) {
                    require(links.size < MAX_STREAMS)
                    Stream(result.channel(links.size + 1))
                }
                if (pending.put(key, b.getLong(head + 2)) != null) {
                    stream.invalid()
                    stream.end()
                }
                stream.next(frame, String(data, start, length, Charsets.US_ASCII))
            } else if (endpoint == 129 && u(head + 16) == 1) {
                val stream = links[key] ?: continue
                // Two status bytes per USB packet, even when an URB contains several packets.
                var p = start
                while (p < offset) {
                    val end = minOf(p + 64, offset)
                    if (end - p < 2 || (u(p) != 0x01 && u(p) != 0x11) ||
                        (u(p + 1) != 0 && u(p + 1) != 0x60)) {
                        stream.invalid()
                        break
                    }
                    for (i in p + 2 until end) stream.append(u(i))
                    p = end
                }
            }
        }
        pending.keys.forEach { links[it]?.invalid() }
        links.values.forEach { it.end() }
    }
}
