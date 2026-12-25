package ru.traksos.minidiagnostic

// Presentation only: does not retry, transmit, select a profile or establish an ECU fault.
internal object AutocomFailureGuide {
    private val observedStrings = mapOf(
        "*Wrong cable!" to "Сообщение о кабеле. Сверьте штатный кабель и выбранный разъём по документации.",
        "*Unsupported voltage" to "Сообщение о напряжении. Прекратите проверку до сверки питания и допустимого диапазона адаптера.",
        "*No answer to init!" to "Сообщение об инициализации. Проверьте питание блока и соответствие диагностического маршрута.",
        "*No response to ECU init" to "Сообщение об инициализации ЭБУ. Проверьте питание и доступность выбранного блока.",
        "*No respons" to "Адаптер сообщил об отсутствии ответа блока. Это не доказательство обрыва Bluetooth.",
        "*No answer to 5baud init!" to "Адаптер сообщил об отсутствии ответа на инициализацию 5 baud; проверьте документированный маршрут.",
        "*No respons to 5baud!" to "Сообщение об инициализации 5 baud. Сверьте требуемый протокол K-Line с документацией ЭБУ.",
        "*KW1 & KW2 error" to "Сообщение о ключевых словах K-Line. Сверьте профиль и способ инициализации.",
        "*Timeout waiting for KW1&KW2" to "Сообщение об ожидании ключевых слов. Проверьте соответствие протокола и маршрута.",
        "*Keep alive message error" to "Сообщение о поддержании сессии. Проверьте стабильность питания и связи.",
        "*ArbId error" to "Сообщение об адресации CAN. Сверьте диагностический маршрут и адреса с документацией."
    )

    fun lines(failure: String, replyChunks: List<ByteArray> = emptyList(), completeTrace: Boolean = false): List<String> {
        val explanation = when (failure) {
            "TIMEOUT" -> "В отведённое время не получен полный ожидаемый ответ адаптера. Проверьте питание VCI и Bluetooth."
            "DISCONNECTED_OR_CANCELLED" -> "Соединение прервано или проверка отменена. Проверьте питание и состояние подключения."
            "EOF" -> "Поток Bluetooth завершился. Проверьте соединение и питание адаптера."
            "TX_FAILED_OR_UNCONFIRMED" -> "Ошибка отправки: часть запроса могла уйти. Повтор автоматически не выполняется; сохраните журнал."
            "RX_IO" -> "Ошибка чтения потока Bluetooth. Сохраните журнал и проверьте питание адаптера."
            "UNEXPECTED_INPUT", "UNSOLICITED", "EXTRA_DATA" -> "Получены незапрошенные или дополнительные данные. Завершите другую диагностическую сессию; сохраните журнал."
            "UNEXPECTED_REPLY" -> "Формат ответа не соответствует ожидаемым метаданным. Сохраните журнал для проверки ревизии адаптера."
            "MALFORMED", "REPLY_LIMIT", "INVALID_READ_SIZE" -> "Ответ повреждён, неполон или превышает ограничение проверки. Сохраните журнал."
            "OVERLAP" -> "Обнаружено наложение операций. Проверка остановлена."
            "CLOCK", "IO_OR_CLOCK", "INVALID_AVAILABLE", "POLL_LIMIT", "INCOMPLETE" -> "Проверка обмена не завершена. Сохраните журнал для разбора ошибки приложения или соединения."
            "CANCELLED" -> "Проверка отменена."
            else -> "Неизвестный результат проверки обмена. Сохраните журнал."
        }
        val result = mutableListOf("Причина остановки: $explanation")
        // Only one complete exact CR-delimited string, within the metadata receive bound.
        if (failure == "UNEXPECTED_REPLY" && completeTrace && replyChunks.size in 1..128) {
            var size = 0
            val text = StringBuilder()
            var valid = true
            for (chunk in replyChunks) {
                if (chunk.isEmpty() || chunk.size > 65 - size) { valid = false; break }
                size += chunk.size
                for (b in chunk) {
                    val n = b.toInt() and 255
                    if (n != 13 && n !in 32..126) valid = false
                    text.append(n.toChar())
                }
            }
            if (valid && text.endsWith("\r")) {
                observedStrings[text.dropLast(1).toString()]?.let {
                    result.add("Наблюдаемая строка адаптера: $it")
                    result.add("Назначение строки предварительное; аппаратная причина не подтверждена.")
                }
            }
        }
        result.add("Проверка метаданных VCI не определяет исправность ЭБУ или диагностической линии.")
        return result
    }
}
