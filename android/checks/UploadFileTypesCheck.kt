package ru.traksos.app

import java.io.ByteArrayInputStream

// Из корня репозитория:
// kotlinc android/app/src/main/java/ru/traksos/app/UploadFileTypes.kt android/checks/UploadFileTypesCheck.kt -include-runtime -d /tmp/upload-types.jar
// java -jar /tmp/upload-types.jar
fun main() {
    fun types(vararg accept: String?) = UploadFileTypes.fromAccept(accept)
    for (mode in listOf(
        types("application/pdf,.pdf"), types("application/pdf", ".pdf"),
        types(" .PDF ", null, ""), types("APPLICATION/PDF"), types(", application/pdf , .PDF ,"),
    )) {
        check(mode == UploadFileTypes.PDF && mode.mime == "application/pdf" && !mode.cameraAllowed)
    }
    for (mode in listOf(
        types("image/*"), types("image/jpeg,image/png,image/webp"), types(" IMAGE/JPEG ", "image/png"),
    )) {
        check(mode == UploadFileTypes.PHOTOS && mode.mime == "image/*" && mode.cameraAllowed)
    }
    for (mode in listOf(
        types("image/*,application/pdf"), types(".pdf", "image/jpeg"), types("*/*"),
        types("", null), types(), UploadFileTypes.fromAccept(null),
    )) {
        check(mode == UploadFileTypes.MIXED && mode.mime == "*/*" && !mode.cameraAllowed)
    }
    println("PASS PDF only without camera, photo capture and mixed picker")

    fun header() = ByteArrayInputStream("%PDF-1.7".toByteArray())
    fun mustNotRead(): Nothing = error("MIME and name rule should reject before reading")
    check(UploadFileTypes.isPdf("application/pdf", null, ::header))
    check(UploadFileTypes.isPdf(null, "полис.PDF", ::header))
    check(UploadFileTypes.isPdf("", "полис.pdf", ::header))
    check(!UploadFileTypes.isPdf(null, "полис.pdf.png", ::mustNotRead))
    check(!UploadFileTypes.isPdf("", null, ::mustNotRead))
    check(!UploadFileTypes.isPdf("image/jpeg", "полис.pdf", ::mustNotRead))
    check(!UploadFileTypes.isPdf("application/octet-stream", "полис.pdf", ::mustNotRead))
    check(!UploadFileTypes.isPdf("application/pdf", "полис.pdf") { null })
    check(!UploadFileTypes.isPdf("application/pdf", "полис.pdf") { "%PDF".byteInputStream() })
    check(!UploadFileTypes.isPdf(null, "полис.pdf") { "PNG".byteInputStream() })
    check(!UploadFileTypes.isPdf("application/pdf", "полис.pdf") {
        ByteArrayInputStream(byteArrayOf(0xff.toByte(), 0xd8.toByte(), 0xff.toByte()))
    })
    val stream = object : ByteArrayInputStream("%PDF-1.7".toByteArray()) {
        var closed = false
        override fun close() { closed = true; super.close() }
    }
    check(UploadFileTypes.isPdf("application/pdf", "ещё раз.pdf") { stream })
    check(stream.closed && stream.available() == 3)
    println("PASS MIME fallback, invalid and unreadable content, five-byte validation and retry")
}
