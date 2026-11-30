#include "mini_heartbeat_session.h"
#include <cassert>
int main(){
    using namespace MiniHeartbeat;
    // State-machine fake signer, never production cryptography.
    auto sign=[](const Header& h,MiniAuth::Tag& t){
        for(std::size_t i=0;i<t.size();++i)t[i]=uint8_t(h[i%h.size()]^0x73);
        return true;
    };
    Session p(true,0),a(false,0);
    Frame first{},reply{};
    assert(p.next(1,sign,first));
    assert(first[0]==1&&first[1]==1&&first[2]==1&&first[6]==1);
    assert(a.accept(2,first,sign));
    assert(a.next(3,sign,reply)&&p.accept(3,reply,sign));
    assert(!a.accept(4,first,sign));
    assert(!a.next(5,sign,reply));
    Session b(false,0);
    first[38]^=1;assert(!b.accept(1,first,sign));
    Session c(true,0);
    assert(c.next(1999,sign,reply));assert(!c.next(2000,sign,reply));
    Session d(true,0xfffffff0u);
    assert(d.tick(1));assert(!d.tick(0));
    Session e(true,0),f(false,0);
    for(uint32_t t=1000;t<60000;t+=1000){
        assert(e.next(t,sign,first)&&f.accept(t,first,sign));
        assert(f.next(t,sign,reply)&&e.accept(t,reply,sign));
    }
    assert(!e.tick(60000));
}
