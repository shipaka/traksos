package ru.traksos.minidiagnostic

internal object MiniNoxReference {
    val rows by lazy {
        val common=mapOf(
            "P2BA7" to "Бак реагента пуст",
            "P2BA8" to "Разрыв электрической цепи дозирования реагента",
            "P2BA9" to "Качество реагента ниже требуемого",
            "P2BAA" to "Расход реагента ниже расчётного",
            "P2BAB" to "Расход газов через EGR не соответствует заданному",
            "P2BAC" to "Рециркуляция отработавших газов отключена",
            "P2BAD" to "Выбросы NOx повышены, причина не определена",
            "P2BAE" to "Сбой системы контроля NOx"
        )
        val mercedes=common+mapOf(
            "P108C" to "Нарушение работы системы, связанной с NOx",
            "P14AA" to "Превышен первый порог NOx",
            "P1950" to "Зарегистрирован пустой бак AdBlue",
            "P1951" to "Подача AdBlue прервалась",
            "P1952" to "Неудовлетворительное качество раствора мочевины",
            "P1953" to "Слишком малый расход AdBlue",
            "P1954" to "Отклонение регулирования рециркуляции выхлопных газов",
            "P1955" to "Нарушение работы системы, связанной с NOx",
            "P1956" to "Повышенные выбросы NOx без установленной причины",
            "P1957" to "Сбой контроля выбросов"
        )
        val man=common+("P203F" to "Зарегистрирован пустой бак AdBlue")
        listOf("MERCEDES" to mercedes,"MAN" to man).flatMap { (make,codes)->
            codes.map { (code,label)->
                TruckReferenceExportRow("bulletin:"+make+"_NOX_V56","literal",code,label,
                    "https://www.hella-gutmann.com/fileadmin/00_HGS_Bilder/X_Downloads/SoftwarePreview_Patchnotes/Version56/NOX-Fehlercodes_V56.pdf",
                    "$make · OBD · Hella Gutmann V56. Сверьте исполнение двигателя. Запись сама по себе не подтверждает текущую неисправность.")
            }
        }
    }
}
