package ru.traksos.minidiagnostic

internal enum class PhoneAdapterCheck(val summary: String) {
    MATCH("Модель и прошивка подходят для чтения J1939. Связь с ЭБУ и исправность кабеля ещё не проверены."),
    UNKNOWN_MODEL("Эта модель не поддерживается драйвером J1939 в данной версии."),
    UNKNOWN_VERSION("Прошивка не поддерживается. Для чтения J1939 нужны CDP+ 3200 или 3201."),
    INCOMPLETE("Проверка не завершена. Проверьте питание, Bluetooth и закройте другие программы диагностики.");

    companion object {
        fun classify(model: String?, firmware: String?, failed: Boolean, truncated: Boolean): PhoneAdapterCheck =
            when {
                failed || truncated || model.isNullOrBlank() || firmware.isNullOrBlank() -> INCOMPLETE
                model != "CDP+" -> UNKNOWN_MODEL
                firmware !in setOf("3200","3201") -> UNKNOWN_VERSION
                else -> MATCH
            }

        fun from(report: AutocomDriverReport) = classify(
            report.observations.singleOrNull { it.key == BenchMetaKey.DEVICE }?.value,
            report.observations.singleOrNull { it.key == BenchMetaKey.FIRMWARE }?.value,
            report.failure != null, report.traceTruncated
        )
    }
}
