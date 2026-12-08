import { readFileSync } from 'node:fs';
const css = readFileSync('web/src/androidDesignReview.css', 'utf8');
const preview = readFileSync('web/src/screens/androidDesignReview.tsx', 'utf8');
const workspaces = readFileSync('web/src/screens/androidWorkspaces.tsx', 'utf8');
const catalog = readFileSync('web/src/vehiclePhotoCatalog.ts', 'utf8');
const photoSources = JSON.parse(readFileSync('scripts/vehiclePhotoSources.json','utf8'));
const r440Source=photoSources.items.find(item=>item.id==='scania-r440-2010');
function must(condition, message) { if (!condition) throw Error('Android 618: ' + message); }
must(/role-client \.and19-review-tabbar\s*\{[^}]*grid-template-columns:repeat\(5,/.test(css),
  'owner and driver must have five CSS columns, not six');
must(/vehicle: \{ brand: 'Scania', model: 'R440', year: 2010 \}/.test(preview),
  'approved reference must remain Scania R440 (2010)');
must(!/vehicle: \{ brand: 'Scania', model: 'R520', year: 2019 \}/.test(preview),
  'do not substitute a Next Gen R520 for an R440');
must(workspaces.includes('className="and19-order-photo-link"') &&
     workspaces.includes('ApprovedOrderTruck order={current}'),
  'vehicle photo must remain a real interactive order component');
must(r440Source?.model==='r440' && r440Source?.license==='CC0 1.0' &&
     r440Source?.redact?.length>=3,
  'approved model photo requires verified source and registration plate masks');
must(catalog.includes('modelPattern:/^r520') &&
     catalog.includes("modelPattern:/^r440") &&
     readFileSync('web/public/vehicles/models/scania-r440-2010.webp').subarray(8,12).toString()==='WEBP',
  'require the bundled and licensed R440 photograph, not the unrelated R520');
console.log('Android 618 source guards PASS: five tabs, real workspace, bundled R440 model photo');
