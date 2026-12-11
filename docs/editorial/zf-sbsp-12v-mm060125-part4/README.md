# ZF sBSP 12 В: указатель кодов, пакет IV

Редакционный путь: **ZF/WABCO → sBSP 12 В → ABS/ESC → узел → OEM или точная пара SPN/FMI → страница**. [Первичный источник ZF MM060125, версия 1 (09.2025), PDF 100–124](https://www.zf.com/products/media/automotive/cv/literature_downloads_wna/truck_solutions/abs_maintenance_manuals_/MM060125_ABS_and_ESC_Maintenance_Manual_for_sBSP_102025_updated.pdf#page=100), SHA-256 `3d8166a5bc5047a07176e96920c845339ebec41f3b429b7eb58c999fa8089922`. Печатные и PDF-страницы совпадают в этом диапазоне.

[Редакционный индекс](index.tsv): 150 связей из 152 строк. `C10F1E3 / 520528:3` есть на PDF-страницах 100 и 101. `B06F0EA / 520326:10` напечатан дважды на странице 118; код и пара совпадают, формулировки не объединяем. Повтор числа в `pdf_pages` обозначает два исходных вхождения, не две карточки. Упоминание `B0CFBE2` в правой колонке страницы 120 не является отдельной строкой. С частями [I](https://github.com/shipaka/traksos/pull/1192), [II](https://github.com/shipaka/traksos/pull/1197) и [III](https://github.com/shipaka/traksos/pull/1201) ноль пересечений в обоих форматах: 520 уникальных связей, не весь мануал.

[Авторская карта](lookup.svg): клапаны ABS, контроль функций, пневматика и давление, сообщения CAN/J1939, узлы шасси/прицепа, контроллер и индикация. Не подставлять FMI по одному SPN; не переносить на mBSP, iABS, RSSplus, Autocom или Delphi. Связь с конкретными машинами, годами и VIN не установлена. Не перенесены инструкции, команды, пороги, распиновки и OEM-графика. Материал в редакционном черновике, не опубликован и не встроен в APK.

Проверка: `python verify.py`. Для сверки с соседними частями и PDF: `pdftotext -raw -f 100 -l 124 MM060125.pdf raw.txt`, затем `python verify.py part1.tsv part2.tsv part3.tsv raw.txt`.
