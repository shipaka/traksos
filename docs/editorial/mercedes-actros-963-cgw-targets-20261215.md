# Actros BM963: дополнительные адресаты сообщений CGW

Daimler WIS AD00.19-W-5003-07H, A2 CGW. Выпуск ограничен BM963. Отдельно обычная потеря обмена, тайм-аут FleetBoard и нарушение обмена с одним из нескольких возможных ЭБУ. EBFEFF в другом ЭБУ не подменять кодом A2. Рисунок функциональный. Не указывать распиновку, адреса шины, трассу, норму или артикул без подтверждения.

| Код | Группа | Затронутый адресат | Внутренняя карта |
|---|---|---|---|
| 0AFFFF | timeout | A15 · радар | A2 CGW |
| 11FFFF | timeout | A43 · MSF | mercedes-actros-mp4-cabin-interface-a43-msf |
| 14FFFF | timeout | S1 · EIS | A2 CGW |
| 18FFFF | timeout | A34 · ASA | actros-asa-location-a34 |
| 1AFFFF | timeout | A13 · ITH | A2 CGW |
| 24FFFF | timeout | A14 · IAC | A2 CGW |
| 33FFFF | timeout | A40 · SRS | A2 CGW |
| 60FFFF | timeout | A33 · BESO | actros-963-start-charge-beso |
| 62FFFF | timeout | A73 · APS | A2 CGW |
| CCFFFF | timeout | A16 · дверь водителя | A2 CGW |
| CDFFFF | timeout | A17 · дверь пассажира | A2 CGW |
| DDFFFF | wait | A30 · FleetBoard | A2 CGW |
| EBFEFF | multi | EBS или ABS | A2 CGW |
| EFFEFF | multi | RCM или CCM | A2 CGW |
| F3FEFF | timeout | B66 · SAS | actros-asa-location-b66 |
| F7FEFF | timeout | A1 · ICUC | mercedes-actros-mp4-cabin-interface-a1-icuc |
| F9FEFF | timeout | A12b · HVAC | mercedes-actros-mp4-hvac-a12b-panel |
