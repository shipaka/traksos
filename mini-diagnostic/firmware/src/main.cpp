// USB-only bench firmware: virtual state in RAM; no CAN, no load GPIO, no production service.
#include <Arduino.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <mutex>
#include "bench_engine.h"
#include "mini_can_fragments.h"
#include "mini_can_batch.h"
#include "mini_ble_window.h"
#include "mini_ble_kline.h"

static constexpr char SERVICE[] = "7e625a10-5721-4cde-a84b-9e5fd1287410";
static constexpr char CAPABILITY[] = "7e625a11-5721-4cde-a84b-9e5fd1287410";
static constexpr char COMMAND[] = "7e625a12-5721-4cde-a84b-9e5fd1287410";
static constexpr char RESPONSE[] = "7e625a13-5721-4cde-a84b-9e5fd1287410";
static constexpr char SAMPLE_FIRST[] = "7e625a14-5721-4cde-a84b-9e5fd1287410";
static constexpr char SAMPLE_SECOND[] = "7e625a15-5721-4cde-a84b-9e5fd1287410";
static uint8_t caps[] = {0x54,0x53,0x4D,0x44,1,5,63,0};
static BenchEngine engine;
static std::mutex guard;
static BLECharacteristic* response=nullptr;
static BLECharacteristic* windowPage=nullptr;
static MiniBleWindow::Store windowStore;
static MiniBleKline::Sample klineStore;
static BLECharacteristic* klinePage=nullptr;
static void resetWindowPage(){
    MiniBleWindow::Page empty{};
    if(windowPage)windowPage->setValue(empty.data(),empty.size());
    if(klinePage)klinePage->setValue(empty.data(),empty.size());
}

static void publish(BenchEngine::Reply value) {
    if(response) response->setValue(value.data(),value.size());
}
class ServerEvents : public BLEServerCallbacks {
    void onConnect(BLEServer*) override {
        std::lock_guard<std::mutex> lock(guard);
        engine.connect(millis()); publish(engine.state()); resetWindowPage();
    }
    void onDisconnect(BLEServer*) override {
        { std::lock_guard<std::mutex> lock(guard); engine.disconnect(); publish(engine.state()); resetWindowPage(); }
        BLEDevice::startAdvertising();
    }
};
class CommandEvents : public BLECharacteristicCallbacks {
    void onWrite(BLECharacteristic* characteristic) override {
        const auto data=characteristic->getValue();
        std::lock_guard<std::mutex> lock(guard);
        publish(engine.handle(reinterpret_cast<const uint8_t*>(data.data()),data.size(),millis()));
    }
    // No notification, no extra device access; read response after confirmed write.
};
class WindowSelectEvents : public BLECharacteristicCallbacks {
    void onWrite(BLECharacteristic* characteristic) override {
        const auto data=characteristic->getValue();
        std::lock_guard<std::mutex> lock(guard);
        MiniBleWindow::Page page{};
        windowStore.select(reinterpret_cast<const uint8_t*>(data.data()),data.size(),page);
        if(windowPage)windowPage->setValue(page.data(),page.size());
    }
};
class KlineSelectEvents : public BLECharacteristicCallbacks {
    void onWrite(BLECharacteristic* characteristic) override {
        const auto data=characteristic->getValue();
        std::lock_guard<std::mutex> lock(guard);
        MiniBleKline::Page page{};
        klineStore.select(reinterpret_cast<const uint8_t*>(data.data()),data.size(),page);
        if(klinePage)klinePage->setValue(page.data(),page.size());
    }
};
static KlineSelectEvents klineSelectEvents;
static WindowSelectEvents windowSelectEvents;
static ServerEvents events;
static CommandEvents commands;
void setup() {
    Serial.begin(115200);
    BLEDevice::init("TrakSOS Mini Bench");
    auto* server=BLEDevice::createServer();
    server->setCallbacks(&events);
    auto* service=server->createService(BLEUUID(SERVICE),48);
    auto* capability=service->createCharacteristic(CAPABILITY,BLECharacteristic::PROPERTY_READ);
    capability->setValue(caps,sizeof(caps));
    response=service->createCharacteristic(RESPONSE,BLECharacteristic::PROPERTY_READ);
    publish(engine.state());
    auto* command=service->createCharacteristic(COMMAND,BLECharacteristic::PROPERTY_WRITE);
    command->setCallbacks(&commands);
    // Immutable sealed synthetic batch; no physical bus or mutable GATT cursor.
    const auto batch=MiniCanBatch::sample();
    if(!batch.ready()){Serial.println("Synthetic batch failed");return;}
    auto manifest=batch.manifest();
    auto* manifestChar=service->createCharacteristic("7e625a16-5721-4cde-a84b-9e5fd1287410",BLECharacteristic::PROPERTY_READ);
    manifestChar->setValue(manifest.data(),manifest.size());
    const char* ids[]={SAMPLE_FIRST,SAMPLE_SECOND,
        "7e625a17-5721-4cde-a84b-9e5fd1287410","7e625a18-5721-4cde-a84b-9e5fd1287410",
        "7e625a19-5721-4cde-a84b-9e5fd1287410","7e625a1a-5721-4cde-a84b-9e5fd1287410"};
    for(size_t i=0;i<6;++i){
        MiniCanFragments::Fragment fragment;
        if(!batch.fragment(i,fragment)){Serial.println("Synthetic fragment failed");return;}
        auto* ch=service->createCharacteristic(ids[i],BLECharacteristic::PROPERTY_READ);
        ch->setValue(fragment.data(),fragment.size());
    }
    if(!MiniBleWindow::loadSample(windowStore)){Serial.println("Synthetic window failed");return;}
    windowPage=service->createCharacteristic("7e625a1c-5721-4cde-a84b-9e5fd1287410",BLECharacteristic::PROPERTY_READ);
    resetWindowPage();
    auto* windowSelect=service->createCharacteristic("7e625a1b-5721-4cde-a84b-9e5fd1287410",BLECharacteristic::PROPERTY_WRITE);
    windowSelect->setCallbacks(&windowSelectEvents);
    if(!klineStore.load()){Serial.println("Synthetic K-line failed");return;}
    klinePage=service->createCharacteristic("7e625a1e-5721-4cde-a84b-9e5fd1287410",BLECharacteristic::PROPERTY_READ);
    auto* klineSelect=service->createCharacteristic("7e625a1d-5721-4cde-a84b-9e5fd1287410",BLECharacteristic::PROPERTY_WRITE);
    klineSelect->setCallbacks(&klineSelectEvents);
    resetWindowPage();
    service->start();
    auto* advertising=BLEDevice::getAdvertising();
    advertising->addServiceUUID(SERVICE);
    advertising->setScanResponse(true);
    BLEDevice::startAdvertising();
    Serial.println("TrakSOS bench BLE v1.5: synthetic CAN/K-line windows, RAM only, no physical bus");
}
void loop() {
    // Clear virtual state on timeout. Do not overwrite a valid pending response before its read,
    // except when the session has expired (then stale replies must not be accepted).
    { std::lock_guard<std::mutex> lock(guard);
      const auto before=engine.state();
      engine.tick(millis());
      const auto after=engine.state();
      if(before[6]!=after[6]) publish(after);
    }
    delay(20);
}
