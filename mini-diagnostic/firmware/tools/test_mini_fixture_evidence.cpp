#include "mini_fixture_evidence.h"
#include <cassert>
using namespace MiniPassive;
// Arbitrary simulated values, not a voltage specification.
static const SupplyLimits limits{100,200,20};
static const SessionEvidence session{true,true,true};
static FixtureSample sample(uint32_t seq,uint32_t now,uint8_t mask=0){
    return {seq,now,150,true,true,true,true,false,mask};
}
int main(){
    Evidence e{};
    {
        FixtureEvidence f(limits);
        assert(f.ingest(0,sample(1,0)));
        assert(f.evidence(10,Route::Off,session,e)&&e.allPathsOff&&e.supplyOk);
        assert(f.ingest(11,sample(2,11,1)));
        assert(f.evidence(12,Route::Iso11992,session,e)&&!e.allPathsOff);
        assert(!f.txAllowed());
        assert(!f.evidence(32,Route::Iso11992,session,e)&&f.fault()==FixtureFault::Stale);
        assert(!e.supplyOk);
        assert(!f.reset(33,sample(3,33),true,true));
        assert(!f.reset(33,sample(3,33),false,false));
        assert(f.reset(33,sample(3,33),false,true));
        assert(f.evidence(34,Route::Off,session,e));
    }
    {
        FixtureEvidence f(limits);assert(f.ingest(0,sample(1,0)));
        assert(!f.ingest(1,sample(1,1))&&f.fault()==FixtureFault::Sequence);
    }
    {
        FixtureEvidence f(limits);assert(f.ingest(0,sample(1,0,2)));
        assert(!f.evidence(1,Route::Iso11898,session,e)&&f.fault()==FixtureFault::Route);
    }
    {
        FixtureEvidence f(limits);assert(!f.ingest(0,sample(1,0,3)));
        assert(f.fault()==FixtureFault::Route);
    }
    {
        FixtureEvidence f(limits);auto s=sample(1,0);s.txInhibitFeedback=false;
        assert(!f.ingest(0,s)&&f.fault()==FixtureFault::TxInhibit);
    }
    {
        FixtureEvidence f(limits);auto s=sample(1,0);s.watchdogHealthy=false;
        assert(!f.ingest(0,s)&&f.fault()==FixtureFault::Watchdog);
    }
    {
        FixtureEvidence f(limits);auto s=sample(1,0);s.supplyMv=201;
        assert(!f.ingest(0,s)&&f.fault()==FixtureFault::Supply);
    }
    {
        FixtureEvidence f(limits);auto s=sample(1,0);s.hardwareFault=true;
        assert(!f.ingest(0,s)&&f.fault()==FixtureFault::Hardware);
    }
    {
        FixtureEvidence f({0,0,0});assert(!f.ingest(0,sample(1,0)));
        assert(f.fault()==FixtureFault::Config);
    }
    {
        FixtureEvidence f(limits);assert(!f.ingest(0,sample(1,1)));
        assert(f.fault()==FixtureFault::Stale);
    }
}
