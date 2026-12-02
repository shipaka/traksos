import {ObservedLtvWorkspace,type LtvWorkspaceContext} from "./observedLtvWorkspace.tsx";
import {observedLtvPaths} from "./observedLtvStaffPaths.ts";
/** Only use inside live #444 parent. The explicit server capability still
 * decides financial permission; analyst employment alone is insufficient. */
export function ObservedLtvStaffWorkspace({enabled,assignment,context}:{
 enabled?:boolean;assignment?:{id:string;role:string;state:string}|null;context?:LtvWorkspaceContext|null
}){
 if(enabled!==true||assignment?.role!=="analyst"||assignment.state!=="active"||
   !observedLtvPaths(assignment.id)||!context)return null;
 return <ObservedLtvWorkspace enabled context={context} staffAssignmentId={assignment.id}/>;
}
