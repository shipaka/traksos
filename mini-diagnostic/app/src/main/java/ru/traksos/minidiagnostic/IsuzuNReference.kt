package ru.traksos.minidiagnostic

// Bulletin-specific service observations, not a universal P-code dictionary.
internal object IsuzuNReference {
    val entries = listOf(
        TruckBulletinCode(BulletinFamily.ISUZU_N_4HK1_ECM_NA,"P0401","2016 MY, 4HK1: бюллетень V1602 фиксирует ошибку калибровки контроля EGR. Проверить применимость кампании по VIN и версию ECM; не менять клапан только по коду.","https://static.nhtsa.gov/odi/tsbs/2016/MC-10183884-9999.pdf"),
        TruckBulletinCode(BulletinFamily.ISUZU_N_4HK1_ECM_NA,"U0106","2011–2018 MY: потеря связи с GPCM. Проверить влагу и повреждения в разъёмах E-64/E-65 и жгуте свечей накаливания по руководству.","https://static.nhtsa.gov/odi/tsbs/2019/MC-10162991-9999.pdf"),
        TruckBulletinCode(BulletinFamily.ISUZU_N_4HK1_ECM_NA,"P20C9","2011 MY, 4HK1 SCR: сопутствующий код ECM при P2201, P2206 или P2207 в DEFCM. Сначала исследовать исходные коды DCU; это не отдельное подтверждение отказа ECM.","https://static.nhtsa.gov/odi/tsbs/2014/SB-10056376-6665.pdf"),
        TruckBulletinCode(BulletinFamily.ISUZU_N_4HK1_DCU_NA,"P20EE","2016–2019 MY, 4HK1: снижена эффективность нейтрализации NOx. При отсутствии дефекта после штатной диагностики проверить калибровку DCU по SB18-L-002C; программирование только по процедуре изготовителя.","https://static.nhtsa.gov/odi/tsbs/2024/MC-11001117-0001.pdf"),
        TruckBulletinCode(BulletinFamily.ISUZU_N_4HK1_DCU_NA,"P2201","2011 MY, 4HK1 SCR: код упомянут в бюллетене V1403 при возможном внутреннем отказе датчика NOx №1. Проверить по заводской карте DTC; сам код не доказывает неисправность датчика. При этом ECM может записать P20C9.","https://static.nhtsa.gov/odi/tsbs/2014/SB-10056376-6665.pdf"),
        TruckBulletinCode(BulletinFamily.ISUZU_N_4HK1_DCU_NA,"P2206","2011 MY, 4HK1 SCR: код упомянут в бюллетене V1403 при возможном внутреннем отказе датчика NOx №1. Проверить по заводской карте DTC; сам код не доказывает неисправность датчика. При этом ECM может записать P20C9.","https://static.nhtsa.gov/odi/tsbs/2014/SB-10056376-6665.pdf"),
        TruckBulletinCode(BulletinFamily.ISUZU_N_4HK1_DCU_NA,"P2207","2011 MY, 4HK1 SCR: код упомянут в бюллетене V1403 при возможном внутреннем отказе датчика NOx №1. Проверить по заводской карте DTC; сам код не доказывает неисправность датчика. При этом ECM может записать P20C9.","https://static.nhtsa.gov/odi/tsbs/2014/SB-10056376-6665.pdf"),
        TruckBulletinCode(BulletinFamily.ISUZU_N_4HK1_DCU_NA,"P1490","2011 MY, 4HK1 SCR: код упомянут в бюллетене V1403 при возможном внутреннем отказе датчика NOx №1. Проверить по заводской карте DTC; сам код не доказывает неисправность датчика.","https://static.nhtsa.gov/odi/tsbs/2014/SB-10056376-6665.pdf"),
        TruckBulletinCode(BulletinFamily.ISUZU_N_4HK1_DCU_NA,"P2000","2011 MY, 4HK1 SCR: код упомянут в бюллетене V1403 при возможном внутреннем отказе датчика NOx №1. Проверить по заводской карте DTC; сам код не доказывает неисправность датчика.","https://static.nhtsa.gov/odi/tsbs/2014/SB-10056376-6665.pdf")
    )
}
