#include "mini_passive_runner.h"
#include <cassert>
using namespace MiniPassive;
class Fake final:public RxBackend{
public:
    Evidence e{true,true,true,true,true,true,Route::Off};
    Counters c{};
    Read read{};
    bool startOk=true,pollOk=true,stopOk=true,cutoff=true;
    unsigned offCalls=0,starts=0,polls=0;
    bool evidence(Evidence& out)override{out=e;return true;}
    bool counters(Counters& out)override{out=c;return true;}
    bool startReceive(Route r,Counters& initial)override{
        ++starts;e.allPathsOff=false;e.observedPath=r;initial=c;return startOk;
    }
    bool poll(Read& out)override{++polls;out=read;return pollOk;}
    bool stopReceive(StopEvidence& out)override{
        e.allPathsOff=true;e.observedPath=Route::Off;
        out.counters=c;out.driverStopped=stopOk;out.cutoffVerified=cutoff;return stopOk;
    }
    void emergencyOff()override{++offCalls;e.allPathsOff=true;e.observedPath=Route::Off;}
};
static void enter(Fake& f,Runner& r,Route path){
    assert(r.begin(path,0));
    assert(r.step(99)&&f.starts==0);
    assert(r.step(100)&&f.starts==1);
    assert(r.state()==State::Receive&&!r.txAllowed());
}
int main(){
    {
        Fake f;Runner r(f);enter(f,r,Route::Iso11898);
        f.read.kind=ReadKind::Can;f.read.identifier=0x123;f.read.count=2;f.read.bytes[0]=1;
        assert(r.step(101)&&f.polls==1&&!r.canResult());
        assert(r.finish(102)&&r.canResult()->observed()==1);
        assert(!r.begin(Route::Kline,103));
    }
    {
        Fake f;Runner r(f);enter(f,r,Route::Kline);
        f.read.kind=ReadKind::Kline;f.read.count=32;
        assert(r.step(101)&&r.finish(102)&&r.klineResult()->count()==1);
    }
    {
        Fake f;f.startOk=false;Runner r(f);
        assert(r.begin(Route::Kline,0)&&!r.step(100));
        assert(f.offCalls==2&&r.state()==State::Failed&&!r.klineResult());
    }
    {
        Fake f;Runner r(f);enter(f,r,Route::Kline);
        f.pollOk=false;assert(!r.step(101)&&f.offCalls==2);
        assert(!r.klineResult());
    }
    {
        Fake f;Runner r(f);enter(f,r,Route::Iso11992);
        f.c.overrun=1;assert(!r.step(101)&&f.polls==0);
        assert(r.failure()==Failure::Loss&&!r.canResult());
    }
    {
        Fake f;Runner r(f);enter(f,r,Route::Iso11992);
        f.cutoff=false;assert(!r.finish(101)&&f.offCalls==2&&!r.canResult());
    }
    {
        Fake f;Runner r(f);enter(f,r,Route::Kline);
        f.e.authenticated=false;assert(!r.step(101)&&f.offCalls==2);
    }
    {
        Fake f;Runner r(f);enter(f,r,Route::Kline);
        f.read.kind=ReadKind::Can;f.read.count=1;
        assert(!r.step(101)&&f.offCalls==2);
    }
    {
        Fake f;{Runner r(f);enter(f,r,Route::Kline);}
        assert(f.offCalls==2);
    }
}
