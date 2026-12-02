#pragma once
#include "mini_confirmed_heartbeat.h"
#include "mini_passive_runner.h"
#include "mini_fixture_evidence.h"
#include "mini_passive_export.h"

// Integration model only. Not connected to GATT or a concrete board.
// A single owner serializes all calls. Local initiation, never a BLE bus command.
namespace MiniPassive {
class ObservationSource {
public:
    virtual ~ObservationSource()=default;
    virtual uint32_t now()=0;
    virtual bool sample(FixtureSample& out)=0;
    virtual bool cableVerified(Route route)=0;
    virtual bool phyReviewed(Route route)=0;
};

class PassiveSession {
    // All operations pass through the same session and independent evidence gate.
    class GuardedBackend final:public RxBackend {
    public:
        explicit GuardedBackend(PassiveSession& owner):o_(owner){}
        bool evidence(Evidence& out)override{
            const auto now=o_.source_.now();
            o_.auth_.tick(now);
            out=Evidence{};
            if(!o_.auth_.open())return false;
            FixtureSample sample{};
            if(!o_.source_.sample(sample)||!o_.fixture_.ingest(now,sample))return false;
            return o_.fixture_.evidence(now,expected_,SessionEvidence{
                true,o_.source_.cableVerified(o_.route_),o_.source_.phyReviewed(o_.route_)},out);
        }
        bool startReceive(Route route,Counters& initial)override{
            Evidence e{};
            if(route!=o_.route_||expected_!=Route::Off||!evidence(e)||
                !e.cableVerified||!e.phyReviewed)return false;
            if(!o_.backend_.startReceive(route,initial))return false;
            expected_=route;return true;
        }
        bool counters(Counters& out)override{return o_.backend_.counters(out);}
        bool poll(Read& out)override{return o_.backend_.poll(out);}
        bool stopReceive(StopEvidence& out)override{
            if(!o_.backend_.stopReceive(out))return false;
            expected_=Route::Off;return true;
        }
        void emergencyOff()override{o_.backend_.emergencyOff();expected_=Route::Off;}
    private:
        PassiveSession& o_;
        Route expected_=Route::Off;
    };
public:
    PassiveSession(RxBackend& backend,ObservationSource& source,SupplyLimits limits)
        :backend_(backend),source_(source),fixture_(limits),guarded_(*this),runner_(guarded_){}
    PassiveSession(const PassiveSession&)=delete;
    PassiveSession& operator=(const PassiveSession&)=delete;
    ~PassiveSession(){disconnect();}
    template<class Sign>
    bool beginAuth(const MiniAuth::Id& id,const MiniAuth::Nonce& phone,const MiniAuth::Nonce& fresh,Sign sign,MiniAuth::Tag& response){
        response.fill(0);
        if(authStarted_||ended_)return fail();
        authStarted_=true;
        backend_.emergencyOff();
        if(!auth_.begin(source_.now(),id,phone,fresh,sign,response))return fail();
        return true;
    }
    template<class Sign>
    bool confirm(const MiniAuth::Tag& proof,Sign sign,MiniAuth::Tag& confirmation){
        confirmation.fill(0);
        if(ended_||!authStarted_||!auth_.confirm(source_.now(),proof,sign,confirmation))return fail();
        confirmed_=true;return true;
    }
    template<class Sign>
    bool heartbeat(const MiniHeartbeat::Frame& input,Sign sign,MiniHeartbeat::Frame& reply){
        reply.fill(0);
        if(ended_||!auth_.accept(source_.now(),input,sign)||!auth_.next(source_.now(),sign,reply)){
            reply.fill(0);return fail();
        }
        hasHeartbeat_=true;return true;
    }
    // Local supervised action only. No path is inferred from a packet or name.
    bool beginLocal(Route route,bool localApproval){
        if(ended_||started_||!localApproval||!hasHeartbeat_||!alive())return fail();
        started_=true;route_=route;
        if(!runner_.begin(route,source_.now())||!alive())return fail();
        return true;
    }
    bool step(){
        if(ended_||!started_||!alive())return fail();
        if(!runner_.step(source_.now())||!alive())return fail();
        return true;
    }
    bool finishLocal(){
        if(ended_||!started_||!alive()||!runner_.finish(source_.now())||!alive())return fail();
        complete_=true;return true;
    }
    bool tick(){
        if(ended_||!authStarted_)return fail();
        auth_.tick(source_.now());
        if(!confirmed_)return auth_.pending()?true:fail();
        if(!auth_.open())return fail();
        return true;
    }
    void disconnect(){fail();}
    bool txAllowed()const{return false;}
    FixtureFault fixtureFault()const{return fixture_.fault();}
    // Separate authenticated handoff for a future receive-only transport.
    // scratch and packet must be caller-owned, preallocated storage.
    template<class Sign>
    bool takeAuthenticated(LocalCapture& scratch,AuthenticatedWindow::Packet& packet,bool localApproval,Sign sign){
        scratch.clear();packet.clear();
        if(ended_||!complete_||!localApproval||!alive()||!exportBoundary())return fail();
        const bool ok=route_==Route::Kline
            ? LocalExport::kline(runner_.klineResult(),scratch)
            : LocalExport::can(route_,runner_.canResult(),scratch);
        if(!ok||!alive()||!exportBoundary()||
            !auth_.sealPassive(source_.now(),scratch,sign,packet)||!alive()||!exportBoundary()){
            scratch.clear();packet.clear();return fail();
        }
        scratch.clear();disconnect();return true;
    }
    // Local one-shot handoff, never returns a pointer to session-owned rows.
    // Requires deliberate local approval and fresh independent all-off feedback
    // both before and after the bounded serialization. No network callback.
    bool takeLocal(LocalCapture& out,bool localApproval){
        out.clear();
        if(ended_||!complete_||!localApproval||!alive()||!exportBoundary())return fail();
        const bool ok=route_==Route::Kline
            ? LocalExport::kline(runner_.klineResult(),out)
            : LocalExport::can(route_,runner_.canResult(),out);
        if(!ok||!alive()||!exportBoundary()){
            out.clear();return fail();
        }
        // Serialization completed with routes isolated. Revoke session now;
        // the caller owns the local copy, which is not an authenticated file.
        disconnect();return true;
    }
private:
    bool exportBoundary(){
        Evidence e{};
        return guarded_.evidence(e)&&e.authenticated&&e.cableVerified&&e.phyReviewed&&
            e.supplyOk&&e.txPhysicallyBlocked&&e.allPathsOff&&e.observedPath==Route::Off;
    }
    bool alive(){
        auth_.tick(source_.now());
        return auth_.open();
    }
    bool fail(){
        if(!ended_){
            ended_=true;complete_=false;runner_.cancel();
            backend_.emergencyOff();auth_.close();
        }
        return false;
    }
    RxBackend& backend_;
    ObservationSource& source_;
    FixtureEvidence fixture_;
    MiniAuth::ConfirmedHeartbeat auth_;
    GuardedBackend guarded_;
    Runner runner_;
    Route route_=Route::Off;
    bool authStarted_=false,confirmed_=false,hasHeartbeat_=false,started_=false,complete_=false,ended_=false;
};
}
