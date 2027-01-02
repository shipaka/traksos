package ru.traksos.app

import java.io.InputStream
import java.util.Locale

/** WebView передаёт accept как список, строку с запятыми или их сочетание. */
internal enum class UploadFileTypes(val mime: String, val chooserTitle: String) {
    PDF("application/pdf", "Выберите PDF"),
    PHOTOS("image/*", "Фото для заявки"),
    MIXED("*/*", "Выберите фото или документ");

    val cameraAllowed get() = this == PHOTOS

    companion object {
        fun fromAccept(values: Array<out String?>?): UploadFileTypes {
            val tokens = values.orEmpty().flatMap { it.orEmpty().split(',') }
                .map { it.trim().lowercase(Locale.ROOT) }
                .filter { it.isNotEmpty() }
            return when {
                tokens.isEmpty() -> MIXED
                tokens.all { it == PDF.mime || it == ".pdf" } -> PDF
                tokens.all { it.startsWith("image/") } -> PHOTOS
                else -> MIXED
            }
        }

        // Имя заменяет только отсутствующий MIME. Даже для application/pdf
        // проверяем первые пять байт, не загружая весь полис в память.
        fun isPdf(mime: String?, displayName: String?, open: () -> InputStream?): Boolean {
            val matches = if (mime.isNullOrBlank()) {
                displayName?.endsWith(".pdf", ignoreCase = true) == true
            } else mime.trim().equals(PDF.mime, ignoreCase = true)
            if (!matches) return false
            return open()?.use { stream -> "%PDF-".all { stream.read() == it.code } } == true
        }
    }
}
