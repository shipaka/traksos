#pragma once
// Disabled by default. Only for independently reviewed isolated RX hardware.
// RX must be logic-level from an automotive transceiver. TX MUST be physically
// disconnected, no pull-up/line initialization, no switching or bus writes.
#ifdef MINI_REVIEWED_KLINE_RX
#include <driver/uart.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include "mini_kline_capture.h"
namespace MiniKline {
class Receiver {
    Buffer& buffer_;
    uart_port_t port_;
    QueueHandle_t events_=nullptr;
    bool installed_=false;
    bool checkEvents(){
        uart_event_t event{};
        // Bounded work; any unexpected event or saturation invalidates capture.
        for(unsigned i=0;i<32;++i){
            if(xQueueReceive(events_,&event,0)!=pdTRUE)return true;
            if(event.type!=UART_DATA)return buffer_.fail(event.type==UART_FIFO_OVF||event.type==UART_BUFFER_FULL?Failure::DriverLoss:Failure::DriverError);
        }
        return buffer_.fail(Failure::DriverLoss);
    }
public:
    Receiver(Buffer& b,uart_port_t port):buffer_(b),port_(port){}
    Receiver(const Receiver&)=delete;
    Receiver& operator=(const Receiver&)=delete;
    ~Receiver(){abort();}
    // No implicit baud or pin. Use UART1/2 only, not the USB console UART0.
    bool start(int rxPin,int baud){
        if(installed_||!buffer_.writable()||(port_!=UART_NUM_1&&port_!=UART_NUM_2)||rxPin<0||baud<=0)return false;
        uart_config_t config{};
        config.baud_rate=baud;config.data_bits=UART_DATA_8_BITS;config.parity=UART_PARITY_DISABLE;
        config.stop_bits=UART_STOP_BITS_1;config.flow_ctrl=UART_HW_FLOWCTRL_DISABLE;config.source_clk=UART_SCLK_APB;
        if(uart_driver_install(port_,1024,0,64,&events_,0)!=ESP_OK)return buffer_.fail(Failure::DriverError);
        installed_=true;
        if(!events_||uart_param_config(port_,&config)!=ESP_OK||
            uart_set_pin(port_,UART_PIN_NO_CHANGE,rxPin,UART_PIN_NO_CHANGE,UART_PIN_NO_CHANGE)!=ESP_OK){
            buffer_.fail(Failure::DriverError);abort();return false;
        }
        return true;
    }
    // Timestamp is software dequeue time, not the arrival time of each byte.
    bool poll(uint32_t millis){
        if(!installed_)return false;
        if(!checkEvents()){abort();return false;}
        uint8_t bytes[chunkSize]{};
        const int n=uart_read_bytes(port_,bytes,sizeof(bytes),0);
        if(n<0){buffer_.fail(Failure::DriverError);abort();return false;}
        if((n&& !buffer_.push(millis,bytes,size_t(n)))||!checkEvents()){abort();return false;}
        return true;
    }
    bool finish(){
        if(!installed_)return false;
        size_t remaining=0;
        if(!checkEvents()||uart_get_buffered_data_len(port_,&remaining)!=ESP_OK||remaining)
            buffer_.fail(Failure::DriverLoss);
        // Software check is NOT an atomic physical cutoff. Caller must ensure
        // isolated silent bus at finish; not proof of absence of dropped bytes.
        if(uart_driver_delete(port_)!=ESP_OK){buffer_.fail(Failure::DriverError);return false;}
        installed_=false;events_=nullptr;
        return buffer_.seal();
    }
    void abort(){
        if(!installed_)return;
        buffer_.fail(Failure::Aborted);
        if(uart_driver_delete(port_)==ESP_OK){installed_=false;events_=nullptr;}
    }
};
}
#endif
