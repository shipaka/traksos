#include "../include/mini_capture_buffer.h"
#include <cassert>
int main(){
    using namespace MiniCapture;
    uint8_t data[]={0,255,157,0,3,1,255,255};
    Buffer good;
    for(size_t i=0;i<capacity;++i)assert(good.push(uint32_t(i),0x18FECA03,true,data,8));
    assert(!good.record(0));assert(good.seal());
    MiniCanEnvelope::Record r;
    assert(MiniCanEnvelope::decode(good.record(127)->data(),28,r));assert(r.sequence==128);
    Buffer full;
    for(size_t i=0;i<capacity;++i)assert(full.push(uint32_t(i),0x7E8,false,data,8));
    assert(!full.push(128,0x7E8,false,data,8));assert(!full.seal());
    assert(full.failure()==Failure::Overflow&&!full.record(0));
    Buffer loss;assert(loss.push(1,0x7E8,false,data,8));loss.fail(Failure::DriverLoss);
    assert(!loss.seal()&&!loss.record(0));
    Buffer rollback;assert(rollback.push(2,0x7E8,false,data,8));assert(!rollback.push(1,0x7E8,false,data,8));
    Buffer invalid;assert(!invalid.push(1,0x800,false,data,8));
    Buffer empty;assert(empty.seal()&&empty.observed()==0&&!empty.record(0));
}
