use gs_common::layout::{
    clientdata as cd, demo_entry as d, demo_header as h, demo_info as di, entity_state as e,
    ref_params as rp,
};
use gs_hltv::player::DemoPlayer;
use gs_hltv::world::World;
use gs_hltv::{Files, Sys};
use gs_protocol::{
    MsgReader,
    messages::SoundName,
    state::{parse_sound, parse_static_sound},
};
use serde_json::{Value, json};
use std::cell::RefCell;
#[path = "../../cs-client/src/fire_choices.rs"]
mod fire_choices;
use gs_protocol::structs::EventArgs;
use wasm_bindgen::prelude::*;
mod replay_overview;
mod replay_aim_history;
mod replay_movement;
mod replay_pose_history;
mod replay_buy_zones;
mod replay_inventory;
mod replay_demo_file;
mod replay_snapshots;
mod replay_resources;
mod replay_local_client;
mod replay_protocol_service;
mod replay_surface_marks;
mod replay_local_shells;
mod replay_display_text;
mod replay_corpse_resets;
mod replay_local_body;

struct LocalDemo(RefCell<Option<Vec<u8>>>);
impl Files for LocalDemo {
    fn read(&self, name: &str) -> Option<Vec<u8>> {
        if name == "local.dem" {
            self.0.borrow_mut().take()
        } else {
            None
        }
    }
    fn write(&self, _: &str, _: &[u8]) -> bool {
        false
    }
}
fn i32_at(bytes: &[u8], at: usize) -> i32 {
    bytes
        .get(at..at + 4)
        .and_then(|b| b.try_into().ok())
        .map(i32::from_le_bytes)
        .unwrap_or_default()
}
fn f32_at(bytes: &[u8], at: usize) -> f32 {
    f32::from_bits(i32_at(bytes, at) as u32)
}
fn cstr(s: &[u8]) -> String {
    String::from_utf8_lossy(&s[..s.iter().position(|&b| b == 0).unwrap_or(s.len())]).into_owned()
}
fn xyz(bytes: &[u8], at: usize) -> Option<[f32; 3]> {
    let v = [
        f32_at(bytes, at),
        f32_at(bytes, at + 4),
        f32_at(bytes, at + 8),
    ];
    v.iter()
        .all(|f| f.is_finite() && f.abs() <= 1e6)
        .then_some(v)
}
fn safe_displacement(a: [f32; 3], b: [f32; 3]) -> bool {
    a.iter().zip(b).map(|(x, y)| (x - y).powi(2)).sum::<f32>() <= 128.0 * 128.0
}
fn lerp_angle(a: f32, b: f32, t: f32) -> f32 {
    a + ((b - a + 180.).rem_euclid(360.) - 180.) * t
}
// GoldSrc clientdata iuser1 is OBS_* mode, iuser2 the observed player.
// The refdef viewentity normally remains the recording client's entity even
// in OBS_IN_EYE. Keep that raw field; identify the world model separately.
fn replay_pov_camera_player(
    local_slot:i32, view_entity:i32, max_clients:i32, observer_mode:Option<i32>,
    observer_target:Option<i32>, spectator:bool, intermission:bool, health:i32,
    view_model:Option<&str>, view:[f32;3], players:&[Value],
)->(Option<i32>, &'static str) {
    let valid=|id:i32|id>=1&&id<=max_clients;
    if intermission {return (None,"intermission");}
    if observer_mode==Some(4) {
        if let Some(id)=observer_target.filter(|id|valid(*id)&&*id!=local_slot) {
            return (Some(id),"recordedObserverTarget");
        }
    } else if observer_mode.is_some_and(|mode|(1..=6).contains(&mode)) {
        // Chase, roaming and map cameras are not inside their target's body.
        return (None,"recordedObserverCamera");
    }
    if valid(view_entity)&&view_entity!=local_slot {
        return (Some(view_entity),"recordedViewEntity");
    }
    // Old/sparse recordings can lack an observer target. A recorded viewmodel,
    // a dead/spectating recorder and exactly one plausible player's eye in
    // the refdef are strong evidence; never hide a merely nearby teammate.
    let dead=players.iter().find(|p|p["slot"].as_i64()==Some(i64::from(local_slot)))
        .is_some_and(|p|p["solid"].as_i64()==Some(0));
    if (spectator||observer_mode==Some(4)||health<=0||dead) && view_model.is_some() {
        let expected_weapon=view_model.and_then(|m|m.strip_prefix("models/v_")).map(|m|format!("models/p_{m}"));
        let mut matched=players.iter().filter_map(|p| {
            let id=i32::try_from(p["slot"].as_i64()?).ok()?;
            if !valid(id)||id==local_slot||p["solid"].as_i64()!=Some(2)&&p["solid"].as_i64()!=Some(3)
                ||p["health"].as_i64().is_some_and(|h|h<=0) {return None;}
            // Match the packet player's carried weapon when it is available.
            if let (Some(a),Some(b))=(expected_weapon.as_deref(),p["weapon"].as_str()) {
                if !a.eq_ignore_ascii_case(b){return None;}
            }
            let o=p["origin"].as_array()?;
            let [x,y,z]=[o.first()?.as_f64()? as f32,o.get(1)?.as_f64()? as f32,o.get(2)?.as_f64()? as f32];
            let h=if p["hull"].as_i64()==Some(1){12.}else{17.};
            (((x-view[0]).powi(2)+(y-view[1]).powi(2))<=10.*10.&&(z+h-view[2]).abs()<=10.).then_some(id)
        });
        if let Some(id)=matched.next() {
            if matched.next().is_none(){return (Some(id),"estimatedObserverEye");}
        }
        // If a non-own camera is known but its target is absent or ambiguous,
        // keep all world actors rather than guessing which player to remove.
        if spectator||observer_mode==Some(4)||health<=0 {return (None,"unresolvedObserverCamera");}
    }
    if spectator||observer_mode==Some(4){return (None,"unresolvedObserverCamera");}
    if valid(view_entity){return (Some(view_entity),"recordedViewEntity");}
    if view_entity<=0&&valid(local_slot){return (Some(local_slot),"recordedLocalPlayer");}
    (None,"recordedExternalCamera")
}
type PovCameraSignature=(i32,bool,bool,i32,Option<i32>,Option<i32>);
fn replay_pov_camera_continuous(a:PovCameraSignature,b:PovCameraSignature)->bool {
    let (ea,sa,ia,ha,ma,ta)=a;
    let (eb,sb,ib,hb,mb,tb)=b;
    if ea!=eb||sa!=sb||ia!=ib{return false;}
    // Sparse clientdata is not a camera cut during an ordinary living POV.
    if !sa&&ha>0&&hb>0&&ma.is_none_or(|m|m==0)&&mb.is_none_or(|m|m==0){return true;}
    if ma!=mb||ta!=tb{return false;}
    if ma==Some(4){return ta.is_some();}
    if sa&&(ma.is_none()||ma==Some(0)){return false;}
    if !sa&&ma.is_none_or(|m|m==0) && (ha<=0||hb<=0){return false;}
    true
}
fn replay_recorded_usercmd(info:&[u8])->Option<Value>{
    use gs_common::layout::usercmd as u;
    let start=di::REF_PARAMS+rp::SIZE;
    let cmd=info.get(start..start+u::SIZE)?;
    let msec=cmd[u::MSEC];
    // HLTV placeholders and empty startup commands do not establish input.
    if msec==0{return None;}
    let movement=[f32_at(cmd,u::FORWARDMOVE),f32_at(cmd,u::SIDEMOVE),f32_at(cmd,u::UPMOVE)];
    let angles=xyz(cmd,u::VIEWANGLES)?;
    if !movement.iter().all(|n|n.is_finite()&&n.abs()<1e5){return None;}
    Some(json!({"msec":msec,"buttons":u16::from_le_bytes([cmd[u::BUTTONS],cmd[u::BUTTONS+1]]),"movement":movement,
        "angles":angles,"impulse":cmd[u::IMPULSE],"weaponSelect":cmd[u::WEAPONSELECT],"source":"recordedUsercmd"}))
}
const MAX_DEM_BYTES:usize=1024*1024*1024;
const MAX_DECODE_STEPS:usize=2_000_000;
const MAX_REPLAY_FRAMES:u32=1_500_000;
fn header(bytes: &[u8]) -> Result<String, String> {
    if bytes.len()>MAX_DEM_BYTES{return Err("DEM exceeds the 1 GiB limit.".into());}
    if bytes.len() < h::SIZE || &bytes[..6] != b"HLDEMO" {
        return Err("Expected a GoldSrc DEM file.".into());
    }
    if i32_at(bytes, h::DEMO_PROTOCOL) != 5 || i32_at(bytes, h::NET_PROTOCOL) != 48 {
        return Err("Only demo protocol 5 / network protocol 48 is supported.".into());
    }
    let offset = usize::try_from(i32_at(bytes, h::DIRECTORY_OFFSET))
        .map_err(|_| "Invalid demo directory")?;
    if offset < h::SIZE || offset > bytes.len().saturating_sub(4) {
        return Err("Invalid demo directory".into());
    }
    let count = i32_at(bytes, offset);
    if !(1..=1024).contains(&count) || offset + 4 + count as usize * d::SIZE > bytes.len() {
        return Err("Invalid demo directory entries".into());
    }
    for i in 0..count as usize {
        let at = offset + 4 + i * d::SIZE;
        let start =
            usize::try_from(i32_at(bytes, at + d::OFFSET)).map_err(|_| "Invalid demo entry")?;
        let length = usize::try_from(i32_at(bytes, at + d::FILE_LENGTH))
            .map_err(|_| "Invalid demo entry")?;
        if start < h::SIZE || start > offset || length > offset - start {
            return Err("Truncated or invalid demo entry".into());
        }
    }
    let map = cstr(&bytes[h::MAP_NAME..h::MAP_NAME + h::PATH_LEN]);
    Ok(map)
}
/// A chunked browser upload keeps the single complete DEM buffer in WASM.
/// Each JS Blob slice is temporary; the final Vec is moved into Replay.
#[wasm_bindgen]
pub struct DemoInput{bytes:Vec<u8>,total:usize}
#[wasm_bindgen]
impl DemoInput{
    #[wasm_bindgen(constructor)]
    pub fn new(total:usize)->Result<DemoInput,JsValue>{
        if total<h::SIZE||total>MAX_DEM_BYTES{return Err(JsValue::from_str("Expected a GoldSrc DEM file up to 1 GiB."));}
        let mut bytes=Vec::new();
        bytes.try_reserve_exact(total).map_err(|_|JsValue::from_str("Not enough browser memory to load this DEM."))?;
        Ok(Self{bytes,total})
    }
    pub fn append(&mut self,chunk:&[u8])->Result<(),JsValue>{
        if chunk.len()>8*1024*1024||chunk.len()>self.total-self.bytes.len(){
            return Err(JsValue::from_str("Invalid DEM upload chunk."));
        }
        self.bytes.extend_from_slice(chunk);Ok(())
    }
    pub fn finish(self)->Result<Replay,JsValue>{
        if self.bytes.len()!=self.total{return Err(JsValue::from_str("Incomplete DEM upload."));}
        Replay::new(self.bytes)
    }
}
#[wasm_bindgen]
pub struct Replay {
    player: DemoPlayer,
    demo_file_index: replay_demo_file::DemoFileIndex,
    map: String,
    clock: f64,
    steps: usize,
    frame_index: Vec<(f64, usize)>,
    aim_history_cache: replay_aim_history::AimHistoryCache,
    movement_history_cache: replay_movement::MovementHistoryCache,
    pose_history_cache: replay_pose_history::PoseHistoryCache,
    pov_animations: Vec<(f64, i32, i32, i32)>,
    pov_fovs: Vec<(f64, f32)>,
    pov_deploy_transitions: Vec<(f64,i32)>,
    replay_effect_index: Option<Vec<Value>>,
    replay_decal_index: Vec<Value>,
    replay_break_index: Vec<Value>,
    replay_corpse_index: Vec<Value>,
    replay_corpse_resets: Vec<f64>,
    estimated_decal_index: Vec<Value>,
    pov_screen_fades: Vec<(f64, [u8;10])>,
}
#[wasm_bindgen]
impl Replay {
    #[wasm_bindgen(constructor)]
    pub fn new(bytes: Vec<u8>) -> Result<Replay, JsValue> {
        let map = header(&bytes).map_err(|e| JsValue::from_str(&e))?;
        let demo_file_index=replay_demo_file::DemoFileIndex::parse(&bytes);
        let sys = Sys::new(Box::new(LocalDemo(RefCell::new(Some(bytes)))));
        let mut player = DemoPlayer::new(sys);
        if !player.load_game("local.dem") {
            return Err(JsValue::from_str("The demo could not be opened."));
        }
        Ok(Self {
            player,
            demo_file_index,
            map,
            clock: 0.,
            steps: 0,
            frame_index: Vec::new(),
            aim_history_cache: replay_aim_history::AimHistoryCache::default(),
            movement_history_cache: replay_movement::MovementHistoryCache::default(),
            pose_history_cache: Default::default(),
            pov_animations: Vec::new(),
            pov_fovs: Vec::new(),
            pov_deploy_transitions:Vec::new(),
            replay_effect_index: None,
            replay_decal_index: Vec::new(),
            replay_break_index: Vec::new(),
            replay_corpse_index: Vec::new(),
            replay_corpse_resets: Vec::new(),
            estimated_decal_index: Vec::new(),
            pov_screen_fades: Vec::new(),
        })
    }
    /// Run a bounded slice; call from a worker until complete.
    pub fn step(&mut self, batches: u32) -> Result<bool, JsValue> {
        for _ in 0..batches.clamp(1, 256) {
            if self.player.sys.stopped.get() {
                return Err(JsValue::from_str(
                    "Demo decoder stopped on invalid or unsupported data.",
                ));
            }
            if !self.player.is_loading() {
                return Ok(true);
            }
            self.steps += 1;
            if self.steps > MAX_DECODE_STEPS || self.player.world.sequence_nr > MAX_REPLAY_FRAMES {
                return Err(JsValue::from_str(
                    "Demo exceeds the replay decoding budget (1.5 million entity frames).",
                ));
            }
            self.clock += 0.001;
            self.player.run_modules(self.clock);
            self.player.sys.take_log();
        }
        Ok(false)
    }
    pub fn metadata(&mut self) -> String {
        let start = self.player.start_time();
        let end = self.player.end_time();
        let playback_start=if !self.player.is_loading()&&!self.player.world.is_hltv {
            self.pov_playback_start().filter(|t|*t>=start&&*t<end)
        }else{None};
        json!({"map":self.map,"frames":self.player.world.sequence_nr,"start":start,"playbackStart":playback_start,"end":end,"hltv":self.player.world.is_hltv,"localSlot":if self.player.world.is_hltv{None}else{Some(self.player.world.player_num+1)},"mapCrc":self.player.world.server_crc as u32,"demoContainer":self.demo_file_index.status()}).to_string()
    }
    /// A bounded playable prefix, not the predicted total duration. For POV,
    /// wait until a real Playback packet is matched instead of showing sign-on.
    pub fn preview_metadata(&mut self)->String{
        let mut meta:Value=serde_json::from_str(&self.metadata()).unwrap_or_default();
        let start=meta["start"].as_f64().unwrap_or_default();
        let end=meta["end"].as_f64().unwrap_or_default();
        let actual_start=if self.player.world.is_hltv{start}else{
            let Some(t)=self.pov_playback_start()else{return "null".into()};
            meta["playbackStart"]=json!(t);t
        };
        if !actual_start.is_finite()||end-actual_start<8.||self.player.world.sequence_nr<1000{return "null".into();}
        meta.to_string()
    }
    /// Drop only derived indexes built while watching the prefix. Source
    /// snapshots, protocol receipts and original event records remain intact.
    pub fn finish_preview(&mut self){
        self.frame_index.clear();self.aim_history_cache.clear();self.movement_history_cache.clear();self.pose_history_cache.clear();self.pov_animations.clear();self.pov_fovs.clear();self.pov_deploy_transitions.clear();
        self.replay_effect_index=None;self.replay_decal_index.clear();self.replay_break_index.clear();self.replay_corpse_index.clear();self.replay_corpse_resets.clear();self.pov_screen_fades.clear();
        self.estimated_decal_index.clear();
    }
    /// Protocol inventory includes valid framed records independent of entity snapshots.
    /// Recorded director metadata only; never execute commands or expose raw text/audio.
    pub fn director_events(&self)->String{
        let world=&self.player.world;
        let mut rows=Vec::new();
        for c in &world.replay_director_commands{
            let time=c.time;
            let mut r=MsgReader::new(&c.data);
            let mut value=match c.kind {
                1=>json!({"kind":"START"}),
                2=>json!({"kind":"EVENT","primary":r.read_i16() as u16,"secondary":r.read_i16()as u16,"flags":r.read_i32()as u32}),
                3=>json!({"kind":"MODE","mode":r.read_u8()}),
                4|14=>{
                    let origin=r.read_coord3();let angles=r.read_coord3();let fov=r.read_u8();
                    let last=if c.kind==14{u16::from(r.read_u8())}else{r.read_i16()as u16};
                    if !origin.iter().chain(angles.iter()).all(|v|v.is_finite())||!(1..180).contains(&fov){continue;}
                    json!({"kind":if c.kind==4{"CAMERA"}else{"CAMPATH"},"origin":origin,"angles":angles,"fov":fov,"targetOrFlags":last})
                },
                5=>json!({"kind":"TIMESCALE","scale":r.read_f32()}),
                6|7|9|10=>json!({"kind":c.name(),"excluded":true}),
                8=>json!({"kind":"STATUS","slots":r.read_i32(),"spectators":r.read_i32(),"proxies":r.read_i16()as u16}),
                11=>json!({"kind":"CHASE","primary":r.read_i16()as u16,"secondary":r.read_i16()as u16,"distance":r.read_f32(),"flags":r.read_u8()}),
                12=>json!({"kind":"INEYE","target":r.read_i16()as u16}),
                13=>json!({"kind":"MAP","target":r.read_i16()as u16,"angle":r.read_f32(),"distance":r.read_f32()}),
                15=>{
                    let n=r.read_u8();let mut points=Vec::new();
                    for _ in 0..n{
                        let offset=f32::from(r.read_i16())/100.;let origin=r.read_coord3();
                        let angles=r.read_coord3();let fov=r.read_u8();let flags=r.read_u8();
                        if !(1..180).contains(&fov){continue;}
                        points.push(json!({"offset":offset,"origin":origin,"angles":angles,"fov":fov,"flags":flags}));
                    }
                    json!({"kind":"WAYPOINTS","points":points})
                },
                _=>continue,
            };
            if r.bad()||(!matches!(c.kind,6|7|9|10)&&!r.at_end()){continue;}
            value["time"]=json!(time);value["source"]=json!("svc_director");rows.push(value);
        }
        for (t,scale) in &world.replay_timescales{rows.push(json!({"time":t,"kind":"TIMESCALE","source":"svc_timescale","scale":scale}));}
        rows.sort_by(|a,b|a["time"].as_f64().unwrap_or_default().total_cmp(&b["time"].as_f64().unwrap_or_default()));
        json!(rows).to_string()
    }
    /// Privacy-screened, typed assignments in the original DEM file clock.
    /// These are observed commands, not a reconstruction of client config.
    pub fn recorded_settings(&self)->String {
        if self.player.world.is_hltv {return json!({"changes":[],"matched":0,"consoleRecords":0,"complete":true}).to_string();}
        self.demo_file_index.recorded_settings().to_string()
    }
    pub fn protocol_inventory(&self) -> String {
        let mut rows=replay_inventory::inventory(&self.player.world).as_array().cloned().unwrap_or_default();
        rows.extend(self.demo_file_index.rows());
        rows.extend(replay_snapshots::inventory(&self.player.world));json!(rows).to_string()
    }
    pub fn protocol_occurrences(&self,group:&str,id:&str,offset:usize)->String {
        if group=="Demo record"{return self.demo_file_index.page(id,offset).to_string();}
        if group==replay_snapshots::GROUP{return replay_snapshots::occurrences(&self.player.world,id,offset).to_string();}
        replay_inventory::occurrences(&self.player.world,group,id,offset).to_string()
    }
    /// Direct entity state from a retained decoded frame; no render interpolation.
    pub fn resource_receipt(&self,index:usize,offset:usize,filter:&str)->String{
        replay_resources::packet(&self.player.world,index,offset,filter).to_string()
    }
    pub fn baseline_receipt(&self,index:usize,offset:usize,filter:&str)->String{
        replay_snapshots::baseline(&self.player.world,index,offset,filter).to_string()
    }
    pub fn snapshot_entities(&mut self,seq:u32,offset:usize,filter:&str)->String{
        replay_snapshots::entities(&mut self.player.world,seq,offset,filter).to_string()
    }
    /// Incoming packet entries and field masks recorded before stored recompression.
    pub fn snapshot_wire(&mut self,seq:u32,offset:usize,filter:&str)->String{
        replay_snapshots::wire(&mut self.player.world,seq,offset,filter).to_string()
    }
    pub fn wire_summary(&self)->String{replay_snapshots::wire_summary(&self.player.world).to_string()}
    pub fn snapshot_at(&mut self,time:f64,offset:usize,filter:&str)->String{
        let Some(seq)=replay_snapshots::at_time(&self.player.world,time)else{return json!({"available":false,"reason":"No stored frame at or before this time"}).to_string()};
        replay_snapshots::entities(&mut self.player.world,seq,offset,filter).to_string()
    }
    /// Decode only recognized, recorded user messages. No server text or commands are executed.
    pub fn events(&self) -> String {
        let world = &self.player.world;
        let mut events = Vec::<Value>::new();
        let mut previous_identity: Option<&Vec<(Vec<u8>,Vec<u8>,i32)>>=None;
        let local_slot=(!world.is_hltv).then_some(world.player_num+1);
        for id in world.frame_ids() {
            let Some(frame) = world.frame(id) else {
                continue;
            };
            let history = &world.player_history;
            let known = history
                .partition_point(|(seq, _)| *seq <= frame.seqnr)
                .checked_sub(1)
                .and_then(|i| history.get(i))
                .map(|(_, ids)| ids);
            if let Some(known)=known {
                if previous_identity.is_none_or(|old| !std::ptr::eq(old,known)) {
                    for (i,(name,_,uid)) in known.iter().enumerate() {
                        let old=previous_identity.and_then(|list|list.get(i));
                        if old.is_none_or(|(n,_,id)|*id!=*uid||n.is_empty()!=name.is_empty()) {
                            events.push(json!({"time":frame.time,"kind":"identity","slot":i+1,
                                "userId":uid,"connected":!name.is_empty()}));
                        }
                    }
                    previous_identity=Some(known);
                }
            }
            let player_name = |slot: u8| {
                known
                    .and_then(|ids| usize::from(slot).checked_sub(1).and_then(|i| ids.get(i)))
                    .map(|(name, _, _)| cstr(name))
                    .filter(|n| !n.is_empty())
            };
            let mut data = frame.user_messages.as_slice();
            while let Some((&cmd, rest)) = data.split_first() {
                let Some(msg) = world.user_msg(i32::from(cmd)) else {
                    break;
                };
                let (len, rest) = if msg.size == -1 {
                    let Some((&n, rest)) = rest.split_first() else {
                        break;
                    };
                    (usize::from(n), rest)
                } else {
                    let Ok(n) = usize::try_from(msg.size) else {
                        break;
                    };
                    (n, rest)
                };
                let Some(payload) = rest.get(..len) else {
                    break;
                };
                data = &rest[len..];
                let time = frame.time;
                let name = cstr(&msg.name);
                let before=events.len();
                match name.as_str() {
                    "TeamInfo" if len>=2 => events.push(json!({"time":time,"kind":"team","slot":payload[0],"team":cstr(&payload[1..])})),
                    "TeamScore" if len>=3 => {
                        if let Some(end)=payload.iter().position(|&b|b==0) {
                            if let Some(s)=payload.get(end+1..end+3){events.push(json!({"time":time,"kind":"score","team":cstr(&payload[..end]),"score":i16::from_le_bytes([s[0],s[1]])}));}
                        }
                    }
                    "DeathMsg" if len>=4 => {
                        let mut row=json!({"time":time,"kind":"death","killer":payload[0],"victim":payload[1],"killerName":player_name(payload[0]),"victimName":player_name(payload[1]),"headshot":payload[2]!=0,"weapon":cstr(&payload[3..])});
                        if let Some((flags,position,assistant,rarity))=death_message_extension(payload){
                            row["deathMessageFlags"]=json!(flags);
                            if let Some(position)=position{row["deathPosition"]=json!(position);}
                            if let Some(assistant)=assistant{row["assistant"]=json!(assistant);if assistant>0{row["assistantName"]=json!(player_name(assistant));}}
                            if let Some(rarity)=rarity{row["killRarity"]=json!(rarity);}
                        }
                        events.push(row);
                    },
                    "ScoreInfo" if len>=9 => events.push(json!({"time":time,"kind":"playerScore","slot":payload[0],"kills":i16::from_le_bytes([payload[1],payload[2]]),"deaths":i16::from_le_bytes([payload[3],payload[4]])})),
                    "SpecHealth2" if len==2 => events.push(json!({"time":time,"kind":"health","slot":payload[1],"health":payload[0]})),
                    "HLTV" if len==2 && payload[1]&0x80!=0 => events.push(json!({"time":time,"kind":"health","slot":payload[0],"health":payload[1]&0x7f})),
                    "HLTV" if len==2 => events.push(json!({"time":time,"kind":"fov","slot":payload[0],"fov":if payload[1]==0{90}else{payload[1]}})),
                    "ScoreAttrib" if len==2 => events.push(json!({"time":time,"kind":"attributes","slot":payload[0],"flags":payload[1]})),
                    "Account" if len==5 => events.push(json!({"time":time,"kind":"account","slot":payload[0],"money":i32_at(payload,1)})),
                    "Money" if len==5 && local_slot.is_some() => events.push(json!({"time":time,"kind":"account","slot":local_slot,"money":i32_at(payload,0)})),
                    "Battery" if len==2 && local_slot.is_some() => events.push(json!({"time":time,"kind":"armor","slot":local_slot,"armor":i16::from_le_bytes([payload[0],payload[1]])})),
                    "CurWeapon" if len==3 && payload[0]!=0 && local_slot.is_some() => events.push(json!({"time":time,"kind":"activeWeapon","slot":local_slot,"weaponId":payload[1],"clip":if payload[2]==255{None}else{Some(payload[2])}})),
                    "AmmoX" if len==2 && local_slot.is_some() => events.push(json!({"time":time,"kind":"ammo","slot":local_slot,"type":payload[0],"count":payload[1]})),
                    "WeaponList" if local_slot.is_some() => {
                        if let Some(n)=payload.iter().position(|&b|b==0) {
                            if let Some(fields)=payload.get(n+1..n+9) {
                                events.push(json!({"time":time,"kind":"weaponList","weaponId":fields[6],"ammoType":if fields[0]==255{None}else{Some(fields[0])},"name":cstr(&payload[..n])}));
                            }
                        }
                    }
                    "BarTime" if len==2 => {
                        let seconds=i16::from_le_bytes([payload[0],payload[1]]);
                        events.push(json!({"time":time,"kind":"progress","slot":local_slot,"seconds":seconds,"percent":0}));
                    }
                    "BarTime2" if len==4 => {
                        let seconds=i16::from_le_bytes([payload[0],payload[1]]);
                        let percent=i16::from_le_bytes([payload[2],payload[3]]).clamp(0,100);
                        events.push(json!({"time":time,"kind":"progress","slot":local_slot,"seconds":seconds,"percent":percent}));
                    }
                    "BombDrop" if len>=7 => {
                        let coord=|i:usize|f32::from(i16::from_le_bytes([payload[i],payload[i+1]]))/8.;
                        events.push(json!({"time":time,"kind":"bombDrop","origin":[coord(0),coord(2),coord(4)],"planted":payload[6]!=0}));
                    }
                    "BombPickup" if len==0 => events.push(json!({"time":time,"kind":"bombPickup"})),
                    "RoundTime" if len==2 => events.push(json!({"time":time,"kind":"roundTime","seconds":i16::from_le_bytes([payload[0],payload[1]])})),
                    "TextMsg" if len>=2 => {
                        let token=cstr(&payload[1..]);
                        let result=match token.as_str(){
                            "#Terrorists_Win"|"#Target_Bombed"|"#VIP_Assassinated"|"#Terrorists_Escaped"|"#Hostages_Not_Rescued"=>Some("TERRORIST"),
                            "#CTs_Win"|"#Bomb_Defused"|"#Target_Saved"|"#All_Hostages_Rescued"|"#VIP_Escaped"|"#CTs_PreventEscape"|"#Terrorists_Not_Escaped"=>Some("CT"),
                            "#Round_Draw"=>Some("DRAW"),
                            "#Game_Commencing"|"#Game_will_restart_in"=>Some("RESTART"),
                            _=>None,
                        };
                        if let Some(result)=result{events.push(json!({"time":time,"kind":"roundOutcome","result":result,"token":token}));}
                    }
                    _=>if let Some(row)=replay_hud_message(f64::from(time),&name,payload,local_slot,world.max_clients){events.push(row);},
                }
                if events.len()>before {
                    let key=replay_inventory::user_key(cmd,&msg.name);
                    for row in &mut events[before..]{row["messageKey"]=json!(key);row["message"]=json!(name);row["payloadBytes"]=json!(len);}
                }
            }
        }
        // Ping packets carry a zero-based player slot on the wire and are
        // retained even when a packet lacks an entity snapshot.
        for (time,slot,ping,loss) in &world.replay_pings {
            if !time.is_finite() {continue;}
            events.push(json!({"time":time,"kind":"ping","slot":slot,"ping":ping,"loss":loss,"serviceId":17}));
        }
        events.sort_by(|a,b|a["time"].as_f64().unwrap_or_default().total_cmp(&b["time"].as_f64().unwrap_or_default()));
        json!(events).to_string()
    }
    /// Local-only chat and HUD display receipts; not in the metadata inspector.
    pub fn display_messages(&self)->String{replay_display_text::messages(&self.player.world).to_string()}
    /// Recorded, typed game sound messages. Only allowlisted non-musical WAV effects
    /// are exported, not arbitrary sentences, voice, soundtrack or URLs.
    pub fn client_events(&self) -> String {
        json!(self.client_event_list()).to_string()
    }
    /// Data-only game-script event fields. The event index identifies a
    /// registered resource; no scripts are executed, and arbitrary names
    /// outside the simple event resource convention are not exported.
    pub fn protocol_client_metadata(&self)->String{
        let world=&self.player.world;
        json!(world.replay_protocol_events.iter().map(|event|protocol_client_fields(world,event)).collect::<Vec<_>>()).to_string()
    }
    /// Exact safe typed user payload fields from the original packet time,
    /// including sign-on messages. Never expose raw payload bytes.
    pub fn protocol_user_metadata(&self)->String{
        let world=&self.player.world;let local=(!world.is_hltv).then_some(world.player_num+1);
        let mut rows=Vec::new();
        for record in world.replay_protocol_users.iter().chain(&world.replay_radio_messages){
            let name=cstr(&record.name);
            if let Some(mut row)=protocol_user_fields(f64::from(record.time),&name,&record.payload,local,world.max_clients){
                row["messageKey"]=json!(replay_inventory::user_key(record.id,&record.name));
                row["message"]=json!(name);row["payloadBytes"]=json!(record.payload_bytes);
                rows.push(row);
            }
        }
        json!(rows).to_string()
    }
    /// Typed network sound attributes; unapproved resources and sentence
    /// content are deliberately omitted, not loaded or played.
    /// Full typed temporary-entity parameters, independent of which
    /// visual effects the current renderer implements.
    /// One original local client-data packet's selected wire fields, decoded on demand.
    pub fn protocol_client_receipt(&self,index:usize)->String{
        replay_local_client::packet(&self.player.world,index).to_string()
    }
    pub fn protocol_client_receipt_summary(&self)->String{replay_local_client::summary(&self.player.world).to_string()}
    pub fn local_hud_events(&self)->String{replay_local_client::hud_events(&self.player.world).to_string()}
    pub fn protocol_service_metadata(&self,id:u8)->String{
        replay_protocol_service::records(&self.player.world,id).to_string()
    }
    pub fn protocol_temp_metadata(&self)->String{
        let world=&self.player.world;
        json!(world.replay_temps.iter().filter_map(|(time,data)|protocol_temp_fields(world,*time,data)).collect::<Vec<_>>()).to_string()
    }
    pub fn protocol_sound_metadata(&self)->String{
        let world=&self.player.world;
        json!(world.replay_protocol_sounds.iter().filter_map(|(time,kind,data)|sound_packet_metadata(world,*time,*kind,data,true)).collect::<Vec<_>>()).to_string()
    }
    /// Original local prediction events attached to a stored playback frame.
    /// A DEM file clock is never substituted for packet playback time. Match
    /// back to file provenance only when the exact numeric body is unique.
    pub fn local_predicted_events(&self)->String{
        let world=&self.player.world;
        if world.is_hltv{return "[]".into();}
        let file_index=self.demo_file_index.local_event_file_index();
        let mut rows=Vec::new();
        for id in world.frame_ids(){
            let Some(frame)=world.frame(id)else{continue;};
            if !frame.time.is_finite(){continue;}
            for (ordinal,(kind,payload)) in demo_fields(&frame.demo_data).into_iter().enumerate(){
                if kind!=6||rows.len()>=200_000{continue;}
                let Ok(key)=<[u8;84]>::try_from(payload)else{continue;};
                let index=i32_at(payload,4);let delay=f32_at(payload,8);
                let args=EventArgs(Box::new(payload[12..84].try_into().unwrap()));
                let script=world.replay_event_name(index).map(cstr).filter(|n|n.starts_with("events/")&&n.ends_with(".sc")&&n.len()<96&&!n.contains("..")&&n.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'/'|b'_'|b'.'|b'-')));
                let matches=file_index.get(&key).map(Vec::as_slice).unwrap_or_default();
                let file=if let [(section,offset,frame,time)]=matches{Some(json!({"directoryEntry":section,"fileOffset":offset,"fileFrame":frame,"fileTime":time}))}else{None};
                let scheduled=(delay.is_finite()&&(0. ..=60.).contains(&delay)).then(||f64::from(frame.time)+f64::from(delay));
                rows.push(json!({"kind":"recordedLocalPrediction","slot":world.player_num+1,"storedFrame":id,"packetSequence":frame.seqnr,"frameTime":frame.time,"scheduledEventTime":scheduled,"frameCommandOrdinal":ordinal,"eventIndex":index,"flags":i32_at(payload,0),"delay":delay,"script":script,"fileMatches":matches.len(),"file":file,
                    "arguments":{"flags":args.flags(),"entity":args.entindex(),"origin":args.origin(),"angles":args.angles(),"velocity":args.velocity(),"ducking":args.ducking(),"floatParameters":[args.fparam1(),args.fparam2()],"integerParameters":[args.iparam1(),args.iparam2()],"booleanParameters":[args.bparam1(),args.bparam2()]}}));
            }
        }json!(rows).to_string()
    }
    fn client_event_list(&self) -> Vec<Value> {
        let world = &self.player.world;
        let mut events = Vec::new();
        let mut local_network=std::collections::HashSet::new();
        for id in world.frame_ids() {
            if let Some(frame) = world.frame(id) {
                for (n, event) in frame.replay_client_events.iter().enumerate() {
                    if events.len() >= 200_000 {
                        break;
                    }
                    if let Some(e) = client_event(world, frame.time, frame.seqnr, n, event) {
                        if !world.is_hltv&&e["slot"].as_i64()==Some(i64::from(world.player_num+1)){
                            local_network.insert(((frame.time+event.delay).to_bits(),event.index,event.args));
                        }
                        events.push(e);
                    }
                }
            }
        }
        // A POV file may only record predicted local events, not svc_event.
        // Use the stored frame to which native demo playback attaches command 6.
        // Do not infer the original camera/animation (recorded refdef still wins)
        // or merge two distinct, close-together original prediction commands.
        if !world.is_hltv{
            for id in world.frame_ids(){
                let Some(frame)=world.frame(id)else{continue;};
                for (n,(kind,data)) in demo_fields(&frame.demo_data).into_iter().enumerate(){
                    if kind!=6||events.len()>=200_000{continue;}
                    let Ok(index)=u16::try_from(i32_at(data,4))else{continue;};let delay=f32_at(data,8);
                    if !delay.is_finite()||!(0. ..=60.).contains(&delay){continue;}
                    let args:[u8;72]=data[12..84].try_into().unwrap();
                    if EventArgs(Box::new(args)).entindex()!=world.player_num+1||local_network.contains(&((frame.time+delay).to_bits(),index,args)){continue;}
                    let event=gs_hltv::world::ReplayClientEvent{index,packet_index:None,args,delay};
                    if let Some(mut e)=client_event(world,frame.time,frame.seqnr,n,&event){
                        e["source"]=json!("recordedLocalPrediction");e["eventIndex"]=json!(index);e["packetSequence"]=json!(frame.seqnr);e["frameTime"]=json!(frame.time);e["flags"]=json!(i32_at(data,0));
                        if let Some(sound)=e.get_mut("sound").filter(|s|s.is_object()){
                            sound["eventProvenance"]=json!("recordedLocalPrediction");sound["packetSequence"]=json!(frame.seqnr);
                        }
                        events.push(e);
                    }
                }
            }
        }
        events.sort_by(|a, b| {
            a["time"]
                .as_f64()
                .unwrap_or_default()
                .total_cmp(&b["time"].as_f64().unwrap_or_default())
        });
        events
    }
    pub fn sound_events(&self) -> String {
        let world = &self.player.world;
        let mut sounds = Vec::new();
        const LIMIT: usize = 200_000;
        for id in world.frame_ids() {
            if let Some(frame) = world.frame(id) {
                for (kind, bytes) in &frame.replay_sounds {
                    if sounds.len() >= LIMIT {
                        break;
                    }
                    if let Some(event) = sound_event(world, frame.time, *kind, bytes) {
                        sounds.push(event);
                    }
                }
            }
        }
        for (time, kind, bytes) in &world.replay_unframed_sounds {
            if sounds.len() >= LIMIT {
                break;
            }
            if let Some(event) = sound_event(world, *time, *kind, bytes) {
                sounds.push(event);
            }
        }
        // The protocol receipt index also retains sign-on static starts that
        // precede the first buffered frame. Only supplement exact named map
        // ambience from those receipts, never re-read arbitrary precache paths.
        // This keeps an initial loop restorable on seek, including demos whose
        // server never retransmits the ambient_generic start in playback.
        let mut static_map_sounds=sounds.iter().filter(|e|e["static"]==true&&
            e["path"].as_str().is_some_and(|p|p.starts_with("sound/ambience/"))).map(Value::to_string).collect::<std::collections::BTreeSet<_>>();
        for (time,kind,bytes) in &world.replay_protocol_sounds {
            if sounds.len()>=LIMIT {break;}
            if *kind!=29 {continue;}
            let Some(e)=sound_event(world,*time,*kind,bytes)else{continue;};
            if !e["path"].as_str().is_some_and(|p|p.starts_with("sound/ambience/"))||!static_map_sounds.insert(e.to_string()){continue;}
            sounds.push(e);
        }
        if !world.is_hltv {
            for id in world.frame_ids() {
                let Some(f) = world.frame(id) else {
                    continue;
                };
                let Some(info) = f.demo_info.as_ref() else {
                    continue;
                };
                let Some(origin) = xyz(&info[..], di::REF_PARAMS + rp::VIEWORG) else {
                    continue;
                };
                for (kind, data) in demo_fields(&f.demo_data) {
                    if sounds.len() >= LIMIT {
                        break;
                    }
                    if kind != 8 {
                        continue;
                    }
                    let n = i32_at(data, 4) as usize;
                    let channel = i32_at(data, 0);
                    if !(0..=7).contains(&channel) {
                        continue;
                    }
                    let Some(path) = effect_path(&data[8..8 + n]) else {
                        continue;
                    };
                    let volume = f32_at(data, 8 + n);
                    let attenuation = f32_at(data, 12 + n);
                    let flags = i32_at(data, 16 + n);
                    let pitch = i32_at(data, 20 + n);
                    if !volume.is_finite()
                        || !attenuation.is_finite()
                        || !(0..=255).contains(&pitch)
                    {
                        continue;
                    }
                    sounds.push(json!({"time":f.time,"kind":"sound","source":"recordedLocal","path":path,
                        "entity":world.player_num+1,"channel":channel,"origin":origin,"volume":volume.clamp(0.,1.),
                        "attenuation":attenuation.clamp(0.,4.),"pitch":pitch,"flags":flags,"static":false}));
                }
            }
        }
        // A stock SendAudio sentence is a centered client-side radio cue, not
        // a sound at the speaking player's world origin. Do not invent missing
        // team-only messages in HLTV; retain the exact delivered pitch and time.
        let mut radio=std::collections::BTreeMap::<&str,Vec<f64>>::new();
        let mut receipt_keys=std::collections::BTreeSet::new();
        let mut radio_sounds=Vec::new();
        // The separate, bounded receipt index means even a long recording
        // that fills the ordinary effect budget retains its radio cues.
        for record in &world.replay_radio_messages{
            let Some(cue)=gs_common::radio::parse_radio(&record.payload)else{continue;};
            if !receipt_keys.insert((record.time.to_bits(),cue.sender,cue.path,cue.pitch)){continue;}
            radio.entry(cue.path).or_default().push(f64::from(record.time));
            radio_sounds.push(json!({"time":record.time,"kind":"sound","source":"recordedRadio","message":"SendAudio",
                "path":cue.path,"sender":cue.sender,"entity":cue.sender,"channel":0,"origin":[0.,0.,0.],
                "volume":1.0,"attenuation":0.0,"pitch":cue.pitch,"flags":0,"static":false}));
        }
        for times in radio.values_mut(){times.sort_by(f64::total_cmp);}
        sounds.retain(|e|{
            if e["source"]!="recordedLocal" {return true;}
            let Some(path)=e["path"].as_str()else{return true;};
            let t=e["time"].as_f64().unwrap_or_default();
            !radio.get(path).is_some_and(|times|times.get(times.partition_point(|x|*x<t-0.09)).is_some_and(|x|*x<=t+0.09))
        });
        if !world.is_hltv {
            // ReloadSound is a local client cue, not a positioned HLTV sound.
            let slot=world.player_num+1;
            let mut observed=sounds.iter().filter(|a|a["entity"].as_i64()==Some(i64::from(slot)))
                .filter_map(|a|{
                    let path=a["path"].as_str()?;
                    matches!(path,"sound/weapons/generic_reload.wav"|"sound/weapons/generic_shot_reload.wav").then(||(path.to_owned(),a["time"].as_f64().unwrap_or_default()))
                }).collect::<Vec<_>>();
            for id in world.frame_ids(){
                let Some(f)=world.frame(id)else{continue;};
                let mut data=f.user_messages.as_slice();
                while let Some((&cmd,rest))=data.split_first(){
                    let Some(msg)=world.user_msg(i32::from(cmd))else{break;};
                    let (len,rest)=if msg.size==-1{let Some((&n,rest))=rest.split_first()else{break;};(usize::from(n),rest)}
                        else{let Ok(n)=usize::try_from(msg.size)else{break;};(n,rest)};
                    let Some(payload)=rest.get(..len)else{break;};data=&rest[len..];
                    if len!=2||cstr(&msg.name)!="ReloadSound"||sounds.len()>=LIMIT{continue;}
                    let Some(e)=replay_hud_message(f64::from(f.time),"ReloadSound",payload,Some(slot),world.max_clients)else{continue;};
                    let t=f64::from(f.time);let path=e["path"].as_str().unwrap_or_default();
                    if observed.iter().any(|(p,old)|p==path&&(*old-t).abs()<0.045){continue;}
                    let origin=f.demo_info.as_ref().and_then(|i|xyz(&i[..],di::REF_PARAMS+rp::VIEWORG)).unwrap_or([0.;3]);
                    sounds.push(json!({"time":t,"kind":"sound","source":"recordedReload","path":path,"entity":slot,"channel":1,"origin":origin,"volume":e["volume"],"attenuation":0.0,"pitch":100,"flags":0,"static":false}));
                    observed.push((path.to_owned(),t));
                }
            }
        }
        let mut local_fire: Vec<f64> = sounds
            .iter()
            .filter(|e| {
                e["source"] == "recordedLocal"
                    && e["channel"] == 1
                    && e["path"]
                        .as_str()
                        .is_some_and(|p| p.starts_with("sound/weapons/"))
            })
            .filter_map(|e| e["time"].as_f64())
            .collect();
        local_fire.sort_by(f64::total_cmp);
        let mut actual_local_fire=std::collections::BTreeMap::<String,Vec<f64>>::new();
        if !world.is_hltv{
            for e in sounds.iter().filter(|e|e["entity"].as_i64()==Some(i64::from(world.player_num+1))&&e["channel"]==1){
                if let (Some(t),Some(p))=(e["time"].as_f64(),e["path"].as_str().filter(|p|p.starts_with("sound/weapons/"))){
                    actual_local_fire.entry(weapon_sample_family(p).to_owned()).or_default().push(t);
                }
            }
            for times in actual_local_fire.values_mut(){times.sort_by(f64::total_cmp);}
        }
        for event in self.client_event_list() {
            if sounds.len() >= LIMIT {
                break;
            }
            if let Some(sound) = event.get("sound").filter(|v| !v.is_null()) {
                let time = sound["time"].as_f64().unwrap_or_default();
                let nearby=if sound["eventProvenance"]=="recordedLocalPrediction"{
                    // A nearby reload/selection sample is not a recorded shot.
                    // Compare the approved weapon sample family (variant suffix
                    // differences are allowed) as well as actor, channel and time.
                    let family=weapon_sample_family(sound["path"].as_str().unwrap_or_default());
                    actual_local_fire.get(family).is_some_and(|times|times.get(times.partition_point(|t|*t<time-0.045)).is_some_and(|t|*t<=time+0.045))
                }else{local_fire.get(local_fire.partition_point(|t| *t < time - 0.045)).is_some_and(|t| *t <= time + 0.045)};
                // Prefer an actual local sample over the duplicate event-derived variant.
                if world.is_hltv
                    || sound["entity"].as_i64() != Some(i64::from(world.player_num + 1))
                    || !nearby
                {
                    sounds.push(sound.clone());
                }
            }
        }
        sounds.extend(radio_sounds);
        sounds.sort_by(|a, b| {
            a["time"]
                .as_f64()
                .unwrap_or_default()
                .total_cmp(&b["time"].as_f64().unwrap_or_default())
        });
        json!(sounds).to_string()
    }
    /// Navigate exact stored sample times, not an estimated video frame rate.
    pub fn adjacent_frame_time(&self,time:f64,direction:i32)->f64 {
        if self.frame_index.is_empty(){return time;}
        let idx=if direction>0 {self.frame_index.partition_point(|(t,_)|*t<=time+0.00001).min(self.frame_index.len()-1)}else{self.frame_index.partition_point(|(t,_)|*t<time-0.00001).saturating_sub(1)};
        self.frame_index.get(idx).map_or(time,|(t,_)|*t)
    }
    /// Match the exact Playback-section packet sequence and recorded view
    /// bytes to its stored frame. No heuristic idle-time trimming.
    fn pov_playback_start(&self)->Option<f64>{
        use gs_common::layout::{demo_info as di,ref_params as rp};
        let packets:std::collections::HashSet<_>=self.demo_file_index.playback_packets().iter().copied().collect();
        if packets.is_empty(){return None;}
        self.player.world.frame_ids().into_iter().filter_map(|id|{
            let f=self.player.world.frame(id)?;
            let info=f.demo_info.as_ref()?;
            let view:[u8;12]=info[di::REF_PARAMS+rp::VIEWORG..di::REF_PARAMS+rp::VIEWORG+12].try_into().ok()?;
            packets.contains(&(f.replay_source.packet_sequence,view)).then_some(f64::from(f.time))
        }).find(|t|t.is_finite())
    }
    /// Bounded recorded player positions used solely to seed overview reachability.
    pub fn overview_seeds(&mut self)->String {
        use gs_common::layout::{demo_info as di,ref_params as rp};
        let local=(!self.player.world.is_hltv).then_some(self.player.world.player_num+1);
        let playback_start=local.and_then(|_|self.pov_playback_start());
        let ids=self.player.world.frame_ids();let stride=(ids.len()/800).max(1);let mut seen=std::collections::HashSet::new();let mut result=Vec::new();let max=self.player.world.max_clients;
        for id in ids.into_iter().step_by(stride){
            let Some(stored)=self.player.world.frame(id)else{continue;};
            if playback_start.is_some_and(|t|f64::from(stored.time)<t){continue;}
            if let Some(slot)=local {
                if let Some(info)=stored.demo_info.as_ref() {
                    if i32_at(&info[..],di::REF_PARAMS+0xb0)==slot && i32_at(&info[..],di::REF_PARAMS+0x44)==0 {
                        if let Some(pos)=xyz(&info[..],di::REF_PARAMS+rp::SIMORG){
                            let key=pos.map(|p|(p/64.).round() as i32);
                            if seen.insert(key){result.push(pos);}
                        }
                    }
                }
            }
            let Some(frame)=self.player.world.uncompressed(id)else{continue;};
            for ent in &frame.ents {
                let slot=i32_at(ent,e::NUMBER);
                if Some(slot)==local||!(1..=max).contains(&slot)||i32_at(ent,e::MODELINDEX)<=0||i16::from_le_bytes([ent[e::SOLID],ent[e::SOLID+1]])==0{continue;}
                if let Some(pos)=xyz(ent,e::ORIGIN){let key=pos.map(|p|(p/64.).round() as i32);if seen.insert(key){result.push(pos);}}
                if result.len()>=5000{break;}
            }
            if result.len()>=5000{break;}
        }
        json!(result).to_string()
    }
    /// Exact recorded temporary-entity payloads decoded by the common protocol parser.
    /// The public result is bounded, data-only and has no script evaluation.
    pub fn effect_events(&self) -> String {
        json!(replay_effects(&self.player.world)).to_string()
    }
    fn ensure_effect_index(&mut self) {
        if self.replay_effect_index.is_none() {
            let mut decoded=replay_effects(&self.player.world);
            if self.player.world.is_hltv {attach_flash_poses(&mut self.player.world,&mut decoded);}
            self.replay_decal_index=decoded.iter().filter(|e|matches!(e["kind"].as_str(),Some("decal"|"decalReset"|"spray"|"sprayReset"))).cloned().collect();
            self.replay_break_index=decoded.iter().filter(|e|e["kind"]=="breakModel").cloned().collect();
            self.replay_corpse_index=decoded.iter().filter(|e|e["kind"]=="corpse").cloned().collect();
            self.replay_corpse_resets=decoded.iter().filter(|e|matches!(e["kind"].as_str(),Some("decalReset"|"corpseReset"))).filter_map(|e|e["time"].as_f64()).collect();
            self.replay_effect_index = Some(decoded);
            self.pov_screen_fades = recorded_screen_fades(&self.player.world);
        }
    }
    /// Asset names only, bounded and deduplicated. The browser independently
    /// allowlists against the approved catalog before fetching any file.
    pub fn effect_assets(&mut self) -> String {
        self.ensure_effect_index();
        let mut sprites=std::collections::BTreeSet::new();
        let mut models=std::collections::BTreeSet::new();
        for e in self.replay_effect_index.as_deref().unwrap_or(&[]) {
            for field in ["sprite","dropSprite"] {
                if let Some(name)=e[field].as_str().filter(|n|sprite_path(n).is_some()){
                    sprites.insert(name.to_owned());
                }
            }
            if e["kind"]=="shell"&&e["source"]=="recordedLocalPrediction"{
                if let Some(name)=e["viewModel"].as_str(){models.insert(("localShellViewModel".to_owned(),name.to_owned()));}
            }
            if matches!(e["kind"].as_str(),Some("breakModel"|"shell"|"recordedBrass"|"corpse")){
                if let (Some(kind),Some(name))=(e["kind"].as_str(),e["model"].as_str()){
                    models.insert((kind.to_owned(),name.to_owned()));
                }
            }
        }
        let rows=sprites.into_iter().take(128).map(|name|json!({"sprite":name}))
            .chain(models.into_iter().take(64).map(|(kind,name)|json!({"kind":kind,"model":name}))).collect::<Vec<_>>();
        json!(rows).to_string()
    }
    pub fn spray_inventory(&mut self)->String{
        self.ensure_effect_index();
        let mut hashes=std::collections::BTreeSet::new();
        let mut count=0usize;
        for e in &self.replay_decal_index{
            if e["kind"]=="spray"{
                count+=1;
                if let Some(hash)=e["customHash"].as_str(){hashes.insert(hash.to_owned());}
            }
        }
        json!({"count":count,"hashes":hashes.into_iter().collect::<Vec<_>>()}).to_string()
    }
    /// Compute bounded, optional visual-only first-world-surface projections.
    /// Exact recorded decal events remain separate and always take priority.
    pub fn prepare_surface_marks(&mut self,bytes:&[u8])->Result<String,JsValue>{
        self.estimated_decal_index.clear();
        let crc=self.player.world.server_crc as u32;
        if bytes.len()>64*1024*1024||crc==0||gs_formats::bsp::map_crc(bytes).ok()!=Some(crc){
            return Ok(json!({"available":false,"count":0}).to_string());
        }
        self.ensure_effect_index();
        let bsp=gs_formats::bsp::Bsp::parse(bytes).map_err(|e|JsValue::from_str(&e.to_string()))?;
        self.estimated_decal_index=replay_surface_marks::estimate(&mut self.player.world,&bsp);
        Ok(json!({"available":true,"count":self.estimated_decal_index.len(),
            "metalImpactCount":self.estimated_decal_index.iter().filter(|e|e["surfaceMaterial"]=="estimatedMetalTextureName").count()}).to_string())
    }
    /// Optional lightweight stored angle history. Caller first obtains the
    /// current frame so the existing replay clock index is available.
    pub fn aim_history(&mut self,time:f64,duration:u32,slot:i32)->String {
        self.aim_history_cache.history(&mut self.player.world,&self.frame_index,time,duration,slot).to_string()
    }
    pub fn movement_history(&mut self,time:f64,duration:u32,slot:i32)->String {
        self.movement_history_cache.history(&mut self.player.world,&self.frame_index,time,duration,slot).to_string()
    }
    pub fn pose_history(&mut self,time:f64,duration:u32,slot:i32)->String {self.pose_history_cache.history(&mut self.player.world,&self.frame_index,time,duration,slot).to_string()}
    pub fn frame(&mut self, time: f64) -> String {
        self.ensure_effect_index();
        let mut effects = recent_effects(self.replay_effect_index.as_deref().unwrap_or(&[]), time);
        let room=256usize.saturating_sub(effects.len());
        effects.extend(replay_surface_marks::recent_metal_impacts(&self.estimated_decal_index,self.replay_effect_index.as_deref().unwrap_or(&[]),time,room));
        let decals = replay_decals(&self.replay_decal_index,time);
        let reset=self.replay_decal_index.iter().rev().find(|e|e["kind"]=="decalReset"&&e["time"].as_f64().is_some_and(|t|t<=time)).and_then(|e|e["time"].as_f64()).unwrap_or(f64::NEG_INFINITY);
        let break_stop=self.replay_break_index.partition_point(|e|e["time"].as_f64().unwrap_or_default()<=time);
        let break_start=self.replay_break_index.partition_point(|e|e["time"].as_f64().unwrap_or_default()<=reset);
        let break_events=&self.replay_break_index[break_start.min(break_stop)..break_stop];
        let break_events=break_events.iter().rev().take(256).collect::<Vec<_>>();
        let stop=self.estimated_decal_index.partition_point(|e|e["time"].as_f64().unwrap_or_default()<=time);
        let mut estimated_decals=self.estimated_decal_index[..stop].iter().rev().take_while(|e|e["time"].as_f64().unwrap_or_default()>reset)
            .filter(|e|!decals.iter().any(|d|d["name"].as_str().is_some_and(|n|n.starts_with("{shot"))&&
                  (d["time"].as_f64().unwrap_or_default()-e["time"].as_f64().unwrap_or_default()).abs()<0.25&&
                  (0..3).all(|i|(d["origin"][i].as_f64().unwrap_or_default()-e["origin"][i].as_f64().unwrap_or_default()).abs()<8.)))
            .take(256).cloned().collect::<Vec<_>>();
        estimated_decals.reverse();
        let corpses=replay_corpse_resets::visible(&self.replay_corpse_index,&self.replay_corpse_resets,time);
        let flash = local_flash(&self.pov_screen_fades, time, self.player.world.player_num+1);
        // The native GetFrameByTime selects the next frame when time falls between
        // samples. Use the preceding sample for discrete state so a kill or spawn
        // never appears before its timestamp; interpolate only safe transforms.
        if self.frame_index.is_empty() {
            self.frame_index = self
                .player
                .world
                .frame_ids()
                .into_iter()
                .filter_map(|id| self.player.world.frame(id).map(|f| (f64::from(f.time), id)))
                .filter(|(t, _)| t.is_finite())
                .collect();
            self.frame_index.sort_by(|a, b| a.0.total_cmp(&b.0));
            if !self.player.world.is_hltv {
                let mut previous_view=None::<(f64,i32,[f32;3],bool)>;
                let local_slot=self.player.world.player_num+1;
                for (time, id) in &self.frame_index {
                    let Some(f) = self.player.world.frame(*id) else {
                        continue;
                    };
                    if let Some(info)=f.demo_info.as_ref(){
                        let vm=i32_at(&info[..],di::VIEWMODEL);
                        let origin=xyz(&info[..],di::REF_PARAMS+rp::VIEWORG);
                        let own=i32_at(&info[..],di::REF_PARAMS+0x44)==0&&i32_at(&info[..],di::REF_PARAMS+0x4c)==0&&
                            i32_at(&info[..],di::REF_PARAMS+0x8c)>0&&i32_at(&info[..],di::REF_PARAMS+0xb0)==local_slot;
                        if let Some(origin)=origin{
                            let continuous=previous_view.is_some_and(|(t,_,p,was_own)|own&&was_own&&*time>t&&*time-t<=0.25&&safe_displacement(p,origin));
                            if continuous{
                                let old=previous_view.map(|(_,vm,_,_)|vm).unwrap_or_default();
                                if old!=vm{
                                    // A server can swap stock/custom assets of the same
                                    // logical weapon without drawing another weapon.
                                    let weapon_name=|index|self.player.world.replay_model_name(index).map(cstr)
                                        .and_then(|n|n.rsplit('/').next().map(str::to_ascii_lowercase));
                                    let changed_weapon=old>0&&vm>0&&weapon_name(old).zip(weapon_name(vm)).is_some_and(|(a,b)|a!=b);
                                    if changed_weapon{self.pov_deploy_transitions.push((*time,vm));}
                                    else if self.pov_deploy_transitions.last().is_some_and(|(_,m)|*m!=0){self.pov_deploy_transitions.push((*time,0));}
                                }
                            }else if self.pov_deploy_transitions.last().is_some_and(|(_,m)|*m!=0){self.pov_deploy_transitions.push((*time,0));}
                            previous_view=Some((*time,vm,origin,own));
                        }else{
                            previous_view=None;
                            if self.pov_deploy_transitions.last().is_some_and(|(_,m)|*m!=0){self.pov_deploy_transitions.push((*time,0));}
                        }
                    }else{
                        previous_view=None;
                        if self.pov_deploy_transitions.last().is_some_and(|(_,m)|*m!=0){self.pov_deploy_transitions.push((*time,0));}
                    }
                    for (kind, data) in demo_fields(&f.demo_data) {
                        if kind == 7 {
                            self.pov_animations
                                .push((*time, i32_at(data, 0), i32_at(data, 4), f.demo_info.as_ref().map(|d|i32_at(&d[..],di::VIEWMODEL)).unwrap_or(0)));
                        } else if kind == 4 {
                            let fov = f32_at(data, 28);
                            if fov.is_finite() && (1.0..179.0).contains(&fov) {
                                self.pov_fovs.push((*time, fov));
                            }
                        }
                    }
                }
            }
        }
        let split = self.frame_index.partition_point(|(t, _)| *t <= time);
        let Some(&(sample_time, id)) = self.frame_index.get(split.saturating_sub(1)) else {
            return "{}".into();
        };
        let Some(frame) = self.player.world.uncompressed(id) else {
            return "{}".into();
        };
        let next = self
            .frame_index
            .get(split)
            .copied()
            .filter(|(t, _)| *t > sample_time && *t - sample_time <= 0.25 && time > sample_time)
            .and_then(|(t, next_id)| {
                self.player.world.uncompressed(next_id).map(|f| {
                    (
                        f,
                        ((time - sample_time) / (t - sample_time)).clamp(0., 1.) as f32,
                    )
                })
            });
        let next_entities = next.as_ref().map(|(f, alpha)| {
            (
                f.ents
                    .iter()
                    .map(|other| (i32_at(&other[..], e::NUMBER), other))
                    .collect::<std::collections::HashMap<_, _>>(),
                alpha,
            )
        });
        let matching_next = |entity: &[u8]| {
            let origin = xyz(entity, e::ORIGIN)?;
            let (entities, alpha) = next_entities.as_ref()?;
            let slot = i32_at(entity, e::NUMBER);
            let other = *entities.get(&slot)?;
            if i32_at(entity, e::MODELINDEX) != i32_at(&other[..], e::MODELINDEX)
                || i32_at(entity, e::USEHULL) != i32_at(&other[..], e::USEHULL)
                || entity[e::SOLID..e::SOLID + 2] != other[e::SOLID..e::SOLID + 2]
            {
                return None;
            }
            safe_displacement(origin, xyz(&other[..], e::ORIGIN)?).then_some((other, **alpha))
        };
        let transform = |entity: &[u8]| {
            let origin = xyz(entity, e::ORIGIN)?;
            let angles = xyz(entity, e::ANGLES);
            let Some((other, alpha)) = matching_next(entity) else {
                return Some((origin, angles));
            };
            let target = xyz(&other[..], e::ORIGIN)?;
            let point = std::array::from_fn(|i| origin[i] + (target[i] - origin[i]) * alpha);
            let angles = angles
                .zip(xyz(&other[..], e::ANGLES))
                .map(|(a, b)| std::array::from_fn(|i| lerp_angle(a[i], b[i], alpha)))
                .or(angles);
            Some((point, angles))
        };
        let anim_target = |entity: &[u8]| {
            matching_next(entity)
            .filter(|(other,_)|i32_at(entity,e::SEQUENCE)==i32_at(&other[..],e::SEQUENCE))
            .map(|(other,alpha)|json!({"nextFrame":f32_at(&other[..],e::FRAME),"fraction":alpha}))
        };
        let world = &self.player.world;
        let past_gait = world
            .frame(id)
            .map(|f| f.replay_gait.as_slice())
            .unwrap_or_default();
        let future_gait = self
            .frame_index
            .get(split)
            .and_then(|(_, id)| world.frame(*id))
            .map(|f| f.replay_gait.as_slice())
            .unwrap_or_default();
        let history = &world.player_history;
        let identity_index = history.partition_point(|(seq, _)| *seq <= frame.seqnr);
        let identities = identity_index
            .checked_sub(1)
            .and_then(|i| history.get(i))
            .map(|(_, p)| p);
        let roster = identities
            .map(|list| {
                list.iter()
                    .enumerate()
                    .filter_map(|(i, (n, m, uid))| {
                        let name = cstr(n);
                        (!name.is_empty()).then(|| json!({"slot":i+1,"name":name,"model":cstr(m),"userId":uid}))
                    })
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        let mut players = Vec::<Value>::new();
        for entity in &frame.ents {
            let slot = i32_at(entity, e::NUMBER);
            if slot < 1 || slot > world.max_clients || i32_at(entity, e::MODELINDEX) <= 0 {
                continue;
            }
            let Some((pos, angles)) = transform(&entity[..]) else {
                continue;
            };
            let player = identities.and_then(|p| p.get((slot - 1) as usize));
            if world.is_hltv && player.is_some_and(|(n,_,_)|n.is_empty()) { continue; }
            let name = player
                .map(|(n, _, _)| cstr(n))
                .filter(|n| !n.is_empty())
                .unwrap_or_else(|| format!("Player {slot}"));
            let model = player.map(|(_, m, _)| cstr(m)).unwrap_or_default();
            let weapon = world
                .replay_model_name(i32_at(entity, e::WEAPONMODEL))
                .map(cstr);
            let past_player_gait=past_gait.iter().find(|g|g.slot==slot);
            let weapon_deploy_time=past_player_gait.map(|g|g.weapon_deploy_time)
                .filter(|t|t.is_finite()&&f64::from(*t)<=sample_time&&sample_time-f64::from(*t)<=4.);
            let gait = past_player_gait.map(|g| {
                let mut g = g.clone();
                if let Some((_, alpha)) = matching_next(&entity[..])
                    && let Some(n) = future_gait
                        .iter()
                        .find(|n| n.slot == slot && n.sequence == g.sequence)
                {
                    g.distance += (n.distance - g.distance) * alpha;
                    g.elapsed += (n.elapsed - g.elapsed) * alpha;
                    g.yaw = lerp_angle(g.yaw, n.yaw, alpha);
                    g.view_velocity=std::array::from_fn(|i|g.view_velocity[i]+(n.view_velocity[i]-g.view_velocity[i])*alpha);

                    g.blending = std::array::from_fn(|i| {
                        (f32::from(g.blending[i])
                            + (f32::from(n.blending[i]) - f32::from(g.blending[i])) * alpha)
                            .round()
                            .clamp(0., 255.) as u8
                    });
                }
                // Bob uses continuous elapsed time and smoothed horizontal
                // velocity, regardless of a walk/run/idle gait label change.
                if let Some((_,alpha))=next.as_ref()
                    && let Some(n)=future_gait.iter().find(|n|n.slot==slot)
                    && n.bob_elapsed>=g.bob_elapsed{
                    g.bob_elapsed+=(n.bob_elapsed-g.bob_elapsed)* *alpha;
                    if let Some(past)=past_player_gait{g.view_velocity=std::array::from_fn(|i|past.view_velocity[i]+(n.view_velocity[i]-past.view_velocity[i])* *alpha);}
                }
                json!({"distance":g.distance,"elapsed":g.elapsed,"yaw":g.yaw,"blending":g.blending,"viewVelocity":g.view_velocity,"bobElapsed":g.bob_elapsed})
            });
            players.push(json!({"slot":slot,"name":name,"model":model,"origin":pos,"angles":angles,
                "weapon":weapon,"weaponDeployTime":weapon_deploy_time,"sequence":i32_at(entity,e::SEQUENCE),"frame":f32_at(entity,e::FRAME),"animationTarget":anim_target(&entity[..]),"gait":gait,
                "animtime":f32_at(entity,e::ANIMTIME),"framerate":f32_at(entity,e::FRAMERATE),
                "controller":&entity[e::CONTROLLER..e::CONTROLLER+4],
                "blending":&entity[e::BLENDING..e::BLENDING+2],
                "body":i32_at(entity,e::BODY),"skin":i16::from_le_bytes([entity[e::SKIN],entity[e::SKIN+1]]),
                "mins":xyz(entity,e::MINS),"maxs":xyz(entity,e::MAXS),"hull":i32_at(entity,e::USEHULL),"gaitsequence":i32_at(entity,e::GAITSEQUENCE),"velocity":xyz(entity,e::VELOCITY),"solid":i16::from_le_bytes([entity[e::SOLID],entity[e::SOLID+1]]),"effects":i32_at(entity,e::EFFECTS)}));
        }
        let entities:Vec<Value>=frame.ents.iter().filter_map(|entity| {
            let slot=i32_at(entity,e::NUMBER);
            if slot<=world.max_clients{return None}
            let model=world.replay_model_name(i32_at(entity,e::MODELINDEX)).map(cstr)?;
            if !(model.starts_with('*')||model.to_ascii_lowercase().ends_with(".mdl")||sprite_path(&model).is_some()){return None;}
            let (origin,angles)=transform(&entity[..])?;
            let angles=angles?;
            Some(json!({"slot":slot,"model":model,"origin":origin,"angles":angles,
                "owner":i32_at(entity,e::OWNER),"aiment":i32_at(entity,e::AIMENT),"mode":i32_at(entity,e::RENDERMODE),"renderfx":i32_at(entity,e::RENDERFX),"amount":i32_at(entity,e::RENDERAMT),"color":&entity[e::RENDERCOLOR..e::RENDERCOLOR+3],
                "scale":f32_at(entity,e::SCALE),"sequence":i32_at(entity,e::SEQUENCE),"frame":f32_at(entity,e::FRAME),"animationTarget":anim_target(&entity[..]),
                "body":i32_at(entity,e::BODY),"skin":i16::from_le_bytes([entity[e::SKIN],entity[e::SKIN+1]]),"velocity":xyz(entity,e::VELOCITY),"solid":i16::from_le_bytes([entity[e::SOLID],entity[e::SOLID+1]])}))
        }).collect();
        let trails=replay_grenade_trails(&world.replay_grenade_tracks,time,&entities,&effects);
        let camera = world
            .frame(id)
            .and_then(|f| f.demo_info.as_ref())
            .and_then(|v| xyz(&v[..], di::REF_PARAMS + rp::VIEWORG));
        // Non-HLTV recordings include the actual rendered refdef and viewmodel.
        // Match DemoPlayer::GetDemoViewInfo by interpolating continuous view
        // fields, while keeping preceding discrete health/model/intermission.
        let pov=(!world.is_hltv).then(||{
            let info=world.frame(id)?.demo_info.as_ref()?;
            let a=xyz(&info[..],di::REF_PARAMS+rp::VIEWORG)?;
            let angles=xyz(&info[..],di::REF_PARAMS+rp::VIEWANGLES)?;
            let gun=xyz(&info[..],di::VIEW)?;
            let vm=i32_at(&info[..],di::VIEWMODEL);
            // ref_params_t offsets match gs-client/src/demo.rs::RefParamsRaw.
            let health=i32_at(&info[..],di::REF_PARAMS+0x8c);
            let intermission=i32_at(&info[..],di::REF_PARAMS+0x44)!=0;
            let spectator=i32_at(&info[..],di::REF_PARAMS+0x4c)!=0;
            let water=i32_at(&info[..],di::REF_PARAMS+0x54);
            let view_entity=i32_at(&info[..],di::REF_PARAMS+0xb0);
            let mut client=[0u8;gs_hltv::world::CLIENTDATA_SIZE];
            let has_client=world.client_data(id,&mut client);
            let observer_mode=has_client.then(||i32_at(&client,cd::IUSER)).filter(|n|(0..=6).contains(n));
            let observer_target=has_client.then(||i32_at(&client,cd::IUSER+4)).filter(|n|*n>=1&&*n<=world.max_clients);
            let camera_signature=(view_entity,spectator,intermission,health,observer_mode,observer_target);
            let continuous=|next_id:usize,n:&[u8]| {
                let mut next_client=[0u8;gs_hltv::world::CLIENTDATA_SIZE];
                let next_has_client=world.client_data(next_id,&mut next_client);
                let next_mode=next_has_client.then(||i32_at(&next_client,cd::IUSER)).filter(|n|(0..=6).contains(n));
                let next_target=next_has_client.then(||i32_at(&next_client,cd::IUSER+4)).filter(|n|*n>=1&&*n<=world.max_clients);
                replay_pov_camera_continuous(camera_signature,(i32_at(n,di::REF_PARAMS+0xb0),i32_at(n,di::REF_PARAMS+0x4c)!=0,
                    i32_at(n,di::REF_PARAMS+0x44)!=0,i32_at(n,di::REF_PARAMS+0x8c),next_mode,next_target))
            };
            let mut view=a;let mut aim=angles;let mut weapon_origin=gun;let mut simulation_origin=xyz(&info[..],di::REF_PARAMS+rp::SIMORG);
            let mut client_angles=xyz(&info[..],di::REF_PARAMS+0x80);
            let mut crosshair_angles=xyz(&info[..],di::REF_PARAMS+0x90);
            let mut refdef_punch=xyz(&info[..],di::REF_PARAMS+rp::PUNCHANGLE);
            let mut simulation_velocity=xyz(&info[..],di::REF_PARAMS+rp::SIMVEL);
            let mut view_height=xyz(&info[..],di::REF_PARAMS+rp::VIEWHEIGHT);
            if let Some((_,alpha))=next.as_ref()
                && let Some((_,next_id))=self.frame_index.get(split)
                && let Some(n)=world.frame(*next_id).and_then(|f|f.demo_info.as_ref())
                && let Some(b)=xyz(&n[..],di::REF_PARAMS+rp::VIEWORG)
                && safe_displacement(a,b)
                && continuous(*next_id,&n[..]) {
                view=std::array::from_fn(|i|a[i]+(b[i]-a[i])*alpha);
                if let Some(a)=simulation_origin && let Some(b)=xyz(&n[..],di::REF_PARAMS+rp::SIMORG) && safe_displacement(a,b){
                    simulation_origin=Some(std::array::from_fn(|i|a[i]+(b[i]-a[i])*alpha));
                }
                if let Some(b)=xyz(&n[..],di::REF_PARAMS+rp::VIEWANGLES){aim=std::array::from_fn(|i|lerp_angle(angles[i],b[i],*alpha));}
                let interpolate=|a:Option<[f32;3]>,offset,angular|{
                    a.zip(xyz(&n[..],di::REF_PARAMS+offset)).map(|(a,b)|std::array::from_fn(|i|if angular{lerp_angle(a[i],b[i],*alpha)}else{a[i]+(b[i]-a[i])*alpha})).or(a)
                };
                client_angles=interpolate(client_angles,0x80,true);
                crosshair_angles=interpolate(crosshair_angles,0x90,true);
                refdef_punch=interpolate(refdef_punch,rp::PUNCHANGLE,false);
                simulation_velocity=interpolate(simulation_velocity,rp::SIMVEL,false);
                view_height=interpolate(view_height,rp::VIEWHEIGHT,false);
                if vm==i32_at(&n[..],di::VIEWMODEL) && let Some(b)=xyz(&n[..],di::VIEW){weapon_origin=std::array::from_fn(|i|gun[i]+(b[i]-gun[i])*alpha);}
            }
            let model_name=(vm>0).then(||world.replay_model_name(vm).map(cstr)).flatten();
            let (camera_player,camera_player_source)=replay_pov_camera_player(world.player_num+1,view_entity,world.max_clients,observer_mode,observer_target,spectator,intermission,health,model_name.as_deref(),view,&players);
            let local_fov=self.pov_fovs.partition_point(|(t,_)|*t<=sample_time).checked_sub(1).and_then(|i|self.pov_fovs.get(i)).map(|(_,f)|*f);
            let fov=local_fov.or_else(||has_client.then(||f32_at(&client,cd::FOV)).filter(|n|n.is_finite()&&(1.0..179.0).contains(n)));
            let deploy_time=self.pov_deploy_transitions.partition_point(|(t,_)|*t<=sample_time).checked_sub(1).and_then(|i|self.pov_deploy_transitions.get(i))
                .filter(|(t,model)|*model==vm&&vm>0&&sample_time-*t<=4.&&camera_player==Some(world.player_num+1)&&!spectator&&!intermission&&health>0&&observer_mode.is_none_or(|m|m==0))
                .map(|(t,_)|*t);
            let anim=self.pov_animations.partition_point(|(t,_,_,_)|*t<=sample_time).checked_sub(1).and_then(|i|self.pov_animations.get(i))
                .filter(|(t,_,_,model)|(*model==vm||*model==0)&&deploy_time.is_none_or(|d|*t>=d-0.25));
            Some(json!({"slot":world.player_num+1,"viewEntity":view_entity,"cameraPlayer":camera_player,"cameraPlayerSource":camera_player_source,"observerMode":observer_mode,"observerTarget":observer_target,"spectator":spectator,"usercmd":replay_recorded_usercmd(&info[..]),"origin":view,"simulationOrigin":simulation_origin,"simulationVelocity":simulation_velocity,"viewHeight":view_height,"onGround":i32_at(&info[..],di::REF_PARAMS+0x50),"clientAngles":client_angles,"crosshairAngles":crosshair_angles,"refdefPunch":refdef_punch,"angles":aim,"gunOrigin":weapon_origin,
                "viewModel":model_name,"viewModelIndex":vm,"weaponDeployTime":deploy_time,"health":health,"intermission":intermission,
                "waterlevel":water,"fov":fov,"weaponAnimation":anim.map(|(_,a,_,_)|*a).or_else(||has_client.then(||i32_at(&client,cd::WEAPONANIM))),
                "weaponAnimationTime":anim.map(|(t,_,_,_)|*t),"weaponBody":anim.map(|(_,_,b,_)|*b),
                "punchAngle":has_client.then(||xyz(&client,cd::PUNCHANGLE)).flatten(),"weaponId":has_client.then(||i32_at(&client,cd::M_ID)),"weapons":has_client.then(||i32_at(&client,cd::WEAPONS) as u32)}))
        }).flatten();
        if let Some(local)=pov.as_ref(){replay_local_body::resolve(&mut players,&roster,local);}
        let lighting=world.replay_lighting_history.iter().rev().find(|l|l.seq<=frame.seqnr).map(|l|{
            use gs_common::layout::movevars as mv;
            json!({"patterns":l.patterns.iter().map(|p|cstr(p)).collect::<Vec<_>>(),
                "skyColor":xyz(&l.movevars,mv::ROLLANGLE+8),"skyVec":xyz(&l.movevars,mv::ROLLANGLE+20),
                "skyName":cstr(&l.movevars[mv::SKYNAME..mv::SKYNAME+mv::SKYNAME_LEN]),
                "gravity":f32_at(&l.movevars,mv::FLOATS),"zmax":f32_at(&l.movevars,mv::FLOATS+14*4),"waveHeight":f32_at(&l.movevars,mv::FLOATS+15*4)})
        });
        json!({"time":time.max(sample_time),"sampleTime":sample_time,"roundResetTime":reset.is_finite().then_some(reset),"players":players,"roster":roster,"entities":entities,"trails":trails,"effects":effects,"decals":decals,"estimatedDecals":estimated_decals,"corpses":corpses,"breakEvents":break_events,"flash":flash,"camera":camera,"pov":pov,"lighting":lighting}).to_string()
    }
}

/// Decode all known temporary-entity wire layouts. No text payload is
/// exported; resource names are metadata only and are never fetched here.
fn protocol_temp_fields(world:&World,time:f32,bytes:&[u8])->Option<Value>{
    use gs_protocol::{messages::{TempEntity as T,BeamParams},tempent};
    if !time.is_finite(){return None;}
    let ty=*bytes.first()?;
    let resource=|index:i16|{
        let name=world.replay_model_name(i32::from(index)).map(cstr).filter(|n|{
            n.len()<96&&!n.contains("..")&&(n.starts_with("sprites/")||n.starts_with("models/"))
            &&n.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'/'|b'_'|b'.'|b'-'))
        });
        json!({"index":index,"name":name})
    };
    let decal=|index:i32|{
        let name=world.replay_decal_name(index).map(cstr).filter(|n|!n.is_empty()&&n.len()<=16&&n.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'{'|b'}'|b'_'|b'-'|b'!')));
        json!({"index":index,"name":name})
    };
    let beam=|b:BeamParams|json!({"model":resource(b.model),"startFrame":b.start_frame,"frameRate":b.frame_rate,"life":b.life,
        "width":b.width,"noise":b.noise,"color":b.color,"brightness":b.brightness,"scrollSpeed":b.scroll_speed});
    let mut r=MsgReader::new(bytes);
    let parsed=tempent::parse(&mut r);
    let mut row=match parsed{
        Ok(T::BeamPoints{start,end,beam:b})=>json!({"start":start,"end":end,"beam":beam(b)}),
        Ok(T::BeamEntPoint{start_ent,end,beam:b})=>json!({"startEntity":start_ent,"end":end,"beam":beam(b)}),
        Ok(T::BeamEnts{start_ent,end_ent,beam:b}|T::BeamRing{start_ent,end_ent,beam:b})=>json!({"startEntity":start_ent,"endEntity":end_ent,"beam":beam(b)}),
        Ok(T::BeamTorus{center,axis,beam:b}|T::BeamDisk{center,axis,beam:b}|T::BeamCylinder{center,axis,beam:b})=>json!({"center":center,"axis":axis,"beam":beam(b)}),
        Ok(T::Gunshot{origin}|T::TarExplosion{origin}|T::Sparks{origin}|T::LavaSplash{origin}|T::Teleport{origin})=>json!({"origin":origin}),
        Ok(T::Explosion{origin,sprite,scale,frame_rate,flags})=>json!({"origin":origin,"sprite":resource(sprite),"scale":scale,"frameRate":frame_rate,"flags":flags}),
        Ok(T::Smoke{origin,sprite,scale,frame_rate})=>json!({"origin":origin,"sprite":resource(sprite),"scale":scale,"frameRate":frame_rate}),
        Ok(T::Tracer{start,end}|T::ShowLine{start,end})=>json!({"start":start,"end":end}),
        Ok(T::Lightning{start,end,life,width,amplitude,model})=>json!({"start":start,"end":end,"life":life,"width":width,"amplitude":amplitude,"model":resource(model)}),
        Ok(T::Explosion2{origin,color_start,color_count})=>json!({"origin":origin,"colorStart":color_start,"colorCount":color_count}),
        Ok(T::BspDecal{origin,decal:index,entity,model})=>json!({"origin":origin,"decal":decal(i32::from(index)),"entity":entity,"modelIndex":model}),
        Ok(T::Implosion{origin,radius,count,life})=>json!({"origin":origin,"radius":radius,"count":count,"life":life}),
        Ok(T::SpriteTrail{start,end,sprite,count,life,scale,velocity,randomness})=>json!({"start":start,"end":end,"sprite":resource(sprite),"count":count,"life":life,"scale":scale,"velocity":velocity,"randomness":randomness}),
        Ok(T::Sprite{origin,sprite,scale,brightness})=>json!({"origin":origin,"sprite":resource(sprite),"scale":scale,"brightness":brightness}),
        Ok(T::BeamSprite{start,end,beam_model,sprite_model})=>json!({"start":start,"end":end,"beamModel":resource(beam_model),"spriteModel":resource(sprite_model)}),
        Ok(T::BeamFollow{entity,model,life,width,color,brightness})=>json!({"entity":entity,"model":resource(model),"life":life,"width":width,"color":color,"brightness":brightness}),
        Ok(T::GlowSprite{origin,model,life,scale,brightness})=>json!({"origin":origin,"model":resource(model),"life":life,"scale":scale,"brightness":brightness}),
        Ok(T::StreakSplash{origin,dir,color,count,speed,velocity_range})=>json!({"origin":origin,"direction":dir,"color":color,"count":count,"speed":speed,"velocityRange":velocity_range}),
        Ok(T::DLight{origin,radius,color,life,decay})=>json!({"origin":origin,"radius":radius,"color":color,"life":life,"decay":decay}),
        Ok(T::ELight{entity,origin,radius,color,life,decay})=>json!({"entity":entity,"origin":origin,"radius":radius,"color":color,"life":life,"decay":decay}),
        Ok(T::TextMessage(m))=>json!({"channel":m.channel,"x":m.x,"y":m.y,"effect":m.effect,"color1":m.color1,"color2":m.color2,
            "fadeIn":m.fade_in,"fadeOut":m.fade_out,"hold":m.hold,"fxTime":m.fx_time,"textExcluded":true}),
        Ok(T::Line{start,end,life,color})=>json!({"start":start,"end":end,"life":life,"color":color}),
        Ok(T::Box{mins,maxs,life,color})=>json!({"mins":mins,"maxs":maxs,"life":life,"color":color}),
        Ok(T::KillBeam{entity})=>json!({"entity":entity}),
        Ok(T::LargeFunnel{origin,sprite,flags})=>json!({"origin":origin,"sprite":resource(sprite),"flags":flags}),
        Ok(T::BloodStream{origin,dir,color,speed}|T::Blood{origin,dir,color,speed})=>json!({"origin":origin,"direction":dir,"colorIndex":color,"speed":speed}),
        Ok(T::Decal{origin,texture,entity})=>json!({"origin":origin,"texture":decal(i32::from(texture)),"entity":entity}),
        Ok(T::Fizz{entity,sprite,density})=>json!({"entity":entity,"sprite":resource(sprite),"density":density}),
        Ok(T::Model{origin,velocity,yaw,model,bounce_sound,life})=>json!({"origin":origin,"velocity":velocity,"yaw":yaw,"model":resource(model),"bounceSound":bounce_sound,"life":life}),
        Ok(T::ExplodeModel{origin,velocity,model,count,life})=>json!({"origin":origin,"velocity":velocity,"model":resource(model),"count":count,"life":life}),
        Ok(T::BreakModel{origin,size,velocity,random_velocity,model,count,life,flags})=>json!({"origin":origin,"size":size,"velocity":velocity,"randomVelocity":random_velocity,"model":resource(model),"count":count,"life":life,"flags":flags}),
        Ok(T::GunshotDecal{origin,entity,decal:index})=>json!({"origin":origin,"entity":entity,"decal":decal(i32::from(index))}),
        Ok(T::SpriteSpray{origin,velocity,sprite,count,speed,noise})=>json!({"origin":origin,"velocity":velocity,"sprite":resource(sprite),"count":count,"speed":speed,"noise":noise}),
        Ok(T::ArmorRicochet{origin,scale})=>json!({"origin":origin,"scale":scale}),
        Ok(T::PlayerDecal{player,origin,entity,decal:index})=>{
            let digest=world.replay_custom_spray_history.iter().rev().find(|(t,slot,_)|*t<=time&&*slot==i32::from(player)).and_then(|(_,_,h)|*h).map(|h|h.iter().map(|b|format!("{b:02x}")).collect::<String>());
            json!({"player":player,"origin":origin,"entity":entity,"decal":decal(i32::from(index)),"recordedCustomDigest":digest})
        },
        Ok(T::Bubbles{mins,maxs,height,model,count,speed}|T::BubbleTrail{mins,maxs,height,model,count,speed})=>json!({"mins":mins,"maxs":maxs,"height":height,"model":resource(model),"count":count,"speed":speed}),
        Ok(T::BloodSprite{origin,sprite,drop_sprite,color,scale})=>json!({"origin":origin,"sprite":resource(sprite),"dropSprite":resource(drop_sprite),"colorIndex":color,"scale":scale}),
        Ok(T::WorldDecal{origin,texture})=>json!({"origin":origin,"texture":decal(i32::from(texture))}),
        Ok(T::Projectile{origin,velocity,model,life,owner})=>json!({"origin":origin,"velocity":velocity,"model":resource(model),"life":life,"owner":owner}),
        Ok(T::Spray{origin,dir,model,count,speed,noise,rendermode})=>json!({"origin":origin,"direction":dir,"model":resource(model),"count":count,"speed":speed,"noise":noise,"renderMode":rendermode}),
        Ok(T::PlayerSprites{player,model,count,variance})=>json!({"player":player,"model":resource(model),"count":count,"variance":variance}),
        Ok(T::ParticleBurst{origin,radius,color,duration})=>json!({"origin":origin,"radius":radius,"color":color,"duration":duration}),
        Ok(T::FireField{origin,radius,model,count,flags,duration})=>json!({"origin":origin,"radius":radius,"model":resource(model),"count":count,"flags":flags,"duration":duration}),
        Ok(T::PlayerAttachment{entity,vertical_offset,model,life})=>json!({"entity":entity,"verticalOffset":vertical_offset,"model":resource(model),"life":life}),
        Ok(T::KillPlayerAttachments{entity})=>json!({"entity":entity}),
        Ok(T::MultiGunshot{origin,dir,noise,count,decal:index})=>json!({"origin":origin,"direction":dir,"noise":noise,"count":count,"decal":decal(i32::from(index))}),
        Ok(T::UserTracer{origin,velocity,life,color,length})=>json!({"origin":origin,"velocity":velocity,"life":life,"color":color,"length":length}),
        Err(_)=>json!({"kind":"unimplemented"}),
    };
    row["time"]=json!(time);row["tempType"]=json!(ty);row["message"]=json!(replay_inventory::temp_name(ty));row["payloadBytes"]=json!(bytes.len());
    Some(row)
}

/// ReGameDLL_CS SendDeathMessage appends a 32-bit field mask after the
/// NUL-terminated stock weapon string. Read only the documented fields and
/// require an exact length; unknown/truncated extensions do not invent facts.
/// The actual writer uses WRITE_LONG for rarity, despite an older enum comment.
fn death_message_extension(p:&[u8])->Option<(u32,Option<[f32;3]>,Option<u8>,Option<u32>)>{
    if p.len()<4||p[2]>1{return None;}
    let weapon=p.get(3..)?;
    let end=weapon.iter().position(|&b|b==0)?;
    let mut tail=weapon.get(end+1..)?;
    let flags=u32::from_le_bytes(tail.get(..4)?.try_into().ok()?);
    if flags==0||flags&!7!=0{return None;}
    tail=&tail[4..];
    let position=if flags&1!=0{
        let bytes=tail.get(..6)?;
        let coord=|at:usize|f32::from(i16::from_le_bytes([bytes[at],bytes[at+1]]))/8.0;
        tail=&tail[6..];Some([coord(0),coord(2),coord(4)])
    }else{None};
    let assistant=if flags&2!=0{
        let slot=*tail.first()?;if slot>32{return None;}tail=&tail[1..];Some(slot)
    }else{None};
    let rarity=if flags&4!=0{
        let value=u32::from_le_bytes(tail.get(..4)?.try_into().ok()?);tail=&tail[4..];Some(value)
    }else{None};
    tail.is_empty().then_some((flags,position,assistant,rarity))
}

#[cfg(test)]
mod death_message_extension_tests{
    use super::*;
    #[test]
    fn exact_extended_fields_and_legacy(){
        let base=b"\x01\x02\x01ak47\x00";
        assert!(death_message_extension(base).is_none());
        let mut bytes=base.to_vec();bytes.extend(7u32.to_le_bytes());for x in [80i16,-160,24]{bytes.extend(x.to_le_bytes());}bytes.push(3);bytes.extend(0x23bu32.to_le_bytes());
        assert_eq!(death_message_extension(&bytes),Some((7,Some([10.,-20.,3.]),Some(3),Some(0x23b))));
        for len in base.len()..bytes.len(){assert!(death_message_extension(&bytes[..len]).is_none());}
        bytes.push(0);assert!(death_message_extension(&bytes).is_none());
        let mut unknown=base.to_vec();unknown.extend(8u32.to_le_bytes());assert!(death_message_extension(&unknown).is_none());
        let mut rarity=base.to_vec();rarity.extend(4u32.to_le_bytes());rarity.extend(0x80000200u32.to_le_bytes());
        assert_eq!(death_message_extension(&rarity),Some((4,None,None,Some(0x80000200))));
    }
    #[test]
    fn all_flag_combinations(){
        for flags in 1u32..=7{
            let mut bytes=b"\x01\x02\x00knife\x00".to_vec();bytes.extend(flags.to_le_bytes());
            if flags&1!=0{bytes.extend([0u8;6]);}
            if flags&2!=0{bytes.push(0);}
            if flags&4!=0{bytes.extend(0x10u32.to_le_bytes());}
            let actual=death_message_extension(&bytes).unwrap();
            assert_eq!(actual.0,flags);assert_eq!(actual.1.is_some(),flags&1!=0);assert_eq!(actual.2.is_some(),flags&2!=0);assert_eq!(actual.3.is_some(),flags&4!=0);
        }
    }
}

/// Decode whitelisted recorded fields without interpreting server text or
/// executing client commands. All sizes checked before indexing.
fn protocol_user_fields(time:f64,name:&str,p:&[u8],local:Option<i32>,max_clients:i32)->Option<Value>{
    let len=p.len();let i16at=|i:usize|i16::from_le_bytes([p[i],p[i+1]]);
    let coord=|i:usize|f32::from(i16at(i))/8.;
    let safe_name=|bytes:&[u8]|{
        let n=bytes.split(|&v|v==0).next()?;
        (n.len()<=96&&n.iter().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'-'|b'.'|b'/'))).then(||cstr(n))
    };
    let slot_valid=|n:u8|(1..=max_clients).contains(&i32::from(n));
    let row=match name{
        "TeamInfo" if len>=2&&slot_valid(p[0])=>json!({"time":time,"slot":p[0],"team":safe_name(&p[1..])}),
        "TeamScore" if len>=3=>{let at=p.iter().position(|&b|b==0)?;if at+3!=len{return None;}
            json!({"time":time,"team":safe_name(&p[..at]),"score":i16at(at+1)})},
        "DeathMsg" if len>=4=>{
            let mut row=json!({"time":time,"killer":p[0],"victim":p[1],"headshot":p[2]!=0,"weapon":safe_name(&p[3..])});
            if let Some((flags,position,assistant,rarity))=death_message_extension(p){
                row["deathMessageFlags"]=json!(flags);
                if let Some(position)=position{row["deathPosition"]=json!(position);}
                if let Some(assistant)=assistant{row["assistant"]=json!(assistant);}
                if let Some(rarity)=rarity{row["killRarity"]=json!(rarity);}
            }
            row
        },
        "ScoreInfo" if len==9=>json!({"time":time,"slot":p[0],"frags":i16at(1),"deaths":i16at(3),"class":i16at(5),"team":i16at(7)}),
        "SpecHealth2" if len==2=>json!({"time":time,"slot":p[1],"health":p[0]}),
        "HLTV" if len==2&&p[1]&0x80!=0=>json!({"time":time,"slot":p[0],"health":p[1]&0x7f,"value":p[1]}),
        "HLTV" if len==2=>json!({"time":time,"slot":p[0],"fov":if p[1]==0{90}else{p[1]},"value":p[1]}),
        "ScoreAttrib" if len==2=>json!({"time":time,"slot":p[0],"flags":p[1]}),
        "Account" if len==5=>json!({"time":time,"slot":p[0],"money":i32_at(p,1)}),
        "Money" if len==5=>json!({"time":time,"slot":local,"money":i32_at(p,0),"flash":p[4]!=0}),
        "Battery" if len==2=>json!({"time":time,"slot":local,"armor":i16at(0)}),
        "CurWeapon" if len==3=>json!({"time":time,"slot":local,"active":p[0],"weaponId":p[1],"clip":if p[2]==255{None}else{Some(p[2])},"clipByte":p[2]}),
        "AmmoX" if len==2=>json!({"time":time,"slot":local,"ammoType":p[0],"amount":p[1]}),
        "WeaponList"=>{
            let at=p.iter().position(|&v|v==0)?;let f=p.get(at+1..at+9)?;
            json!({"time":time,"slot":local,"weapon":safe_name(&p[..at]),"primaryAmmoType":f[0],"primaryAmmoMax":f[1],
                "secondaryAmmoType":f[2],"secondaryAmmoMax":f[3],"weaponSlot":f[4],"position":f[5],"weaponId":f[6],"flags":f[7]})
        },
        "BarTime" if len==2=>json!({"time":time,"slot":local,"seconds":i16at(0)}),
        "BarTime2" if len==4=>json!({"time":time,"slot":local,"seconds":i16at(0),"percent":i16at(2)}),
        "BombDrop" if len==7=>json!({"time":time,"origin":[coord(0),coord(2),coord(4)],"planted":p[6]!=0}),
        "BombPickup" if len==0=>json!({"time":time,"pickedUp":true}),
        "RoundTime" if len==2=>json!({"time":time,"seconds":i16at(0)}),
        "SendAudio"=>{let cue=gs_common::radio::parse_radio(p)?;json!({"time":time,"sender":cue.sender,"path":cue.path,"pitch":cue.pitch})},
        // The server-side sidecar retains only a known round-outcome token.
        "TextMsg" if len>=2=>json!({"time":time,"destination":p[0],"roundOutcomeToken":cstr(&p[1..])}),
        "TextMsg" if len==1=>json!({"time":time,"destination":p[0],"textExcluded":true}),
        "ClCorpse"=>{
            let mut r=MsgReader::new(p);let model=r.read_string();
            let origin=[0;3].map(|_|r.read_i32()as f32/128.);let angles=r.read_coord3();
            let delay=r.read_i32()as f32/100.;let sequence=r.read_u8();let body=r.read_u8();let team=r.read_u8();let slot=r.read_u8();
            if r.bad(){return None;}json!({"time":time,"model":safe_name(model.as_bytes()),"origin":origin,"angles":angles,"animationDelay":delay,"sequence":sequence,"body":body,"team":team,"slot":slot})
        },
        "Brass"=>{
            let mut r=MsgReader::new(p);let first=r.read_u8();let origin=r.read_coord3();let secondary=r.read_coord3();let velocity=r.read_coord3();
            let rotation=r.read_angle();let model=r.read_i16();let sound=r.read_u8();let last=r.read_u8();let slot=r.read_u8();
            if r.bad(){return None;}json!({"time":time,"leadingByte":first,"origin":origin,"secondaryOrigin":secondary,"velocity":velocity,
                "rotation":rotation,"modelIndex":model,"soundType":sound,"trailingByte":last,"slot":slot})
        },
        "HealthInfo" if len==5=>json!({"time":time,"slot":p[0],"health":i32_at(p,1)}),
        "Fog" if len==7=>json!({"time":time,"slot":local,"color":[p[0],p[1],p[2]],"density":f32_at(p,3)}),
        "HostagePos" if len==8=>json!({"time":time,"flag":p[0],"hostage":p[1],"origin":[coord(2),coord(4),coord(6)]}),
        "HostageK" if len==1=>json!({"time":time,"hostage":p[0]}),
        "Radar" if len==7=>json!({"time":time,"slot":p[0],"origin":[coord(1),coord(3),coord(5)]}),
        "Scenario" if len>=1&&p[0]==0=>json!({"time":time,"slot":local,"active":false}),
        "Scenario" if len>=3=>{let at=p[1..].iter().position(|&v|v==0)?+1;let alpha=*p.get(at+1)?;
            let extra=p.get(at+2..at+6).map(|_|[i16at(at+2),i16at(at+4)]);
            json!({"time":time,"slot":local,"active":true,"icon":safe_name(&p[1..at]),"alpha":alpha,"flashTimingTicks":extra})},
        "Crosshair" if len==1=>json!({"time":time,"slot":local,"value":p[0]}),
        "InitHUD"|"ViewMode"|"ADStop" if len==0=>json!({"time":time,"slot":local,"signal":true}),
        "GameMode" if len==1=>json!({"time":time,"slot":local,"teamplay":p[0]!=0,"value":p[0]}),
        "AllowSpec" if len==1=>json!({"time":time,"slot":local,"allowSpectators":p[0]!=0,"value":p[0]}),
        "Geiger" if len==1=>json!({"time":time,"slot":local,"rangeByte":p[0],"range":u16::from(p[0])*4}),
        "ForceCam" if len==3=>json!({"time":time,"slot":local,"camera":p[0],"chase":p[1],"fade":p[2]}),
        "ShadowIdx" if len==4=>json!({"time":time,"modelIndex":i32_at(p,0)}),
        "StatusValue" if len==3=>json!({"time":time,"slot":local,"statusIndex":p[0],"value":i16at(1)}),
        "MOTD" if len==1=>json!({"time":time,"slot":local,"lastChunk":p[0]!=0,"value":p[0],"textExcluded":true}),
        "StatusText" if len==1=>json!({"time":time,"slot":local,"lineIndex":p[0],"textExcluded":true}),
        "ShowMenu" if len==4=>json!({"time":time,"slot":local,"validSlots":u16::from_le_bytes([p[0],p[1]]),"displaySeconds":p[2] as i8,"needMore":p[3]!=0,"continuationByte":p[3],"textExcluded":true}),
        _=>return replay_hud_message(time,name,p,local,max_clients),
    };Some(row)
}

/// Typed HUD metadata. Messages without a recipient in HLTV retain a null
/// slot and are never attributed to a player by guesswork.
fn replay_hud_message(time:f64,name:&str,payload:&[u8],local:Option<i32>,max_clients:i32)->Option<Value>{
    let valid=|id:u8|(1..=max_clients).contains(&i32::from(id));
    let len=payload.len();
    Some(match name{
        "Location" if len>=2&&valid(payload[0])=>{
            let end=payload[1..].iter().position(|&b|b==0)?.min(31);
            json!({"time":time,"kind":"location","slot":payload[0],"location":cstr(&payload[1..1+end])})
        },
        "Spectator" if len==2&&valid(payload[0])&&payload[1]<=1=>json!({"time":time,"kind":"spectator","slot":payload[0],"spectating":payload[1]!=0}),
        "Radar" if len==7&&valid(payload[0])&&local.is_some()=>{
            let coord=|i:usize|f32::from(i16::from_le_bytes([payload[i],payload[i+1]]))/8.;
            json!({"time":time,"kind":"radarPosition","slot":payload[0],"recipient":local,"origin":[coord(1),coord(3),coord(5)],"source":"Radar"})
        },
        "ShowTimer" if len==0=>json!({"time":time,"kind":"showTimer","slot":local}),
        "ResetHUD" if len<=1=>json!({"time":time,"kind":"hudReset","slot":local}),
        "Health" if len==1=>json!({"time":time,"kind":"health","slot":local,"health":payload[0]}),
        "SetFOV" if len==1=>json!({"time":time,"kind":"fov","slot":local,"fov":if payload[0]==0{90}else{payload[0]}}),
        "ScreenFade" if len==10=>{
            let u16at=|i:usize|u16::from_le_bytes([payload[i],payload[i+1]]);
            json!({"time":time,"kind":"screenFade","slot":local,"durationTicks":u16at(0),"holdTicks":u16at(2),
                "flags":u16at(4),"rgba":[payload[6],payload[7],payload[8],payload[9]]})
        },
        "Damage" if len==12=>{
            let coord=|i:usize|f32::from(i16::from_le_bytes([payload[i],payload[i+1]]))/8.;
            json!({"time":time,"kind":"damageReceived","slot":local,"armorTaken":payload[0],"healthTaken":payload[1],
                "damageBits":i32_at(payload,2)as u32,"origin":[coord(6),coord(8),coord(10)]})
        },
        "StatusIcon" if len>=2&&payload[0]<=2=>{
            let end=payload[1..].iter().position(|&b|b==0)?+1;
            let name=&payload[1..end];if name.is_empty()||name.len()>31||!name.iter().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'-')){return None;}
            let status=payload[0];let color=if status==0{if end+1!=len{return None;}None}else{if end+4!=len{return None;}Some([payload[end+1],payload[end+2],payload[end+3]])};
            json!({"time":time,"kind":"statusIcon","slot":local,"name":cstr(name),"status":status,"color":color})
        },
        "ReloadSound" if len==2=>json!({"time":time,"kind":"reloadSound","slot":local,"volume":f32::from(payload[0])/255.,"path":if payload[1]!=0{"sound/weapons/generic_reload.wav"}else{"sound/weapons/generic_shot_reload.wav"}}),
        "ItemStatus" if len==1=>json!({"time":time,"kind":"itemStatus","slot":local,"nightVision":payload[0]&1!=0,"defuser":payload[0]&2!=0}),
        "HideWeapon" if len==1=>json!({"time":time,"kind":"hudFlags","slot":local,"flags":payload[0]}),
        "NVGToggle" if len==1=>json!({"time":time,"kind":"nightVisionToggle","slot":local,"enabled":payload[0]!=0,"value":payload[0]}),
        "FlashBat" if len==1=>json!({"time":time,"kind":"flashlightBattery","slot":local,"battery":payload[0]}),
        "Flashlight" if len==2=>json!({"time":time,"kind":"flashlightToggle","slot":local,"enabled":payload[0]!=0,"value":payload[0],"battery":payload[1]}),
        "Train" if len==1=>json!({"time":time,"kind":"trainPosition","slot":local,"position":payload[0]}),
        _=>return None,
    })
}

/// Extract only bounded, known demo-local payloads, without executing any commands.
fn demo_fields(mut data: &[u8]) -> Vec<(u8, &[u8])> {
    let mut fields = Vec::new();
    while let Some((&kind, rest)) = data.split_first() {
        let len = match kind {
            3 => 64,
            4 => 32,
            6 => 84,
            7 => 8,
            8 => {
                if rest.len() < 8 {
                    break;
                }
                let len = i32_at(rest, 4);
                let Ok(n) = usize::try_from(len) else {
                    break;
                };
                if n > 256 {
                    break;
                }
                8 + n + 16
            }
            9 => {
                if rest.len() < 4 {
                    break;
                }
                let Ok(n) = usize::try_from(i32_at(rest, 0)) else {
                    break;
                };
                if n > 65536 {
                    break;
                }
                4 + n
            }
            _ => break,
        };
        let Some(payload) = rest.get(..len) else {
            break;
        };
        if matches!(kind, 4 | 6 | 7 | 8) {
            fields.push((kind, payload));
        }
        data = &rest[len..];
    }
    fields
}

fn protocol_client_fields(world:&World,event:&gs_hltv::world::ReplayEventRecord)->Value{
    let script=world.replay_event_name(i32::from(event.index)).map(cstr).filter(|n|{
        n.starts_with("events/")&&n.ends_with(".sc")&&n.len()<96&&!n.contains("..")
        &&n.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'/'|b'_'|b'.'|b'-'))
    });
    let wire=event.wire_args.as_ref().map(|r|{
        let mut row=replay_local_client::receipt(world,r);
        // The separate delta-description receipt has the schema itself. Keep
        // only its version, exact mask and selected numeric values here.
        if let Some(obj)=row.as_object_mut(){obj.remove("schema");}
        row
    });
    let mut row=json!({"time":event.time,"eventIndex":event.index,"script":script,"packetTime":event.packet_time,
        "delay":event.delay,"packetEntityIndex":event.packet_index,"serviceId":event.service,"argumentsPresent":event.args.is_some(),
        "sourcePacketSequence":event.packet_sequence,"packetPayloadOffset":event.packet_payload_offset,"packetEventOrdinal":event.packet_ordinal,
        "argumentsWirePresent":event.arguments_wire_present,"delayWirePresent":event.delay_wire_present,"wireArguments":wire});
    if let Some(args)=event.args {
        let a=EventArgs(Box::new(args));
        let vec=|v:[f32;3]|v.iter().all(|n|n.is_finite()&&n.abs()<1e6).then_some(v);
        let finite=|v:f32|v.is_finite().then_some(v);
        row["arguments"]=json!({"entity":a.entindex(),"flags":a.flags(),"origin":vec(a.origin()),"angles":vec(a.angles()),"velocity":vec(a.velocity()),
            "ducking":a.ducking(),"floatParameters":[finite(a.fparam1()),finite(a.fparam2())],
            "integerParameters":[a.iparam1(),a.iparam2()],"booleanParameters":[a.bparam1(),a.bparam2()]});
    }
    row
}

fn weapon_sample_family(path:&str)->&str{
    path.strip_suffix(".wav").unwrap_or(path).trim_end_matches(|c:char|c.is_ascii_digit()||c=='-'||c=='_')
}

fn client_event(
    world: &World,
    time: f32,
    seq: u32,
    n: usize,
    event: &gs_hltv::world::ReplayClientEvent,
) -> Option<Value> {
    let name = cstr(world.replay_event_name(i32::from(event.index))?).to_ascii_lowercase();
    let short = name.strip_prefix("events/")?.strip_suffix(".sc")?;
    let args = EventArgs(Box::new(event.args));
    let entity = args.entindex();
    if !(1..=world.max_clients).contains(&entity) || !args.origin().iter().all(|v| v.is_finite()) {
        return None;
    }
    let time = time + event.delay;
    if !time.is_finite() {
        return None;
    }
    // The local client's RNG state is not encoded in HLTV. Pick a stable variant
    // using the *same* native choice table, not a guessed event or a fake shot.
    let mut random_state =
        seq.wrapping_mul(0x9e3779b9) ^ (n as u32).wrapping_mul(0x85ebca6b) ^ u32::from(event.index);
    if random_state == 0 {
        random_state = 1;
    }
    let mut random = |lo: i32, hi: i32| {
        random_state ^= random_state << 13;
        random_state ^= random_state >> 17;
        random_state ^= random_state << 5;
        lo + (random_state % ((hi - lo + 1) as u32)) as i32
    };
    let (weapon, sequence, sound, muzzle) = if short == "knife" {
        ("knife", Some(args.iparam1()), None, false)
    } else if matches!(short, "elite_left" | "elite_right") {
        let t = args.fparam1();
        let c = args.iparam2();
        let base = if short == "elite_right" { 8 } else { 2 };
        let seq = if c <= 1 {
            Some(base + 5)
        } else if t >= 0.5 {
            Some(base + 4)
        } else if t >= 0.4 {
            Some(base + 3)
        } else if t >= 0.3 {
            Some(base + 2)
        } else if t >= 0.2 {
            Some(base + 1)
        } else if t >= 0. {
            Some(base)
        } else {
            None
        };
        (
            "elite",
            seq,
            Some(("weapons/elite_fire.wav".to_owned(), 0.8, 94 + random(0, 15))),
            true,
        )
    } else {
        let (anim, sound) = fire_choices::fire_choices(short)?;
        (
            if short == "mp5n" { "mp5" } else { short },
            Some(anim.sequence_with(&args, false, &mut random)),
            Some(sound.choose_with(&args, &mut random)),
            !(short == "usp" && args.bparam2() != 0),
        )
    };
    let sound=sound.and_then(|(name,attenuation,pitch)|effect_path(name.as_bytes()).map(|path|json!({
        "time":time,"kind":"sound","source":"clientEvent","path":path,"entity":entity,"channel":1,
        "origin":args.origin(),"volume":1.0,"attenuation":attenuation,"pitch":pitch,"flags":0,"static":false
    })));
    let view_punch=match short{
        "knife"|"elite_left"|"elite_right"|"m3"=>None,
        "famas"|"galil"=>Some([(args.iparam1()/10_000_000)as f32,(args.iparam2()/10_000_000)as f32,0.]),
        "usp"=>Some([args.iparam1()as f32/100.,0.,0.]),
        _=>Some([args.iparam1()as f32/100.,args.iparam2()as f32/100.,0.]),
    }.filter(|p|p.iter().all(|v|v.is_finite()&&v.abs()<=30.));
    Some(
        json!({"time":time,"script":name,"slot":entity,"weapon":weapon,"sequence":sequence,
        "body":2,"muzzleFlash":muzzle,"sound":sound,"viewPunch":view_punch,"fire":short!="knife","estimatedVariant": short!="knife"}),
    )
}

/// Recorded resource names are data, not URLs. Permit only simple sprite
/// filenames; the browser separately checks the approved asset catalog.
fn sprite_path(name: &str) -> Option<String> {
    let n=name.replace('\\',"/").to_ascii_lowercase();
    let f=n.strip_prefix("sprites/")?;
    (!f.contains("..") && f.ends_with(".spr") && f.bytes().all(|b|b.is_ascii_lowercase()||b.is_ascii_digit()||matches!(b,b'_'|b'-'|b'.'))).then_some(n)
}
/// Remote EV_GetDefaultShellInfo parameters from cs-client/src/events.rs
/// fire_spec, fire_elite and shell_info. The demo has no client RNG state,
/// so use the midpoint of the native random ranges. AWP, Scout and M3
/// do not eject a shell in their fire scripts.
fn replay_shell_event(name:&str,args:&EventArgs)->Option<(&'static str,[f32;3],[f32;3],f32)>{
    let short=name.strip_prefix("events/")?.strip_suffix(".sc")?;
    let (model,spin,punch)=match short{
        "ak47"=>("models/rshell.mdl",9.,0),
        "aug"=>("models/rshell.mdl",8.,0),
        "deagle"=>("models/pshell.mdl",5.,0),
        "famas"=>("models/rshell.mdl",8.,1),
        "fiveseven"=>("models/pshell.mdl",4.,2),
        "g3sg1"=>("models/rshell.mdl",17.,0),
        "galil"=>("models/rshell.mdl",9.,1),
        "glock18"=>("models/pshell.mdl",4.,0),
        "m249"=>("models/rshell.mdl",10.,0),
        "m4a1"=>("models/rshell.mdl",10.,0),
        "mac10"=>("models/pshell.mdl",7.,0),
        "mp5n"=>("models/pshell.mdl",13.,0),
        "p228"=>("models/pshell.mdl",4.,0),
        "p90"=>("models/rshell.mdl",10.,0),
        "sg550"=>("models/rshell.mdl",17.,2),
        "sg552"=>("models/rshell.mdl",15.,0),
        "tmp"=>("models/pshell.mdl",8.,0),
        "ump45"=>("models/pshell.mdl",13.,0),
        "usp"=>("models/pshell.mdl",5.,3),
        "xm1014"=>("models/shotgunshell.mdl",3.,0),
        "elite_left"|"elite_right"=>("models/pshell.mdl",5.,2),
        _=>return None,
    };
    let mut angles=args.angles();
    match punch{
        0=>{angles[0]+=args.iparam1()as f32/100.;angles[1]+=args.iparam2()as f32/100.;},
        1=>{angles[0]+=(args.iparam1()/10_000_000)as f32;angles[1]+=(args.iparam2()/10_000_000)as f32;},
        3=>angles[0]+=args.iparam1()as f32/100.,
        _=>{}
    }
    let [p,y,r]=angles.map(f32::to_radians);
    let(sp,cp)=p.sin_cos();let(sy,cy)=y.sin_cos();let(sr,cr)=r.sin_cos();
    let f=[cp*cy,cp*sy,-sp];
    let right=[-sr*sp*cy+cr*sy,-sr*sp*sy-cr*cy,-sr*cp];
    let up=[cr*sp*cy+sr*sy,cr*sp*sy-sr*cy,cr*cp];
    let mv=args.velocity().map(|x|x*0.5);
    let origin=args.origin();
    let view=if args.ducking()==1{12.}else{28.};
    let pos=std::array::from_fn(|i|origin[i]+mv[i]*0.2+if i==2{view}else{0.}+up[i]*-12.+f[i]*20.+right[i]*4.);
    let vel=std::array::from_fn(|i|mv[i]+right[i]*-70.+up[i]*125.+f[i]*87.5);
    Some((model,pos,vel,spin))
}
// The stock player models share death sequence indices 101–110. A custom
// model may use a different sequence table; preserve its original number
// in metadata but choose the stock generic death when incompatible.
fn corpse_render_model(player:&str,team:u8,sequence:u8,body:u8)->Option<(&str,u8,u8,bool)>{
    if matches!(player,"arctic"|"gign"|"gsg9"|"guerilla"|"leet"|"sas"|"terror"|"urban"|"vip"){
        return Some((player,sequence,body,false));
    }
    let model=match team{1=>"terror",2=>"urban",_=>return None};
    Some((model,if (101..=110).contains(&sequence){sequence}else{101},0,true))
}
#[cfg(test)]
#[test]
fn corpse_model_substitution_is_bounded(){
    assert_eq!(corpse_render_model("gsg9",2,104,1),Some(("gsg9",104,1,false)));
    assert_eq!(corpse_render_model("admin_te",1,106,5),Some(("terror",106,0,true)));
    assert_eq!(corpse_render_model("../../external",2,240,7),Some(("urban",101,0,true)));
    assert_eq!(corpse_render_model("unknown",0,104,0),None);
}
fn recorded_user_effects(world:&World,round_evidence:&mut Vec<(f64,replay_corpse_resets::Signal)>)->Vec<Value>{
    let mut effects=Vec::new();
    for id in world.frame_ids(){
        let Some(frame)=world.frame(id)else{continue;};
        let mut data=frame.user_messages.as_slice();
        while let Some((&cmd,rest))=data.split_first(){
            let Some(msg)=world.user_msg(i32::from(cmd))else{break;};
            let (len,rest)=if msg.size==-1{
                let Some((&n,rest))=rest.split_first()else{break;};(usize::from(n),rest)
            }else{
                let Ok(n)=usize::try_from(msg.size)else{break;};(n,rest)
            };
            let Some(bytes)=rest.get(..len)else{break;};
            data=&rest[len..];
            let name=cstr(&msg.name);
            if !world.is_hltv{
                let own=name=="ResetHUD"&&frame.demo_info.as_ref().is_some_and(|info|{
                    i32_at(&info[..],di::REF_PARAMS+0x44)==0&&i32_at(&info[..],di::REF_PARAMS+0x4c)==0&&
                        i32_at(&info[..],di::REF_PARAMS+0x8c)>0&&i32_at(&info[..],di::REF_PARAMS+0xb0)==world.player_num+1
                });
                if let Some(s)=replay_corpse_resets::signal(&name,bytes,own){round_evidence.push((f64::from(frame.time),s));}
            }
            if !matches!(name.as_str(),"ClCorpse"|"Brass"){continue;}
            let before=effects.len();
            let mut r=MsgReader::new(bytes);
            if name=="ClCorpse"{
                let name=r.read_string().to_ascii_lowercase();
                let origin=[0;3].map(|_|r.read_i32()as f32/128.);
                let angles=r.read_coord3();
                let delay=r.read_i32()as f32/100.;
                let sequence=r.read_u8();let body=r.read_u8();let team=r.read_u8();let slot=r.read_u8();
                let player=name.strip_prefix("models/player/").and_then(|n|n.split_once('/')).and_then(|(a,b)|(b==format!("{a}.mdl")).then_some(a)).unwrap_or(&name);
                if r.bad()||!frame.time.is_finite()||!origin.iter().chain(angles.iter()).all(|v|v.is_finite()&&v.abs()<1e6)||!delay.is_finite()||delay.abs()>600.||!(1..=world.max_clients).contains(&i32::from(slot)){continue;}
                // The native client can use the server's custom player model.
                // The browser only has approved stock assets. Keep the actual
                // corpse, origin and orientation; use a clearly tagged stock
                // team-model substitution (native cl_minmodels equivalent).
                // Never fetch an untrusted resource path from a DEM.
                let Some((render_model,render_sequence,render_body,fallback))=corpse_render_model(player,team,sequence,body)else{continue;};
                effects.push(json!({"time":frame.time,"kind":"corpse","model":render_model,"origin":origin,"angles":angles,"animationDelay":delay,
                    "sequence":render_sequence,"body":render_body,"team":team,"slot":slot,"window":0,"source":"ClCorpse",
                    "recordedModel":(name.len()<=96&&name.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'-'|b'.'|b'/'))).then_some(&name),"recordedSequence":sequence,"recordedBody":body,"modelFallback":fallback}));
            }else{
                r.read_u8();let mut origin=r.read_coord3();let _=r.read_coord3();let mut velocity=r.read_coord3();
                let rotation=r.read_angle();let model_index=i32::from(r.read_i16());let sound=r.read_u8();
                r.read_u8();let slot=r.read_u8();
                if r.bad()||!frame.time.is_finite(){continue;}
                let model=world.replay_model_name(model_index).map(cstr).map(|s|s.to_ascii_lowercase()).filter(|s|matches!(s.as_str(),"models/rshell.mdl"|"models/rshell_big.mdl"|"models/pshell.mdl"|"models/shotgunshell.mdl"|"models/shell.mdl"|"models/bm_shell.mdl"));
                let owner=(1..=world.max_clients).contains(&i32::from(slot)).then_some(slot);
                let (recorded_origin,recorded_velocity,recorded_rotation)=(origin,velocity,rotation);
                // Pinned CHud::MsgFunc_Brass cosmetic right-hand offset, not a
                // shot trajectory. The server message supplies the shell pose.
                #[allow(clippy::approx_constant)]
                let rad=3.1416*rotation/180.;
                let (s,c)=rad.sin_cos();velocity[0]-=120.*s;velocity[1]+=120.*c;
                origin[0]+=9.*s;origin[1]-=9.*c;
                if !origin.iter().chain(velocity.iter()).all(|v|v.is_finite()&&v.abs()<1e6){continue;}
                effects.push(json!({"time":frame.time,"kind":"recordedBrass","model":model,"origin":origin,"velocity":velocity,"rotation":rad,
                    "sound":sound,"slot":owner,"modelIndex":model_index,"assetAvailable":model.is_some(),"window":2.,"source":"Brass","estimatedTrajectory":true,
                    "recordedOrigin":recorded_origin,"recordedVelocity":recorded_velocity,"recordedRotation":recorded_rotation}));
            }
            if effects.len()>before{
                let key=replay_inventory::user_key(cmd,&msg.name);
                for row in &mut effects[before..]{row["messageKey"]=json!(key);row["message"]=json!(name);row["payloadBytes"]=json!(len);}
            }
        }
    }
    effects
}
fn replay_effects(world: &World) -> Vec<Value> {
    use gs_protocol::{messages::TempEntity as T, tempent};
    let sprite=|index:i16| world.replay_model_name(i32::from(index)).and_then(|b|sprite_path(&cstr(b)));
    let model=|index:i16| world.replay_model_name(i32::from(index)).map(cstr).filter(|n|{
        let n=n.to_ascii_lowercase();
        n.starts_with("models/w_") && n.ends_with(".mdl") && !n.contains("..")
    });
    let decal=|index:i32|world.replay_decal_name(index).map(cstr).filter(|n|!n.is_empty()&&n.len()<=16&&n.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'{'|b'}'|b'_'|b'-'|b'!')));
    let (mut effects,local_shell_keys)=replay_local_shells::collect(world);
    for (time,bytes) in &world.replay_temps {
        if !time.is_finite(){continue;}
        let mut reader=MsgReader::new(bytes);
        let Ok(effect)=tempent::parse(&mut reader) else { continue; };
        let mut row=match effect{
            T::Explosion{origin,sprite:idx,scale,frame_rate,flags}=>json!({"time":time,"kind":"explosion","origin":origin,"sprite":sprite(idx),"scale":scale,"fps":frame_rate,"flags":flags,"window":12}),
            T::Smoke{origin,sprite:idx,scale,frame_rate}=>json!({"time":time,"kind":"smoke","origin":origin,"sprite":sprite(idx),"scale":scale,"fps":frame_rate,"window":12}),
            T::Sprite{origin,sprite:idx,scale,brightness}=>json!({"time":time,"kind":"sprite","origin":origin,"sprite":sprite(idx),"scale":scale,"brightness":brightness,"fps":10,"window":12}),
            T::GlowSprite{origin,model:idx,life,scale,brightness}=>json!({"time":time,"kind":"glow","origin":origin,"sprite":sprite(idx),"scale":scale,"brightness":brightness,"life":life,"window":life}),
            T::DLight{origin,radius,color,life,decay}=>json!({"time":time,"kind":"dlight","origin":origin,"radius":radius,"color":color,"life":life,"decay":decay,"window":life}),
            T::SpriteTrail{start,end,sprite:idx,count,life,scale,velocity,randomness}=>json!({"time":time,"kind":"spriteTrail","origin":start,"end":end,"sprite":sprite(idx),"count":count,"life":life,"scale":scale,"velocity":velocity,"randomness":randomness,"window":life}),
            T::SpriteSpray{origin,velocity,sprite:idx,count,speed,noise}=>json!({"time":time,"kind":"spriteSpray","origin":origin,"velocity":velocity,"sprite":sprite(idx),"count":count,"speed":speed,"noise":noise,"window":0.2}),
            T::Spray{origin,dir,model:idx,count,speed,noise,rendermode}=>json!({"time":time,"kind":"spray","origin":origin,"direction":dir,"sprite":sprite(idx),"count":count,"speed":speed,"noise":noise,"mode":rendermode,"window":0.2}),
            T::Projectile{origin,velocity,model:idx,life,owner}=>json!({"time":time,"kind":"projectile","origin":origin,"velocity":velocity,"model":model(idx),"life":life,"owner":owner,"window":life}),
            T::BeamFollow{entity,model:idx,life,width,color,brightness}=>json!({"time":time,"kind":"beamFollow","entity":entity,"sprite":sprite(idx),"life":life,"width":width,"color":color,"brightness":brightness,"window":life}),
            T::BeamPoints{start,end,beam}=>json!({"time":time,"kind":"beam","origin":start,"end":end,"sprite":sprite(beam.model),"life":beam.life,"width":beam.width,"color":beam.color,"brightness":beam.brightness,"window":beam.life}),
            T::Sparks{origin}=>json!({"time":time,"kind":"sparks","origin":origin,"sprite":"sprites/richo1.spr","window":0.5,"estimatedParticles":true}),
            T::StreakSplash{origin,dir,color,count,speed,velocity_range}=>json!({"time":time,"kind":"streakSplash","origin":origin,"direction":dir,"color":color,"count":count,"speed":speed,"velocityRange":velocity_range,"window":0.5,"estimatedParticles":true}),
            T::Gunshot{origin}=>json!({"time":time,"kind":"impact","origin":origin,"window":0.5,"estimatedParticles":true}),
            T::GunshotDecal{origin,entity,decal:index}=>{
                effects.push(json!({"time":time,"kind":"impact","origin":origin,"entity":entity,"window":0.5,"estimatedParticles":true,
                    "tempType":bytes.first().copied().unwrap_or_default(),"payloadBytes":bytes.len()}));
                json!({"time":time,"kind":"decal","origin":origin,"entity":entity,"decal":index,"name":decal(i32::from(index)),"permanent":false,"window":0})
            },
            T::WorldDecal{origin,texture}=>json!({"time":time,"kind":"decal","origin":origin,"entity":0,"decal":texture,"name":decal(i32::from(texture)),"permanent":false,"window":0}),
            T::Decal{origin,texture,entity}=>json!({"time":time,"kind":"decal","origin":origin,"entity":entity,"decal":texture,"name":decal(i32::from(texture)),"permanent":false,"window":0}),
            T::BspDecal{origin,decal:index,entity,model}=>json!({"time":time,"kind":"decal","origin":origin,"entity":entity,"decal":index,"name":decal(i32::from(index)),"model":model,"permanent":true,"window":0}),
            T::PlayerDecal{player,origin,entity,decal:index}=>{
                let hash=world.replay_custom_spray_history.iter().rev().find(|(t,slot,_)|*t<=*time&&*slot==i32::from(player)).and_then(|(_,_,h)|*h);
                let custom_hash=hash.map(|h|h.iter().map(|b|format!("{b:02x}")).collect::<String>());
                json!({"time":time,"kind":"spray","player":player,"origin":origin,"entity":entity,"decal":index,
                    "name":if custom_hash.is_some(){None}else{decal(i32::from(index))},
                    "customHash":custom_hash,"customImageUnavailable":custom_hash.is_some(),"permanent":true,"window":0})
            },
            T::BloodSprite{origin,sprite:idx,drop_sprite,color,scale}=>json!({"time":time,"kind":"bloodSprite","origin":origin,"sprite":sprite(idx),"dropSprite":sprite(drop_sprite),"colorIndex":color,"scale":scale,"window":2.0,"estimatedParticles":true}),
            T::BloodStream{origin,dir,color,speed}=>json!({"time":time,"kind":"bloodStream","origin":origin,"direction":dir,"colorIndex":color,"speed":speed,"window":3.0,"estimatedParticles":true}),
            T::BreakModel{origin,size,velocity,random_velocity,model:idx,count,life,flags}=>json!({"time":time,"kind":"breakModel","origin":origin,"size":size,"velocity":velocity,"randomVelocity":random_velocity,"model":world.replay_model_name(i32::from(idx)).map(cstr).filter(|n|n.starts_with("models/")&&n.ends_with(".mdl")&&!n.contains("..")),"count":count,"life":life,"flags":flags,"window":(life+3.0).min(32.0),"estimatedParticles":true}),
            T::KillPlayerAttachments{entity}=>json!({"time":time,"kind":"killPlayerAttachments","entity":entity,"window":0}),
            T::ArmorRicochet{origin,scale}=>json!({"time":time,"kind":"ricochet","origin":origin,"sprite":"sprites/richo1.spr","scale":scale,"life":0.125,"window":0.125}),
            // Record the real type for coverage, but do not claim a visual
            // reconstruction of a client-dependent particle/beam simulation.
            _=>json!({"time":time,"kind":"unimplemented","type":bytes.first().copied().unwrap_or_default(),"window":0}),
        };
        row["tempType"]=json!(bytes.first().copied().unwrap_or_default());
        row["payloadBytes"]=json!(bytes.len());
        effects.push(row);
    }
    // A replacement or departed slot clears the old custom decal in the native client.
    for (time,slot,_) in &world.replay_custom_spray_history{
        if time.is_finite(){effects.push(json!({"time":time,"kind":"sprayReset","player":slot,"window":0}));}
    }
    // EV_CreateSmoke is separate from TE_SMOKE; an iparam2=1 event
    // starts the original particle-manager grenade cloud at its recorded origin.
    // Generic puffs from createsmoke/createexplo are retained independently.
    for id in world.frame_ids(){
        let Some(f)=world.frame(id) else {continue;};
        for e in &f.replay_client_events{
            let Some(name)=world.replay_event_name(i32::from(e.index)).map(cstr) else {continue;};
            let short=name.to_ascii_lowercase();

            let args=EventArgs(Box::new(e.args));
            let origin=args.origin();
            let time=f.time+e.delay;
            if !time.is_finite() || !origin.iter().all(|v|v.is_finite()&&v.abs()<1e6){continue;}
            // Local prediction cues supersede their exact network duplicate.
            if !local_shell_keys.contains(&(time.to_bits(),e.index,e.args))
                && let Some((model,origin,velocity,avel))=replay_shell_event(&short,&args){
                if origin.iter().chain(velocity.iter()).all(|v|v.is_finite()&&v.abs()<1e6){
                    effects.push(json!({"time":time,"kind":"shell","origin":origin,"velocity":velocity,"model":model,"slot":args.entindex(),"yaw":args.angles()[1],"spin":avel,"window":2,"estimatedTrajectory":true}));
                }
            }
            if short=="events/decal_reset.sc" {effects.push(json!({"time":time,"kind":"decalReset","window":0}));continue;}
            if !matches!(short.as_str(),"events/createsmoke.sc"|"events/createexplo.sc"){continue;}

            if args.iparam2()==1{
                effects.push(json!({"time":time,"kind":"smokeGrenade","origin":origin,"sprite":"sprites/gas_puff_01.spr","radius":180,"estimatedRadius":true,"window":30,"life":30,"script":short}));
            }else{
                effects.push(json!({"time":time,"kind":"smokePuff","origin":origin,"direction":[args.fparam1(),args.fparam2(),args.iparam1() as f32/100.],"sprite":"sprites/black_smoke1.spr","scale":1.0,"fps":25,"window":12,"script":short}));
            }
        }
    }
    // HLTV often records the smoke deployment sound but not EV_CreateSmoke.
    // The sound carries the exact recorded entity index, origin and time.
    // Retain a single cloud for each deployment; particle details are visual estimates.
    let mut deployments=Vec::new();
    let mut add_sound=|time,kind,bytes:&[u8]| {
        let Some(sound)=sound_event(world,time,kind,bytes)else{return;};
        let path=sound["path"].as_str().unwrap_or_default();
        if path=="sound/weapons/sg_explode.wav"{
            deployments.push(json!({"time":sound["time"],"kind":"smokeGrenade","origin":sound["origin"],"entity":sound["entity"],"sprite":"sprites/gas_puff_01.spr","radius":180,"estimatedRadius":true,"window":30,"life":30,"source":"recordedSound"}));
        }else if matches!(path,"sound/weapons/flashbang-1.wav"|"sound/weapons/flashbang-2.wav"){
            deployments.push(json!({"time":sound["time"],"kind":"flashDeployment","origin":sound["origin"],"entity":sound["entity"],"window":5,"source":"recordedSound"}));
        }
    };
    for id in world.frame_ids(){
        if let Some(f)=world.frame(id){for (kind,bytes) in &f.replay_sounds{add_sound(f.time,*kind,bytes);}}
    }
    for (time,kind,bytes) in &world.replay_unframed_sounds{add_sound(*time,*kind,bytes);}
    for deployment in deployments{
        let t=deployment["time"].as_f64().unwrap_or_default();
        let same=|e:&Value|e["kind"]==deployment["kind"]&&(e["entity"].is_null()||e["entity"]==deployment["entity"])&&(e["time"].as_f64().unwrap_or_default()-t).abs()<if e["entity"].is_null(){0.25}else{0.01}&&
            (0..3).map(|i|(e["origin"][i].as_f64().unwrap_or_default()-deployment["origin"][i].as_f64().unwrap_or_default()).powi(2)).sum::<f64>()<96.0*96.0;
        if let Some(e)=effects.iter_mut().find(|e|same(e)){
            if e["entity"].is_null(){e["entity"]=deployment["entity"].clone();}
        }else{effects.push(deployment);}
    }
    let mut round_evidence=Vec::new();
    let direct=recorded_user_effects(world,&mut round_evidence);
    effects.extend(replay_corpse_resets::collect(world,round_evidence,&effects));
    // Prefer explicitly recorded shell messages over an inferred cosmetic shell
    // from a neighboring game-script event for the same slot and model.
    let brass:Vec<_>=direct.iter().filter(|e|e["kind"]=="recordedBrass").collect();
    effects.retain(|e|{
        e["kind"]!="shell"||!brass.iter().any(|b|b["slot"]==e["slot"]&&b["model"]==e["model"]&&
            (b["time"].as_f64().unwrap_or_default()-e["time"].as_f64().unwrap_or_default()).abs()<0.1)
    });
    effects.extend(direct);
    effects.sort_by(|a,b| a["time"].as_f64().unwrap_or_default().total_cmp(&b["time"].as_f64().unwrap_or_default())
        .then_with(||(a["kind"]!="sprayReset").cmp(&(b["kind"]!="sprayReset"))));
    effects
}
/// Capture actual replay poses at each recorded deployment. HLTV does not
/// include per-player ScreenFade, so these are only inputs for a labeled
/// spectator visual estimate; no player is reported as having a recorded fade.
fn attach_flash_poses(world:&mut World,events:&mut [Value]){
    let mut frames=world.frame_ids().into_iter().filter_map(|id|world.frame(id).map(|f|(f64::from(f.time),id))).collect::<Vec<_>>();
    frames.sort_by(|a,b|a.0.total_cmp(&b.0));
    let max=world.max_clients;
    for event in events.iter_mut().filter(|e|e["kind"]=="flashDeployment").take(2048){
        let Some(t)=event["time"].as_f64()else{continue;};
        let split=frames.partition_point(|(time,_)|*time<=t);
        let Some((sample,id))=split.checked_sub(1).and_then(|i|frames.get(i)).copied()else{continue;};
        if t-sample>0.25{continue;}
        let Some(frame)=world.uncompressed(id)else{continue;};
        let players=frame.ents.iter().filter_map(|ent|{
            let slot=i32_at(ent,e::NUMBER);
            if !(1..=max).contains(&slot)||i32_at(ent,e::MODELINDEX)<=0||i16::from_le_bytes([ent[e::SOLID],ent[e::SOLID+1]])==0{return None;}
            Some(json!({"slot":slot,"origin":xyz(ent,e::ORIGIN)?,"angles":xyz(ent,e::ANGLES)?,"hull":i32_at(ent,e::USEHULL)}))
        }).collect::<Vec<_>>();
        event["actors"]=json!(players);
    }
}
/// The ScreenFade wire layout is local only. HLTV does not identify a target
/// in this message, so never attribute a spectator fade to a player.
fn recorded_screen_fades(world:&World)->Vec<(f64,[u8;10])>{
    if world.is_hltv{return Vec::new();}
    let mut fades=Vec::new();
    for id in world.frame_ids(){
        let Some(f)=world.frame(id) else {continue;};
        let mut data=f.user_messages.as_slice();
        while let Some((&cmd,rest))=data.split_first(){
            let Some(msg)=world.user_msg(i32::from(cmd)) else {break;};
            let (len,rest)=if msg.size==-1 {
                let Some((&n,rest))=rest.split_first() else {break;};
                (usize::from(n),rest)
            }else{
                let Ok(n)=usize::try_from(msg.size) else {break;};
                (n,rest)
            };
            let Some(payload)=rest.get(..len) else {break;};
            data=&rest[len..];
            if cstr(&msg.name).eq_ignore_ascii_case("ScreenFade") &&
                let Ok(fade)=<[u8;10]>::try_from(payload){
                fades.push((f64::from(f.time),fade));
            }
        }
    }
    fades.sort_by(|a,b| a.0.total_cmp(&b.0));
    fades
}
fn local_flash(fades:&[(f64,[u8;10])],now:f64,slot:i32)->Option<Value>{
    let i=fades.partition_point(|(t,_)|*t<=now).checked_sub(1)?;
    let (start,bytes)=fades[i];
    let u16at=|i:usize|u16::from_le_bytes([bytes[i],bytes[i+1]]);
    let flags=u16at(4);
    // FFADE_OUT=1, FFADE_MODULATE=2, FFADE_STAYOUT=4, FFADE_LONGFADE=8.
    if flags&7!=0 || bytes[6..9]!=[255,255,255]{return None;}
    let unit=if flags&8!=0{256.}else{4096.};
    let duration=f64::from(u16at(0))/unit;
    let hold=f64::from(u16at(2))/unit;
    let elapsed=now-start;
    let remaining=duration+hold-elapsed;
    if duration<=0.||remaining<=0.{return None;}
    let alpha=(f64::from(bytes[9])*(remaining/duration).clamp(0.,1.)) as u8;
    (alpha>0).then(||json!({"slot":slot,"alpha":alpha,"remaining":remaining,"total":duration+hold,"time":start,"rgba":[255,255,255,alpha]}))
}
fn replay_grenade_trails(tracks:&[gs_hltv::world::ReplayGrenadeTrack],now:f64,entities:&[Value],effects:&[Value])->Vec<Value>{
    let mut result=Vec::new();
    for track in tracks.iter().rev(){
        let Some((start,_))=track.points.first()else{continue;};if f64::from(*start)>now{continue;}
        let Some((end,_))=track.points.last()else{continue;};if f64::from(*end)<now-1.0{continue;}
        // A smoke canister continues to bounce after the recorded puff begins.
        // Match the deployment to this particular episode, never just a reused slot.
        let deployed=track.model.to_ascii_lowercase().contains("smoke").then(||effects.iter().filter(|e|e["kind"]=="smokeGrenade").filter_map(|e|{
            let t=e["time"].as_f64()?;
            if t<f64::from(*start)-0.02||t>f64::from(*end)+0.25||t>now{return None;}
            let origin:[f32;3]=std::array::from_fn(|i|e["origin"][i].as_f64().unwrap_or_default()as f32);
            let near=track.points.iter().min_by(|a,b|(f64::from(a.0)-t).abs().total_cmp(&(f64::from(b.0)-t).abs()))?;
            if (f64::from(near.0)-t).abs()>0.35||near.1.iter().zip(origin).map(|(a,b)|(a-b).powi(2)).sum::<f32>()>128.*128.{return None;}
            if e["entity"].as_i64().is_some_and(|id|id!=i64::from(track.slot)){return None;}
            Some((t,origin))
        }).min_by(|a,b|a.0.total_cmp(&b.0))).flatten();
        if deployed.is_some_and(|(t,_)|now-t>1.){continue;}
        let cutoff=deployed.map_or(now,|(t,_)|t);
        let stop=track.points.partition_point(|(t,_)|f64::from(*t)<cutoff);
        let from=track.points.partition_point(|(t,_)|f64::from(*t)<cutoff-5.0);
        let mut points=track.points[from.min(stop)..stop].to_vec();
        if let Some((t,origin))=deployed{
            if points.last().is_some_and(|(_,a)|safe_displacement(*a,origin)){points.push((t as f32,origin));}
        }else if let Some(p)=entities.iter().find(|e|e["slot"].as_i64()==Some(i64::from(track.slot))&&e["model"].as_str()==Some(track.model.as_str())).and_then(|e|e["origin"].as_array()).filter(|p|p.len()==3){
            let pos=std::array::from_fn(|i|p[i].as_f64().unwrap_or_default()as f32);
            if points.last().is_some_and(|(_,a)|safe_displacement(*a,pos)){points.push((now as f32,pos));}
        }
        if points.len()<2||!points.windows(2).any(|p|p[0].1.iter().zip(p[1].1).map(|(a,b)|(a-b).powi(2)).sum::<f32>()>1.){continue;}
        result.push(json!({"slot":track.slot,"owner":track.owner,"model":track.model,"points":points,"deployed":deployed.map(|(t,_)|t)}));if result.len()>=32{break;}
    }result
}
fn replay_decals(events:&[Value],now:f64)->Vec<Value>{
    let stop=events.partition_point(|e|e["time"].as_f64().unwrap_or_default()<=now);
    let last_reset=events[..stop].iter().rposition(|e|e["kind"]=="decalReset");
    let mut spray_reset=std::collections::HashSet::new();
    let mut selected=Vec::new();
    for (i,e) in events[..stop].iter().enumerate().rev(){
        if e["kind"]=="sprayReset"{if let Some(slot)=e["player"].as_i64(){spray_reset.insert(slot);}continue;}
        if !matches!(e["kind"].as_str(),Some("decal"|"spray"))||e["entity"].as_i64()!=Some(0){continue;}
        if e["kind"]=="spray"{
            if e["player"].as_i64().is_some_and(|slot|spray_reset.contains(&slot)){continue;}
        }else if e["name"].as_str().is_none()||e["permanent"]!=true&&last_reset.is_some_and(|r|i<=r){continue;}
        selected.push(e.clone());
        if selected.len()>=512{break;}
    }
    selected.reverse(); selected
}
fn recent_effects(events:&[Value],now:f64)->Vec<Value>{
    // Limit seeking work even in an unusually dense/malformed recording.
    let stop=events.partition_point(|e|e["time"].as_f64().unwrap_or_default()<=now);
    let start=events.partition_point(|e|e["time"].as_f64().unwrap_or_default()<now-32.);
    let slice=&events[start.min(stop)..stop];
    let mut long=slice.iter().rev().filter(|e|matches!(e["kind"].as_str(),Some("smokeGrenade"|"flashDeployment"))).filter(|e|now-e["time"].as_f64().unwrap_or_default()<e["window"].as_f64().unwrap_or_default()).take(48).cloned().collect::<Vec<_>>();
    long.extend(slice.iter().rev().take(2048).filter(|e|!matches!(e["kind"].as_str(),Some("smokeGrenade"|"flashDeployment"))).filter(|e|{
        let age=now-e["time"].as_f64().unwrap_or_default();
        age>=0. && age<e["window"].as_f64().unwrap_or_default().clamp(0.,32.)
    }).take(256-long.len()).cloned());
    long
}

fn effect_path(name: &[u8]) -> Option<String> {
    let name = cstr(name).replace('\\', "/").to_ascii_lowercase();
    let name = name.strip_prefix("sound/").unwrap_or(&name);
    if name.starts_with("radio/"){return gs_common::radio::stock_radio_path(name).map(str::to_owned);}
    let (dir, file) = name.split_once('/')?;
    if !file.ends_with(".wav")
        || !file.bytes().all(|c| {
            c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, b'.' | b'-' | b'_')
        })
        || file.contains("..")
    {
        return None;
    }
    // These stock GoldSrc directories contain discrete game effects. Restrict
    // player samples to physical effects, excluding death/pain speech and voices.
    let allowed = matches!(
        dir,
        "weapons" | "debris" | "items" | "doors" | "plats" | "buttons"
    ) || dir=="ambience"&&matches!(file,
        "dog6.wav"|"dog7.wav"|"jetflyby1.wav"|"wren1.wav"|"flies.wav"|"tankidle1.wav")
        || dir == "player"
        && [
            "pl_dirt",
            "pl_duct",
            "pl_grate",
            "pl_jump",
            "pl_ladder",
            "pl_metal",
            "pl_shell",
            "pl_shot",
            "pl_slosh",
            "pl_snow",
            "pl_step",
            "pl_swim",
            "pl_tile",
            "pl_wade",
            "bhit_",
            "headshot",
            "sprayer",
            "geiger",
        ]
        .iter()
        .any(|prefix| file.starts_with(prefix));
    allowed.then(|| format!("sound/{dir}/{file}"))
}
fn sound_event(world: &World, time: f32, kind: u8, payload: &[u8]) -> Option<Value> {
    sound_packet_metadata(world,time,kind,payload,false)
}
fn sound_packet_metadata(world:&World,time:f32,kind:u8,payload:&[u8],inspector:bool)->Option<Value>{
    if !time.is_finite() {
        return None;
    }
    let mut r = MsgReader::new(payload);
    if kind == 16 {
        let v = r.read_u16();
        return (!r.bad() && r.at_end())
            .then(|| json!({"time":time,"kind":"stop","entity":v>>3,"channel":v&7,"serviceId":kind}));
    }
    let (flags, volume, attenuation, channel, entity, sound, origin, pitch, static_sound) =
        match kind {
            6 => {
                let s = parse_sound(&mut r);
                (
                    s.flags,
                    s.volume,
                    s.attenuation,
                    s.channel,
                    s.entity,
                    s.sound,
                    s.origin,
                    s.pitch,
                    false,
                )
            }
            29 => {
                let s = parse_static_sound(&mut r);
                (
                    u32::from(s.flags),
                    s.volume,
                    s.attenuation,
                    6,
                    s.entity as u16,
                    s.sound,
                    s.origin,
                    s.pitch,
                    true,
                )
            }
            _ => return None,
        };
    if r.bad() || !r.at_end() || !origin.iter().all(|v| v.is_finite()) {
        return None;
    }
    if flags & 32 != 0 {
        return Some(json!({"time":time,"kind":"stop","entity":entity,"channel":channel,"serviceId":kind}));
    }
    let (path,resource_kind,index)=match sound{
        SoundName::Precache(index)=>(world.replay_sound_name(i32::from(index)).and_then(effect_path),"precache",index),
        SoundName::Sentence(index)=>(None,"sentence",index),
        SoundName::SentenceNumber(index)=>(None,"sentenceNumber",index),
    };
    if path.is_none()&&!inspector{return None;}
    let mut row=json!({"time":time,"kind":"sound","path":path,"entity":entity,"channel":channel,"serviceId":kind,
        "origin":origin,"volume":volume,"attenuation":attenuation,"pitch":pitch,"flags":flags,"static":static_sound});
    if inspector {row["resourceKind"]=json!(resource_kind);row["resourceIndex"]=json!(index);row["resourceExcluded"]=json!(path.is_none());}
    Some(row)
}

/// Parse original map geometry using the upstream BSP format crate.
#[wasm_bindgen]
pub fn map_geometry(bytes: &[u8]) -> Result<String, JsValue> {map_geometry_with_samples(bytes,"[]",0)}
#[wasm_bindgen]
pub fn map_geometry_with_samples(bytes:&[u8],samples:&str,recorded_crc:u32)->Result<String,JsValue>{
    if bytes.len() > 64 * 1024 * 1024 {
        return Err(JsValue::from_str("BSP exceeds 64 MiB"));
    }
    let bsp = gs_formats::bsp::Bsp::parse(bytes).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let Some(world) = bsp.models.first() else {
        return Err(JsValue::from_str("No world model"));
    };
    let from =
        usize::try_from(world.first_face).map_err(|_| JsValue::from_str("Invalid face range"))?;
    let count =
        usize::try_from(world.num_faces).map_err(|_| JsValue::from_str("Invalid face range"))?;
    let faces = bsp
        .faces
        .get(from..from.saturating_add(count))
        .ok_or_else(|| JsValue::from_str("Invalid face range"))?;
    let mut polys = Vec::<Value>::new();
    for face in faces {
        let Some(plane) = bsp.planes.get(face.plane as usize) else {
            continue;
        };
        let normal = plane.normal[2] * (if face.side == 0 { 1. } else { -1. });
        let Some(tex) = bsp.texinfo.get(face.texinfo as usize) else {
            continue;
        };
        if normal < 0.6 || tex.flags & gs_formats::bsp::TEX_SPECIAL != 0 {
            continue;
        }
        let vertices = bsp.face_vertices(face).collect::<Vec<_>>();
        if vertices.len() < 3
            || !vertices
                .iter()
                .flatten()
                .all(|x| x.is_finite() && x.abs() < 1e6)
        {
            continue;
        }
        polys.push(json!(vertices));
    }
    let entities = gs_formats::entities::parse(&bsp.entities).unwrap_or_default();
    let sky = entities
        .iter()
        .find(|e| e.classname() == "worldspawn")
        .and_then(|e| e.get("skyname"))
        .map(str::to_owned);
    let mut sites = Vec::new();
    for entity in entities
        .iter()
        .filter(|e| matches!(e.classname(), "func_bomb_target" | "info_bomb_target"))
    {
        // Only assign letters when the actual BSP names a site; generic target volumes remain "Site".
        let label = ["targetname", "target"]
            .iter()
            .filter_map(|k| entity.get(k))
            .find_map(|name| {
                let lower = name.to_ascii_lowercase();
                match lower.as_str() {
                    "a" | "tgt_a" | "site_a" | "bombsite_a" | "bomb_target_a" | "bombsitea" => {
                        Some("A")
                    }
                    "b" | "tgt_b" | "site_b" | "bombsite_b" | "bomb_target_b" | "bombsiteb" => {
                        Some("B")
                    }
                    _ => None,
                }
            })
            .unwrap_or("Site");
        let origin = entity.vec3("origin").unwrap_or([0.; 3]);
        if let Some(model) = entity.brush_model().and_then(|n| bsp.models.get(n)) {
            let mins: [f32; 3] = std::array::from_fn(|i| model.mins[i] + origin[i]);
            let maxs: [f32; 3] = std::array::from_fn(|i| model.maxs[i] + origin[i]);
            if mins
                .iter()
                .chain(maxs.iter())
                .all(|v| v.is_finite() && v.abs() < 1e6)
            {
                sites.push(json!({"label":label,"mins":mins,"maxs":maxs,"footprint":replay_overview::brush_footprint(&bsp,model,origin)}));
            }
        } else if entity.vec3("origin").is_some()
            && origin.iter().all(|v| v.is_finite() && v.abs() < 1e6)
        {
            sites.push(json!({"label":label,"origin":origin}));
        }
    }
    let mut landmarks=Vec::new();
    for (class,label,kind) in [("info_player_start","CT spawn","ct"),("info_player_deathmatch","T spawn","t"),
        ("hostage_entity","Hostages","hostage"),("info_vip_start","VIP spawn","vip")] {
        let points:Vec<_>=entities.iter().filter(|e|e.classname()==class).filter_map(|e|e.vec3("origin"))
            .filter(|p|p.iter().all(|v|v.is_finite()&&v.abs()<1e6)).collect();
        if !points.is_empty() {
            let origin:[f32;3]=std::array::from_fn(|i|points.iter().map(|p|p[i]).sum::<f32>()/points.len() as f32);
            landmarks.push(json!({"label":label,"kind":kind,"origin":origin}));
        }
    }
    for e in entities.iter().filter(|e|e.classname()=="func_hostage_rescue") {
        if let Some(m)=e.brush_model().and_then(|n|bsp.models.get(n)) {
            let shift=e.vec3("origin").unwrap_or([0.;3]);
            let origin:[f32;3]=std::array::from_fn(|i|(m.mins[i]+m.maxs[i])*0.5+shift[i]);
            if origin.iter().all(|v|v.is_finite()&&v.abs()<1e6){landmarks.push(json!({"label":"Rescue","kind":"rescue","origin":origin}));}
        }
    }
    let actual_crc=gs_formats::bsp::map_crc(bytes).ok();
    let mut seeds:Vec<[f32;3]>=entities.iter().filter(|e|matches!(e.classname(),"info_player_start"|"info_player_deathmatch"|"info_player_coop"|"info_vip_start"|"info_player_teamspawn")).filter_map(|e|e.vec3("origin")).filter(|p|p.iter().all(|v|v.is_finite()&&v.abs()<1e6)).collect();
    if recorded_crc!=0&&actual_crc==Some(recorded_crc)&&samples.len()<1_000_000 {
        if let Ok(points)=serde_json::from_str::<Vec<[f32;3]>>(samples){seeds.extend(points.into_iter().take(5000).filter(|p|p.iter().all(|v|v.is_finite()&&v.abs()<1e6)));}
    }
    let playable=replay_overview::playable(&bsp,&seeds);
    let buy_zones=replay_buy_zones::buy_zones(&bsp,&entities);
    Ok(json!({"polygons":polys,"sites":sites,"landmarks":landmarks,"sky":sky,"mapCrc":actual_crc,"playable":playable,"buyZones":buy_zones}).to_string())
}

#[cfg(test)]
mod tests {
    #[test]
    fn replay_pov_camera_cut_does_not_interpolate_adjacent_targets() {
        let own=(1,false,false,100,Some(0),None);
        let eye2=(1,true,false,0,Some(4),Some(2));
        let eye3=(1,true,false,0,Some(4),Some(3));
        assert!(replay_pov_camera_continuous(own,own));
        assert!(replay_pov_camera_continuous(own,(1,false,false,100,None,None)));
        assert!(replay_pov_camera_continuous(eye2,eye2));
        assert!(!replay_pov_camera_continuous(eye2,eye3));
        assert!(!replay_pov_camera_continuous(own,eye2));
        assert!(!replay_pov_camera_continuous(own,(3,false,false,100,Some(0),None)));
        assert!(!replay_pov_camera_continuous(eye2,(1,true,false,0,Some(4),None)));
        assert!(!replay_pov_camera_continuous((1,true,false,0,None,None),(1,true,false,0,None,None)));
    }
    #[test]
    fn replay_pov_camera_player_uses_observer_identity_not_recorder() {
        let players=vec![
            json!({"slot":1,"origin":[100.,100.,0.],"solid":0}),
            json!({"slot":2,"origin":[0.,0.,0.],"solid":3,"weapon":"models/p_ak47.mdl","hull":0}),
            json!({"slot":3,"origin":[150.,150.,0.],"solid":3,"weapon":"models/p_ak47.mdl"}),
        ];
        let camera=|mode,target,spectator,intermission,health,view_entity,view,actors:&[Value]|
            replay_pov_camera_player(1,view_entity,32,mode,target,spectator,intermission,health,Some("models/v_ak47.mdl"),view,actors);
        assert_eq!(camera(Some(4),Some(2),true,false,0,1,[0.,0.,17.],&players),(Some(2),"recordedObserverTarget"));
        assert_eq!(camera(Some(4),Some(3),true,false,0,1,[150.,150.,17.],&players),(Some(3),"recordedObserverTarget"));
        assert_eq!(camera(Some(1),Some(2),true,false,0,1,[0.,0.,17.],&players),(None,"recordedObserverCamera"));
        assert_eq!(camera(None,None,true,false,0,1,[0.,0.,17.],&players),(Some(2),"estimatedObserverEye"));
        let mut ambiguous=players.clone();ambiguous[2]["origin"]=json!([0.,0.,0.]);
        assert_eq!(camera(None,None,true,false,0,1,[0.,0.,17.],&ambiguous),(None,"unresolvedObserverCamera"));
        assert_eq!(camera(Some(0),None,false,false,100,1,[100.,100.,17.],&players),(Some(1),"recordedViewEntity"));
        assert_eq!(camera(Some(0),None,false,false,100,3,[150.,150.,17.],&players),(Some(3),"recordedViewEntity"));
        assert_eq!(camera(Some(4),Some(2),true,true,0,1,[0.,0.,17.],&players),(None,"intermission"));
        assert_eq!(camera(Some(4),Some(32),true,false,0,1,[0.,0.,17.],&players),(Some(32),"recordedObserverTarget"));
    }

    use super::*;
    #[test]
    fn typed_hud_metadata_never_fabricates_hltv_recipient(){
        assert_eq!(replay_hud_message(1.,"Location",b"\x05Bombsite A\0",None,32).unwrap()["location"],"Bombsite A");
        assert_eq!(replay_hud_message(1.,"Spectator",&[7,1],None,32).unwrap()["spectating"],true);
        let icon=replay_hud_message(1.,"StatusIcon",b"\x02c4\0\xff\x80\x00",None,32).unwrap();
        assert!(icon["slot"].is_null());assert_eq!(icon["color"],json!([255,128,0]));
        assert!(replay_hud_message(1.,"StatusIcon",b"\x02c4\0",Some(1),32).is_none());
        let reload=replay_hud_message(1.,"ReloadSound",&[128,1],Some(1),32).unwrap();
        assert_eq!(reload["path"],"sound/weapons/generic_reload.wav");assert_eq!(reload["slot"],1);
        assert!(replay_hud_message(1.,"Location",b"\x00bad\0",None,32).is_none());
    }
    #[test]
    fn remaining_user_headers_preserve_numeric_fields_only(){
        let local=Some(1);let menu=protocol_user_fields(0.,"ShowMenu",&[0x03,0x80,255,1],local,32).unwrap();
        assert_eq!(menu["validSlots"],32771);assert_eq!(menu["displaySeconds"],-1);assert_eq!(menu["needMore"],true);assert_eq!(menu["textExcluded"],true);
        assert!(protocol_user_fields(0.,"ShowMenu",&[0,0,1,1,b'x'],local,32).is_none());
        let status=protocol_user_fields(0.,"StatusValue",&[2,0xfe,0xff],None,32).unwrap();assert_eq!(status["value"],-2);assert!(status["slot"].is_null());
        let motd=protocol_user_fields(0.,"MOTD",&[1],None,32).unwrap();assert_eq!(motd["lastChunk"],true);assert_eq!(motd["textExcluded"],true);
        let geiger=protocol_user_fields(0.,"Geiger",&[255],local,32).unwrap();assert_eq!(geiger["range"],1020);
        let cam=protocol_user_fields(0.,"ForceCam",&[1,2,0],None,32).unwrap();assert_eq!(cam["chase"],2);assert!(cam["slot"].is_null());
        assert_eq!(protocol_user_fields(0.,"ShadowIdx",&[3,0,0,0],None,32).unwrap()["modelIndex"],3);
        assert!(protocol_user_fields(0.,"ServerName",b"secret\0",None,32).is_none());
    }
    #[test]
    fn local_visual_messages_preserve_values_and_recipient(){
        let nvg=replay_hud_message(2.,"NVGToggle",&[1],Some(1),32).unwrap();assert_eq!(nvg["enabled"],true);assert_eq!(nvg["slot"],1);
        assert!(replay_hud_message(2.,"NVGToggle",&[1,2],Some(1),32).is_none());
        let flash=replay_hud_message(2.,"Flashlight",&[1,42],Some(1),32).unwrap();assert_eq!(flash["enabled"],true);assert_eq!(flash["battery"],42);
        assert!(replay_hud_message(2.,"Flashlight",&[1],Some(1),32).is_none());
        let train=protocol_user_fields(2.,"Train",&[4],None,32).unwrap();assert_eq!(train["position"],4);assert!(train["slot"].is_null());
        let battery=protocol_user_fields(2.,"FlashBat",&[100],None,32).unwrap();assert_eq!(battery["battery"],100);assert!(battery["slot"].is_null());
    }
    #[test]
    fn replay_effects_seek_excludes_future_and_expired() {
        let events=vec![json!({"time":1.0,"window":2.0,"kind":"smoke"}),json!({"time":2.0,"window":0.2,"kind":"sprite"}),json!({"time":4.0,"window":2.0,"kind":"explosion"})];
        assert_eq!(recent_effects(&events,0.9).len(),0);
        assert_eq!(recent_effects(&events,2.1).len(),2);
        assert_eq!(recent_effects(&events,2.3).len(),1);
        assert_eq!(recent_effects(&events,3.0).len(),0);
        assert_eq!(recent_effects(&events,4.0).len(),1);
        assert_eq!(recent_effects(&events,2.1),recent_effects(&events,2.1));
    }
    #[test]
    fn smoke_deployment_caps_trail_and_preserves_long_clouds() {
        let track=gs_hltv::world::ReplayGrenadeTrack{slot:40,model:"models/w_smokegrenade.mdl".into(),owner:1,points:vec![(1.,[0.,0.,0.]),(2.,[20.,0.,0.]),(3.,[100.,0.,0.]),(4.,[200.,0.,0.])]};
        let smoke=json!({"kind":"smokeGrenade","entity":40,"time":2.,"origin":[20.,0.,0.],"window":30});
        let rows=replay_grenade_trails(&[track.clone()],2.5,&[],&[smoke.clone()]);
        assert_eq!(rows.len(),1);assert_eq!(rows[0]["points"].as_array().unwrap().last().unwrap(),&json!([2.,[20.,0.,0.]]));
        assert!(replay_grenade_trails(&[track],3.1,&[],&[smoke.clone()]).is_empty());
        let mut events=vec![smoke];events.extend((0..4000).map(|i|json!({"kind":"sparks","time":3.+i as f64/1000.,"window":12})));
        assert!(recent_effects(&events,7.).iter().any(|e|e["kind"]=="smokeGrenade"));
    }
    #[test]
    fn local_white_fade_uses_recorded_hold_and_duration() {
        let white=[0,32,0,16,0,0,255,255,255,240]; // two seconds fade, one second hold
        let mut fades=vec![(10.,white)];
        assert!(local_flash(&fades,9.99,5).is_none());
        let held=local_flash(&fades,10.5,5).unwrap();
        assert_eq!(held["slot"],5);
        assert_eq!(held["alpha"],240);
        let fading=local_flash(&fades,12.,5).unwrap();
        assert_eq!(fading["alpha"],120);
        assert_eq!(fading["remaining"],1.);
        assert!(local_flash(&fades,13.,5).is_none());
        // A later unrelated fade supersedes the earlier one.
        let mut other=white; other[6]=0;
        fades.push((11.5,other));
        assert!(local_flash(&fades,12.,5).is_none());
    }
    #[test]
    fn only_discrete_stock_effects_are_allowed() {
        assert_eq!(
            effect_path(b"player/pl_step1.wav").as_deref(),
            Some("sound/player/pl_step1.wav")
        );
        assert_eq!(
            effect_path(b"weapons/AK47-1.wav").as_deref(),
            Some("sound/weapons/ak47-1.wav")
        );
        assert_eq!(effect_path(b"ambience/dog6.wav").as_deref(),Some("sound/ambience/dog6.wav"));
        assert_eq!(effect_path(b"ambience/jetflyby1.wav").as_deref(),Some("sound/ambience/jetflyby1.wav"));
        assert_eq!(effect_path(b"radio/ctwin.wav").as_deref(),Some("sound/radio/ctwin.wav"));
        for bad in [
            b"media/Half-Life01.mp3".as_slice(),
            b"radio/unknown.wav",
            b"radio/../ctwin.wav",
            b"ambience/music.wav",
            b"ambience/unknown.wav",
            b"ambience/boomer.wav",
            b"weapons/../music.wav",
            b"player/die1.wav",
            b"http://test.wav",
        ] {
            assert_eq!(effect_path(bad), None);
        }
    }
    #[test]
    fn local_demo_fields_skip_executable_text_and_reject_truncation() {
        let mut bytes = vec![3];
        bytes.extend([0u8; 64]);
        bytes.push(7);
        bytes.extend(14i32.to_le_bytes());
        bytes.extend(2i32.to_le_bytes());
        bytes.push(8);
        bytes.extend([0u8; 2]);
        let fields = demo_fields(&bytes);
        assert_eq!(fields.len(), 1);
        assert_eq!(fields[0].0, 7);
        assert_eq!(i32_at(fields[0].1, 0), 14);
    }
    #[test]
    fn rejects_bad_header() {
        assert!(header(&[0; 544]).is_err());
    }
    #[test]
    fn short_rotation_crosses_wrap_without_full_turn() {
        assert_eq!(lerp_angle(359., 1., 0.5), 360.);
        assert_eq!(lerp_angle(1., 359., 0.5), 0.);
    }
    #[test]
    fn teleport_discontinuity_is_not_interpolated() {
        assert!(safe_displacement([0.; 3], [16., 12., 32.]));
        assert!(!safe_displacement([0.; 3], [129., 0., 0.]));
    }
}
