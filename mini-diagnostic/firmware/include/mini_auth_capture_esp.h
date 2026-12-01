#pragma once
#include "mini_auth_capture.h"
#include <mbedtls/md.h>

namespace MiniAuthCapture {
inline bool sign(const MiniAuth::Tag& key,const uint8_t* bytes,std::size_t size,MiniAuth::Tag& out){
    out.fill(0);
    if(!bytes||size<header+1||size>header+maxPayload)return false;
    const auto* md=mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
    if(!md)return false;
    mbedtls_md_context_t ctx;
    mbedtls_md_init(&ctx);
    const bool ok=mbedtls_md_setup(&ctx,md,1)==0
        &&mbedtls_md_hmac_starts(&ctx,key.data(),key.size())==0
        &&mbedtls_md_hmac_update(&ctx,reinterpret_cast<const uint8_t*>(domain),sizeof(domain))==0
        &&mbedtls_md_hmac_update(&ctx,bytes,size)==0
        &&mbedtls_md_hmac_finish(&ctx,out.data())==0;
    mbedtls_md_free(&ctx);
    if(!ok)out.fill(0);
    return ok;
}
}
