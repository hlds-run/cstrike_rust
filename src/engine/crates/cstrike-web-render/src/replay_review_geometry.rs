//! Offline review geometry. Loaded MDL hitboxes are transformed by the same
//! displayed client bone matrices. They are NOT server-side lag-compensated
//! hit registration or an assertion about a recorded shot.
use glam::{Mat4, Vec3, Vec4};
use gs_render::{StudioHandle, View};
use gs_studio::{StudioModel, anim::Mat3x4, pose::{AnimState, PlayerGait, PoseParams, entity_rotation, setup_player_bones}};
use serde_json::{Value,json};
use std::{collections::HashMap,sync::Arc};

// Project and clip one segment in homogeneous wgpu camera space. Never draw
// an endpoint behind the camera or extend a path beyond its observed samples.
fn segment(vp:Mat4,a:Vec3,b:Vec3)->Option<[[f32;2];2]>{
    let (a,b)=(vp*a.extend(1.),vp*b.extend(1.));
    if !(a.is_finite()&&b.is_finite()){return None;}
    let planes=|p:Vec4|[p.w+p.x,p.w-p.x,p.w+p.y,p.w-p.y,p.z,p.w-p.z,p.w-0.01];
    let (av,bv)=(planes(a),planes(b));let(mut t0,mut t1)=(0f32,1f32);
    for i in 0..av.len(){
        if av[i]<0.&&bv[i]<0.{return None;}
        if av[i]<0.{t0=t0.max(av[i]/(av[i]-bv[i]));}
        else if bv[i]<0.{t1=t1.min(av[i]/(av[i]-bv[i]));}
    }
    if t0>t1{return None;}
    let point=|p:Vec4|[(p.x/p.w+1.)*0.5,(1.-p.y/p.w)*0.5];
    Some([point(a.lerp(b,t0)),point(a.lerp(b,t1))])
}
fn transform(m:&Mat3x4,p:[f32;3])->Vec3{
    Vec3::from_array(std::array::from_fn(|r|m[r][0]*p[0]+m[r][1]*p[1]+m[r][2]*p[2]+m[r][3]))
}
fn corners(m:&Mat3x4,mins:[f32;3],maxs:[f32;3])->[Vec3;8]{
    std::array::from_fn(|i|transform(m,std::array::from_fn(|k|if i&(1<<k)==0{mins[k]}else{maxs[k]})))
}
/// A wireframe of actual MDL hitbox extents in the replay's displayed pose.
/// The result has no hit/shot classification and is intentionally x-ray.
pub fn mdl_hitboxes(model:&StudioModel,bones:&[Mat3x4],vp:Mat4,slot:&Value)->Value{
    let mut boxes=Vec::new();
    for hb in model.hitboxes.iter().take(64){
        let Some(m)=usize::try_from(hb.bone).ok().and_then(|i|bones.get(i))else{continue;};
        if !(0..3).all(|k|hb.mins[k].is_finite()&&hb.maxs[k].is_finite()&&hb.mins[k]<=hb.maxs[k]){continue;}
        let pts=corners(m,hb.mins,hb.maxs);let mut edges=Vec::new();
        for i in 0..8{for bit in [1,2,4]{if i&bit==0{if let Some(s)=segment(vp,pts[i],pts[i|bit]){edges.push(s);}}}}
        if !edges.is_empty(){boxes.push(json!({"group":hb.group,"edges":edges}));}
    }
    json!({"slot":slot,"source":"loadedMdlClientPose","boxes":boxes})
}
fn pose_bones(model:&StudioModel,p:&Value,at:f64)->Option<Vec<Mat3x4>>{
    let origin=super::vec3(&p["origin"])?;let angles=super::vec3(&p["angles"])?;
    if model.sequences.is_empty() {return None;}
    let int=|key:&str|p[key].as_i64().unwrap_or_default() as i32;
    let float=|key:&str|p[key].as_f64().unwrap_or_default() as f32;
    let sequence=usize::try_from(int("sequence")).ok()?;
    if sequence>=model.sequences.len() || p["frame"].as_f64().is_none_or(|f|!(0.0..=256.).contains(&f)){return None;}
    let mut a=AnimState{sequence:sequence as i32,frame:float("frame"),animtime:float("animtime"),framerate:float("framerate"),..Default::default()};
    for (key,dst) in [("controller",a.controller.as_mut_slice()),("blending",a.blending.as_mut_slice())]{
        if let Some(v)=p[key].as_array(){for (x,y) in dst.iter_mut().zip(v){*x=y.as_u64().unwrap_or_default().min(255)as u8;}}
    }
    let gseq=int("gaitsequence");let movement=&p["gait"];
    let yaw=movement["yaw"].as_f64().unwrap_or(f64::from(angles[1])) as f32;
    if let Some(v)=movement["blending"].as_array(){for (dst,src) in a.blending.iter_mut().zip(v){*dst=src.as_u64().unwrap_or(127).min(255)as u8;}}
    if gseq==0{a.controller=[127;4];}
    let gaitframe=model.sequences.get(gseq.max(0)as usize).map(|s|{
        let count=s.numframes.max(1)as f32;
        let travel=movement["distance"].as_f64().unwrap_or(0.)as f32;
        let elapsed=movement["elapsed"].as_f64().unwrap_or(0.)as f32;
        let phase=if s.linearmovement[0]>0.{travel/s.linearmovement[0]*count}else{elapsed*s.fps};
        if phase.is_finite(){phase.rem_euclid(count)}else{0.}
    }).unwrap_or(0.);
    let mut gait=PlayerGait{gaitsequence:gseq,last_gaitsequence:gseq,gaityaw:yaw,gaitframe,..Default::default()};
    let rotation=entity_rotation(origin,[0.,yaw,angles[2]]);
    let pose=setup_player_bones(model,&a,&mut gait,&rotation,&PoseParams{time:at,interpolate:false,mirror:false});
    (!pose.bones.is_empty()).then_some(pose.bones)
}
/// At most 32 genuine stored positions and four older skeletal wireframes.
/// Ghost bones are reconstructed from the old entity state, not captured bones.
pub fn historical_geometry(models:&HashMap<String,(Arc<StudioModel>,StudioHandle)>,frame:&Value,view:&View,w:u32,h:u32)->Value{
    if frame["replayHistoricalPoses"]!=true{return Value::Null;}
    let history=&frame["poseHistory"];
    let Some(rows)=history["rows"].as_array()else{return Value::Null;};
    let cutoff=frame["poseRoundCutoff"].as_f64().unwrap_or(f64::NEG_INFINITY);
    let rows=rows.iter().filter(|r|r["time"].as_f64().is_some_and(|t|t>=cutoff&&t<=view.time+0.001&&view.time-t<=3.05)).collect::<Vec<_>>();
    let vp=gs_render::camera::view_projection(view,w,h);
    let mut path=Vec::new();let mut ghosts=Vec::new();
    for pair in rows.windows(2).take(31){
        let (Some(a),Some(b))=(super::vec3(&pair[0]["origin"]),super::vec3(&pair[1]["origin"]))else{continue;};
        if let Some(edge)=segment(vp,Vec3::from(a),Vec3::from(b)){
            let age=(view.time-pair[1]["time"].as_f64().unwrap_or(view.time)).max(0.);
            path.push(json!({"edge":edge,"age":age}));
        }
    }
    let mut last_age=0.0;
    for row in rows.iter().rev(){
        let Some(at)=row["time"].as_f64()else{continue;};let age=view.time-at;
        if age-last_age<0.35{continue;}last_age=age;
        let p=&row["pose"];
        let Some(name)=p["model"].as_str()else{continue;};
        let Some((model,_))=models.get(name)else{continue;};
        let Some(bones)=pose_bones(model,p,at)else{continue;};
        let mut wire=mdl_hitboxes(model,&bones,vp,&row["slot"]);
        if wire["boxes"].as_array().is_none_or(|r|r.is_empty()){continue;}
        wire["age"]=json!(age);wire["time"]=json!(at);ghosts.push(wire);
        if ghosts.len()>=4{break;}
    }
    json!({"slot":history["slot"],"source":history["source"],"path":path,"ghosts":ghosts,"storedSamples":rows.len(),"sampled":true})
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]fn box_corners_rotated(){
        let m=[[0.,-1.,0.,10.],[1.,0.,0.,20.],[0.,0.,1.,30.]];
        let pts=corners(&m,[0.,0.,0.],[2.,4.,6.]);
        assert_eq!(pts[0],Vec3::new(10.,20.,30.));
        assert_eq!(pts[7],Vec3::new(6.,22.,36.));
    }
    #[test]fn clipped_edges_are_bounded(){
        let line=segment(Mat4::IDENTITY,Vec3::new(-2.,0.,0.5),Vec3::new(0.,0.,0.5)).unwrap();
        assert_eq!(line,[[0.,0.5],[0.5,0.5]]);
        assert!(segment(Mat4::IDENTITY,Vec3::new(0.,0.,-1.),Vec3::new(1.,0.,-1.)).is_none());
    }
}
