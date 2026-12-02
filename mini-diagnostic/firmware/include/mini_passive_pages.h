#pragma once
#include "mini_passive_authenticated.h"

// Final isolated-window download only. No driver, heartbeat or bus access.
// Serialized owner; allocate outside a small ESP task stack.
namespace MiniPassive { namespace PassivePages {
constexpr std::size_t payload=14,pageSize=20;
constexpr uint32_t totalMs=15000,idleMs=1000;
using Page=std::array<uint8_t,pageSize>;
class Store {
public:
    Store()=default;
    Store(const Store&)=delete;
    Store& operator=(const Store&)=delete;
    ~Store(){close();}
    bool load(AuthenticatedWindow::Packet& source,uint32_t now){
        if(used_){source.clear();close();return false;}
        used_=true;
        const auto n=source.size;
        if(n<=AuthenticatedWindow::header+AuthenticatedWindow::tagSize||n>source.bytes.size()){
            source.clear();return false;
        }
        const auto& b=source.bytes;
        const std::size_t len=(std::size_t(b[6])<<8)|b[7];
        const bool can=b[3]==1||b[3]==3;
        const bool kl=b[3]==2;
        if(b[0]!=0x54||b[1]!=0x50||b[2]!=1||b[5]!=0||
           (!can&&!kl)||(can&&b[4]!=1)||(kl&&b[4]!=2)||!len||
           len>(can?LocalCapture::maxCan:LocalCapture::maxKline)||
           n!=AuthenticatedWindow::header+len+AuthenticatedWindow::tagSize){
            source.clear();return false;
        }
        packet_=source;source.clear();started_=last_=now;active_=true;return true;
    }
    bool tick(uint32_t now){
        if(!active_)return false;
        if(uint32_t(now-started_)>=totalMs||uint32_t(now-last_)>=idleMs){close();return false;}
        return true;
    }
    bool pull(uint32_t now,const uint8_t* selector,std::size_t n,Page& out){
        out.fill(0);
        if(!tick(now)||!selector||n!=4||selector[0]!=0x50||selector[1]!=1||
            (std::size_t(selector[2])|(std::size_t(selector[3])<<8))!=index_){
            close();return false;
        }
        const auto offset=index_*payload;
        if(offset>=packet_.size){close();return false;}
        const auto remaining=packet_.size-offset;
        const auto count=remaining<payload?remaining:payload;
        out[0]=0x50;out[1]=1;out[2]=uint8_t(index_);out[3]=uint8_t(index_>>8);
        out[4]=uint8_t(count);out[5]=remaining==count?1:0;
        for(std::size_t i=0;i<count;++i)out[6+i]=packet_.bytes[offset+i];
        ++index_;last_=now;
        if(out[5])close();
        return true;
    }
    void close(){packet_.clear();active_=false;used_=true;}
private:
    AuthenticatedWindow::Packet packet_{};
    std::size_t index_=0;
    uint32_t started_=0,last_=0;
    bool used_=false,active_=false;
};
}}
