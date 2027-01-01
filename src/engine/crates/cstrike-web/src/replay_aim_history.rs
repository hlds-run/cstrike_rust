//! Bounded on-demand history of stored refdef and model-angle samples. No
//! protocol events, effects, animation, or complete frame JSON is rebuilt.
use super::{i32_at,xyz,cd,di,e,rp};
use gs_hltv::world::{World,CLIENTDATA_SIZE};
use serde_json::{json,Value};
use std::collections::{HashMap,VecDeque};

#[derive(Default)]
pub struct AimHistoryCache { samples:HashMap<usize,Value>, order:VecDeque<usize> }
impl AimHistoryCache {
    pub fn clear(&mut self){self.samples.clear();self.order.clear();}
    fn sample(&mut self,world:&mut World,id:usize)->Option<&Value>{
        if !self.samples.contains_key(&id){
            let f=world.frame(id)?;let time=f64::from(f.time);let seq=f.seqnr;
            let local=world.player_num+1;
            let pov=(!world.is_hltv).then(||{
                let info=f.demo_info.as_ref()?;
                let origin=xyz(&info[..],di::REF_PARAMS+rp::VIEWORG)?;
                let angles=xyz(&info[..],di::REF_PARAMS+rp::VIEWANGLES)?;
                let punch=xyz(&info[..],di::REF_PARAMS+rp::PUNCHANGLE).filter(|p|p.iter().all(|n|n.abs()<=45.));
                let health=i32_at(&info[..],di::REF_PARAMS+0x8c);
                let intermission=i32_at(&info[..],di::REF_PARAMS+0x44)!=0;
                let spectator=i32_at(&info[..],di::REF_PARAMS+0x4c)!=0;
                let view_entity=i32_at(&info[..],di::REF_PARAMS+0xb0);
                let valid=|id:i32|id>=1&&id<=world.max_clients;
                let mut client=[0u8;CLIENTDATA_SIZE];let has=world.client_data(id,&mut client);
                let mode=has.then(||i32_at(&client,cd::IUSER)).filter(|n|(0..=6).contains(n));
                let target=has.then(||i32_at(&client,cd::IUSER+4)).filter(|n|valid(*n));
                let own=!spectator&&!intermission&&health>0&&mode.is_none_or(|m|m==0)&&(view_entity==local||view_entity<=0);
                let camera=if intermission{None}else if own{Some(local)}else if mode==Some(4){target.filter(|id|*id!=local)}else if mode.is_some_and(|m|(1..=6).contains(&m)){None}else if valid(view_entity)&&view_entity!=local{Some(view_entity)}else{None};
                Some(json!({"origin":origin,"angles":angles,"clientAngles":xyz(&info[..],di::REF_PARAMS+0x80),"punch":punch,"slot":camera,"own":own,"local":local,"health":health,"intermission":intermission,"spectator":spectator,"signature":[view_entity,mode,target,spectator,intermission]}))
            }).flatten();
            let identity_index=world.player_history.partition_point(|(s,_)|*s<=seq);
            let ids=identity_index.checked_sub(1).and_then(|i|world.player_history.get(i)).map(|(_,p)|p.iter().map(|(_,_,uid)|*uid).collect::<Vec<_>>()).unwrap_or_default();
            let max=world.max_clients;
            let players=world.uncompressed(id)?.ents.into_iter().filter_map(|ent|{
                let b=&ent[..];let slot=i32_at(b,e::NUMBER);
                if slot<1||slot>max||i32_at(b,e::MODELINDEX)<=0||i16::from_le_bytes([b[e::SOLID],b[e::SOLID+1]])==0{return None;}
                Some(json!({"slot":slot,"origin":xyz(b,e::ORIGIN)?,"angles":xyz(b,e::ANGLES)?,"uid":ids.get((slot-1)as usize),"hull":i32_at(b,e::USEHULL)}))
            }).collect::<Vec<_>>();
            if self.order.len()>=384{if let Some(old)=self.order.pop_front(){self.samples.remove(&old);}}
            self.order.push_back(id);self.samples.insert(id,json!({"time":time,"pov":pov,"players":players}));
        }
        self.samples.get(&id)
    }
    pub fn history(&mut self,world:&mut World,index:&[(f64,usize)],time:f64,duration:u32,slot:i32)->Value{
        let duration=duration.clamp(100,1500);if !time.is_finite()||slot<1||slot>world.max_clients{return json!({"rows":[],"sampled":false,"storedCount":0});}
        // Preserve every genuine stored view sample in the bounded duration.
        // If a nonstandard recording has more than 320 samples in 1.5 s,
        // explicitly mark uniform decimation; never interpolate invented input.
        let end=index.partition_point(|(t,_)|*t<=time);
        let start=time-f64::from(duration)/1000.;let begin=index[..end].partition_point(|(t,_)|*t<start);
        let count=end-begin;let sampled=count>320;
        let selected=if sampled{(0..320).map(|i|begin+i*(count-1)/319).collect::<Vec<_>>()}else{(begin..end).collect()};
        let rows=selected.into_iter().filter_map(|i|{
            let sample=self.sample(world,index[i].1)?;
            let model=sample["players"].as_array()?.iter().find(|p|p["slot"].as_i64()==Some(i64::from(slot)));
            Some(json!({"time":sample["time"],"pov":sample["pov"],"model":model}))
        }).collect::<Vec<_>>();
        json!({"rows":rows,"sampled":sampled,"storedCount":count})
    }
}
