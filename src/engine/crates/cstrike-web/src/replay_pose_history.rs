//! Bounded offline positional and entity-pose history from stored DEM samples.
use super::{cstr, f32_at, i32_at, xyz, di, e, rp, cd};
use gs_hltv::world::{World, CLIENTDATA_SIZE};
use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};

#[derive(Default)]
pub struct PoseHistoryCache {
    samples: HashMap<(usize, i32), Option<Value>>,
    order: VecDeque<(usize, i32)>,
}

fn recorded_sample(world: &mut World, id: usize, slot: i32) -> Option<Value> {
    let f = world.frame(id)?;
    let time = f64::from(f.time);
    let seq = f.seqnr;
    let gait = f.replay_gait.iter().find(|g| g.slot == slot).cloned();
    let identity_index = world.player_history.partition_point(|(s, _)| *s <= seq);
    let identity = identity_index.checked_sub(1).and_then(|i| world.player_history.get(i))
        .and_then(|(_, rows)| rows.get((slot - 1) as usize))
        .map(|(n,m,uid)| (cstr(n),cstr(m),*uid));
    // The local recorder's own refdef often has no local world entity.
    // Use its recorded simulation origin only, and never fabricate a body pose.
    if !world.is_hltv && slot == world.player_num + 1 {
        let info = f.demo_info.as_ref()?;
        let own = i32_at(&info[..],di::REF_PARAMS+0x44) == 0
            && i32_at(&info[..],di::REF_PARAMS+0x4c) == 0
            && i32_at(&info[..],di::REF_PARAMS+0x8c) > 0
            && i32_at(&info[..],di::REF_PARAMS+0xb0) == slot;
        let mut client = [0u8;CLIENTDATA_SIZE];
        let observer=world.client_data(id,&mut client)&&i32_at(&client,cd::IUSER)!=0;
        if !own || observer {return None;}
        return Some(json!({"time":time,"slot":slot,"origin":xyz(&info[..],di::REF_PARAMS+rp::SIMORG)?,
            "source":"recordedSimulationOrigin","identity":identity,"pose":null}));
    }
    let (name,model,uid)=identity?;
    if name.is_empty() || model.is_empty() {return None;}
    let uncompressed=world.uncompressed(id)?;
    let ent=uncompressed.ents.iter().find(|v|i32_at(&v[..],e::NUMBER)==slot)?;
    let b=&ent[..];
    let solid=i16::from_le_bytes([b[e::SOLID],b[e::SOLID+1]]);
    let model_index=i32_at(b,e::MODELINDEX);
    if solid==0 || model_index<=0{return None;}
    let origin=xyz(b,e::ORIGIN)?;
    let angles=xyz(b,e::ANGLES)?;
    let distance=gait.as_ref().map(|g|g.distance).filter(|v|v.is_finite());
    let elapsed=gait.as_ref().map(|g|g.elapsed).filter(|v|v.is_finite());
    let yaw=gait.as_ref().map(|g|g.yaw).filter(|v|v.is_finite());
    let blending=gait.as_ref().map(|g|g.blending);
    let pose=json!({"slot":slot,"model":model,"origin":origin,"angles":angles,
        "sequence":i32_at(b,e::SEQUENCE),"frame":f32_at(b,e::FRAME),"animtime":f32_at(b,e::ANIMTIME),"framerate":f32_at(b,e::FRAMERATE),
        "controller":&b[e::CONTROLLER..e::CONTROLLER+4],"blending":&b[e::BLENDING..e::BLENDING+2],
        "gaitsequence":i32_at(b,e::GAITSEQUENCE),"gait":{"distance":distance,"elapsed":elapsed,"yaw":yaw,"blending":blending},
        "body":i32_at(b,e::BODY),"skin":i16::from_le_bytes([b[e::SKIN],b[e::SKIN+1]]),"solid":solid,"hull":i32_at(b,e::USEHULL)});
    Some(json!({"time":time,"slot":slot,"origin":origin,"source":"recordedEntityOrigin","identity":[name,model,uid,model_index],"pose":pose}))
}

fn continuous(new:&Value,old:&Value)->bool{
    let (Some(a),Some(b))=(new["time"].as_f64(),old["time"].as_f64())else{return false;};
    if a-b<=0.||a-b>0.25 || new["source"]!=old["source"] || new["identity"]!=old["identity"] {return false;}
    let distance=(0..3).map(|i|new["origin"][i].as_f64().zip(old["origin"][i].as_f64()).map_or(f64::INFINITY,|(a,b)|(a-b).powi(2))).sum::<f64>();
    distance.is_finite()&&distance<=128.0*128.0
}

impl PoseHistoryCache {
    pub fn clear(&mut self){self.samples.clear();self.order.clear();}
    fn sample(&mut self,world:&mut World,id:usize,slot:i32)->Option<Value>{
        let key=(id,slot);
        if !self.samples.contains_key(&key){
            if self.order.len()>=384 {if let Some(old)=self.order.pop_front(){self.samples.remove(&old);}}
            let value=recorded_sample(world,id,slot);
            self.samples.insert(key,value);self.order.push_back(key);
        }
        self.samples.get(&key)?.clone()
    }
    pub fn history(&mut self,world:&mut World,index:&[(f64,usize)],time:f64,duration:u32,slot:i32)->Value{
        let empty=||json!({"slot":slot,"rows":[],"sampled":true,"source":"unavailable"});
        if !time.is_finite()||slot<1||slot>world.max_clients{return empty();}
        let end=index.partition_point(|(t,_)|*t<=time);let Some(&(latest,id))=index.get(end.saturating_sub(1))else{return empty();};
        if latest>time || time-latest>0.25{return empty();}
        let duration=f64::from(duration.clamp(250,3000))/1000.;
        let mut selected=vec![(latest,id)];
        // Sample on a fixed clock grid, always choosing a real stored frame;
        // this keeps the report bounded and cacheable during slow playback.
        let mut grid=(latest*10.).floor()/10.;
        while grid>=time-duration && selected.len()<32 {
            let upper=index[..end].partition_point(|(t,_)|*t<=grid);
            if upper==0{break;}
            let pair=index[upper-1];
            if pair.0<time-duration{break;}
            if pair.1!=selected.last().unwrap().1 {selected.push(pair);}
            grid-=0.1;
        }
        let mut rows=Vec::new();
        for (_,id) in selected {
            let Some(row)=self.sample(world,id,slot)else{break;};
            if rows.last().is_some_and(|new|!continuous(new,&row)){break;}
            rows.push(row);
        }
        let source=rows.first().and_then(|s|s["source"].as_str()).unwrap_or("unavailable").to_owned();
        rows.reverse();
        json!({"slot":slot,"rows":rows,"sampled":true,"source":source})
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn row(t:f64,origin:[f64;3],id:i32)->Value{json!({"time":t,"origin":origin,"source":"recordedEntityOrigin","identity":[id]})}
    #[test]fn breaks_gaps_teleports_and_reused_slots(){
        assert!(continuous(&row(2.,[20.,0.,0.],1),&row(1.9,[0.;3],1)));
        assert!(!continuous(&row(2.,[20.,0.,0.],1),&row(1.7,[0.;3],1)));
        assert!(!continuous(&row(2.,[130.,0.,0.],1),&row(1.9,[0.;3],1)));
        assert!(!continuous(&row(2.,[20.,0.,0.],1),&row(1.9,[0.;3],2)));
    }
}
