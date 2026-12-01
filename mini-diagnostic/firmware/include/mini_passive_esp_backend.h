#pragma once
// Compile-time gated engineering candidate; not included by either BLE image.
// Requires a separately reviewed isolated fixture, independent hardware TX
// inhibit and watchdog. No default pins, timing, power or route implementation.
#if defined(MINI_REVIEWED_TWAI_CAPTURE) && defined(MINI_REVIEWED_KLINE_RX)
#include "mini_passive_runner.h"
#include <driver/twai.h>
#include <driver/uart.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>

namespace MiniPassive {
struct CanConfig {
    gpio_num_t disconnectedTx;
    gpio_num_t rx;
    twai_timing_config_t timing;
};
struct KlineConfig {
    uart_port_t port;
    int rx;
    int baud;
};
// The board-specific implementation must read independent feedback. None
// exists in this repository yet. Never infer it from output register values.
class Fixture {
public:
    virtual ~Fixture()=default;
    virtual bool evidence(Evidence& out)=0;
    virtual bool canConfig(Route route,CanConfig& out)=0;
    virtual bool klineConfig(KlineConfig& out)=0;
    virtual bool selectRxOnly(Route route)=0;
    // Establish a verified end boundary without losing in-flight data.
    virtual bool isolateAtBoundary(bool& verified)=0;
    virtual void forceOff()=0;
};
class EspRxBackend final:public RxBackend {
public:
    explicit EspRxBackend(Fixture& fixture):fixture_(fixture){}
    EspRxBackend(const EspRxBackend&)=delete;
    EspRxBackend& operator=(const EspRxBackend&)=delete;
    ~EspRxBackend() override{emergencyOff();}
    bool evidence(Evidence& out)override{return fixture_.evidence(out);}
    bool startReceive(Route route,Counters& initial)override{
        initial=Counters{};
        Evidence e{};
        if(poisoned_||canInstalled_||uartInstalled_||!fixture_.evidence(e)||
           !safe(e)||!e.allPathsOff||e.observedPath!=Route::Off)return false;
        bool ok=false;
        if(route==Route::Iso11992||route==Route::Iso11898){
            CanConfig config{};
            if(!fixture_.canConfig(route,config)||config.disconnectedTx==config.rx)return false;
            twai_general_config_t general=TWAI_GENERAL_CONFIG_DEFAULT(config.disconnectedTx,config.rx,TWAI_MODE_LISTEN_ONLY);
            general.tx_queue_len=0;general.rx_queue_len=64;
            twai_filter_config_t filter=TWAI_FILTER_CONFIG_ACCEPT_ALL();
            if(twai_driver_install(&general,&config.timing,&filter)!=ESP_OK)return false;
            canInstalled_=true;
            if(twai_start()==ESP_OK){canRunning_=true;ok=true;}
        }else if(route==Route::Kline){
            KlineConfig config{};
            if(!fixture_.klineConfig(config)||(config.port!=UART_NUM_1&&config.port!=UART_NUM_2)||
               config.rx<0||config.baud<=0)return false;
            port_=config.port;
            uart_config_t uart{};
            uart.baud_rate=config.baud;uart.data_bits=UART_DATA_8_BITS;
            uart.parity=UART_PARITY_DISABLE;uart.stop_bits=UART_STOP_BITS_1;
            uart.flow_ctrl=UART_HW_FLOWCTRL_DISABLE;uart.source_clk=UART_SCLK_APB;
            if(uart_driver_install(port_,1024,0,64,&events_,0)!=ESP_OK)return false;
            uartInstalled_=true;
            ok=events_&&uart_param_config(port_,&uart)==ESP_OK&&
                uart_set_pin(port_,UART_PIN_NO_CHANGE,config.rx,UART_PIN_NO_CHANGE,UART_PIN_NO_CHANGE)==ESP_OK;
        }
        if(!ok||!fixture_.selectRxOnly(route)||!fixture_.evidence(e)||!safe(e)||
           e.allPathsOff||e.observedPath!=route||!counters(initial)||
           initial.errors||initial.missed||initial.overrun||initial.pending){
            emergencyOff();return false;
        }
        return true;
    }
    bool counters(Counters& out)override{
        out=Counters{};
        if(canRunning_){
            twai_status_info_t s{};
            if(twai_get_status_info(&s)!=ESP_OK||s.state!=TWAI_STATE_RUNNING)return false;
            out.missed=s.rx_missed_count;out.overrun=s.rx_overrun_count;
            out.errors=s.bus_error_count;out.pending=s.msgs_to_rx;return true;
        }
        if(uartInstalled_){
            if(!uartEvents())return false;
            size_t pending=0;
            if(uart_get_buffered_data_len(port_,&pending)!=ESP_OK||pending>UINT32_MAX)return false;
            out.pending=static_cast<uint32_t>(pending);return true;
        }
        return false;
    }
    bool poll(Read& out)override{
        out=Read{};
        if(canRunning_){
            twai_message_t msg{};
            const auto result=twai_receive(&msg,0);
            if(result==ESP_ERR_TIMEOUT)return true;
            if(result!=ESP_OK||msg.rtr||msg.data_length_code<1||msg.data_length_code>8)return false;
            out.kind=ReadKind::Can;out.identifier=msg.identifier;out.extended=msg.extd;
            out.count=msg.data_length_code;
            for(unsigned i=0;i<out.count;++i)out.bytes[i]=msg.data[i];
            return true;
        }
        if(uartInstalled_){
            if(!uartEvents())return false;
            const int n=uart_read_bytes(port_,out.bytes.data(),out.bytes.size(),0);
            if(n<0||static_cast<size_t>(n)>out.bytes.size())return false;
            if(n){out.kind=ReadKind::Kline;out.count=static_cast<uint8_t>(n);}
            return uartEvents();
        }
        return false;
    }
    bool stopReceive(StopEvidence& out)override{
        out=StopEvidence{};
        bool verified=false;
        // Only a physically verified isolated cutoff can permit a result.
        if(!fixture_.isolateAtBoundary(verified)||!verified){
            emergencyOff();return false;
        }
        if(!counters(out.counters)||out.counters.pending||out.counters.errors||
           out.counters.missed||out.counters.overrun){emergencyOff();return false;}
        bool ok=true;
        if(canRunning_){
            if(twai_stop()!=ESP_OK)ok=false;
            else{
                canRunning_=false;
                twai_status_info_t s{};
                if(twai_get_status_info(&s)!=ESP_OK||s.msgs_to_rx||s.rx_missed_count||
                   s.rx_overrun_count||s.bus_error_count)ok=false;
            }
        }
        if(canInstalled_){
            if(twai_driver_uninstall()!=ESP_OK)ok=false;
            else{canInstalled_=false;canRunning_=false;}
        }
        if(uartInstalled_){
            // UART error events/remaining bytes checked after verified isolation.
            Counters last{};
            if(!counters(last)||last.pending)ok=false;
            if(uart_driver_delete(port_)!=ESP_OK)ok=false;
            else{uartInstalled_=false;events_=nullptr;}
        }
        fixture_.forceOff();
        Evidence e{};
        if(!fixture_.evidence(e)||!e.allPathsOff||e.observedPath!=Route::Off)ok=false;
        if(!ok){emergencyOff();return false;}
        out.driverStopped=true;out.cutoffVerified=true;return true;
    }
    void emergencyOff()override{
        fixture_.forceOff(); // physical off first, not dependent on driver cleanup
        if(canRunning_&&twai_stop()==ESP_OK)canRunning_=false;
        if(canInstalled_){
            if(twai_driver_uninstall()==ESP_OK){canInstalled_=false;canRunning_=false;}
            else poisoned_=true;
        }
        if(uartInstalled_){
            if(uart_driver_delete(port_)==ESP_OK){uartInstalled_=false;events_=nullptr;}
            else poisoned_=true;
        }
    }
private:
    static bool safe(const Evidence& e){
        return e.authenticated&&e.cableVerified&&e.phyReviewed&&e.supplyOk&&e.txPhysicallyBlocked;
    }
    bool uartEvents(){
        if(!events_)return false;
        uart_event_t event{};
        for(unsigned i=0;i<32;++i){
            if(xQueueReceive(events_,&event,0)!=pdTRUE)return true;
            if(event.type!=UART_DATA)return false;
        }
        return false;
    }
    Fixture& fixture_;
    uart_port_t port_=UART_NUM_1;
    QueueHandle_t events_=nullptr;
    bool canInstalled_=false,canRunning_=false,uartInstalled_=false,poisoned_=false;
};
}
#endif
