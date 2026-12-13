# ZF sBSP 12 В: указатель кодов, пакет VI

**ZF/WABCO → sBSP 12 В → ABS/ESC → узел → OEM или точный SPN/FMI → страница.** [Первичный источник ZF MM060125, версия 1 (09.2025), PDF 150–166](https://www.zf.com/products/media/automotive/cv/literature_downloads_wna/truck_solutions/abs_maintenance_manuals_/MM060125_ABS_and_ESC_Maintenance_Manual_for_sBSP_102025_updated.pdf#page=150); SHA-256 `3d8166a5bc5047a07176e96920c845339ebec41f3b429b7eb58c999fa8089922`.

[Указатель](index.tsv) содержит 108 точных связей в восьми навигационных узлах. Вместе с частями [I–IV](https://github.com/shipaka/traksos/pull/1207) и [V](https://github.com/shipaka/traksos/pull/1208) — 780 уникальных пар и 783 исходных размещения. Покрыты все страницы таблицы кодов с 27 по 166 этой редакции, а не весь мануал. Ни OEM-код, ни полная пара в разных частях не повторяются; дубликаты расположения предыдущих частей сохранены.

[Авторская карта](lookup.svg) отделяет коды памяти, конфигурации и ПО от температуры, ABS и версии. Это **индекс для поиска**, не значения параметров, не указание перепрограммировать и не универсальная диагностика. Совпадение кода само по себе не подтверждает неисправность или применимость к VIN; перенос на iABS/mBSP/RSSplus, 24 В, Delphi и Autocom не проверен. Не перенесены схемы производителя, процедуры, значения или команды. Не импортировано и не вошло в APK.

Проверка: `python verify.py`; с пятью предыдущими точными TSV и второй раскладкой PDF: `pdftotext -raw -f 150 -l 166 MM060125.pdf raw.txt`, затем `python verify.py I.tsv II.tsv III.tsv IV.tsv V.tsv raw.txt`.
