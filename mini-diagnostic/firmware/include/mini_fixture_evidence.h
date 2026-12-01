#pragma once
#include "mini_passive_supervisor.h"

namespace MiniPassive {
// Independent observation model only. No ADC/GPIO or electrical thresholds
// selected here. The board-specific source must be calibrated and reviewed.
struct SupplyLimits {
    uint32_t minMv,maxMv,maxAgeMs;
    bool valid()const{return minMv>0&&maxMv>minMv&&maxAgeMs>0&&maxAgeMs<0x80000000u;}
};
struct FixtureSample {
    uint32_t sequence,measuredAt,supplyMv;
    bool calibrated,feedbackValid,txInhibitFeedback,watchdogHealthy,hardwareFault;
    uint8_t observedMask; // independent feedback: bit0 ISO11992, bit1 K-line, bit2 ISO11898
};
struct SessionEvidence {
    bool authenticated,cableVerified,phyReviewed;
};
enum class FixtureFault:uint8_t { None,Config,Stale,Sequence,Supply,Feedback,TxInhibit,Watchdog,Hardware,Route };
class FixtureEvidence {
public:
    explicit FixtureEvidence(SupplyLimits limits):limits_(limits){
        if(!limits_.valid())fault_=FixtureFault::Config;
    }
    FixtureEvidence(const FixtureEvidence&)=delete;
    FixtureEvidence& operator=(const FixtureEvidence&)=delete;
    // Feed a fresh independent sample. Reusing the last measurement must not
    // extend its age or conceal loss of the acquisition path.
    bool ingest(uint32_t now,const FixtureSample& s){
        if(fault_!=FixtureFault::None)return false;
        const auto f=validate(now,s);
        if(f!=FixtureFault::None)return latch(f);
        if(present_&&(s.sequence<=sample_.sequence||
            uint32_t(s.measuredAt-sample_.measuredAt)>=0x80000000u))return latch(FixtureFault::Sequence);
        sample_=s;present_=true;return true;
    }
    bool evidence(uint32_t now,Route expected,const SessionEvidence& session,Evidence& out){
        out=Evidence{};
        if(fault_!=FixtureFault::None)return false;
        if(!present_||uint32_t(now-sample_.measuredAt)>limits_.maxAgeMs)return latch(FixtureFault::Stale);
        const uint8_t mask=maskFor(expected);
        if(mask==0xff||sample_.observedMask!=mask)return latch(FixtureFault::Route);
        out.authenticated=session.authenticated;out.cableVerified=session.cableVerified;
        out.phyReviewed=session.phyReviewed;out.supplyOk=true;out.txPhysicallyBlocked=true;
        out.allPathsOff=mask==0;out.observedPath=expected;
        return true;
    }
    // Local deliberate reset only, from a new verified all-off sample while
    // no authenticated session is active. Never restarts a capture.
    bool reset(uint32_t now,const FixtureSample& s,bool sessionActive,bool localApproval){
        if(fault_==FixtureFault::None||!localApproval||sessionActive||!limits_.valid()||
           s.observedMask||validate(now,s)!=FixtureFault::None)return false;
        if(present_&&(s.sequence<=sample_.sequence||
            uint32_t(s.measuredAt-sample_.measuredAt)>=0x80000000u))return false;
        sample_=s;present_=true;fault_=FixtureFault::None;return true;
    }
    FixtureFault fault()const{return fault_;}
    bool txAllowed()const{return false;}
private:
    static uint8_t maskFor(Route r){
        switch(r){case Route::Off:return 0;case Route::Iso11992:return 1;
            case Route::Kline:return 2;case Route::Iso11898:return 4;}
        return 0xff;
    }
    FixtureFault validate(uint32_t now,const FixtureSample& s)const{
        if(!limits_.valid())return FixtureFault::Config;
        if(!s.sequence||uint32_t(now-s.measuredAt)>limits_.maxAgeMs)return FixtureFault::Stale;
        if(s.hardwareFault)return FixtureFault::Hardware;
        if(!s.calibrated||s.supplyMv<limits_.minMv||s.supplyMv>limits_.maxMv)return FixtureFault::Supply;
        if(!s.feedbackValid)return FixtureFault::Feedback;
        if(!s.txInhibitFeedback)return FixtureFault::TxInhibit;
        if(!s.watchdogHealthy)return FixtureFault::Watchdog;
        if(s.observedMask!=0&&s.observedMask!=1&&s.observedMask!=2&&s.observedMask!=4)return FixtureFault::Route;
        return FixtureFault::None;
    }
    bool latch(FixtureFault f){fault_=f;return false;}
    SupplyLimits limits_;
    FixtureSample sample_{};
    bool present_=false;
    FixtureFault fault_=FixtureFault::None;
};
}
