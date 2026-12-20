# Autocom · источник профильной очистки и полный реестр HD · 20.12.2026

#447/#432; продолжение #2056. Только локальный пассивный аудит материалов
владельца — без исполнения DLL, извлечения закрытых ключей, обхода защиты,
копирования кода производителя, новых команд или отправки на оборудование.

## 1. Источник групп E/R

В diagnosis.dll подтверждены 31 642 MethodDef и 30 347 тел; все 30 347
разобраны в отношении локальных метаданных. Нет утверждения о выполнении
ветвей. 43 уникальные связи доступа к e_cmds/r_cmds/e_hash/r_hash
(отдельно read/write/address), пять ссылок на создание контейнера и 33
выбранные связи загрузчика. В частности:

- SessionContext.setOBDProtocol вызывает OBDProtocol.getData,
  OBD1ProtocolContainer2..ctor, manipulate_E_and_R_Cmds и getExitCmds.
- Конструктор обращается к addProtocolToTables. Последний обращается к
  e_hash и r_hash. Конструктор, clearECommands/clearRCommands и
  соответствующие setters имеют отдельные записи полей. Не считать
  инициализацию поля гарантией наличия строки очистки.
- SupportedRunTimeOBDFunctions.getIsiProtocolContainer обращается к
  SessionContext.getProtocolSource, ProtocolSource.getProtocolData,
  OBDProtocol.getData и конструктору контейнера.
- CommandSender.sendPreCmds и sendPostCmds обращаются к отдельным
  getEGroupPreCmds/getEGroupPostCmds и getRGroupPreCmds/getRGroupPostCmds.
  getEraseFaultCodeCmds и getReadFaultCodeCmd используют разные группы.
- canEraseFaultCodes и canReadFaultCodes обращаются к
  manipulate_E_and_R_Cmds. Наличие чтения не означает наличия очистки.
  Глобальная P73 остаётся отдельной условной веткой (#2056).

Граница: ProtocolSource.getProtocolData и ScanInterfaceCallback.getProtocolData
в diagnosis.dll — без собственных тел. Три соответствующих callback-метода
в имеющемся Diagnostic.dll имеют тела длиной 2 байта; статическая логика
получения строк из них не восстановлена. В CommonSoftware.Core.dll
найдены bodyless контракты IProtocolProvider.GetOBDProtocolData,
GetProtocolDataFromZip и LoadACPZip, в Diagnostic.Protocols.dll —
IEncryptedProtocolProvider.GetEncryptedProtocol. Это точные идентификаторы
интерфейсов, не доказательство конкретного файла, пароля или метода
шифрования. Не восстанавливать закрытое содержимое обходом защиты.

Открытый путь для дальнейшей сверки — штатный авторизованный экспорт
строк профиля (если он доступен) или эталонный лог обычной операции с
выбранным профилем. Сопоставлять E/R, подготовку, завершение, условия и
ответ отдельно. Для текущих записей Actros уже имеются 7 ACK, 3 формы,
6 сравнимых интервалов одного открытия (см. #2056).

## 2. Независимые общие ветки

В той же diagnosis.dll найдены также обычные методы очистки слоя EOBD,
отдельные от OEM-контейнеров. 9 выбранных статических связей вызова и 2
ссылки на поля PGN:

| Ветка | Связь |
|---|---|
| EOBD | BasicEOBDDevice.clearDiagnosticInformation → service4 и processClearDiagnosticInformation |
| WWH | clearDiagnosticInformation_WWH → service14 и processClearDiagnosticInformation_WWH |
| J1939 | clearDiagnosticInformation_J1939 → servicePGN; один перегруженный метод обращается к полю J1939PGN.DM11 |
| Выбор ветки | EOBDSession.clearDiagnosticInformation имеет ссылки на все три метода |

Это подтверждает разные обслуживающие пути, но не полный формат пакета,
группу памяти, условия или право выполнить очистку на грузовике. Ни одна
ветка не присваивается профилю по одному имени марки или признаку CAN/KWP.
Не обобщать DM11 на все категории DTC. Реальная очистка остаётся отдельной
ручной подтверждаемой операцией после диагностики/ремонта.

## 3. Сверка всей доступной грузовой матрицы

Использованы актуальные Mini-HD-855.csv и matrix/systems.csv из
Mini-HD-Select.zip. Каждая строка итогового каталога проверена по
точному исходному ключу (prot, Sim, SystemId, init) и всем её исходным
section/row. 1 102 строки Scan образуют 855 уникальных вариантов и 627
уникальных имён протоколов; нет потерянных или ошибочно объединённых строк.

| Раздел | Профилей в разделе | Имеется init, не пустой/одиночный * |
|---|---:|---:|
| 049 | 64 | 64 |
| 050 | 185 | 50 |
| 051 | 190 | 44 |
| 052 | 42 | 42 |
| 053 | 69 | 69 |
| 061 | 217 | 15 |
| 062 | 85 | 85 |
| 069 | 28 | 28 |
| 109 | 1 | 1 |
| 111 | 136 | 0 |
| 120 | 85 | 85 |

Сумма по разделам включает повторяющиеся профили; это 11 разделов
каталога, не 11 независимых марок. "Имеется init" не означает успешный
сеанс или поддержку очистки.

Проверено полное оглавление plugs.acz (4723 элемента) и serial_help.zip
(4756). **0/855** точных совпадений имени протокола с основой имени
ресурса в каждом архиве. Сходство названия не связывает его с E/R.
genobd.acz: GenericOBD.acx; Blink.acz: 52 ACP. Их тела не являются
открытыми читаемыми строками; ZIP сам не отмечен как encrypted, что не
доказывает открытость вложенного формата. fr_demo.acfrs не ZIP, точного
печатного имени e_cmds/r_cmds нет. Экспорты «вау» и «123» — представления
USB-захватов, не таблицы процедур. Пустой результат поиска имени не
исключает данные под ключом иной таблицы/в ином пакете.

У пяти вариантов буквальное значение SystemId совпадает с одним из
адресов Actros из записи. Точный профиль не идентифицирован ни у одного:
это коллизии пространств имён, включая другие марки и блоки.
Следовательно 855 индивидуальных OEM E-строк остаются не извлечены
из разрешённого открытого источника; 7 наблюдаемых операций Actros
не назначены на произвольные 855 профилей. Не считать это 855
неподдерживаемыми блоками.

Локальный частный файл Mini-HD-clear-profile-queue.csv: 855 строк,
в каждой неперемешанные исходные ссылки, digest полного ключа, статус
источника, отсутствие подтверждённой E-строки и разрешения передачи.
Никаких исходных байтов init, команд или vendor-файлов в Git.

## 4. Воспроизведение

    python mini-diagnostic/tools/autocom_profile_origin_audit.py LOCAL_DIAGNOSIS LOCAL_DIAGNOSTIC LOCAL_PROTOCOLS LOCAL_COMMON
    python mini-diagnostic/tools/autocom_clear_profile_matrix.py --scan-zip LOCAL_SELECT_ZIP --catalog LOCAL_855_CSV --plugs LOCAL_PLUGS --help-zip LOCAL_HELP --output PRIVATE_QUEUE_CSV
    cd mini-diagnostic/tools
    python -m unittest -v test_autocom_profile_origin_audit test_autocom_clear_profile_matrix test_autocom_managed_symbol_audit test_autocom_clear_source_audit

32 локальных синтетических теста успешны (14 новых + 18 из предыдущего этапа).
Проверены реальные входы; отчёт не содержит сырых IL-опкодов, тел
сборок или принимающих/отправляющих команд. CI зависимого этапа отдельно,
#2056 должен пройти собственные проверки; физическая приёмка отдельно.
