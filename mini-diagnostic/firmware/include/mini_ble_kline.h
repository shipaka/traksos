#pragma once
#include "mini_kline_capture.h"
#include "mini_can_envelope.h"

// Synthetic-only BLE v1.5 channel. No production capture or UART references.
// KL v1: magic, version, reserved, text length LE16, ASCII, CRC16 LE.
namespace MiniBleKline {
constexpr size_t maxBytes=256,payload=14,maxPages=(maxBytes+payload-1)/payload;
using Page=std::array<uint8_t,20>;
class Sample {
    std::array<uint8_t,maxBytes> bytes_{};
    size_t used_=0;
public:
    bool load(){
        used_=0;
        MiniKline::Buffer b;
        const uint8_t a[]={0x81,0xf1},c[]={0x10,0x5a,0xdc,0x81,0xf1,0x10,0x5a,0xdc};
        if(!b.push(0,a,sizeof(a))||!b.push(10,c,sizeof(c))||!b.seal())return false;
        size_t pos=6;
        if(!MiniKline::writeText(b,[&](const char* p,size_t n){
            if(n>bytes_.size()-2-pos)return false;
            for(size_t i=0;i<n;++i) {
                bytes_[pos++]=uint8_t(p[i]);
            }
            return true;
        }))return false;
        bytes_[0]=0x4b;bytes_[1]=0x4c;bytes_[2]=1;bytes_[3]=0;
        const size_t n=pos-6;bytes_[4]=uint8_t(n);bytes_[5]=uint8_t(n>>8);
        const auto crc=MiniCanEnvelope::crc(bytes_.data(),pos);
        bytes_[pos++]=uint8_t(crc);bytes_[pos++]=uint8_t(crc>>8);
        used_=pos;return true;
    }
    bool select(const uint8_t* command,size_t n,Page& out)const{
        out.fill(0);
        if(!command||n!=4||command[0]!=0x4b||command[1]!=1)return false;
        const size_t index=size_t(command[2])|(size_t(command[3])<<8);
        const size_t start=index*payload;
        if(index>=maxPages||start>=used_)return false;
        const size_t count=(used_-start<payload)?used_-start:payload;
        out[0]=0x4b;out[1]=1;out[2]=uint8_t(index);out[3]=uint8_t(index>>8);
        out[4]=uint8_t(count);out[5]=(start+count==used_)?1:0;
        for(size_t i=0;i<count;++i)out[6+i]=bytes_[start+i];
        return true;
    }
};
}
