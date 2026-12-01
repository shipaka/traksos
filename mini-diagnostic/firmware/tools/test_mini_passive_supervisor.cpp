#include "mini_passive_supervisor.h"
#include <cassert>
using namespace MiniPassive;
static Evidence off(){return {true,true,true,true,true,true,Route::Off};}
static Evidence on(Route r){auto e=off();e.allPathsOff=false;e.observedPath=r;return e;}
static const Counters clean{0,0,0,0};
static void enter(Supervisor& s,Route r){
    assert(s.begin(r,0,off()));
    assert(!s.requestSelect(99,off()));
    assert(s.requestSelect(100,off()));
    assert(s.selected(101,on(r),clean));
    assert(!s.txAllowed());
}
int main(){
    const uint8_t bytes[]={1,2};
    {
        Supervisor s;enter(s,Route::Iso11898);
        assert(!s.canResult());
        assert(s.can(105,on(Route::Iso11898),clean,0x123,false,bytes,2));
        assert(s.requestCutoff(110,on(Route::Iso11898),clean));
        assert(!s.canResult());
        assert(s.stopped(111,off(),clean,true,true));
        assert(s.canResult()&&s.canResult()->observed()==1);
        assert(!s.klineResult()&&!s.txAllowed());
    }
    {
        Supervisor s;enter(s,Route::Kline);
        assert(s.kline(105,on(Route::Kline),clean,bytes,2));
        assert(s.requestCutoff(110,on(Route::Kline),clean));
        assert(s.stopped(111,off(),clean,true,true));
        assert(s.klineResult()&&s.klineResult()->count()==1);
        assert(!s.canResult());
    }
    {
        Supervisor s;enter(s,Route::Iso11992);
        assert(!s.observe(105,on(Route::Iso11992),Counters{1,0,0,0}));
        assert(s.failure()==Failure::Loss&&!s.canResult()&&!s.txAllowed());
    }
    {
        Supervisor s;enter(s,Route::Kline);
        assert(!s.can(105,on(Route::Kline),clean,0x123,false,bytes,2));
        assert(s.failure()==Failure::Route);
    }
    {
        Supervisor s;enter(s,Route::Iso11898);
        auto e=on(Route::Iso11898);e.authenticated=false;
        assert(!s.advance(110,e)&&s.state()==State::Failed);
        assert(s.requestedReceivePath()==Route::Off);
    }
    {
        Supervisor s;enter(s,Route::Iso11898);
        assert(s.requestCutoff(110,on(Route::Iso11898),clean));
        assert(!s.stopped(111,off(),clean,true,false));
        assert(!s.canResult());
    }
    {
        Supervisor s;enter(s,Route::Iso11898);
        assert(!s.requestCutoff(110,on(Route::Iso11898),Counters{0,0,0,1}));
        assert(s.failure()==Failure::Loss);
    }
    {
        Supervisor s;enter(s,Route::Kline);
        assert(!s.advance(1102,on(Route::Kline)));
        assert(s.failure()==Failure::Timeout);
    }
    {
        Supervisor s;enter(s,Route::Kline);
        assert(!s.advance(100,on(Route::Kline)));
        assert(s.failure()==Failure::Clock);
    }
    {
        Supervisor s;auto e=off();e.txPhysicallyBlocked=false;
        assert(!s.begin(Route::Iso11992,0,e));
        assert(!s.txAllowed()&&!s.canResult());
    }
}
