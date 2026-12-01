#pragma once
#include <array>
#include <cstddef>
#include <cstdint>
#include "mini_auth_capture.h"

namespace MiniAuthBle {
enum class Kind:uint8_t { Hello=1, AdapterProof=2, PhoneProof=3, Confirm=4, PhoneHeartbeat=5, AdapterHeartbeat=6, CanCapture=7, KlineCapture=8 };
inline std::size_t length(Kind k){
    switch(k){
        case Kind::Hello:return 48;
        case Kind::AdapterProof:return 80;
        case Kind::PhoneProof:case Kind::Confirm:return 32;
        case Kind::PhoneHeartbeat:case Kind::AdapterHeartbeat:return 39;
        case Kind::CanCapture:return MiniAuthCapture::maxPacket;
        case Kind::KlineCapture:return 92;
    }
    return 0;
}
using Frame=std::array<uint8_t,20>;
using Body=std::array<uint8_t,MiniAuthCapture::maxPacket>;
static_assert(MiniAuthCapture::maxPacket==276,"CAN bench wire size changed");
inline bool encode(Kind k,const uint8_t* body,std::size_t size,std::size_t index,Frame& out){
    out.fill(0);
    if(!body||size==0||size!=length(k)||index>=(size+15)/16)return false;
    const auto offset=index*16;
    const auto n=(size-offset<16)?size-offset:16;
    out[0]=0x41;out[1]=1;out[2]=static_cast<uint8_t>(k);out[3]=static_cast<uint8_t>(index);
    for(std::size_t i=0;i<n;++i)out[4+i]=body[offset+i];
    return true;
}
enum class State { More, Complete, Failed };
class Receiver {
public:
    Receiver(Kind k,uint32_t now):kind_(k),started_(now),last_(now){
        if(!length(k))cancel();
    }
    void cancel(){body_.fill(0);state_=State::Failed;}
    bool tick(uint32_t now){
        if(state_==State::Failed)return false;
        if(uint32_t(now-started_)>=2000u||uint32_t(now-last_)>=500u){cancel();return false;}
        return true;
    }
    State accept(const Frame& in,uint32_t now){
        if(state_!=State::More||!tick(now)){cancel();return state_;}
        const auto size=length(kind_);
        const auto offset=index_*16;
        const auto n=(size-offset<16)?size-offset:16;
        if(in[0]!=0x41||in[1]!=1||in[2]!=static_cast<uint8_t>(kind_)||in[3]!=index_){
            cancel();return state_;
        }
        for(std::size_t i=4+n;i<in.size();++i)if(in[i]){cancel();return state_;}
        for(std::size_t i=0;i<n;++i)body_[offset+i]=in[4+i];
        ++index_;last_=now;
        if(index_==(size+15)/16)state_=State::Complete;
        return state_;
    }
    bool take(uint32_t now,Body& out,std::size_t& size){
        out.fill(0);size=0;
        if(state_!=State::Complete||!tick(now)){cancel();return false;}
        out=body_;size=length(kind_);cancel();return true;
    }
private:
    Kind kind_;
    uint32_t started_,last_;
    std::size_t index_=0;
    Body body_{};
    State state_=State::More;
};
}
