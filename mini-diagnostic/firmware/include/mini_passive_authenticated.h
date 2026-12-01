#pragma once
#include "mini_passive_export.h"
#include "mini_auth_transcript.h"

// One final bounded RX-only observation, not a command or a synthetic sample.
namespace MiniPassive { namespace AuthenticatedWindow {
constexpr std::size_t header=8,tagSize=32,maxPacket=header+LocalCapture::capacity+tagSize;
constexpr char domain[]="TRAKSOS-MINI-PASSIVE-V1";
struct Packet {
    std::array<uint8_t,maxPacket> bytes{};
    std::size_t size=0;
    void clear(){bytes.fill(0);size=0;}
};
template<class Sign>
bool seal(const LocalCapture& raw,Sign sign,Packet& out){
    out.clear();
    const bool can=raw.route==Route::Iso11992||raw.route==Route::Iso11898;
    const bool kl=raw.route==Route::Kline;
    if((!can&&!kl)||(can&&raw.format!=LocalFormat::CanBinary)||(kl&&raw.format!=LocalFormat::KlineText)||
        raw.size==0||raw.size>(can?LocalCapture::maxCan:LocalCapture::maxKline))return false;
    out.bytes[0]=0x54;out.bytes[1]=0x50;out.bytes[2]=1;
    out.bytes[3]=static_cast<uint8_t>(raw.route);out.bytes[4]=static_cast<uint8_t>(raw.format);
    out.bytes[5]=0;out.bytes[6]=uint8_t(raw.size>>8);out.bytes[7]=uint8_t(raw.size);
    for(std::size_t i=0;i<raw.size;++i)out.bytes[header+i]=raw.bytes[i];
    MiniAuth::Tag tag{};
    if(!sign(out.bytes.data(),header+raw.size,tag)){out.clear();return false;}
    for(std::size_t i=0;i<tag.size();++i)out.bytes[header+raw.size+i]=tag[i];
    out.size=header+raw.size+tagSize;return true;
}
}}
