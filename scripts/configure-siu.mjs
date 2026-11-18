// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { readFile, writeFile, mkdir, realpath } from "node:fs/promises";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";
import { parseLocalEnv, localUrls } from "./local-config.mjs";

const [directoryArg, outputArg, mode, ...extra] = process.argv.slice(2);
assert.ok(
  directoryArg &&
    outputArg &&
    extra.length === 0 &&
    (mode === undefined || mode === "--isolated-demo"),
  "Usage: node scripts/configure-siu.mjs <checkout> <private-output> [--isolated-demo]",
);
const directory = resolve(directoryArg),
  output = resolve(outputArg);
const env = parseLocalEnv(await readFile(join(directory, ".env"), "utf8"));
const project = env.COMPOSE_PROJECT_NAME,
  { webOrigin } = localUrls(env);
assert.match(project, /^[a-z][a-z0-9-]{2,50}$/);
if (mode !== "--isolated-demo") {
  assert.equal(project, "schoolops-university-check");
  assert.equal(webOrigin, "http://localhost:18098");
}
const lookup = spawnSync(
  "docker",
  [
    "ps",
    "-q",
    "--filter",
    "label=com.docker.compose.project=" + project,
    "--filter",
    "label=com.docker.compose.service=api",
  ],
  { encoding: "utf8", windowsHide: true, timeout: 10000 },
);
assert.equal(lookup.status, 0, lookup.stderr);
const container = lookup.stdout.trim();
assert.match(container, /^[a-f0-9]{12,64}$/);
const inspect = spawnSync(
  "docker",
  [
    "inspect",
    "--format",
    '{{index .Config.Labels "com.docker.compose.project.working_dir"}}',
    container,
  ],
  { encoding: "utf8", windowsHide: true, timeout: 10000 },
);
assert.equal(inspect.status, 0, inspect.stderr);
const expectedPath = await realpath(directory);
const actualPath = await realpath(inspect.stdout.trim());
assert.equal(
  process.platform === "win32" ? actualPath.toLowerCase() : actualPath,
  process.platform === "win32" ? expectedPath.toLowerCase() : expectedPath,
  "The API container must belong to the requested checkout",
);
const ready = await fetch(webOrigin + "/api/health/ready", {
  signal: AbortSignal.timeout(10000),
});
assert.equal(
  ready.status,
  200,
  "Start the requested isolated deployment first",
);
const profile = JSON.parse(
  await readFile(
    new URL("../data/institutions/siu.json", import.meta.url),
    "utf8",
  ),
);
await mkdir(output, { recursive: true });
// Pass data over stdin, never compose a shell command or expose credentials.
const code = `
import pg from './apps/api/node_modules/pg/lib/index.js';
const profile=${JSON.stringify(profile)};
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
const original=(await pool.query('SELECT name,data_mode FROM institution_profile WHERE id')).rows[0];
if(original.data_mode==='unconfigured' && original.name==='Cơ sở giáo dục'){
  const {seedCampusReference}=await import('./apps/api/dist/campus-reference.js');
  await seedCampusReference(pool);
}
const db=await pool.connect();
try {
  await db.query('BEGIN');await db.query('SELECT pg_advisory_xact_lock(176202618)');
  const current=(await db.query('SELECT * FROM institution_profile WHERE id FOR UPDATE')).rows[0];
  if(current.data_mode==='live')throw Error('Refusing to replace a live institution');
  if((await db.query('SELECT 1 FROM reference_batches WHERE id=$1',[profile.batchId])).rowCount){await db.query('COMMIT');console.log(JSON.stringify({alreadyApplied:true,batch:profile.batchId}));}
  else {
    if(!['Đại học An Phú','Trường Đại học Tư thục Quốc tế Sài Gòn'].includes(current.name))throw Error('Unexpected reference institution; preserve it');
    const oldRooms=(await db.query('SELECT r.*,d.unit_id FROM rooms r LEFT JOIN room_details d ON d.room_id=r.id ORDER BY r.id')).rows;
    const capacity=profile.halls.reduce((n,h)=>n+Array.from({length:h.floors},(_,i)=>i%2?4:3).reduce((a,b)=>a+b,0),0);
    if(oldRooms.length>capacity)throw Error('More existing rooms than target layout; no room will be discarded');
    await db.query('INSERT INTO reference_batches(id,description,provenance) VALUES($1,$2,$3)',[profile.batchId,'SIU: bối cảnh công khai, phòng và vận hành giả lập',JSON.stringify(profile)]);
    const admin=(await db.query("SELECT subject_id FROM memberships WHERE username='admin'")).rows[0].subject_id;
    const branding={code:'siu',englishName:profile.englishName,logoUrl:'/brand/siu-logo.png',markUrl:'/brand/siu-seal.png',website:profile.website,campusLabel:profile.campusName,dataNotice:profile.assumptions,sources:profile.sources};
    await db.query("UPDATE institution_profile SET name=$1,short_name=$2,branding=$3,data_mode='reference',revision=revision+1,updated_at=now() WHERE id",[profile.name,profile.shortName,JSON.stringify(branding)]);
    await db.query("INSERT INTO campus_events(actor_id,entity_type,entity_id,previous_value,next_value,reason) VALUES($1,'institution','main',$2,$3,$4)",[admin,JSON.stringify(current),JSON.stringify({name:profile.name,branding}),'Chuyển bối cảnh tham chiếu theo yêu cầu người dùng; không công bố hồ sơ giả lập là dữ liệu SIU thật']);
    await db.query('UPDATE campus_sites SET active=false');await db.query('UPDATE campus_buildings SET active=false');
    await db.query("INSERT INTO campus_sites(id,name,address,active) VALUES('SIU-THAODIEN',$1,$2,true) ON CONFLICT(id) DO UPDATE SET name=excluded.name,address=excluded.address,active=true",[profile.campusName,profile.address]);
    const mappings=[];let index=0,newAssets=0;
    const categories=(await db.query('SELECT * FROM asset_categories ORDER BY id')).rows;
    for(const hall of profile.halls){
      await db.query("INSERT INTO campus_buildings(id,campus_id,name,floors,active,address,provenance) VALUES($1,'SIU-THAODIEN',$2,$3,true,$4,$5) ON CONFLICT(id) DO UPDATE SET name=excluded.name,floors=excluded.floors,active=true,address=excluded.address,provenance=excluded.provenance",[hall.id,hall.name,hall.floors,hall.address,JSON.stringify(hall)]);
      for(let floor=1;floor<=hall.floors;floor++)for(let n=1;n<=(floor%2?3:4);n++){
        const code=hall.code+floor+String(n).padStart(2,'0'),old=oldRooms[index],id=old?.id||code;
        await db.query('INSERT INTO rooms(id,name,building) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET name=excluded.name,building=excluded.building',[id,'Phòng học '+code,hall.name]);
        await db.query("INSERT INTO room_details(room_id,building_id,unit_id,floor,kind,capacity,accessible,code,provenance) VALUES($1,$2,$3,$4,'classroom',$5,$6,$7,$8) ON CONFLICT(room_id) DO UPDATE SET building_id=excluded.building_id,floor=excluded.floor,kind=excluded.kind,capacity=excluded.capacity,accessible=excluded.accessible,code=excluded.code,provenance=excluded.provenance",[id,hall.id,old?.unit_id||'CSVC',floor,[40,60,80][(n-1)%3],floor===1,code,JSON.stringify({basis:'assumed',roomLayout:'3–4 phòng mỗi tầng theo yêu cầu người dùng',batch:profile.batchId})]);
        await db.query('INSERT INTO campus_room_aliases(room_id,display_code,batch_id) VALUES($1,$2,$3)',[id,code,profile.batchId]);
        if(old){
          const assets=(await db.query('SELECT * FROM assets WHERE room_id=$1',[id])).rows;
          for(const asset of assets){await db.query('UPDATE assets SET name=$2 WHERE id=$1',[asset.id,asset.name.replaceAll(id,code)]);}
        }else{
          for(const category of ['PROJECTOR','AC','LIGHT','AUDIO','NETWORK']){
            if(!categories.some(c=>c.id===category))throw Error('Reference asset category missing');
            const aid=code+'-'+category,name={PROJECTOR:'Máy chiếu',AC:'Điều hòa',LIGHT:'Hệ đèn LED',AUDIO:'Bộ âm thanh',NETWORK:'Điểm truy cập Wi-Fi'}[category];
            await db.query('INSERT INTO assets(id,room_id,name) VALUES($1,$2,$3)',[aid,id,name+' '+code]);
            await db.query("INSERT INTO asset_details(asset_id,inventory_code,category_id,unit_id,manufacturer,model,serial_number,acquired_on,warranty_until,state,criticality,last_service_on,next_service_on,purchase_cost) VALUES($1,$2,$3,'CSVC','Nhà cung cấp tham chiếu',$4,$5,'2024-08-15','2027-08-15','operational','normal','2026-08-15','2027-02-15',$6)",[aid,'SIU-REF-'+aid,category,'REF-'+category,'REF-SIU-'+aid,{PROJECTOR:18500000,AC:22000000,LIGHT:4200000,AUDIO:7800000,NETWORK:5600000}[category]]);newAssets++;
          }
        }
        await db.query("INSERT INTO campus_events(actor_id,entity_type,entity_id,previous_value,next_value,reason) VALUES($1,'room_context',$2,$3,$4,$5)",[admin,id,JSON.stringify(old||{}),JSON.stringify({code,hall:hall.id,floor,assumed:true}),'Chuẩn hóa mã hiển thị SIU; giữ nguyên ID nội bộ, hồ sơ, tệp và sự kiện lịch sử']);
        mappings.push({roomId:id,code,hallId:hall.id,floor,previousName:old?.name||null});index++;
      }
    }
    // Only reference inventory labels change; case IDs, task IDs and event payloads do not.
    await db.query("UPDATE asset_details SET inventory_code=regexp_replace(inventory_code,'^APU-','SIU-REF-'),updated_at=now(),revision=revision+1 WHERE inventory_code LIKE 'APU-%'");
    await db.query('COMMIT');console.log(JSON.stringify({batch:profile.batchId,halls:profile.halls.length,rooms:index,newAssets,mappings}));
  }
} catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
const {syncSiuRooms}=await import('./apps/api/dist/room-source.js');
try{await syncSiuRooms(pool);}finally{await pool.end();}
`;
const result = spawnSync(
  "docker",
  ["exec", "-i", container, "node", "--input-type=module"],
  { input: code, encoding: "utf8", windowsHide: true, timeout: 120000 },
);
if (result.status !== 0) throw Error(result.stderr);
const manifest = JSON.parse(result.stdout.trim());
await writeFile(
  join(output, "siu-configuration.json"),
  JSON.stringify(manifest, null, 2),
);
console.log(
  JSON.stringify({
    batch: manifest.batch,
    alreadyApplied: manifest.alreadyApplied || false,
    halls: manifest.halls,
    rooms: manifest.rooms,
    newAssets: manifest.newAssets,
  }),
);
