#include "mini_ble_kline.h"
#include <cassert>
#include <string>
#include <vector>
int main(){
    MiniBleKline::Sample s;assert(s.load());
    std::vector<uint8_t> bytes;
    for(uint8_t i=0;i<MiniBleKline::maxPages;++i){
        uint8_t cmd[]={0x4b,1,i,0};
        MiniBleKline::Page p{};assert(s.select(cmd,sizeof(cmd),p));
        assert(p[2]==i&&p[4]>=1&&p[4]<=14);
        bytes.insert(bytes.end(),p.begin()+6,p.begin()+6+p[4]);
        if(p[5])break;
    }
    assert(bytes.size()>=8);
    assert(bytes[0]==0x4b&&bytes[1]==0x4c&&bytes[2]==1&&bytes[3]==0);
    const size_t n=bytes[4]|(size_t(bytes[5])<<8);
    assert(bytes.size()==n+8);
    assert(std::string(bytes.begin()+6,bytes.end()-2)=="KLINE1 2 0 0 0\n0 81F1\n10 105ADC81F1105ADC\n");
    assert(MiniCanEnvelope::crc(bytes.data(),bytes.size()-2)==(bytes[bytes.size()-2]|(uint16_t(bytes.back())<<8)));
    MiniBleKline::Page p{};uint8_t cmd[]={0x57,1,0,0};assert(!s.select(cmd,4,p));
}
