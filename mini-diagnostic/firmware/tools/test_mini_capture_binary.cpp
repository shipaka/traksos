#include "../include/mini_capture_binary.h"
#include <cassert>
#include <vector>
int main(){
    MiniCapture::Buffer b;
    uint8_t bytes[]={0,255,157,0,3,1,255,255};
    assert(b.push(10,0x18FECA03,true,bytes,8));
    std::vector<uint8_t> data;
    auto sink=[&](const uint8_t* p,size_t n){data.insert(data.end(),p,p+n);return true;};
    assert(!MiniCaptureBinary::write(b,sink));assert(data.empty());
    assert(b.seal());assert(MiniCaptureBinary::write(b,sink));
    assert(data.size()==38 && data[0]==0x54 && data[1]==0x57 && data[4]==1);
    MiniCanEnvelope::Record r;
    assert(MiniCanEnvelope::decode(data.data()+10,28,r));assert(r.identifier==0x18FECA03);
    assert(!MiniCaptureBinary::write(b,[](const uint8_t*,size_t){return false;}));
    MiniCapture::Buffer failed;failed.fail(MiniCapture::Failure::DriverLoss);failed.seal();
    data.clear();assert(!MiniCaptureBinary::write(failed,sink));assert(data.empty());
}
