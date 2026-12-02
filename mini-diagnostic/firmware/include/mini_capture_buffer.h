#pragma once
#include "mini_can_envelope.h"

// Single-owner finite observation window. Never overwrites old data.
namespace MiniCapture {
constexpr size_t capacity=128;
enum class Failure:uint8_t { None, InvalidFrame, Overflow, Clock, DriverLoss, DriverError, Aborted };
class Buffer {
    std::array<MiniCanEnvelope::Wire,capacity> rows_{};
    size_t count_=0;
    uint32_t last_=0;
    Failure failure_=Failure::None;
    bool sealed_=false;
public:
    bool fail(Failure f){if(failure_==Failure::None)failure_=f;return false;}
    bool push(uint32_t time,uint32_t id,bool extended,const uint8_t* bytes,uint8_t length) {
        if(failure_!=Failure::None)return false;
        if(sealed_)return fail(Failure::Aborted);
        if(count_==capacity)return fail(Failure::Overflow);
        if(count_&&time<last_)return fail(Failure::Clock);
        if(!bytes||length<1||length>8)return fail(Failure::InvalidFrame);
        MiniCanEnvelope::Record r;
        r.sequence=uint32_t(count_+1);r.millis=time;r.identifier=id;r.extended=extended;r.length=length;
        for(uint8_t i=0;i<length;++i)r.bytes[i]=bytes[i];
        if(!MiniCanEnvelope::encode(r,rows_[count_]))return fail(Failure::InvalidFrame);
        ++count_;last_=time;return true;
    }
    bool writable()const{return !sealed_&&failure_==Failure::None;}
    bool seal(){sealed_=true;return ready();}
    bool ready()const{return sealed_&&failure_==Failure::None;}
    Failure failure()const{return failure_;}
    size_t observed()const{return count_;}
    const MiniCanEnvelope::Wire* record(size_t i)const{
        return ready()&&i<count_?&rows_[i]:nullptr;
    }
};
}
