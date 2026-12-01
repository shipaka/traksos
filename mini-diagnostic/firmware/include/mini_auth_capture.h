#pragma once
#include "mini_ble_window.h"
#include "mini_ble_kline.h"
#include "mini_auth_transcript.h"

// Synthetic-only snapshots. Caller supplies a fresh session-bound HMAC signer.
// A complete packet is produced or nothing; no vehicle I/O.
namespace MiniAuthCapture {
enum class Kind:uint8_t { Can=1,Kline=2 };
constexpr std::size_t header=10,tagSize=32,maxPayload=MiniCaptureBinary::headerSize+8*MiniCanEnvelope::size,maxPacket=header+maxPayload+tagSize;
static constexpr char domain[]="TRAKSOS-MINI-CAPTURE-V1";
using Packet=std::array<uint8_t,maxPacket>;
template<class Store>
inline bool copyPages(Store& store,uint8_t magic,Packet& out,std::size_t& size){
    size=0;
    for(std::size_t index=0;index<(maxPayload+13)/14;++index){
        const uint8_t select[]={magic,1,uint8_t(index),uint8_t(index>>8)};
        std::array<uint8_t,20> page{};
        if(!store.select(select,sizeof(select),page)||page[0]!=magic||page[1]!=1||
           page[2]!=select[2]||page[3]!=select[3]||page[4]==0||page[4]>14||
           page[5]>1||(!page[5]&&page[4]!=14)||page[4]>maxPayload-size)return false;
        for(std::size_t j=0;j<page[4];++j)out[header+size++]=page[6+j];
        if(page[5])return true;
    }
    return false;
}
template<class Sign>
inline bool seal(Kind kind,uint32_t sequence,Sign sign,Packet& out,std::size_t& used){
    out.fill(0);used=0;
    if(!sequence)return false;
    std::size_t n=0;
    bool ok=false;
    if(kind==Kind::Can){
        const auto h=MiniCaptureBinary::header(8);
        for(auto byte:h)out[header+n++]=byte;
        ok=true;
        for(uint32_t i=1;i<=8;++i){
            auto record=MiniCanFragments::sample();record.sequence=i;record.millis=i*10;
            MiniCanEnvelope::Wire wire{};
            if(!MiniCanEnvelope::encode(record,wire)){ok=false;break;}
            for(auto byte:wire)out[header+n++]=byte;
        }
    }
    else if(kind==Kind::Kline){MiniBleKline::Sample s;ok=s.load()&&copyPages(s,0x4b,out,n);}
    if(!ok||!n||n>maxPayload){out.fill(0);return false;}
    out[0]=0x54;out[1]=0x41;out[2]=1;out[3]=static_cast<uint8_t>(kind);
    out[4]=uint8_t(sequence>>24);out[5]=uint8_t(sequence>>16);out[6]=uint8_t(sequence>>8);out[7]=uint8_t(sequence);
    out[8]=uint8_t(n>>8);out[9]=uint8_t(n);
    MiniAuth::Tag tag{};
    if(!sign(out.data(),header+n,tag)){out.fill(0);return false;}
    for(std::size_t i=0;i<tag.size();++i)out[header+n+i]=tag[i];
    used=header+n+tag.size();return true;
}
}
