# Hino A09C / ABS / AISIN — редакторский пакет 09.12.2026

120 исходных OEM DTC: A09C ENGINE CONTROL — 60; A09C VEHICLE CONTROL — 12; HYDRAULIC ABS BRAKE ACTUATOR — 37; AISIN 450-43LE TCM — 11. 10 сервисных наблюдений ABS и 41 измерительное наблюдение сохраняются вне обычных карточек. Редакции DN01/DN02 и TR04 различаются. Псевдоним 31 не определяет C1401/C1405. Конфликт сопротивлений AISIN, единицы датчика топлива A09C и неопределённый физический уровень U110A не превращены в нормы.

## Исправление импорта без повышения уровня доверия
- hino-a09c-2008-20261207.json: origin 137→116 (лимит 120). Исходный origin: A09C workshop manual HTML transcription; selected factual Russian labels and measurement observations, not visually verified original PDF
- hino-abs-transmission-20261207.json: origin 147→119 (лимит 120). Исходный origin: Hino workshop manual factual labels (public HTML transcription), two official Hino bulletins visually checked; staged, not approved for publication
Только records: evidence candidate_html_transcription → candidate, точное исходное значение сохранено в source_evidence, в RU/EN карточках указан статус HTML. Все остальные данные и наблюдения сохранены. Это не независимая OEM-проверка. Нет подтверждённых распиновок, норм, VIN-применимости, прав на публикацию, активных процедур или публикации. #394/#432, обязательный CI.
