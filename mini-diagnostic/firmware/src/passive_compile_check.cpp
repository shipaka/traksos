// Compile-only engineering target. No instance of Fixture, backend, or runner.
// This image cannot initiate a physical capture and is not distributed.
#include <Arduino.h>
#include "mini_passive_esp_backend.h"
#include "mini_twai_receive.h"
#include "mini_kline_uart_receive.h"
#if !defined(MINI_REVIEWED_TWAI_CAPTURE) || !defined(MINI_REVIEWED_KLINE_RX)
#error "Engineering compile flags missing"
#endif
// Verify interface compatibility at compile time. No runtime invocations.
#include <type_traits>
static_assert(!std::is_abstract<MiniPassive::EspRxBackend>::value,"RX backend incomplete");
void setup(){Serial.begin(115200);Serial.println("Engineering compile check only; no physical interface");}
void loop(){delay(100);}
