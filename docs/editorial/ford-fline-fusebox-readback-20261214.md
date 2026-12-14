# Ford Trucks F-LINE · 22 карточки предохранителей и реле

Путь в кабинете мастера: **ТехБаза → Ford Trucks → F-LINE → Предохранители кабины и освещения**. Не путать с F-MAX и не применять к другому монтажному блоку. Руководство не подтверждает здесь единый модельный год.

| Блок и проверка | Карточки · суффикс адреса | Где сверять |
| --- | --- | --- |
| Малый блок | `wiper-motor`, `heated-mirrors` | [Лист 236, печатная стр. 232](https://media.fordtrucks.com.tr/Uploads/21032025kataloglar/en/fline-usermanual-ingilizce.pdf#page=236); рисунок блока на предыдущем листе |
| Большой блок, кабина | `power-windows`, `socket-12v`, `usb-charger`, `rain-headlight`, `radio` | [Лист 233, печатная стр. 229](https://media.fordtrucks.com.tr/Uploads/21032025kataloglar/en/fline-usermanual-ingilizce.pdf#page=233) |
| Большой блок, внешние функции | `truck-parking`, `rear-fog`, `horn` | [Лист 232, печатная стр. 228](https://media.fordtrucks.com.tr/Uploads/21032025kataloglar/en/fline-usermanual-ingilizce.pdf#page=232) |

После штатного обновления сервера адрес: `https://traksos.ru/#/techbase/master/material/ford-fline-electrical-<суффикс>/r1`. Для первой проверки: [дворники](https://traksos.ru/#/techbase/master/material/ford-fline-electrical-wiper-motor/r1), [стеклоподъёмники](https://traksos.ru/#/techbase/master/material/ford-fline-electrical-power-windows/r1), [габариты тягача](https://traksos.ru/#/techbase/master/material/ford-fline-electrical-truck-parking/r1). Сверить, что F19 малой панели не смешан с большой; F75 и F76 остаются отдельными номиналами; номера F46/F48 не подставляются при поиске F-MAX. Карты описывают факты назначения и защиты, не физическую трассу; изображения и таблицы Ford не копируются и переводом руководства не являются. SHA-256 исходного PDF `5ab2898a77e1eddfa96a741e14b1aaad31cea2fca8b06b8c0f3770086d90a947`.


## Второй набор · 12 новых карт

| Монтажный блок | Карточки · суффикс адреса | Где сверять |
| --- | --- | --- |
| Большой, питание и климат | `voltage-converter`, `air-conditioner-control`, `air-conditioner-fan`, `accessory-lighting`, `windscreen-heater`, `power-output-24v` | лист 231, стр. 227; соседние реле — лист 234, J15 — лист 233 |
| Большой, свет | `cabin-interior-lighting`, `trailer-left-parking` | лист 232, стр. 228 |
| Большой, назначение контактов | `outside-accessory-contact`, `inside-accessory-contact` | лист 233, стр. 229; не распиновка |
| Большой, реле | `roof-triple-marker-relay` | лист 234, стр. 230; значение из колонки реле |
| Малый, двухрядная кабина | `double-cab-remote-fuse` | лист 236, стр. 232; только двухрядная кабина, не программирование |

Обязательные различия: F19 большого/малого блока; F37 на 24 В и F77 на 12 В; F54 прицепа и F46/F48 тягача; R22 — реле. Неподтверждённые распиновка, стороны стекла, модельный год и физический маршрут не публикуются.
