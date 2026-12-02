#include "mini_kline_capture.h"
#include <cassert>
#include <string>
int main(){
    MiniKline::Buffer b;
    const uint8_t a[]={0x81,0xf1},c[]={0x10,0x5a,0xdc};
    assert(b.push(0,a,sizeof(a)));assert(b.push(10,c,sizeof(c)));
    assert(!b.row(0));assert(b.seal());
    std::string text;
    assert(MiniKline::writeText(b,[&](const char* p,size_t n){text.append(p,n);return true;}));
    assert(text=="KLINE1 2 0 0 0\n0 81F1\n10 105ADC\n");
    MiniKline::Buffer lost;assert(lost.push(1,a,sizeof(a)));assert(!lost.fail(MiniKline::Failure::DriverLoss));
    assert(!lost.seal());assert(!lost.row(0));
    MiniKline::Buffer overflow;for(size_t i=0;i<MiniKline::capacity;++i)assert(overflow.push(i,a,sizeof(a)));
    assert(!overflow.push(129,a,sizeof(a)));assert(!overflow.seal());
    MiniKline::Buffer clock;assert(clock.push(2,a,sizeof(a)));assert(!clock.push(1,a,sizeof(a)));
}
