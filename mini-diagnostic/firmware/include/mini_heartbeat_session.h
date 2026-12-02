#pragma once
#include "mini_auth_transcript.h"

// Portable heartbeat-only reference. A signer must bind the supplied header to
// a fresh session key; no physical I/O or generic command frames.
namespace MiniHeartbeat {
using Header=std::array<uint8_t,7>;
using Frame=std::array<uint8_t,39>;
static constexpr char domain[]="TRAKSOS-MINI-HEARTBEAT-V1";
inline Header header(uint8_t direction,uint32_t seq){
    return {{1,direction,1,uint8_t(seq>>24),uint8_t(seq>>16),uint8_t(seq>>8),uint8_t(seq)}};
}
class Session {
public:
    explicit Session(bool phone,uint32_t now):phone_(phone),started_(now),lastRx_(now),lastClock_(now){}
    Session(const Session&)=delete;
    Session& operator=(const Session&)=delete;
    void close(){active_=false;}
    bool tick(uint32_t now){
        if(!active_)return false;
        // Unsigned elapsed time handles timer rollover; backward jumps fail closed.
        if(uint32_t(now-lastClock_)>=0x80000000u || uint32_t(now-started_)>=60000u ||
           uint32_t(now-lastRx_)>=2000u){close();return false;}
        lastClock_=now;return true;
    }
    template<class Sign>
    bool next(uint32_t now,Sign sign,Frame& out){
        out.fill(0);
        if(!tick(now)||sent_==0xffffffffu){close();return false;}
        const auto h=header(phone_?1:2,sent_+1);
        MiniAuth::Tag tag{};
        if(!sign(h,tag)){close();return false;}
        for(std::size_t i=0;i<h.size();++i)out[i]=h[i];
        for(std::size_t i=0;i<tag.size();++i)out[h.size()+i]=tag[i];
        ++sent_;return true;
    }
    template<class Sign>
    bool accept(uint32_t now,const Frame& in,Sign sign){
        if(!tick(now)||received_==0xffffffffu){close();return false;}
        const auto h=header(phone_?2:1,received_+1);
        for(std::size_t i=0;i<h.size();++i)if(in[i]!=h[i]){close();return false;}
        MiniAuth::Tag expected{},actual{};
        for(std::size_t i=0;i<actual.size();++i)actual[i]=in[h.size()+i];
        if(!sign(h,expected)||!MiniAuth::equalTag(expected,actual)){close();return false;}
        ++received_;lastRx_=now;return true;
    }
private:
    bool phone_,active_=true;
    uint32_t started_,lastRx_,lastClock_,sent_=0,received_=0;
};
}
