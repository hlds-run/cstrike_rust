//! Cosmetic shell cues from original local DEM command 6, not world physics.
//! The pinned client obtains the shell origin from a viewmodel attachment.
//! Record source-time viewmodel pose inputs; the original attachment result,
//! random variant and client integration are not in the demo.
use gs_common::layout::{demo_info as di,ref_params as rp};
use gs_hltv::world::{World,ReplayClientEvent};
use gs_pmove::math::angle_vectors;
use gs_protocol::structs::EventArgs;
use serde_json::{Value,json};
use std::collections::HashSet;
use super::{client_event,cstr,demo_fields,f32_at,i32_at,xyz};

type EventKey=(u32,u16,[u8;72]);
#[derive(Clone,Copy,Debug,PartialEq)]
enum Punch{Both,PitchOnly,IntegerDivision,AfterVectors,None}
#[derive(Clone,Copy,Debug)]
struct CueSpec{
    model:&'static str,spin:f32,reverse:bool,mul:f32,add_z:f32,
    attachment:usize,fixed_side:Option<bool>,punch:Punch,
}
// Cosmetic parameter subset of the pinned cs-client fire_spec/fire_elite.
// Forward/up/right origin offsets are not used in the original local branch:
// its origin is the viewmodel attachment. Fixed side is used only by Elites.
fn spec(script:&str)->Option<CueSpec>{
    use Punch::*;
    let (model,spin,reverse,mul,add_z,attachment,fixed_side,punch)=match script{
        "ak47"=>("rshell",9.,false,1.,-75.,1,Option::None,Both),
        "aug"=>("rshell",8.,true,1.25,-122.,1,Option::None,Both),
        "deagle"=>("pshell",5.,false,0.75,25.,1,Option::None,Both),
        "famas"=>("rshell",8.,true,1.25,-122.,1,Option::None,IntegerDivision),
        "fiveseven"=>("pshell",4.,false,0.75,35.,1,Option::None,AfterVectors),
        "g3sg1"=>("rshell",17.,false,1.5,-50.,1,Option::None,Both),
        "galil"=>("rshell",9.,false,1.,-75.,1,Option::None,IntegerDivision),
        "glock18"=>("pshell",4.,false,0.65,25.,1,Option::None,Both),
        "m249"=>("rshell",10.,true,1.2,-75.,1,Option::None,Both),
        "m4a1"=>("rshell",10.,false,1.,-45.,1,Option::None,Both),
        "mac10"=>("pshell",7.,false,0.75,-65.,1,Option::None,Both),
        "mp5n"=>("pshell",13.,false,1.,-50.,1,Option::None,Both),
        "p228"=>("pshell",4.,false,0.75,35.,1,Option::None,Both),
        "p90"=>("rshell",10.,true,1.25,-50.,1,Option::None,Both),
        "sg550"=>("rshell",17.,false,1.5,-50.,1,Option::None,AfterVectors),
        "sg552"=>("rshell",15.,false,1.65,-120.,1,Option::None,Both),
        "tmp"=>("pshell",8.,false,1.2,-50.,1,Option::None,Both),
        "ump45"=>("pshell",13.,false,1.,-50.,1,Option::None,Both),
        "usp"=>("pshell",5.,false,0.5,45.,1,Option::None,PitchOnly),
        "xm1014"=>("shotgunshell",3.,false,1.25,-50.,1,Option::None,Both),
        "elite_left"=>("pshell",5.,false,0.75,25.,2,Some(false),None),
        "elite_right"=>("pshell",5.,false,0.75,25.,3,Some(true),None),
        // The native scripts do not spawn these shells; explicit Brass remains authoritative.
        _=>return Option::None
    };
    Some(CueSpec{model,spin,reverse,mul,add_z,attachment,fixed_side,punch})
}
fn vec_finite(v:[f32;3])->bool{v.iter().all(|v|v.is_finite()&&v.abs()<1e6)}
fn velocity(spec:CueSpec,args:&EventArgs,right_hand:bool)->Option<([f32;3],f32)>{
    let mut angles=args.angles();
    let movement=args.velocity();
    if !vec_finite(angles)||!vec_finite(movement){return None;}
    // Event angle convention is already the local client view.
    let p=args.iparam1()as f32/100.;let y=args.iparam2()as f32/100.;
    match spec.punch{
        Punch::Both=>{angles[0]+=p;angles[1]+=y;},
        Punch::PitchOnly=>angles[0]+=p,
        Punch::IntegerDivision=>{angles[0]+=(args.iparam1()/10_000_000)as f32;angles[1]+=(args.iparam2()/10_000_000)as f32;},
        Punch::AfterVectors|Punch::None=>{},
    }
    if !vec_finite(angles){return None;}
    let(f,r,u)=angle_vectors(angles);
    let yaw=angles[1]+if spec.punch==Punch::AfterVectors{y}else{0.};
    let side=if spec.fixed_side.unwrap_or(right_hand){-70.}else{70.}*if spec.reverse{-1.}else{1.};
    // Midpoints from the original client cosmetic random ranges. Not its original RNG.
    let v=std::array::from_fn(|i|(movement[i]*0.5+r[i]*side+u[i]*125.+f[i]*87.5)*spec.mul+if i==2{spec.add_z}else{0.});
    (vec_finite(v)&&yaw.is_finite()).then_some((v,yaw))
}
#[derive(Clone,Copy)]
struct Animation{time:f32,model:i32,sequence:i32,body:i32,direct:bool}
fn animation(time:f32,model:i32,sequence:i32,body:i32,direct:bool)->Option<Animation>{
    (time.is_finite()&&model>0&&(0..=127).contains(&sequence)&&(0..=255).contains(&body))
      .then_some(Animation{time,model,sequence,body,direct})
}
/// Return source-time estimated cosmetic attachment cues and exact network
/// duplicate keys. Preserve distinct local commands even if their times coincide.
pub fn collect(world:&World)->(Vec<Value>,HashSet<EventKey>){
    let mut out=Vec::new();let mut keys=HashSet::new();
    if world.is_hltv{return(out,keys);}
    let slot=world.player_num+1;
    if !(1..=world.max_clients).contains(&slot){return(out,keys);}
    let mut prior:Option<Animation>=None;
    let mut prior_time=f32::NEG_INFINITY;
    let mut last_model=0;
    for id in world.frame_ids(){
        if out.len()>=200_000{break;}
        let Some(frame)=world.frame(id)else{continue;};
        let t=frame.time;
        if !t.is_finite(){continue;}
        if t<prior_time{prior=None;}
        prior_time=t;
        let info=frame.demo_info.as_ref().map(|d|&d[..]);
        let model=info.map(|d|i32_at(d,di::VIEWMODEL)).unwrap_or(last_model);
        if model!=last_model{prior=None;last_model=model;}
        for (ordinal,(kind,data)) in demo_fields(&frame.demo_data).into_iter().enumerate(){
            if kind==7{
                prior=animation(t,model,i32_at(data,0),i32_at(data,4),true);
                continue;
            }
            if kind!=6||data.len()!=84||f32_at(data,8)!=0.||out.len()>=200_000{continue;}
            let Ok(index)=u16::try_from(i32_at(data,4))else{continue;};
            let event_args:[u8;72]=data[12..84].try_into().unwrap();
            let args=EventArgs(Box::new(event_args));
            if args.entindex()!=slot{continue;}
            let Some(info)=info.filter(|d|i32_at(d,di::REF_PARAMS+0x44)==0&&i32_at(d,di::REF_PARAMS+0x4c)==0&&
                i32_at(d,di::REF_PARAMS+0x8c)>0&&i32_at(d,di::REF_PARAMS+0xb0)==slot)else{continue;};
            let Some(view_model)=world.replay_model_name(model).map(cstr).map(|s|s.to_ascii_lowercase())else{continue;};
            let event=ReplayClientEvent{index,packet_index:None,args:event_args,delay:0.};
            let Some(row)=client_event(world,t,frame.seqnr,ordinal,&event)else{continue;};
            let Some(weapon)=row["weapon"].as_str()else{continue;};
            if view_model!=format!("models/v_{weapon}.mdl"){continue;}
            let Some(script)=row["script"].as_str().and_then(|s|s.strip_prefix("events/")).and_then(|s|s.strip_suffix(".sc"))else{continue;};
            if let Some(a)=prior.filter(|a|a.model==model&&a.time<=t)
                && let Some(s)=spec(script)
                && let (Some(gun),Some(angles),Some(simorg))=(xyz(info,di::VIEW),xyz(info,di::REF_PARAMS+rp::VIEWANGLES),xyz(info,di::REF_PARAMS+rp::SIMORG))
                && args.origin().iter().zip(simorg).all(|(p,q)|p.is_finite()&&(*p-q).abs()<16.)
                && gun.iter().zip(simorg).all(|(p,q)|(*p-q).abs()<96.)
                && let (Some((right,yaw)),Some((left,_)))=(velocity(s,&args,true),velocity(s,&args,false))
            {
                let name=format!("models/{}.mdl",s.model);
                out.push(json!({"time":t,"kind":"shell","model":name,"slot":slot,
                    "source":"recordedLocalPrediction","eventIndex":index,"packetSequence":frame.seqnr,"frameCommandOrdinal":ordinal,
                    "viewModel":view_model,"gunOrigin":gun,"gunAngles":angles,"animationSequence":a.sequence,
                    "animationBody":a.body,"animationTime":a.time,"animationSource":if a.direct{"recordedWeaponAnimation"}else{"recordedLocalPrediction"},
                    "attachment":s.attachment,"velocityRight":right,"velocityLeft":left,"yaw":yaw,"spin":s.spin,
                    "window":2,"estimatedTrajectory":true,"estimatedAttachment":true}));
                keys.insert((t.to_bits(),index,event_args));
            }
            // The original local event also changes the model animation. A direct
            // command at the same or later time wins, as in the visual replay.
            if prior.is_none_or(|a|!a.direct||a.time<t)
                && let (Some(seq),Some(body))=(row["sequence"].as_i64().and_then(|n|i32::try_from(n).ok()),row["body"].as_i64().and_then(|n|i32::try_from(n).ok()))
                && let Some(a)=animation(t,model,seq,body,false){prior=Some(a);}
        }
    }
    (out,keys)
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]fn known_local_cue_parameters_and_hand_mirroring(){
        let mut args=EventArgs(Box::new([0;72]));args.set_angles([0.;3]);args.set_velocity([0.;3]);
        let s=spec("usp").unwrap();
        assert_eq!(s.attachment,1);assert_eq!(s.model,"pshell");
        let (r,_)=velocity(s,&args,true).unwrap();let (l,_)=velocity(s,&args,false).unwrap();
        assert_eq!(r,[43.75,35.,107.5]);assert_eq!(l,[43.75,-35.,107.5]);
        assert!(spec("awp").is_none()&&spec("scout").is_none()&&spec("m3").is_none()&&spec("knife").is_none());
        let elite=spec("elite_left").unwrap();assert_eq!(elite.attachment,2);
        assert_eq!(velocity(elite,&args,true),velocity(elite,&args,false));
    }
}
