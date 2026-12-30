package ru.traksos.minidiagnostic;
import java.util.*;

public final class Routes15 {
    private Routes15(){}
    public static final class Path {
        public final String key,label,profiles,source,open,direct,tableD4,tx,rx;
        public final int mid;
        private Path(String k,String l,String p,String s,int m,String o,String shortOpen,String d4,String t,String r){
            key=k;label=l;profiles=p;source=s;mid=m;open=o;direct=shortOpen;tableD4=d4;tx=t;rx=r;
        }
        public boolean legacy(){return mid!=0;}
        public String channel(){
            return legacy() ? "J1708 · MID "+mid : (key.startsWith("A")?"18DA":"1F40")+" · "+rx.substring(6);
        }
        public String title(){return label+"  ·  "+(legacy()?"MID "+mid:"0x"+rx.substring(6));}
    }
    public static Path get(String k){
        for(Path p:ALL)if(p.key.equals(k))return p;
        throw new IllegalArgumentException("Адрес отсутствует в списке");
    }
    public static final List<Path> ALL=Collections.unmodifiableList(Arrays.asList(
        new Path("J80","Двигатель EMS","V463 V464 V465 V466 V467 V468 V578 V601 V602 V603 V604 V605 V606","BT_FM12_wrong_cable",128,"*66F_80","*66F_80","*608C00_04_D4_80_C2_80_$AC_04_C2","",""),
        new Path("J82","Коробка передач TECU","V564 V573 V574 V575 V576 V607","profile_only",130,"*66F_82","*66F_82","*608C00_04_D4_80_C2_82_$AC_04_C2","",""),
        new Path("J88","Тормоза ABS / EBS","V469 V490 V491 V492 V493 V494 V495 V496 V497 V498 V499 V500 V501 V502 V503 V504 V505 V506 V507 V508 V579 V580 V581 V582 V583 V584 V585 V586 V587 V588","V498_demo_194_empty_D4_seen",136,"*66F_88","*66F_88","*608C00_04_D4_80_C2_88_$AC_04_C2","",""),
        new Path("J8C","Приборная панель","V566 V567 V568 V569 V570 V571 V572","profile_only",140,"*66F_8C","*66F_8C","*608C00_04_D4_80_C2_8C_$AC_04_C2","",""),
        new Path("J8D","Телематический шлюз TGW","V608","profile_only",141,"*66F_8D","*66F_8D","*608C00_04_D4_80_C2_8D_$AC_04_C2","",""),
        new Path("J8E","Volvo Link","V609","profile_only",142,"*66F_8E","*66F_8E",null,"",""),
        new Path("J90","Управление автомобилем VECU","V610 V611","profile_only",144,"*66F_90","*66F_90","*608C00_04_D4_80_C2_90_$AC_04_C2","",""),
        new Path("J92","Климат","V612","profile_only",146,"*66F_92","*66F_92","*608C00_04_D4_80_C2_92_$AC_04_C2","",""),
        new Path("J96","Пневмоподвеска ECS","V473 V474 V475 V476 V477 V478 V479 V509 V510 V511 V512 V513 V514 V515 V516 V517 V518 V519 V520 V521 V522 V523 V524 V525 V526 V527 V528 V529 V530 V531 V532 V533 V534 V535 V536 V537 V538 V539 V540 V541 V542 V543 V544 V545 V546 V547 V548 V549 V551 V552 V553 V554 V555 V556 V557 V558 V559 V560 V561 V562 V563 V613","profile_only",150,"*66F_96","*66F_96","*608C00_04_D4_80_C2_96_$AC_04_C2","",""),
        new Path("JA3","Иммобилайзер","V614 V615","V615_demo_194_empty",163,"*66F_A3","*66F_A3",null,"",""),
        new Path("JA6","Давление в шинах","V616","profile_only",166,"*66F_A6","*66F_A6","*608C00_04_D4_80_C2_A6_$AC_04_C2","",""),
        new Path("JAB","Дисплей приборов 98","V565","V565_independent_catalog_match",171,"*66F_AB","*66F_AB",null,"",""),
        new Path("JB3","Шлюз FMS","V617 V618","profile_only",179,"*66F_B3","*66F_B3","*608C00_04_D4_80_C2_B3_$AC_04_C2","",""),
        new Path("JB8","Подруливание RAS","V589 V619","profile_only",184,"*66F_B8","*66F_B8","*608C00_04_D4_80_C2_B8_$AC_04_C2","",""),
        new Path("JB9","Подготовка воздуха APM","V590","profile_only",185,"*66F_B9","*66F_B9","*608C00_04_D4_80_C2_B9_$AC_04_C2","",""),
        new Path("JCB","FMS / TTU / TESP","V620","profile_only",203,"*66F_CB","*66F_CB",null,"",""),
        new Path("JCC","Смена полосы LCS","","wiring_index_only",204,"*66F_CC","*66F_CC",null,"",""),
        new Path("JCE","Радио","","wiring_index_only",206,"*66F_CE","*66F_CE","*608C00_04_D4_80_C2_CE_$AC_04_C2","",""),
        new Path("JD6","Сигнализация","V621 V622","profile_only",214,"*66F_D6","*66F_D6","*608C00_04_D4_80_C2_D6_$AC_04_C2","",""),
        new Path("JD8","Освещение LCM","V623 V624","profile_only",216,"*66F_D8","*66F_D8","*608C00_04_D4_80_C2_D8_$AC_04_C2","",""),
        new Path("JDB","Радар ACC","V625","profile_only",219,"*66F_DB","*66F_DB","*608C00_04_D4_80_C2_DB_$AC_04_C2","",""),
        new Path("JDC","Тахограф","V626 V627","profile_only",220,"*66F_DC","*66F_DC","*608C00_04_D4_80_C2_DC_$AC_04_C2","",""),
        new Path("JDE","Ретардер","V628","profile_only",222,"*66F_DE","*66F_DE","*608C00_04_D4_80_C2_DE_$AC_04_C2","",""),
        new Path("JDF","Селектор КПП","V629 V630","profile_only",223,"*66F_DF","*66F_DF","*608C00_04_D4_80_C2_DF_$AC_04_C2","",""),
        new Path("JE7","Телефон","V631","profile_only",231,"*66F_E7","*66F_E7","*608C00_04_D4_80_C2_E7_$AC_04_C2","",""),
        new Path("JE8","Подушки SRS","V632","V632_demo_194_timeout",232,"*66F_E8","*66F_E8","*608C00_04_D4_80_C2_E8_$AC_04_C2","",""),
        new Path("JE9","Дозирование SCR","V633 V634 V635","catalog_SCR_only_conditional_mid",233,"*66F_E9","*66F_E9",null,"",""),
        new Path("JEA","Центральная часть приборов","","vehicle98_alternate_no_profile",234,"*66F_EA","*66F_EA",null,"",""),
        new Path("JEE","Помощь водителю DACU","","wiring_index_only",238,"*66F_EE","*66F_EE",null,"",""),
        new Path("JF8","Контроль полосы LKS","","wiring_index_only",248,"*66F_F8","*66F_F8",null,"",""),
        new Path("JF9","Надстройка BBM","V636 V637","profile_only",249,"*66F_F9","*66F_F9","*608C00_04_D4_80_C2_F9_$AC_04_C2","",""),
        new Path("JFA","Кнопки руля","V638","profile_only",250,"*66F_FA","*66F_FA","*608C00_04_D4_80_C2_FA_$AC_04_C2","",""),
        new Path("A10","EMS · Двигатель ECM","V439 V440 V441 V442","adapter_opening_only",0,"*668_1_500_18DA10F2_18DAF210_000_18DA10F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA10F2_18DAF210_000_0_19_02_FF#",null,"18DA10F2","18DAF210"),
        new Path("A11","ACM · Нейтрализация выхлопа","V434 V435 V470 V471","catalog_calculation",0,"*668_1_500_18DA11F2_18DAF211_000_18DA11F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA11F2_18DAF211_000_0_19_02_FF#",null,"18DA11F2","18DAF211"),
        new Path("A18","TECU · Коробка передач","V460 V461","catalog_calculation",0,"*668_1_500_18DA18F2_18DAF218_000_18DA18F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA18F2_18DAF218_000_0_19_02_FF#",null,"18DA18F2","18DAF218"),
        new Path("A20","CCIOM · Центральный модуль шасси","V483","catalog_calculation",0,"*668_1_500_18DA20F2_18DAF220_000_18DA20F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA20F2_18DAF220_000_0_19_02_FF#",null,"18DA20F2","18DAF220"),
        new Path("A21","FCIOM · Передний модуль шасси","V550","catalog_calculation",0,"*668_1_500_18DA21F2_18DAF221_000_18DA21F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA21F2_18DAF221_000_0_19_02_FF#",null,"18DA21F2","18DAF221"),
        new Path("A22","RCIOM · Задний модуль шасси","V459","catalog_calculation",0,"*668_1_500_18DA22F2_18DAF222_000_18DA22F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA22F2_18DAF222_000_0_19_02_FF#",null,"18DA22F2","18DAF222"),
        new Path("A23","APM · Подготовка воздуха","V437","catalog_calculation",0,"*668_1_500_18DA23F2_18DAF223_000_18DA23F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA23F2_18DAF223_000_0_19_02_FF#",null,"18DA23F2","18DAF223"),
        new Path("A24","VMCU · Центральный блок автомобиля","V462","catalog_calculation",0,"*668_1_500_18DA24F2_18DAF224_000_18DA24F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA24F2_18DAF224_000_0_19_02_FF#",null,"18DA24F2","18DAF224"),
        new Path("A25","TPM · Контроль давления в шинах","V598","catalog_calculation",0,"*668_1_500_18DA25F2_18DAF225_000_18DA25F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA25F2_18DAF225_000_0_19_02_FF#",null,"18DA25F2","18DAF225"),
        new Path("A26","WRG · Беспроводное управление","V600","catalog_calculation",0,"*668_1_500_18DA26F2_18DAF226_000_18DA26F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA26F2_18DAF226_000_0_19_02_FF#",null,"18DA26F2","18DAF226"),
        new Path("A28","EBS · Электронные тормоза","V444 V445","adapter_opening_only",0,"*668_1_500_18DA28F2_18DAF228_000_18DA28F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA28F2_18DAF228_000_0_19_02_FF#",null,"18DA28F2","18DAF228"),
        new Path("A30","FAS · Рулевое управление передней осью","V446","catalog_calculation",0,"*668_1_500_18DA30F2_18DAF230_000_18DA30F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA30F2_18DAF230_000_0_19_02_FF#",null,"18DA30F2","18DAF230"),
        new Path("A40","CIOM · Входы и выходы кабины","V484","catalog_calculation",0,"*668_1_500_18DA40F2_18DAF240_000_18DA40F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA40F2_18DAF240_000_0_19_02_FF#",null,"18DA40F2","18DAF240"),
        new Path("A41","TGW · Телематика","V597","catalog_calculation",0,"*668_1_500_18DA41F2_18DAF241_000_18DA41F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA41F2_18DAF241_000_0_19_02_FF#",null,"18DA41F2","18DAF241"),
        new Path("A50","DACU · Помощь водителю","V485 V487","catalog_calculation",0,"*668_1_500_18DA50F2_18DAF250_000_18DA50F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA50F2_18DAF250_000_0_19_02_FF#",null,"18DA50F2","18DAF250"),
        new Path("A51","LPOS · Контроль полосы","V453 V455","catalog_calculation",0,"*668_1_500_18DA51F2_18DAF251_000_18DA51F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA51F2_18DAF251_000_0_19_02_FF#",null,"18DA51F2","18DAF251"),
        new Path("A52","FLS · Передний датчик обзора","V447 V449","catalog_calculation",0,"*668_1_500_18DA52F2_18DAF252_000_18DA52F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA52F2_18DAF252_000_0_19_02_FF#",null,"18DA52F2","18DAF252"),
        new Path("A53","SRS · Пассивная безопасность","V595","catalog_calculation",0,"*668_1_500_18DA53F2_18DAF253_000_18DA53F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA53F2_18DAF253_000_0_19_02_FF#",null,"18DA53F2","18DAF253"),
        new Path("A60","HMIIOM · Органы управления и индикация","V451","catalog_calculation",0,"*668_1_500_18DA60F2_18DAF260_000_18DA60F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA60F2_18DAF260_000_0_19_02_FF#",null,"18DA60F2","18DAF260"),
        new Path("A61","IC · Приборная панель","V452","catalog_calculation",0,"*668_1_500_18DA61F2_18DAF261_000_18DA61F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA61F2_18DAF261_000_0_19_02_FF#",null,"18DA61F2","18DAF261"),
        new Path("A62","SID · Дополнительный дисплей","V594","catalog_calculation",0,"*668_1_500_18DA62F2_18DAF262_000_18DA62F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA62F2_18DAF262_000_0_19_02_FF#",null,"18DA62F2","18DAF262"),
        new Path("A63","VS · Видеокоммутатор","V599","catalog_calculation",0,"*668_1_500_18DA63F2_18DAF263_000_18DA63F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA63F2_18DAF263_000_0_19_02_FF#",null,"18DA63F2","18DAF263"),
        new Path("A80","AUDIO · Аудиосистема","V481","catalog_calculation",0,"*668_1_500_18DA80F2_18DAF280_000_18DA80F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA80F2_18DAF280_000_0_19_02_FF#",null,"18DA80F2","18DAF280"),
        new Path("A82","SEM · Сервис и мультимедиа","V593","catalog_calculation",0,"*668_1_500_18DA82F2_18DAF282_000_18DA82F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA82F2_18DAF282_000_0_19_02_FF#",null,"18DA82F2","18DAF282"),
        new Path("A98","CCM · Климат","V438","catalog_calculation",0,"*668_1_500_18DA98F2_18DAF298_000_18DA98F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DA98F2_18DAF298_000_0_19_02_FF#",null,"18DA98F2","18DAF298"),
        new Path("AA0","DDM · Дверь водителя","V489","catalog_calculation",0,"*668_1_500_18DAA0F2_18DAF2A0_000_18DAA0F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DAA0F2_18DAF2A0_000_0_19_02_FF#",null,"18DAA0F2","18DAF2A0"),
        new Path("AA1","PDM · Дверь пассажира","V592","catalog_calculation",0,"*668_1_500_18DAA1F2_18DAF2A1_000_18DAA1F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DAA1F2_18DAF2A1_000_0_19_02_FF#",null,"18DAA1F2","18DAF2A1"),
        new Path("AA2","LECM · Бытовое оборудование кабины","V577","catalog_calculation",0,"*668_1_500_18DAA2F2_18DAF2A2_000_18DAA2F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DAA2F2_18DAF2A2_000_0_19_02_FF#",null,"18DAA2F2","18DAF2A2"),
        new Path("AC0","ALARM · Охранная сигнализация","V480","catalog_calculation",0,"*668_1_500_18DAC0F2_18DAF2C0_000_18DAC0F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DAC0F2_18DAF2C0_000_0_19_02_FF#",null,"18DAC0F2","18DAF2C0"),
        new Path("AE6","BBM · Надстройка","V482","catalog_calculation",0,"*668_1_500_18DAE6F2_18DAF2E6_000_18DAE6F2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DAE6F2_18DAF2E6_000_0_19_02_FF#",null,"18DAE6F2","18DAF2E6"),
        new Path("AEE","TACHO · Тахограф","V596","catalog_calculation",0,"*668_1_500_18DAEEF2_18DAF2EE_000_18DAEEF2_02_3E_00_00_00_00_00_00_050_22_F1_91#","*668_1_500_18DAEEF2_18DAF2EE_000_0_19_02_FF#",null,"18DAEEF2","18DAF2EE"),
        new Path("B10","EMS · Двигатель ECM","V443","CN111984304B_table2",0,"*668_1_500_1F4110F2_1F40F210_000_0_22_F1_81#","*668_1_500_1F4110F2_1F40F210_000_0_19_02_FF#",null,"1F4110F2","1F40F210"),
        new Path("B11","ACM · Нейтрализация выхлопа · A","V436 V472","CN111984304B_0056_and_FC",0,"*668_1_500_1F4111F2_1F40F211_000_0_22_F1_81#","*668_1_500_1F4111F2_1F40F211_000_0_19_02_FF#",null,"1F4111F2","1F40F211"),
        new Path("B11b","ACM · Нейтрализация выхлопа · B","V436 V472","CN111984304B_table2_request_only",0,"*668_1_500_1F4011F2_1F40F211_000_0_22_F1_81#","*668_1_500_1F4011F2_1F40F211_000_0_19_02_FF#",null,"1F4011F2","1F40F211"),
        new Path("B50","DACU · Помощь водителю","V486 V488","hypothesis",0,"*668_1_500_1F4150F2_1F40F250_000_0_22_F1_81#","*668_1_500_1F4150F2_1F40F250_000_0_19_02_FF#",null,"1F4150F2","1F40F250"),
        new Path("B51","LPOS · Контроль полосы","V454 V456","hypothesis",0,"*668_1_500_1F4151F2_1F40F251_000_0_22_F1_81#","*668_1_500_1F4151F2_1F40F251_000_0_19_02_FF#",null,"1F4151F2","1F40F251"),
        new Path("B52","FLS · Передний датчик обзора","V448 V450","hypothesis",0,"*668_1_500_1F4152F2_1F40F252_000_0_22_F1_81#","*668_1_500_1F4152F2_1F40F252_000_0_19_02_FF#",null,"1F4152F2","1F40F252")));
}
