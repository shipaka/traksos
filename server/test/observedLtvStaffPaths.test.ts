import {test} from "node:test";
import assert from "node:assert/strict";
import {observedLtvPaths} from "../../web/src/screens/observedLtvStaffPaths.ts";
const id="00000000-0000-0000-0000-000000000001";
test("admin paths remain exactly unchanged",()=>{
 assert.deepEqual(observedLtvPaths(),{report:"/api/admin/analytics/observed-ltv",discovery:"/api/admin/analytics/observed-ltv/capability"});
});
test("staff paths are exact assignment-bound, not arbitrary supplied URLs",()=>{
 const report="/api/platform-staff/cabinet/"+id+"/observed-ltv";
 assert.deepEqual(observedLtvPaths(id),{report,discovery:report+"/capability"});
 for(const bad of ["","../admin","https://example.com",id+"/other",id+"?scope=other",id+"%2fother"])
   assert.equal(observedLtvPaths(bad),null);
});
