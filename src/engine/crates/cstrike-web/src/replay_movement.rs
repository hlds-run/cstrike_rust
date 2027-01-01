//! Bounded on-demand movement samples from the stored demo timeline.
//! Never calculate history by observing presentation frames: dropping frames,
//! slow motion, seeks and reversed playback must produce the same result.
use super::{i32_at, replay_recorded_usercmd, xyz, cd, di, e, rp};
use gs_hltv::world::{World, CLIENTDATA_SIZE};
use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};

const MAX_SAMPLES: usize = 320;
const CACHE_SAMPLES: usize = 704;
#[derive(Default)]
pub struct MovementHistoryCache {
    samples: HashMap<(usize, i32), Value>,
    order: VecDeque<(usize, i32)>,
}
impl MovementHistoryCache {
    pub fn clear(&mut self) {
        self.samples.clear();
        self.order.clear();
    }
    fn sample(&mut self, world: &mut World, id: usize, slot: i32) -> &Value {
        let key = (id, slot);
        if !self.samples.contains_key(&key) {
            let item = read_sample(world, id, slot).unwrap_or(Value::Null);
            if self.order.len() >= CACHE_SAMPLES {
                if let Some(old) = self.order.pop_front() {
                    self.samples.remove(&old);
                }
            }
            self.order.push_back(key);
            self.samples.insert(key, item);
        }
        &self.samples[&key]
    }
    pub fn history(
        &mut self,
        world: &mut World,
        index: &[(f64, usize)],
        time: f64,
        duration: u32,
        slot: i32,
    ) -> Value {
        if !time.is_finite() || !(1..=world.max_clients).contains(&slot) {
            return json!({"rows":[],"storedCount":0,"truncated":false});
        }
        let duration = duration.clamp(250, 3000);
        let end = index.partition_point(|(t, _)| *t <= time);
        let begin = index[..end]
            .partition_point(|(t, _)| *t < time - f64::from(duration) / 1000.);
        let count = end - begin;
        // Keep the newest contiguous stored samples. Uniform decimation would
        // change FOG and action edges, so never use it for this panel.
        let first = begin.max(end.saturating_sub(MAX_SAMPLES));
        let rows = index[first..end]
            .iter()
            .map(|(t, id)| json!({"time":t,"sample":self.sample(world,*id,slot)}))
            .collect::<Vec<_>>();
        json!({"rows":rows,"storedCount":count,"truncated":first>begin,
            "durationMs":duration,"clock":"storedEntitySamples"})
    }
}
fn read_sample(world: &mut World, id: usize, slot: i32) -> Option<Value> {
    let frame = world.frame(id)?;
    let seq = frame.seqnr;
    let local_slot = world.player_num + 1;
    let identity_index = world.player_history.partition_point(|(s, _)| *s <= seq);
    let identity = identity_index
        .checked_sub(1)
        .and_then(|i| world.player_history.get(i))
        .and_then(|(_, p)| p.get((slot - 1) as usize))
        .filter(|(name, _, uid)| !name.is_empty() && *uid > 0)
        .map(|(_, _, uid)| *uid);

    if !world.is_hltv && slot == local_slot {
        // Only this living recorder's own refdef describes original local
        // motion. In-eye observer, free spectator and dead camera refdefs
        // are never used as a different player's movement/input.
        let info = frame.demo_info.as_ref()?;
        let spectator = i32_at(&info[..], di::REF_PARAMS + 0x4c) != 0;
        let intermission = i32_at(&info[..], di::REF_PARAMS + 0x44) != 0;
        let health = i32_at(&info[..], di::REF_PARAMS + 0x8c);
        let view_entity = i32_at(&info[..], di::REF_PARAMS + 0xb0);
        let mut client = [0u8; CLIENTDATA_SIZE];
        let mode = world
            .client_data(id, &mut client)
            .then(|| i32_at(&client, cd::IUSER))
            .filter(|n| (0..=6).contains(n));
        if spectator
            || intermission
            || health <= 0
            || mode.is_some_and(|n| n != 0)
            || (view_entity != slot && view_entity > 0)
        {
            return None;
        }
        let origin = xyz(&info[..], di::REF_PARAMS + rp::SIMORG)?;
        let velocity = xyz(&info[..], di::REF_PARAMS + rp::SIMVEL)?;
        let ground = match i32_at(&info[..], di::REF_PARAMS + 0x50) {
            0 => Some(false),
            1 => Some(true),
            _ => None,
        };
        let water = i32_at(&info[..], di::REF_PARAMS + 0x54);
        let cmd = replay_recorded_usercmd(&info[..]);
        return Some(json!({
            "source":"recordedRefdef","identity":identity,
            "origin":origin,"velocity":velocity,"ground":ground,
            "water":(0..=3).contains(&water).then_some(water),
            "eyeHeight":xyz(&info[..],di::REF_PARAMS+rp::VIEWHEIGHT).map(|p|p[2]),
            "buttons":cmd.as_ref().and_then(|c|c["buttons"].as_u64()),
            "commandMs":cmd.as_ref().and_then(|c|c["msec"].as_u64()),
            "commandAngles":cmd.as_ref().and_then(|c|c["angles"].as_array()),
            "movement":cmd.as_ref().and_then(|c|c["movement"].as_array())
        }));
    }

    // HLTV/other POV player poses do not establish original input or ground
    // transitions. An absent delta field is not a measured zero. We expose
    // stored origins and hull only; the UI differentiates to derive speed.
    let ent = world
        .uncompressed(id)?
        .ents
        .into_iter()
        .find(|b| i32_at(&b[..], e::NUMBER) == slot)?;
    let b = &ent[..];
    if i32_at(b, e::MODELINDEX) <= 0 || !matches!(i16::from_le_bytes([b[e::SOLID], b[e::SOLID+1]]), 2|3) {
        return None;
    }
    let origin = xyz(b, e::ORIGIN)?;
    let hull = i32_at(b, e::USEHULL);
    Some(json!({"source":"storedEntityPose","identity":identity,
        "origin":origin,"hull":(0..=1).contains(&hull).then_some(hull)}))
}
