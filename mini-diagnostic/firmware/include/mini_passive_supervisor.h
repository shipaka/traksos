#pragma once
#include "mini_capture_buffer.h"
#include "mini_kline_capture.h"

// Portable receive-only lifecycle model. No pin mapping, driver or GPIO access.
// All evidence fields must come from independently validated hardware in a
// future integration. The model must never itself be used as a TX permit.
namespace MiniPassive {
enum class Route:uint8_t { Off, Iso11992, Kline, Iso11898 };
enum class State:uint8_t { Idle, Isolate, Receive, Cutoff, Complete, Failed };
enum class Failure:uint8_t { None, Preconditions, Route, Clock, Timeout, Driver, Loss, Frame, Cutoff, Cancelled };
struct Evidence {
    bool authenticated, cableVerified, phyReviewed, supplyOk, txPhysicallyBlocked;
    bool allPathsOff;
    Route observedPath;
};
struct Counters {
    uint32_t missed, overrun, errors, pending;
};
class Supervisor {
public:
    // Simulation limits, NOT validated electrical switching or capture timing.
    static constexpr uint32_t isolationMs=100, windowMs=1000, cutoffMs=100, leaseMs=2000;
    Supervisor()=default;
    Supervisor(const Supervisor&)=delete;
    Supervisor& operator=(const Supervisor&)=delete;
    bool begin(Route path,uint32_t now,const Evidence& e){
        if(state_!=State::Idle)return fail(Failure::Preconditions);
        if(!known(path)||!safe(e)||!off(e))return fail(Failure::Preconditions);
        route_=path;state_=State::Isolate;started_=now;last_=now;return true;
    }
    // Before switching, remain isolated for the entire modeled interval.
    bool readyToSelect(uint32_t now,const Evidence& e){
        if(!advance(now,e)||state_!=State::Isolate)return false;
        if(!off(e))return fail(Failure::Route);
        return uint32_t(now-started_)>=isolationMs;
    }
    // Caller reports measured route feedback and a fresh empty RX driver.
    bool selected(uint32_t now,const Evidence& e,const Counters& c){
        if(state_!=State::Isolate||!clock(now)||!safe(e)||uint32_t(now-started_)>=leaseMs||
           uint32_t(now-started_)<isolationMs||!selectionRequested_)return fail(Failure::Preconditions);
        if(e.allPathsOff||e.observedPath!=route_)return fail(Failure::Route);
        if(c.errors||c.missed||c.overrun||c.pending)return fail(Failure::Driver);
        receiveStart_=now;state_=State::Receive;return true;
    }
    bool requestSelect(uint32_t now,const Evidence& e){
        if(selectionRequested_)return fail(Failure::Route);
        if(!readyToSelect(now,e))return false;
        selectionRequested_=true;return true;
    }
    bool advance(uint32_t now,const Evidence& e){
        if(state_==State::Idle||state_==State::Failed||state_==State::Complete)return false;
        if(!clock(now))return false;
        if(!safe(e))return fail(Failure::Preconditions);
        if(uint32_t(now-started_)>=leaseMs)return fail(Failure::Timeout);
        if(state_==State::Isolate&&!off(e))return fail(Failure::Route);
        if(state_==State::Receive&&(e.allPathsOff||e.observedPath!=route_))return fail(Failure::Route);
        if(state_==State::Receive&&uint32_t(now-receiveStart_)>windowMs)return fail(Failure::Timeout);
        if(state_==State::Cutoff&&uint32_t(now-cutoffStart_)>=cutoffMs)return fail(Failure::Cutoff);
        return true;
    }
    bool observe(uint32_t now,const Evidence& e,const Counters& c){
        if(state_!=State::Receive)return fail(Failure::Preconditions);
        if(!advance(now,e))return false;
        if(c.missed||c.overrun)return fail(Failure::Loss);
        if(c.errors)return fail(Failure::Driver);
        return true;
    }
    bool can(uint32_t now,const Evidence& e,const Counters& c,uint32_t id,bool extended,const uint8_t* bytes,uint8_t count){
        if(!observe(now,e,c))return false;
        if(route_!=Route::Iso11992&&route_!=Route::Iso11898)return fail(Failure::Route);
        if(!can_.push(uint32_t(now-receiveStart_),id,extended,bytes,count))return fail(Failure::Frame);
        return true;
    }
    bool kline(uint32_t now,const Evidence& e,const Counters& c,const uint8_t* bytes,std::size_t count){
        if(!observe(now,e,c))return false;
        if(route_!=Route::Kline)return fail(Failure::Route);
        if(!kline_.push(uint32_t(now-receiveStart_),bytes,count))return fail(Failure::Frame);
        return true;
    }
    // Driver must have independently verified the cutoff and drained all
    // pending data. No software-only promise of atomic physical cutoff.
    bool requestCutoff(uint32_t now,const Evidence& e,const Counters& c){
        if(!observe(now,e,c))return false;
        if(c.pending)return fail(Failure::Loss);
        cutoffStart_=now;state_=State::Cutoff;return true;
    }
    bool stopped(uint32_t now,const Evidence& e,const Counters& c,bool driverStopped,bool cutoffVerified){
        if(state_!=State::Cutoff||!advance(now,e))return fail(Failure::Cutoff);
        if(!driverStopped||!cutoffVerified||!off(e))return fail(Failure::Cutoff);
        if(c.pending||c.missed||c.overrun)return fail(Failure::Loss);
        if(c.errors)return fail(Failure::Driver);
        const bool ok=route_==Route::Kline?kline_.seal():can_.seal();
        if(!ok)return fail(Failure::Frame);
        state_=State::Complete;return true;
    }
    void cancel(){if(state_!=State::Complete)fail(Failure::Cancelled);}
    State state()const{return state_;}
    Failure failure()const{return failure_;}
    Route route()const{return route_;}
    // This is a requested modeled route, not a physical output instruction.
    Route requestedReceivePath()const{return state_==State::Receive?route_:Route::Off;}
    bool txAllowed()const{return false;}
    const MiniCapture::Buffer* canResult()const{
        return state_==State::Complete&&route_!=Route::Kline?&can_:nullptr;
    }
    const MiniKline::Buffer* klineResult()const{
        return state_==State::Complete&&route_==Route::Kline?&kline_:nullptr;
    }
private:
    static bool known(Route r){return r==Route::Iso11992||r==Route::Iso11898||r==Route::Kline;}
    static bool safe(const Evidence& e){return e.authenticated&&e.cableVerified&&e.phyReviewed&&e.supplyOk&&e.txPhysicallyBlocked;}
    static bool off(const Evidence& e){return e.allPathsOff&&e.observedPath==Route::Off;}
    bool clock(uint32_t now){
        if(uint32_t(now-last_)>=0x80000000u)return fail(Failure::Clock);
        last_=now;return true;
    }
    bool fail(Failure f){
        if(state_!=State::Failed){failure_=f;state_=State::Failed;
            can_.fail(MiniCapture::Failure::Aborted);kline_.fail(MiniKline::Failure::Aborted);}
        return false;
    }
    MiniCapture::Buffer can_;
    MiniKline::Buffer kline_;
    Route route_=Route::Off;
    State state_=State::Idle;
    Failure failure_=Failure::None;
    uint32_t started_=0,last_=0,receiveStart_=0,cutoffStart_=0;
    bool selectionRequested_=false;
};
}
