#include "mini_passive_pages.h"
#include <cassert>
using namespace MiniPassive;
int main(){
    LocalCapture raw{};
    MiniKline::Buffer b;
    const uint8_t sample[]={1,2};
    assert(b.push(0,sample,sizeof(sample))&&b.seal()&&LocalExport::kline(&b,raw));
    auto signer=[](const uint8_t* p,std::size_t n,MiniAuth::Tag& tag){
        for(std::size_t i=0;i<n;++i)tag[i%tag.size()]^=p[i];
        return true;
    };
    AuthenticatedWindow::Packet packet{};
    assert(AuthenticatedWindow::seal(raw,signer,packet));
    const auto original=packet;
    PassivePages::Store store;
    assert(store.load(packet,0)&&packet.size==0);
    PassivePages::Page page{};
    std::size_t used=0;
    for(std::size_t i=0;used<original.size;++i){
        uint8_t selector[]={0x50,1,uint8_t(i),uint8_t(i>>8)};
        assert(store.pull(uint32_t(i),selector,4,page));
        for(std::size_t j=0;j<page[4];++j)assert(page[6+j]==original.bytes[used++]);
        assert((page[5]!=0)==(used==original.size));
    }
    assert(!store.tick(10));
    packet=original;assert(!store.load(packet,20)&&packet.size==0);
    PassivePages::Store wrong;packet=original;assert(wrong.load(packet,0));
    const uint8_t bad[]={0x50,1,1,0};
    assert(!wrong.pull(1,bad,4,page));assert(!wrong.tick(2));
    PassivePages::Store stale;packet=original;assert(stale.load(packet,0));
    assert(!stale.tick(1000));
}
