const admin="/api/admin/analytics/observed-ltv";
export function observedLtvPaths(assignmentId?:string):{report:string;discovery:string}|null{
 if(assignmentId===undefined)return {report:admin,discovery:admin+"/capability"};
 if(typeof assignmentId!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(assignmentId))return null;
 const report="/api/platform-staff/cabinet/"+assignmentId+"/observed-ltv";
 return {report,discovery:report+"/capability"};
}
