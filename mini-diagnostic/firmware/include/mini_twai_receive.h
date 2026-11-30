#pragma once
// Isolated engineering candidate. Intentionally unavailable in default firmware.
// Do not enable until an independent electrical review and isolated bus test.
#ifdef MINI_REVIEWED_TWAI_CAPTURE
#include <driver/twai.h>
#include "mini_capture_buffer.h"
namespace MiniTwai {
class Receiver {
    bool installed_=false,running_=false;
    MiniCapture::Buffer& buffer_;
    bool check() {
        twai_status_info_t s{};
        if(twai_get_status_info(&s)!=ESP_OK||s.state!=TWAI_STATE_RUNNING)
            return buffer_.fail(MiniCapture::Failure::DriverError);
        if(s.rx_missed_count||s.rx_overrun_count)
            return buffer_.fail(MiniCapture::Failure::DriverLoss);
        if(s.bus_error_count)return buffer_.fail(MiniCapture::Failure::DriverError);
        return true;
    }
public:
    explicit Receiver(MiniCapture::Buffer& b):buffer_(b){}
    Receiver(const Receiver&)=delete;
    Receiver& operator=(const Receiver&)=delete;
    ~Receiver(){abort();}
    // Pins and timing deliberately have no defaults. No auto probing or path switching.
    bool start(gpio_num_t tx,gpio_num_t rx,const twai_timing_config_t& timing){
        if(installed_||running_||!buffer_.writable()||tx==rx)return false;
        twai_general_config_t general=TWAI_GENERAL_CONFIG_DEFAULT(tx,rx,TWAI_MODE_LISTEN_ONLY);
        general.tx_queue_len=0;general.rx_queue_len=64;
        twai_filter_config_t filter=TWAI_FILTER_CONFIG_ACCEPT_ALL();
        if(twai_driver_install(&general,&timing,&filter)!=ESP_OK)
            return buffer_.fail(MiniCapture::Failure::DriverError);
        installed_=true;
        if(twai_start()!=ESP_OK){abort();return false;}
        running_=true;if(!check()){abort();return false;}return true;
    }
    // Timestamp represents software dequeue, not hardware arrival.
    // Caller owns one bounded observation window and must stop on any false return.
    bool poll(uint32_t elapsedMs) {
        if(!running_)return false;
        if(!check()){abort();return false;}
        twai_message_t msg{};
        auto err=twai_receive(&msg,0);
        if(err==ESP_ERR_TIMEOUT){if(!check()){abort();return false;}return true;}
        if(err!=ESP_OK){buffer_.fail(MiniCapture::Failure::DriverError);abort();return false;}
        if(msg.rtr||msg.data_length_code<1||msg.data_length_code>8)
            {buffer_.fail(MiniCapture::Failure::InvalidFrame);abort();return false;}
        if(!buffer_.push(elapsedMs,msg.identifier,msg.extd,msg.data,msg.data_length_code)||!check()){abort();return false;}return true;
    }
    // A nonempty driver queue at cutoff means the finite capture is incomplete.
    bool finish(){
        if(!running_)return false;
        twai_status_info_t s{};
        if(!check()||twai_get_status_info(&s)!=ESP_OK||s.msgs_to_rx!=0)
            buffer_.fail(MiniCapture::Failure::DriverLoss);
        if(twai_stop()!=ESP_OK)buffer_.fail(MiniCapture::Failure::DriverError);
        else running_=false;
        // Last counter read after stop; no queued messages exported as complete.
        if(twai_get_status_info(&s)!=ESP_OK||s.rx_missed_count||s.rx_overrun_count||s.bus_error_count)
            buffer_.fail(MiniCapture::Failure::DriverLoss);
        if(twai_driver_uninstall()!=ESP_OK)buffer_.fail(MiniCapture::Failure::DriverError);
        else installed_=false;
        return buffer_.seal();
    }
    void abort(){
        if(!installed_)return;
        buffer_.fail(MiniCapture::Failure::Aborted);
        if(running_&&twai_stop()==ESP_OK)running_=false;
        if(twai_driver_uninstall()==ESP_OK){installed_=false;running_=false;}
    }
};
}
#endif
