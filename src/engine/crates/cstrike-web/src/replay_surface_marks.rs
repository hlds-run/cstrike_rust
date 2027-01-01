//! Optional estimated surface marks for a recorded *virtual* CS event.
//!
//! The DEM does not contain the original client trace result. Project only the
//! recorded visual event onto the first solid static BSP surface, and omit it
//! when a recorded entity or brush could have occluded that surface. This is
//! not a replay of damage, penetration, hit attribution or a missing trajectory.
//! The projection is disabled unless the historical BSP checksum matches.
use gs_common::layout::{entity_state as es,demo_info as di,ref_params as rp};
use gs_formats::bsp::Bsp;
use gs_hltv::world::World as ReplayWorld;
use gs_pmove::math::angle_vectors;
use gs_protocol::structs::EventArgs;
use gs_world::{World,Variant};
use serde_json::{Value,json};
use std::collections::{BTreeMap,BTreeSet};

const MAX_MARKS:usize=80_000;
pub const IMPACT_LIFE:f64=0.5;
// The original client material table is not present in the approved browser
// catalog. Infer metal only from explicit metal surface names; never assert
// the historical client's customized sound/materials.txt classification.
// Train's stock named metal car/rail textures are treated conservatively as
// an estimate, and only after the checksum-verified first BSP projection.
fn metal_texture_name(name:&str)->bool{
    let name=name.to_ascii_lowercase();
    let name=if (name.starts_with('+')||name.starts_with('-'))&&name.len()>=2&&name.as_bytes()[1].is_ascii_alphanumeric(){&name[2..]}else{&name};
    let name=name.trim_start_matches(['~','{']);
    name.starts_with("metal")||name.starts_with("steel")||name.starts_with("drkmtl")||
        matches!(name,"duct_break"|"duct_wall03"|"fence3"|"rail2"|
            "train_und2"|"trainend01"|"trainend02"|"trainside01-1"|"trainside01-2"|
            "trainside01-2a"|"trainside02-1"|"trainside02-2"|"traintop01"|"traintop02"|
            "trainstopper"|"trainstoppertop"|"wheelend02"|"wheelside02"|"warehousedoor")
}
/// Only recent validated projected marks can supply an estimated impact
/// burst. Prefer recorded impact particles/sparks near the same point/time.
pub fn recent_metal_impacts(marks:&[Value],recorded:&[Value],now:f64,limit:usize)->Vec<Value>{
    let time=|v:&Value|v["time"].as_f64().unwrap_or_default();
    let stop=marks.partition_point(|m|time(m)<=now);
    let start=marks.partition_point(|m|time(m)<=now-IMPACT_LIFE);
    marks[start..stop].iter().rev().filter_map(|m|{
        if m["estimated"]!=true||m["surfaceMaterial"]!="estimatedMetalTextureName"{return None;}
        let t=time(m);
        if !t.is_finite()||t>now||now-t>=IMPACT_LIFE{return None;}
        let origin=json_vec3(&m["origin"])?;
        let normal=json_vec3(&m["surfaceNormal"])?;
        if !finite(origin)||!finite(normal)||(len(normal)-1.).abs()>0.05{return None;}
        let a=recorded.partition_point(|e|time(e)<t-0.09);
        let b=recorded.partition_point(|e|time(e)<=t+0.09);
        if recorded[a..b].iter().any(|e|matches!(e["kind"].as_str(),Some("sparks"|"streakSplash"|"impact"|"ricochet"))&&
            json_vec3(&e["origin"]).is_some_and(|p|finite(p)&&len(sub(p,origin))<=12.)){return None;}
        Some(json!({"time":t,"kind":"estimatedMetalImpact","origin":origin,"direction":normal,
            "surfaceTexture":m["surfaceTexture"],"surfaceMaterial":m["surfaceMaterial"],
            "estimated":true,"estimatedParticles":true,"source":m["source"],"slot":m["slot"],"window":IMPACT_LIFE}))
    }).take(limit.min(64)).collect()
}
type V=[f32;3];
#[derive(Clone,Copy)]
struct Bounds{min:V,max:V}
fn json_vec3(v:&Value)->Option<V>{
    let a=v.as_array()?;if a.len()!=3{return None;}
    Some([a[0].as_f64()? as f32,a[1].as_f64()? as f32,a[2].as_f64()? as f32])
}
fn finite(p:V)->bool{p.iter().all(|v|v.is_finite()&&v.abs()<1e6)}
fn add(a:V,b:V)->V{std::array::from_fn(|i|a[i]+b[i])}
fn sub(a:V,b:V)->V{std::array::from_fn(|i|a[i]-b[i])}
fn scale(a:V,s:f32)->V{a.map(|v|v*s)}
fn len(a:V)->f32{a.iter().map(|v|v*v).sum::<f32>().sqrt()}
fn read_vec(b:&[u8],off:usize)->Option<V>{
    let p=std::array::from_fn(|i|super::f32_at(b,off+4*i));
    finite(p).then_some(p)
}
fn i16_at(b:&[u8],off:usize)->i16{
    b.get(off..off+2).and_then(|v|v.try_into().ok()).map(i16::from_le_bytes).unwrap_or_default()
}
fn bounds(min:V,max:V,origin:V,rotated:bool)->Option<Bounds>{
    if !finite(min)||!finite(max)||!finite(origin)||!(0..3).all(|i|min[i]<=max[i]){return None;}
    if rotated{
        // Conservative bounds, not a reconstruction of moving brush collision.
        let radius=len(std::array::from_fn(|i|min[i].abs().max(max[i].abs())));
        Some(Bounds{min:add(origin,[-radius-2.;3]),max:add(origin,[radius+2.;3])})
    }else{
        Some(Bounds{min:add(add(min,origin),[-2.;3]),max:add(add(max,origin),[2.;3])})
    }
}
/// Segment/box intersection used only to reject uncertain visual placements.
fn blocked(a:V,b:V,o:Bounds)->bool{
    let d=sub(b,a);let (mut lo,mut hi)=(0f32,1f32);
    for i in 0..3{
        if d[i].abs()<1e-6 {
            if a[i]<o.min[i]||a[i]>o.max[i]{return false;}
        }else{
            let t1=(o.min[i]-a[i])/d[i];let t2=(o.max[i]-a[i])/d[i];
            lo=lo.max(t1.min(t2));hi=hi.min(t1.max(t2));
            if lo>hi{return false;}
        }
    }
    true
}
fn zero_entity_vector(value:Option<&str>)->bool{
    let Some(value)=value else{return true;};
    let fields=value.split_ascii_whitespace().collect::<Vec<_>>();
    fields.len()==3&&fields.into_iter().all(|v|v.parse::<f32>().ok()==Some(0.))
}
fn static_brushes(bsp:&Bsp)->BTreeMap<usize,Bounds>{
    let entities=gs_formats::entities::parse(&bsp.entities).unwrap_or_default();
    entities.iter().filter_map(|e|{
        if !matches!(e.classname(),"func_wall"|"func_wall_toggle"|"func_breakable"|"func_pushable"|"func_door"|"func_door_rotating"|"func_train"|"func_plat"|"func_platrot"|"func_rotating"|"func_button"|"func_rot_button"|"func_vehicle"){return None;}
        let model=e.brush_model()?;
        let m=bsp.models.get(model)?;
        let origin=e.vec3("origin").unwrap_or([0.;3]);
        let angles=e.vec3("angles").unwrap_or([0.;3]);
        bounds(m.mins,m.maxs,origin,angles.iter().any(|a|a.abs()>0.01)).map(|b|(model,b))
    }).collect()
}
/// Use the same event-view angle convention as the pinned virtual client. Only
/// single-projection scripts with recorded directional parameters participate;
/// random multi-pellet events are omitted. Local command-6 angles are already
/// client-view angles; only they can use their recorded refdef viewheight.
fn surface_segment(name:&str,args:&EventArgs,local_viewheight:Option<V>)->Option<(V,V)>{
    let short=name.strip_prefix("events/")?.strip_suffix(".sc")?;
    if !matches!(short,"ak47"|"aug"|"awp"|"deagle"|"famas"|"fiveseven"|"g3sg1"|"galil"|"glock18"|"m249"|"m4a1"|"mac10"|"mp5n"|"p228"|"p90"|"scout"|"sg550"|"sg552"|"tmp"|"ump45"|"usp"){return None;}
    let org=args.origin();let mut angles=args.angles();
    if !finite(org)||!finite(angles){return None;}
    angles=angles.map(|a|(a+180.).rem_euclid(360.)-180.);
    // The networked player model pitch convention is used by CL_ParseEvent.
    if local_viewheight.is_none(){angles[0]*=-3.;}
    match short {
        "fiveseven"|"sg550"=>{}, // vectors formed before the event-angle adjustment in native client
        "famas"|"galil"=>{angles[0]+=(args.iparam1()/10_000_000)as f32;angles[1]+=(args.iparam2()/10_000_000)as f32;}
        _=>{angles[0]+=args.iparam1()as f32/100.;if short!="usp"{angles[1]+=args.iparam2()as f32/100.;}}
    }
    if angles[0].abs()>100.||!finite(angles){return None;}
    let (forward,right,up)=angle_vectors(angles);
    let factor=if short=="scout"{0.001}else{1.};
    let (x,y)=(args.fparam1()*factor,args.fparam2()*factor);
    if !x.is_finite()||!y.is_finite()||x.abs()>1.||y.abs()>1.{return None;}
    let dir=add(add(forward,scale(right,x)),scale(up,y));
    let magnitude=len(dir);if magnitude<0.1||!magnitude.is_finite(){return None;}
    let start=add(org,local_viewheight.unwrap_or([0.,0.,if args.ducking()==1{12.}else{17.}]));
    // Virtual map units, bounded to the client's visual event extent. No
    // penetration, damage, target intersection or projectile simulation.
    let extent=if matches!(short,"glock18"|"usp"){4096.}else{8192.};
    let end=add(start,scale(dir,extent/magnitude));
    (finite(start)&&finite(end)).then_some((start,end))
}

pub fn estimate(recording:&mut ReplayWorld,bsp:&Bsp)->Vec<Value>{
    let world=World::from_bsp(bsp);
    let Some(hull)=world.hull(0,0)else{return Vec::new();};
    let Some(model)=world.models.first()else{return Vec::new();};
    let initial=static_brushes(bsp);
    // A broad bounding box of a fixed, zero-transform func_wall may enclose
    // large empty areas of custom maps. For local estimates only, the original
    // point hull can prove that this bounding box did not occlude the surface.
    // Unknown, transformed, duplicated or dynamic brushes remain conservative.
    let mut fixed_walls=BTreeSet::new();
    let mut wall_seen=BTreeSet::new();
    for entity in gs_formats::entities::parse(&bsp.entities).unwrap_or_default(){
        let Some(n)=entity.brush_model()else{continue;};
        if !wall_seen.insert(n){fixed_walls.remove(&n);continue;}
        if entity.classname()=="func_wall"&&zero_entity_vector(entity.get("origin"))&&
           zero_entity_vector(entity.get("angles"))&&entity.get("angle").is_none(){
            fixed_walls.insert(n);
        }
    }
    let max_clients=recording.max_clients;
    let mut result=Vec::new();
    for id in recording.frame_ids(){
        if result.len()>=MAX_MARKS{break;}
        let Some(f)=recording.frame(id)else{continue;};
        let time=f.time;
        if !time.is_finite(){continue;}
        let events=f.replay_client_events.clone();
        let mut candidates:Vec<_>=if recording.is_hltv{events.iter().enumerate().filter_map(|(n,event)|{
            // A delayed event may no longer correspond to this snapshot.
            if !event.delay.is_finite()||event.delay.abs()>0.1{return None;}
            let name=recording.replay_event_name(i32::from(event.index)).map(super::cstr)?.to_ascii_lowercase();
            let args=EventArgs(Box::new(event.args));
            let slot=args.entindex();
            if !(1..=max_clients).contains(&slot){return None;}
            let (start,end)=surface_segment(&name,&args,None)?;
            Some((n,time+event.delay,slot,name,event.index,start,end,false))
        }).collect()}else{Vec::new()};
        if !recording.is_hltv{
            // Original command 6 carries local event arguments, unlike a network
            // entity pitch. Require the exact associated refdef and zero delay;
            // do not infer missing viewheight or use a spectator's local camera.
            let slot=recording.player_num+1;
            let info=f.demo_info.as_ref().map(|b|&b[..]);
            if let Some(info)=info.filter(|b|super::i32_at(b,di::REF_PARAMS+0x44)==0
                && super::i32_at(b,di::REF_PARAMS+0x4c)==0
                && super::i32_at(b,di::REF_PARAMS+0x8c)>0
                && super::i32_at(b,di::REF_PARAMS+0xb0)==slot){
                if let (Some(viewheight),Some(simorg))=(read_vec(info,di::REF_PARAMS+rp::VIEWHEIGHT),read_vec(info,di::REF_PARAMS+rp::SIMORG)){
                    if (1..=max_clients).contains(&slot)&&viewheight[0].abs()<=8.&&viewheight[1].abs()<=8.&&(0. ..=40.).contains(&viewheight[2]){
                        for (n,(kind,data)) in super::demo_fields(&f.demo_data).into_iter().enumerate(){
                            if kind!=6||data.len()!=84||super::f32_at(data,8)!=0.{continue;}
                            let Ok(index)=u16::try_from(super::i32_at(data,4))else{continue;};
                            let args=EventArgs(Box::new(data[12..84].try_into().unwrap()));
                            if args.entindex()!=slot||len(sub(simorg,args.origin()))>16.{continue;}
                            let Some(name)=recording.replay_event_name(i32::from(index)).map(super::cstr).map(|s|s.to_ascii_lowercase())else{continue;};
                            let Some((start,end))=surface_segment(&name,&args,Some(viewheight))else{continue;};
                            candidates.push((n,time,slot,name,index,start,end,true));
                        }
                    }
                }
            }
        }
        if candidates.is_empty(){continue;}
        let Some(sample)=recording.uncompressed(id)else{continue;};
        // Every other known solid or player is a possible occluder. Reject the
        // estimate instead of projecting a mark through it or claiming a hit.
        let mut brushes=initial.clone();
        let mut exact_walls=fixed_walls.clone();
        let mut seen_brushes=BTreeSet::new();
        let mut boxes=Vec::<(i32,Bounds)>::new();
        let mut origins=BTreeMap::new();
        let mut unknown_local_occluder=false;
        for ent in &sample.ents {
            let slot=super::i32_at(ent,es::NUMBER);
            let model_index=super::i32_at(ent,es::MODELINDEX);
            if slot<=0||model_index<=0{continue;}
            let solid=i16_at(ent,es::SOLID);
            let Some(origin)=read_vec(ent,es::ORIGIN)else{
                if !recording.is_hltv&&slot!=recording.player_num+1{unknown_local_occluder=true;}
                continue;
            };
            if slot<=max_clients{
                origins.insert(slot,origin);
                let ducked=super::i32_at(ent,es::USEHULL)==1;
                let half=if ducked{18.}else{36.};
                if let Some(b)=bounds([-20.,-20.,-half-5.],[20.,20.,half+5.],origin,false){boxes.push((slot,b));}
            }else if let Some(n)=recording.replay_model_name(model_index).map(super::cstr).and_then(|name|name.strip_prefix('*').and_then(|s|s.parse::<usize>().ok())){
                if let Some(m)=bsp.models.get(n){
                    let raw_angles=read_vec(ent,es::ANGLES);
                    let angles=raw_angles.unwrap_or([0.;3]);
                    if !recording.is_hltv&&raw_angles.is_none(){unknown_local_occluder=true;}
                    if !seen_brushes.insert(n)||origin!=[0.;3]||raw_angles!=Some([0.;3]){exact_walls.remove(&n);}
                    if let Some(b)=bounds(m.mins,m.maxs,origin,angles.iter().any(|a|a.abs()>0.01)){
                        if solid>1||brushes.contains_key(&n){brushes.insert(n,b);}
                    }
                }
            }else if solid>1{
                if let (Some(min),Some(max))=(read_vec(ent,es::MINS),read_vec(ent,es::MAXS)){
                    if len(sub(max,min))>1.{
                        if let Some(b)=bounds(min,max,origin,false){boxes.push((slot,b));}
                    }else if let Some(b)=bounds([-32.;3],[32.;3],origin,false){boxes.push((slot,b));}
                }
            }
        }
        if unknown_local_occluder{continue;}
        for (n,t,slot,script,event_index,start,end,local) in candidates{
            if result.len()>=MAX_MARKS{break;}
            // Local POV may have a zero network entity origin. Its own same-frame
            // simulated origin was independently validated above.
            if !t.is_finite()||(!local&&origins.get(&slot).is_none_or(|org|len(sub(start,*org))>80.)){continue;}
            let trace=hull.trace(start,end,end,Variant::Sv);
            if trace.startsolid||trace.allsolid||trace.fraction<=0.||trace.fraction>=1.||!finite(trace.endpos){continue;}
            let pos=trace.endpos;
            if boxes.iter().any(|(s,b)|*s!=slot&&blocked(start,pos,*b))||brushes.iter().any(|(n,b)|{
                if !blocked(start,pos,*b){return false;}
                if local&&exact_walls.contains(n)&&let Some(h)=world.hull(*n,0){
                    let tr=h.trace(start,pos,pos,Variant::Sv);
                    return tr.startsolid||tr.allsolid||tr.fraction!=1.;
                }
                true
            }){continue;}
            // Confirm an actual textured world face near the collision point.
            let dir=sub(end,start);let magnitude=len(dir);if magnitude<1.{continue;}
            let dir=scale(dir,1./magnitude);
            let Some(face)=world.surface_at(model.head_node,add(pos,scale(dir,-3.)),add(pos,scale(dir,3.)))else{continue;};
            let Some(info)=bsp.faces.get(face).and_then(|f|bsp.texinfo.get(f.texinfo as usize))else{continue;};
            let texture=world.face_texture(face).to_ascii_lowercase();
            if info.flags&gs_formats::bsp::TEX_SPECIAL!=0||texture.is_empty()||texture.starts_with("sky")||texture.starts_with('!')||texture.starts_with("water")||texture.starts_with("scroll"){continue;}
            let variant=(f64::from(t).to_bits() as u32^slot as u32^(n as u32).wrapping_mul(123_457))%5+1;
            result.push(json!({"time":t,"kind":"estimatedDecal","origin":pos,"name":format!("{{shot{variant}"),"entity":0,
                "permanent":false,"estimated":true,"surfaceTexture":texture,"surfaceNormal":trace.plane_normal,
                "surfaceMaterial":if metal_texture_name(&texture){"estimatedMetalTextureName"}else{"unknown"},
                "source":if local{"recordedLocalPredictionProjection"}else{"recordedClientEventProjection"},"script":script,"eventIndex":event_index,"slot":slot}));
        }
    }
    result.sort_by(|a,b|a["time"].as_f64().unwrap_or_default().total_cmp(&b["time"].as_f64().unwrap_or_default()));
    result
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]fn malformed_or_nonzero_brush_transform_is_not_proven_static(){
        assert!(zero_entity_vector(None));
        assert!(zero_entity_vector(Some("0 0 -0")));
        for value in ["bad 0 0","0 0","0 0 0 0","0 0 1","nan 0 0"]{assert!(!zero_entity_vector(Some(value)));}
    }
    #[test]fn local_angles_keep_the_recorded_view_convention(){
        let mut bytes=[0u8;72];
        // EventArgs layout: flags, entity, origin, angles, velocity, ducking.
        bytes[8..12].copy_from_slice(&10f32.to_le_bytes());
        bytes[20..24].copy_from_slice(&(-40f32).to_le_bytes());
        let args=EventArgs(Box::new(bytes));
        let (start,end)=surface_segment("events/usp.sc",&args,Some([0.,0.,12.])).unwrap();
        assert_eq!(start,[10.,0.,12.]);assert!(end[2]>start[2]);
        assert!(surface_segment("events/usp.sc",&args,None).is_none());
    }
    #[test]fn recent_impact_is_bounded_and_prefers_recorded(){
        let mark=json!({"time":10.,"estimated":true,"origin":[1.,2.,3.],"surfaceNormal":[0.,0.,1.],
            "surfaceMaterial":"estimatedMetalTextureName","surfaceTexture":"steel","source":"recordedClientEventProjection"});
        assert_eq!(recent_metal_impacts(&[mark.clone()],&[],10.1,64).len(),1);
        assert!(recent_metal_impacts(&[mark.clone()],&[],9.99,64).is_empty());
        assert!(recent_metal_impacts(&[mark.clone()],&[],10.5,64).is_empty());
        assert!(recent_metal_impacts(&[mark.clone()],&[],10.1,0).is_empty());
        let exact=json!({"time":10.02,"kind":"sparks","origin":[3.,2.,3.]});
        assert!(recent_metal_impacts(&[mark.clone()],&[exact],10.1,64).is_empty());
        let distant=json!({"time":10.02,"kind":"sparks","origin":[200.,2.,3.]});
        assert_eq!(recent_metal_impacts(&[mark],&[distant],10.1,64).len(),1);
        assert!(metal_texture_name("metal_bord05")&&metal_texture_name("+0~drkmtls2c")&&metal_texture_name("TrainSide01-2a"));
        assert!(!metal_texture_name("Wood01")&&!metal_texture_name("CrateSide02")&&!metal_texture_name("unknown"));
    }
    #[test]fn conservative_box_rejects_occlusion(){
        let b=Bounds{min:[3.,-1.,-1.],max:[5.,1.,1.]};
        assert!(blocked([0.;3],[10.,0.,0.],b));
        assert!(!blocked([0.,2.,0.],[10.,2.,0.],b));
        assert!(!blocked([0.;3],[2.,0.,0.],b));
    }
}
