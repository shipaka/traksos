// Separate USB-only authentication bench image. No vehicle interfaces.
#include <Arduino.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <Preferences.h>
#include <esp_system.h>
#include <mutex>
#include "mini_auth_adapter_transport.h"
#include "mini_auth_esp.h"
#include "mini_heartbeat_esp.h"
#include "mini_auth_capture_esp.h"

namespace {
constexpr char SERVICE[]="7e625a30-5721-4cde-a84b-9e5fd1287410";
constexpr char AUTH_INPUT_UUID[]="7e625a31-5721-4cde-a84b-9e5fd1287410";
constexpr char SELECT[]="7e625a32-5721-4cde-a84b-9e5fd1287410";
constexpr char PAGE[]="7e625a33-5721-4cde-a84b-9e5fd1287410";
MiniAuth::Id id{};
MiniAuth::Tag secret{};
MiniAuthBle::AdapterTransport transport;
std::mutex guard;
BLECharacteristic* page=nullptr;
unsigned links=0;
bool failed=false;
void invalidate(){
    MiniAuthBle::Frame empty{};
    if(page)page->setValue(empty.data(),empty.size());
}
void stop(){transport.close();failed=true;invalidate();}
bool loadProvisioned(){
    Preferences p;
    if(!p.begin("mini-auth",true))return false;
    bool ok=p.getBytesLength("id")==id.size()&&p.getBytesLength("key")==secret.size()
        &&p.getBytes("id",id.data(),id.size())==id.size()
        &&p.getBytes("key",secret.data(),secret.size())==secret.size();
    p.end();
    bool nonzeroId=false,nonzeroKey=false;
    for(uint8_t v:id)nonzeroId|=v!=0;
    for(uint8_t v:secret)nonzeroKey|=v!=0;
    if(!ok||!nonzeroId||!nonzeroKey){secret.fill(0);return false;}
    return true;
}
class Events:public BLEServerCallbacks {
    void onConnect(BLEServer*) override {
        std::lock_guard<std::mutex> lock(guard);
        ++links;
        BLEDevice::getAdvertising()->stop();
        if(links!=1){stop();return;}
        failed=false;invalidate();transport.start(millis(),id);
    }
    void onDisconnect(BLEServer*) override {
        bool restart=false;
        {
            std::lock_guard<std::mutex> lock(guard);
            if(links) --links;
            stop();restart=links==0;
        }
        if(restart)BLEDevice::startAdvertising();
    }
};
class InputEvents:public BLECharacteristicCallbacks {
    void onWrite(BLECharacteristic* ch) override {
        const auto data=ch->getValue();
        std::lock_guard<std::mutex> lock(guard);
        invalidate();
        if(links!=1||failed)return;
        auto fresh=[](MiniAuth::Nonce& n){esp_fill_random(n.data(),n.size());return true;};
        auto auth=[](MiniAuth::Role r,const MiniAuth::Id& i,const MiniAuth::Nonce& p,const MiniAuth::Nonce& a,MiniAuth::Tag& t){
            return MiniAuth::proof(secret,r,i,p,a,t);
        };
        if(!transport.accept(millis(),reinterpret_cast<const uint8_t*>(data.data()),data.size(),fresh,auth,MiniHeartbeat::sign))stop();
    }
};
class SelectEvents:public BLECharacteristicCallbacks {
    void onWrite(BLECharacteristic* ch) override {
        const auto data=ch->getValue();
        std::lock_guard<std::mutex> lock(guard);
        invalidate();
        if(links!=1||failed)return;
        MiniAuthBle::Frame frame{};
        if(data.size()!=2){stop();return;}
        const auto kind=static_cast<uint8_t>(data[0]),index=static_cast<uint8_t>(data[1]);
        const bool ok=(kind==7||kind==8)
            ?transport.pullCapture(millis(),kind,index,MiniAuthCapture::sign,frame)
            :transport.pull(millis(),kind,index,frame);
        if(!ok){stop();return;}
        page->setValue(frame.data(),frame.size());
    }
};
Events events;InputEvents inputEvents;SelectEvents selectEvents;
}
void setup(){
    Serial.begin(115200);
    if(!loadProvisioned()){
        Serial.println("Auth bench disabled: individual NVS credentials absent");
        return;
    }
    BLEDevice::init("TrakSOS Mini Auth Bench");
    auto* server=BLEDevice::createServer();server->setCallbacks(&events);
    auto* service=server->createService(BLEUUID(SERVICE),16);
    auto* input=service->createCharacteristic(AUTH_INPUT_UUID,BLECharacteristic::PROPERTY_WRITE);input->setCallbacks(&inputEvents);
    auto* select=service->createCharacteristic(SELECT,BLECharacteristic::PROPERTY_WRITE);select->setCallbacks(&selectEvents);
    page=service->createCharacteristic(PAGE,BLECharacteristic::PROPERTY_READ);invalidate();
    service->start();
    BLEDevice::getAdvertising()->addServiceUUID(SERVICE);
    BLEDevice::startAdvertising();
    Serial.println("Auth-only USB bench; no ECU access");
}
void loop(){
    {std::lock_guard<std::mutex> lock(guard);if(links==1&&!failed&&!transport.tick(millis()))stop();}
    delay(20);
}
