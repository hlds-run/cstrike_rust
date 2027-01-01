import assert from "node:assert/strict";
import {recordedMagazineBar} from "../../src/browser/ui/replay-ui.js";
assert.deepEqual(recordedMagazineBar({weaponId:18,clip:7,clipSource:"CurWeapon"}),{value:7,max:10});
assert.deepEqual(recordedMagazineBar({weaponId:16,clip:12,clipSource:"weapon_data_t"}),{value:12,max:12});
assert.deepEqual(recordedMagazineBar({weaponId:22,clip:0,clipSource:"CurWeapon"}),{value:0,max:30});
for(const p of [{weaponId:18,clip:null},{weaponId:18,clip:7},{weaponId:18,clip:11,clipSource:"CurWeapon"},{weaponId:29,clip:0,clipSource:"CurWeapon"},{clip:7,clipSource:"CurWeapon"},{weaponId:18,clip:-1,clipSource:"CurWeapon"}])assert.equal(recordedMagazineBar(p),null);
console.log("PASS magazine strip requires recorded nonnegative valid clip and known stock weapon ID; unknown/custom incompatible capacity stays unknown");
