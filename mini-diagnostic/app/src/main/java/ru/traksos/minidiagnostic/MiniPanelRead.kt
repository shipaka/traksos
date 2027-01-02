package ru.traksos.minidiagnostic

/** On-board reading, kept out of the CDP+ catalogue and the count of reachable ECUs. */
internal object MiniPanelRead {
    private const val edc="Только штатная кнопка EDC. На стоящей машине включите зажигание с отпущенной кнопкой. "+
        "Нажмите её и отпустите. Считайте вспышки лампы. Длинные по 1 с дают десятки, короткие по 0,3 с дают единицы. "+
        "Две длинные и пять коротких означают 25. Для следующего кода нажмите ещё раз. Остановитесь при повторе первого. "+
        "Одна вспышка 4 с означает пустую память световых кодов EDC. Другие блоки этим способом не проверяются."
    private const val ws="Только панель с зелёным и красным полями. На стоящей машине включите зажигание. "+
        "Кнопкой SYSTEM (1) выберите блок в зелёном поле. Кнопкой INFO (3) пролистайте номер MB, коды и показания. "+
        "Запишите обозначение блока и весь код. Красное поле указывает на текущие неисправности. «!» указывает на сбой CAN. "+
        "SYSTEM выбирает следующий блок, QUIT (2) выходит. Не нажимайте RESET."
    private const val a="https://emdi.app/ru/documents/ad0000w201001a"
    private const val b="https://emdi.app/ja/documents/ad0000w201001b"
    private val cards=buildList {
        fun card(make:String,models:String,years:IntRange,title:String,note:String,url:String){
            add(MiniDiagnosticSources.Ref(make,models.split('|'),years,MiniDiagnosticSources.Kind.UNITS,
                "С панели · "+title,note,url))
        }
        // Check the actual EDC label. A series suffix does not identify a pump.
        card("Scania","4 series|94|94G|P94|R94|124|P124|R124|R124LB6X2|T124|144|R144|T144",1996..2004,
            "EDC MS5 · рядный ТНВД","Только 4-я серия. Сверьте блок MS5 и двигатель DC9, DSC12 или DSC14. "+edc,
            "https://www.truckspares365.co.uk/hub/wp-content/uploads/2022/08/030203en.pdf#page=5")
        card("Scania","4 series|114|P114|R114|R114L|T114|124|P124|R124|R124LB6X2|T124|164|R164|R164L|T164",1998..2004,
            "EDC MS6.2 · PDE","Только 4-я серия, DC11, DC12 или DC16 с MS6.2 и PDE. Исключить HPI, S6 и другие ЭБУ. "+edc,
            "https://www.truckspares365.co.uk/hub/wp-content/uploads/2022/08/030403en-1.pdf#page=8")
        card("Mercedes-Benz","Actros MP1|Actros 1|1831|2531|2631",1997..2001,
            "Actros MP1 · SYSTEM и INFO","По VIN проверьте MP1 серии 950, 952, 953, 954 или 957. Для 1831, 2531 и 2631 только L типа 950. "+ws,a)
        card("Mercedes-Benz","Atego 1|1823|1828|2528",1999..2001,
            "Atego · тип 950","Только тяжёлый Atego типа 950. "+ws,a)
        card("Mercedes-Benz","Atego 1|812|815|817|917|1017|1217|1225|1228|1317|1328|1517|1528",1998..2001,
            "Atego · SYSTEM и INFO","По VIN проверьте серию 970, 972, 974, 975 или 976. Только панель с кнопками SYSTEM, QUIT, RESET, INFO. "+
            "На стоящей машине включите зажигание. Кнопкой SYSTEM (1) выберите блок. Кнопкой INFO (4) пролистайте номер детали и коды. "+
            "Запишите строку целиком. В ABS F01 a13928 метка F01 означает номер записи, a означает активную ошибку. "+
            "SYSTEM выбирает следующий блок, QUIT (2) выходит. Не нажимайте RESET.",b)
        card("MAN","F2000|L2000|M2000|Le|LE220|ME",1997..2005,"ABS/ASR · Bosch CI12",
            "Только CI12 4S/4M со штатной лампой и кнопкой X202. LE220 только для LE 220 B D0826 LF8. "+
            "На стоящей машине включите зажигание с отпущенной кнопкой. Через 2 с нажмите на 2 с и отпустите. "+
            "Запишите число вспышек конфигурации (2 для ABS, 5 для ABS/ASR), затем три группы цифр с интервалами 3 с. "+
            "Следующий код запрашивается отдельным нажатием. Ничего не стирайте.",
            "https://sd95d2cbd361a0b8d.jimcontent.com/download/version/1577784670/module/10985227222/name/Blink%20codes%20MAN.pdf#page=12")
        card("MAN","F90|M90|F2000|L2000|M2000",1990..2005,"Подвеска · ECAS 4×2",
            "Только прежнее исполнение ECAS 4×2 со штатной кнопкой и лампой X203 либо X201/X203. "+
            "Включите зажигание с отпущенной кнопкой. Нажмите дольше 2 с и отпустите. Через 3 с считайте длинные вспышки по 2 с как десятки, "+
            "после паузы 3 с короткие по 0,5 с как единицы. Для следующего кода нажмите снова. Не для 6×2.",
            "https://sd95d2cbd361a0b8d.jimcontent.com/download/version/1577784670/module/10985227222/name/Blink%20codes%20MAN.pdf#page=26")
        card("Renault Trucks","420|E-Tech|340|M150|M180|M210",2002..2002,"AFFI2000 · Euro 3",
            "Только Premium 420 dCi 11 43B, Magnum 400/440/480 E-Tech, Kerax 340 dCi или Midlum 150 dCi4B, 180 dCi4C, 210 dCi6AE. "+
            "Исключить Midliner и MIDR. При включённой панели на стоящей машине поверните селектор вправо до DIAGNOSTIC, нажмите. "+
            "Current faults показывает текущие, Blink code — сохранённые. Перелистывайте нажатием. Запишите символ, весь код, SPN, FMI "+
            "и счётчик повторений, если есть. Панель показывает только часть неисправностей.",
            "https://www.emanualonline.com/trucks/renault/magnum/renalut-magnum-premium-kerax-midlum-diagnostic-euro3-how-to-read-faults-on-dash-guide-emo-89452")
        card("МАЗ","5440A|6312A|6430A|6501A",2011..2015,"А9 · ЯМЗ-650.10",
            "Только исполнение А9 с ЯМЗ-650.10 и штатной клавишей диагностики двигателя. При горящей лампе диагностики удерживайте клавишу "+
            "более двух секунд и отпустите. Три группы вспышек дают сотни, десятки и единицы. Запишите код. Для следующего нажмите ещё раз до повтора первого.",
            "https://www.dizkom.ru/assets/files/techdocs/ymz650.pdf#page=113")
        card("КамАЗ","К5|54901|65208|6595|65951|65952|65956",2018..2026,"К5 · активные SPN и FMI",
            "Только для 54901, 65208, 6595, 65951, 65952 или 65956 с меню по РЭ 54901-3902401, с. 4-10 и 4-11. "+
            "На стоящей машине стрелками на руле откройте «Диагностика» → «Коды ошибок». Запишите блок, число активных ошибок, "+
            "номер записи и пару SPN/FMI. Пустой список относится только к активным ошибкам. Панель с одними «Предупреждениями» не подходит.",
            "https://pdfcoffee.com/1-54901-3902401-54901-65208-6595-sftp07170318-pdf-free.html")
    }
    private val index=cards.flatMap{card->card.models.map{(card.make to it) to card}}.groupBy({it.first},{it.second})
    fun entries(make:String,model:String,year:Int?)=index[make to model].orEmpty().filter{year==null || year in it.years}
}
