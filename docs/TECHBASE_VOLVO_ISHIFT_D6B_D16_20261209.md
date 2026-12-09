# #394: Volvo I-Shift service / D6B / D16A — 32 карточки

25 I-Shift service scenarios (11 service bulletins, 14 IMPACT secondary), 3 D6B J1587 and 4 D16A EDC blink. Separate from #891 2012 I-Shift table. Literal OEM codes, source page and variant, RU/EN, two original functional indexes. No forced actuation, pinouts, unverified thresholds, calibration or fitment claims. Original sources and rights not independently reviewed. Only candidate, no stage/publish. CI, technical review and Web/Mini acceptance remain.

## FH16 2010 OPUS — observations only, not repair guidance

Original VolvoD16RegionalReference.kt lookup intentionally returns null for these 14 rows. Preserve provenance without creating canonical repair cards or generic code meanings. Report: https://www.autoequipment.com.au/image/data/pdf/Volvo%20FH16%20report.pdf.

| Variant | Original code | Observed description | Page |
|---|---|---|---:|
| VOLVO_FH16_2010_OPUS_ENGINE | MID 128 PID 98 FMI 1 | Низкий сигнал уровня масла двигателя | 1 |
| VOLVO_FH16_2010_OPUS_ENGINE | MID 128 PID 100 FMI 1 | Низкий сигнал давления масла двигателя | 1 |
| VOLVO_FH16_2010_OPUS_ENGINE | MID 128 PID 107 FMI 0 | Повышенный сигнал перепада давления воздушного фильтра | 1 |
| VOLVO_FH16_2010_OPUS_INSTRUMENT | MID 140 PSID 45 FMI 5 | Разрыв цепи питания кнопок руля | 2 |
| VOLVO_FH16_2010_OPUS_INSTRUMENT | MID 140 PSID 207 FMI 12 | Нарушение связи с блоком селектора | 2 |
| VOLVO_FH16_2010_OPUS_TRANSMISSION | MID 130 SID 250 FMI 9 | Нарушение периодичности сообщений J1708/J1587 | 2 |
| VOLVO_FH16_2010_OPUS_TRANSMISSION | MID 130 PSID 27 FMI 12 | Неисправность системы сцепления | 2 |
| VOLVO_FH16_2010_OPUS_LIGHTING | MID 216 PSID 207 FMI 12 | Нарушение связи с селектором | 3 |
| VOLVO_FH16_2010_OPUS_LIGHTING | MID 216 PSID 4 FMI 6 | Правая фара ближнего света: замыкание на массу | 3 |
| VOLVO_FH16_2010_OPUS_LIGHTING | MID 216 PSID 24 FMI 5 | Правые задние габаритные огни: разрыв цепи | 4 |
| VOLVO_FH16_2010_OPUS_VECU | MID 144 PID 84 FMI 14 | Скорость автомобиля: неуточнённая неисправность | 4 |
| VOLVO_FH16_2010_OPUS_VECU | MID 144 PSID 212 FMI 9 | Нарушение периодичности сообщений тахографа | 4 |
| VOLVO_FH16_2010_OPUS_VECU | MID 144 PSID 25 FMI 1 | Утечка воздуха: низкий сигнал | 4 |
| VOLVO_FH16_2010_OPUS_VECU | MID 144 PPID 430 FMI 0 | Регенерация осушителя: высокий сигнал | 4 |

From server: `npx tsx src/ops/prepareSharedDtcEditorial.ts data/dtc-editorial/volvo-ishift-d6b-d16-cards.json`. Regression uses actual decoder and verifies observation inventory separately.
