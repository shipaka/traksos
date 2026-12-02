// Offline preparation only. Emits a staging JSON; never connects to a database.
import {readPinnedVehiclesDbCandidate} from './vehiclesDbCandidate.ts';
const candidate=await readPinnedVehiclesDbCandidate();
process.stdout.write(JSON.stringify(candidate)+'\n');
