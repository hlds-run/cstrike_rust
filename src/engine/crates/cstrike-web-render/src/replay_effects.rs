//! Recorded transient effects and spectator-only projected bounds.
use super::{err,vec3};
use glam::{Mat4, Vec2, Vec3, Vec4};
use gs_formats::sprite::Sprite;
use gs_render::{DynamicLight,RenderMode,Renderer,Scene,SpriteDraw,SpriteHandle,StudioHandle,View};
use gs_studio::{StudioModel,anim::Mat3x4};
use serde_json::{Value,json};
use std::{sync::Arc,collections::HashMap};
use wasm_bindgen::JsValue;
pub type Sprites = HashMap<String,(Arc<Sprite>,SpriteHandle)>;
pub fn upload(renderer:&mut Renderer,sprites:&mut Sprites,name:String,bytes:Vec<u8>)->Result<(),JsValue>{
    if sprites.contains_key(&name){return Ok(());}
    if bytes.len()>4*1024*1024{return Err(err("Sprite exceeds 4 MiB"));}
    let sprite=Arc::new(Sprite::parse(&bytes).map_err(err)?);
    if sprite.max_width>2048||sprite.max_height>2048||sprite.frames.len()>256{return Err(err("Sprite dimensions exceed limit"));}
    let handle=renderer.upload_sprite(&name,sprite.clone());
    sprites.insert(name,(sprite,handle)); Ok(())
}
pub fn color(v:&Value)->[u8;3]{
    v.as_array().filter(|a|a.len()==3).map_or([255;3],|a|std::array::from_fn(|i|a[i].as_u64().unwrap_or(255).min(255)as u8))
}
fn number(v:&Value,k:&str)->f32{v[k].as_f64().filter(|v|v.is_finite()).unwrap_or_default()as f32}
fn light(scene:&mut Scene,pos:Vec3,radius:f32,color:[u8;3]){
    if radius>0. && scene.dlights.len()<32{scene.dlights.push(DynamicLight{slot:scene.dlights.len(),origin:pos,radius,color,minlight:0.});}
}
fn sprite(scene:&mut Scene,handle:SpriteHandle,frame:f32,pos:Vec3,scale:f32,mode:RenderMode,blend:f32,color:[u8;3]){
    if scene.sprites.len()<256 && scale>0. && blend>0.{
        scene.sprites.push(SpriteDraw{sprite:handle,frame,origin:pos.to_array(),angles:[0.;3],scale,rendermode:mode,blend,color});
    }
}
fn clipped(world:&gs_world::World,origin:Vec3,end:Vec3)->Vec3{
    world.hull(0,0).map_or(end,|h|{
        let t=h.trace(origin.to_array(),end.to_array(),end.to_array(),gs_world::Variant::Sv);
        if t.startsolid {origin} else {Vec3::from(t.endpos)}
    })
}
/// Reconstruct the native particle ring from the actual CreateSmoke event. Random
/// seed, client timestep and collision bounce aren't transmitted by the demo.
fn smoke_cloud(scene:&mut Scene,world:&gs_world::World,origin:Vec3,age:f32,s:&Sprite,handle:SpriteHandle){
    let mut puff=|i:usize,at:Vec3,inside:bool,age:f32|{
        let life=if inside{30.}else{20.};
        if age<0.||age>=life{return;}
        let size=200.+age*if inside{1.5}else{3.};
        let alpha=190./255.*((life-age)/5.).clamp(0.,1.);
        let center=clipped(world,origin,at);
        let before=scene.sprites.len();
        sprite(scene,handle,(i%s.frames.len().max(1).min(2))as f32,center,size/s.max_width.max(1)as f32,RenderMode::TransAlpha,alpha,[165;3]);
        // Use the very same visible puffs, size, collision-clipped origin and
        // fade. The sphere describes the dense part of the reconstructed billboard,
        // not an opaque rectangle or a grenade with an unlimited lifetime.
        if scene.sprites.len()>before && alpha>0.15 && !scene.replay_xray.is_empty(){
            let radius=size*0.42*(alpha/(190./255.)).sqrt();
            scene.replay_smoke.push(center.extend(radius).to_array());
        }
    };
    for i in 0..18{
        let yaw=if i<16{(i%8)as f32*45.}else if i==16{45.}else{270.};
        let a=yaw.to_radians();
        let lift=if i<8{165.}else if i<16{265.}else{120.};
        let delta=age.min(0.2)+(age-0.2).max(0.)*0.035;
        puff(i,origin+Vec3::new(a.cos()*375.,a.sin()*375.,lift)*delta,false,age);
    }
    let inside_age=age-0.2;
    for i in 0..19{
        let (yaw,r,z)=if i<8{(i as f32*45.,100.,45.)}else if i<16{((i-8)as f32*45.,90.,60.)}else if i<18{(if i==16{45.}else{270.},45.,55.)}else{(0.,0.,0.)};
        let a=yaw.to_radians();
        puff(i,origin+Vec3::new(a.cos()*r,a.sin()*r,z),true,inside_age);
    }
}
pub fn effects(sprites:&Sprites,scene:&mut Scene,world:&gs_world::World,frame:&Value,time:f64)->Value{
    let mut markers=Vec::new();
    if let Some(events)=frame["effects"].as_array(){
        for e in events.iter().take(256){
            let Some(t)=e["time"].as_f64()else{continue;};
            let age=(time-t)as f32;
            if age<0.||age>=number(e,"window"){continue;}
            let Some(pos)=vec3(&e["origin"]).map(Vec3::from)else{continue;};
            let kind=e["kind"].as_str().unwrap_or("");
            if kind=="sparks" {
                if age<0.125 { if let Some((_,h))=sprites.get("sprites/richo1.spr") {sprite(scene,*h,0.,pos,0.75,RenderMode::TransAdd,(1.-age/0.125).max(0.),[255;3]);} }
                continue;
            }
            if kind=="dlight"{light(scene,pos,number(e,"radius")-age*number(e,"decay"),color(&e["color"]));continue;}
            if kind=="explosion"&&e["flags"].as_u64().unwrap_or(0)&2==0&&number(e,"scale")>0.{
                if age<0.01{light(scene,pos,200.-800.*age,[250,250,150]);}
                if age<1.{light(scene,pos,150.-200.*age,[255,190,40]);}
            }
            let Some((s,h))=e["sprite"].as_str().and_then(|n|sprites.get(n))else{continue;};
            if kind=="smokeGrenade"{
                smoke_cloud(scene,world,pos,age,s,*h);
                markers.push(json!({"kind":kind,"origin":pos.to_array(),"time":t,"radius":180,"estimatedRadius":true}));
                continue;
            }
            let fps=number(e,"fps"); let fps=if fps>0.{fps}else{10.};
            let f=if matches!(kind,"glow"|"ricochet"){0.}else{age*fps};
            if f>=s.frames.len()as f32{continue;}
            let scale=number(e,"scale");
            match kind{
                "smoke"=>sprite(scene,*h,f,pos+Vec3::Z*(20.+30.*age),scale,RenderMode::TransAlpha,1.,[28;3]),
                "smokePuff"=>sprite(scene,*h,f,pos+Vec3::Z*age*10.,scale,RenderMode::TransAlpha,1.,[255;3]),
                "explosion"=>sprite(scene,*h,f,pos+Vec3::Z*(10.+8.*age),scale,if e["flags"].as_u64().unwrap_or(0)&1!=0{RenderMode::Normal}else{RenderMode::TransAdd},180./255.,[255;3]),
                "sprite"|"glow"=>sprite(scene,*h,f,pos,scale,RenderMode::TransAdd,number(e,"brightness")/255.,[255;3]),
                "ricochet"=>sprite(scene,*h,f,pos,scale,RenderMode::TransAdd,(1.-age/0.125).max(0.),[255;3]),
                _=>continue,
            }
            if matches!(kind,"smoke"|"explosion"){markers.push(json!({"kind":kind,"origin":pos.to_array(),"time":t,"sprite":e["sprite"]}));}
        }
    }
    json!(markers)
}
/// Deterministic short shell trajectories from recorded fire events. Native
/// client RNG and collision integration are unavailable: clamp to the first BSP
/// contact rather than inventing further bounces.
fn local_shell_origin(models:&HashMap<String,(Arc<StudioModel>,StudioHandle)>,e:&Value,t:f64,right:bool)->Option<Vec3>{
    // Rebuild the recorded source-time viewmodel pose, never the pose at the
    // current playback cursor. The native attachment result is unrecorded.
    let model=&models.get(e["viewModel"].as_str()?)?.0;
    let origin=Vec3::from(vec3(&e["gunOrigin"])?);
    let angles=Vec3::from(vec3(&e["gunAngles"])?);
    let seq=i32::try_from(e["animationSequence"].as_i64()?).ok()?;
    let desc=model.sequences.get(usize::try_from(seq).ok()?)?;
    let elapsed=(t-e["animationTime"].as_f64()?)as f32;
    if !elapsed.is_finite()||elapsed<0.{return None;}
    let duration=(desc.numframes-1).max(1)as f32/desc.fps.max(1.);
    let phase=elapsed/duration;
    let frame=if desc.flags&1!=0{phase.rem_euclid(1.)*256.}else{(phase*256.).clamp(0.,255.)};
    let mut view=View::new(origin,angles);view.time=t;
    let rotation=gs_render::camera::camera_viewmodel_rotation(&view);
    let pose=gs_studio::pose::setup_bones(model,&gs_studio::pose::AnimState{sequence:seq,frame,controller:[127;4],..Default::default()},&rotation,
        &gs_studio::pose::PoseParams{time:t,interpolate:false,mirror:right});
    let attachment=model.attachments.get(usize::try_from(e["attachment"].as_u64()?).ok()?)?;
    let bone=pose.bones.get(usize::try_from(attachment.bone).ok()?)?;
    let result=Vec3::from(gs_studio::anim::transform(bone,attachment.org));
    (result.is_finite()&&result.distance_squared(origin)<256.*256.).then_some(result)
}
pub fn shells(models:&HashMap<String,(Arc<StudioModel>,StudioHandle)>,scene:&mut Scene,world:&gs_world::World,frame:&Value,time:f64,own_eye:bool,right:bool)->Value{
    let Some(events)=frame["effects"].as_array()else{return json!([]);};
    let mut local_markers=Vec::new();
    for e in events.iter().filter(|e|e["kind"]=="shell").take(60){
        let Some(t)=e["time"].as_f64()else{continue;};
        let age=(time-t)as f32;
        if !(0.0..2.0).contains(&age){continue;}
        let Some((model,handle))=e["model"].as_str().and_then(|n|models.get(n))else{continue;};
        let local=e["source"]=="recordedLocalPrediction";
        let (origin,velocity)=if local{
            if !own_eye||frame["matchMapCrc"]!=true{continue;}
            let(Some(origin),Some(velocity))=(local_shell_origin(models,e,t,right),vec3(&e[if right{"velocityRight"}else{"velocityLeft"}]).map(Vec3::from))else{continue;};
            (origin,velocity)
        }else{
            let(Some(origin),Some(velocity))=(vec3(&e["origin"]).map(Vec3::from),vec3(&e["velocity"]).map(Vec3::from))else{continue;};
            (origin,velocity)
        };
        let gravity=frame["lighting"]["gravity"].as_f64().filter(|v|*v>=0.&&*v<=2000.).unwrap_or(800.)as f32;
        let mut position=origin;
        let steps=(age*60.).ceil().max(1.)as usize;
        let mut elapsed=0.;
        for i in 1..=steps{
            elapsed=age*i as f32/steps as f32;
            let desired=origin+velocity*elapsed-Vec3::Z*(gravity*0.5*elapsed*elapsed);
            let next=clipped(world,position,desired);
            position=next;
            if next.distance_squared(desired)>0.01{break;}
        }
        let spin=number(e,"spin")*elapsed*30.;
        let rotation=gs_studio::pose::entity_rotation(position.to_array(),[spin,number(e,"yaw")+spin,0.]);
        let pose=gs_studio::pose::setup_bones(model,&gs_studio::pose::AnimState::default(),&rotation,&gs_studio::pose::PoseParams{time,interpolate:false,mirror:false});
        if pose.bones.is_empty(){continue;}
        scene.studios.push(gs_render::StudioDraw{model:*handle,bones:pose.bones,origin:position.to_array(),light:gs_render::StudioLight::FULLBRIGHT,local_lights:Vec::new(),body:0,skin:0,rendermode:RenderMode::Normal,blend:1.,view_model:false,mirrored:false,shell:None,tint:None});
        if local{local_markers.push(json!({"time":t,"source":"recordedLocalPrediction","model":e["model"],"viewModel":e["viewModel"],"attachment":e["attachment"],"rightHand":right,"estimatedAttachment":true,"estimatedTrajectory":true,"origin":origin.to_array(),"position":position.to_array()}));}
    }
    json!(local_markers)
}
pub fn muzzle(sprites:&Sprites,scene:&mut Scene,model:&StudioModel,bones:&[Mat3x4],seq:i32,normalized:f32){
    let Some(s)=model.sequences.get(seq.max(0)as usize)else{return;};
    let frame=normalized*(s.numframes-1).max(1)as f32/256.;
    for e in &s.events{
        if !matches!(e.event,5001|5011|5021|5031){continue;}
        let age=(frame-e.frame as f32)/s.fps.max(1.);
        if !(0.0..0.05).contains(&age){continue;}
        let Some(a)=model.attachments.get(((e.event-5001)/10)as usize)else{continue;};
        let Some(b)=bones.get(a.bone.max(0)as usize)else{continue;};
        let pos=Vec3::from(gs_studio::anim::transform(b,a.org));
        let kind=e.options.trim().parse::<i32>().unwrap_or(0).max(0);
        let name=format!("sprites/muzzleflash{}.spr",(kind%10)%3+1);
        let Some((s,h))=sprites.get(&name)else{continue;};
        let scale=if kind/10==0{0.5}else{(kind/10)as f32*0.1};
        sprite(scene,*h,(e.frame.max(0)as usize%s.frames.len().max(1))as f32,pos,scale,RenderMode::TransAdd,1.,[255;3]);
    }
}
/// Distance from the normalized aim point to the projected actor rectangle,
/// measured in CSS pixels. This is the same 32px smoothstep used for names.
pub fn aim_focus(min:[f32;2],max:[f32;2],center:[f32;2],css:[f32;2])->f32{
    if !min.into_iter().chain(max).chain(center).chain(css).all(|v|v.is_finite())
        ||css.iter().any(|v|*v<=0.)||min[0]>max[0]||min[1]>max[1]{return 0.;}
    let dx=(min[0]-center[0]).max(center[0]-max[0]).max(0.)*css[0];
    let dy=(min[1]-center[1]).max(center[1]-max[1]).max(0.)*css[1];
    let t=(dx.hypot(dy)/32.).clamp(0.,1.);
    1.-t*t*(3.-2.*t)
}
#[cfg(test)]
mod aim_focus_tests{
    use super::aim_focus;
    #[test]fn smooth_css_distance(){
        assert_eq!(aim_focus([0.49,0.48],[0.51,0.52],[0.5,0.5],[800.,500.]),1.);
        assert!((aim_focus([0.52,0.48],[0.56,0.52],[0.5,0.5],[800.,500.])-0.5).abs()<0.0001);
        assert_eq!(aim_focus([0.6,0.48],[0.65,0.52],[0.5,0.5],[800.,500.]),0.);
        // At the same CSS offset a larger canvas and greater pixel density
        // change neither the focus distance nor the contour amplitude.
        assert!((aim_focus([0.51,0.48],[0.54,0.52],[0.5,0.5],[1600.,1000.])-0.5).abs()<0.0001);
    }
}
pub fn actors(models:&HashMap<String,(Arc<StudioModel>,StudioHandle)>,world:&gs_world::World,brushes:&[gs_render::BrushInstance],players:&[Value],view:&View,w:u32,h:u32,exclude:Option<u64>)->Value{
    let vp=gs_render::camera::view_projection(view,w,h);
    let mut rows=Vec::new();
    for p in players{
        let Some(slot)=p["slot"].as_u64()else{continue;};
        if Some(slot)==exclude||p["health"].as_f64()==Some(0.){continue;}
        let Some(origin)=vec3(&p["origin"]).map(Vec3::from)else{continue;};
        let bounds=vec3(&p["mins"]).zip(vec3(&p["maxs"])).filter(|(mi,ma)|(0..3).all(|i|mi[i]<ma[i]));
        let rotation=if bounds.is_none(){Some(gs_studio::pose::entity_rotation(origin.to_array(),[0.,vec3(&p["angles"]).unwrap_or([0.;3])[1],0.]))}else{None};
        let bounds=bounds.or_else(||{
            let (m,_)=models.get(p["model"].as_str()?)?;
            let s=m.sequences.get(number(p,"sequence").max(0.)as usize)?;
            Some((s.bbmin,s.bbmax))
        });
        let Some((mi,ma))=bounds else{continue;};
        let at=|v:[f32;3]|if let Some(r)=&rotation{Vec3::from(gs_studio::anim::transform(r,v))}else{origin+Vec3::from(v)};
        let mut min=[f32::INFINITY;2];let mut max=[f32::NEG_INFINITY;2];
        for i in 0..8{
            let v=std::array::from_fn(|j|if i&(1<<j)==0{mi[j]}else{ma[j]});
            let point=at(v);
            let clip=vp*point.extend(1.);
            if clip.w<=0.01{continue;}
            let xy=[(clip.x/clip.w+1.)*0.5,(1.-clip.y/clip.w)*0.5];
            for j in 0..2{min[j]=min[j].min(xy[j]);max[j]=max[j].max(xy[j]);}
        }
        if !min[0].is_finite()||max[0]<0.||max[1]<0.||min[0]>1.||min[1]>1.{continue;}
        // Retain visibility diagnostics independent of the name overlay. Actual
        // triangle coverage of occluded outlines is established on the GPU.
        let center=std::array::from_fn::<_,3,_>(|i|(mi[i]+ma[i])*0.5);
        let point_blocked=|v:[f32;3]|glow_occluded(world,brushes,view.origin.to_array(),at(v).to_array());
        let occluded=point_blocked(center)&&(0..3).all(|axis|[0.15,0.85].into_iter().all(|f|{
            let mut p=center;p[axis]=mi[axis]+(ma[axis]-mi[axis])*f;point_blocked(p)
        }));
        rows.push(json!({"slot":slot,"min":min.map(|v|v.clamp(0.,1.)),"max":max.map(|v|v.clamp(0.,1.)),"occluded":occluded}));
    }
    json!(rows)
}

/// Reconstruct recorded TE_SPARKS/TE_STREAK_SPLASH with the engine's own tracer
/// simulation and geometry, at a fixed timestep and deterministic event seed.
/// Client RNG and dot.spr are not recorded or available in the approved catalog;
/// the procedural white texel is an explicitly approximate texture.
struct TracerEnv;
impl gs_effects::Env for TracerEnv {
    fn model(&self, _: i32) -> Option<gs_effects::ModelInfo> { None }
    fn model_by_name(&self, name: &str) -> Option<gs_effects::ModelInfo> {
        (name=="sprites/dot.spr").then_some(gs_effects::ModelInfo { id:gs_effects::ModelId(0),kind:gs_effects::ModelKind::Sprite,frames:1,mins:[0.;3],maxs:[0.;3] })
    }
    fn entity(&self, _: i32) -> Option<gs_effects::EntityInfo> { None }
    fn trace(&self, _: [f32;3], end:[f32;3], _:i32)->gs_effects::Trace { gs_effects::Trace{fraction:1.,endpos:end,normal:[0.;3],ent:0,ent_info:0} }
    fn box_in_pvs(&self,_:[f32;3],_:[f32;3])->bool {true}
    fn max_clients(&self)->i32 {32}
}
pub fn streaks(dot:SpriteHandle, scene:&mut Scene, frame:&Value, view:&View, w:u32,h:u32)->usize {
    let Some(events)=frame["effects"].as_array()else{return 0;};
    let (forward,right,up)=gs_render::camera::angle_vectors(view.angles);
    let params=gs_effects::ViewParams{origin:view.origin.to_array(),forward:forward.to_array(),right:right.to_array(),up:up.to_array(),world_to_screen:gs_render::camera::view_projection(view,w,h).to_cols_array(),gravity:frame["lighting"]["gravity"].as_f64().filter(|v|*v>=0.&&*v<=2000.).unwrap_or(800.) as f32};
    let mut vertices=Vec::new();
    // Explicitly recorded particle events have priority; estimates use only
    // spare capacity and the existing estimated-surface-mark fidelity switch.
    let recorded=events.iter().filter(|e|matches!(e["kind"].as_str(),Some("sparks"|"streakSplash"|"impact")));
    let estimated=events.iter().filter(|e|e["kind"]=="estimatedMetalImpact"&&e["estimated"]==true&&
        frame["matchMapCrc"]==true&&frame["replayEstimatedDecals"]!=false);
    for e in recorded.chain(estimated).take(64) {
        let Some(t)=e["time"].as_f64()else{continue;};let age=view.time-t;
        if !(0.0..0.5).contains(&age){continue;}
        let Some(org)=vec3(&e["origin"])else{continue;};
        let seed=org.iter().fold(t.to_bits() as u32,|seed,v|seed.rotate_left(5)^v.to_bits()).max(1) as i32;
        let mut fx=gs_effects::Effects::new(&[],gs_effects::EngineRng::new(seed));
        fx.set_time(0.,0.);
        if e["kind"]=="sparks" {fx.spark_streaks(org,8,-200,200);}
        else if e["kind"]=="impact" {
            // TE_GUNSHOT and TE_GUNSHOTDECAL call native bullet_impact_particles:
            // two orange tracers plus dust. Draw the tracer part with our dot.
            fx.spark_streaks(org,2,-200,200);
        } else if e["kind"]=="estimatedMetalImpact" {
            let Some(normal)=vec3(&e["direction"]).map(Vec3::from).filter(|n|n.is_finite()&&(n.length()-1.).abs()<0.05)else{continue;};
            // Start slightly outside the actual BSP contact, never behind it.
            // Native CS solid-material impact uses a gold streak splash; RNG
            // remains deterministic from the already validated visual event.
            let p=(Vec3::from(org)+normal*0.8).to_array();
            fx.spark_streaks(p,2,-200,200);
            fx.streak_splash(p,(normal*7.).to_array(),4,15,7.,-75,75);
        } else {
            let Some(dir)=vec3(&e["direction"])else{continue;};let range=number(e,"velocityRange").abs().min(32767.) as i32;
            fx.streak_splash(org,dir,number(e,"color") as i32,(number(e,"count") as i32).clamp(0,128),number(e,"speed"),-range,range);
        }
        // draw() advances after producing geometry. Integrate from the event in
        // 1/60 s steps, then sample with zero dt for seek-stable geometry.
        let mut now=0.; while now<age {let next=(now+1./60.).min(age); fx.set_time(next,now);let _=fx.draw(&TracerEnv,&params,&[]);now=next;}
        fx.set_time(age,age);
        for b in fx.draw(&TracerEnv,&params,&[]).batches {vertices.extend(b.vertices.into_iter().map(|v|gs_render::studio::StudioVertex{pos:v.pos,uv:v.uv,color:v.color}));}
    }
    let count=vertices.len();
    if count>0 {scene.effects.push(gs_render::EffectBatch {sprite:dot,frame:0,blend:gs_render::EffectBlend::Additive,vertices});}
    count
}

/// R_TraceGlow visibility: emissive sprites use an additive depth-independent
/// draw, but must first pass a point trace through real opaque map geometry.
pub fn glow_occluded(world:&gs_world::World,brushes:&[gs_render::BrushInstance],eye:[f32;3],pos:[f32;3])->bool {
    let distance=(Vec3::from(eye)-Vec3::from(pos)).length();
    let blocked=|h:gs_world::Hull<'_>,a:[f32;3],b:[f32;3]|{let tr=h.trace(a,b,b,gs_world::Variant::Sv);tr.startsolid||(1.-tr.fraction)*distance>8.};
    if world.hull(0,0).is_some_and(|h|blocked(h,eye,pos)){return true;}
    brushes.iter().filter(|b|b.rendermode==RenderMode::Normal).any(|b|{
        let t=b.transform().inverse();world.hull(b.model,0).is_some_and(|h|blocked(h,t.transform_point3(Vec3::from(eye)).to_array(),t.transform_point3(Vec3::from(pos)).to_array()))
    })
}
/// A spectator-only white screen transition derived from observed game
/// events. It is not a recorded or authoritative per-player ScreenFade.
pub fn estimated_flash(world:&gs_world::World,brushes:&[gs_render::BrushInstance],frame:&Value,time:f64,slot:u64)->Value{
    let Some(events)=frame["effects"].as_array()else{return Value::Null;};
    let mut best=0.;
    let mut started=0.;
    for e in events.iter().filter(|e|e["kind"]=="flashDeployment"){
        let Some(t)=e["time"].as_f64()else{continue;};
        let age=(time-t)as f32;if !(0. ..=4.).contains(&age){continue;}
        let Some(p)=e["actors"].as_array().and_then(|a|a.iter().find(|p|p["slot"].as_u64()==Some(slot)))else{continue;};
        let (Some(mut eye),Some(angles),Some(pos))=(vec3(&p["origin"]),vec3(&p["angles"]),vec3(&e["origin"]))else{continue;};
        eye[2]+=if p["hull"].as_i64()==Some(1){12.}else{17.};
        if glow_occluded(world,brushes,eye,pos){continue;}
        let direction=Vec3::from(pos)-Vec3::from(eye);
        let pitch=(-3.*((angles[0]+180.).rem_euclid(360.)-180.)).clamp(-89.,89.);
        let (forward,_,_)=gs_render::camera::angle_vectors(Vec3::new(pitch,angles[1],0.));
        // Cosmetic transition only, intentionally not a reconstruction of actual
        // game-server blindness parameters. Distant/background flashes are subtle.
        let focus=forward.dot(direction.normalize_or_zero()).max(0.);
        let visibility=(1.-direction.length()/1500.).clamp(0.,1.);
        let peak=(visibility*(0.30+0.70*focus)*1.6).clamp(0.,1.);
        let opacity=peak*(1.-(age-0.18).max(0.)/3.82).clamp(0.,1.);
        if opacity>best{best=opacity;started=t;}
    }
    let alpha=(best*255.)as u8;
    if alpha>0{json!({"slot":slot,"alpha":alpha,"time":started,"estimated":true})}else{Value::Null}
}
// A one-pixel-class observer ribbon must be constructed in screen space,
// not with a fixed world-space radius: a strip looming toward the camera
// otherwise balloons in perspective. Transform the offset vertices back to
// world space at the original depth so the ordinary depth test still applies.
const GAZE_WIDTH_CSS: f32 = 1.25;
struct GazeRibbon {
    points: [Vec3; 4],
    span: [f32; 2],
    widths: [f32; 2],
}
fn thin_gaze_ribbon(vp:Mat4, inverse:Mat4, a:Vec3,b:Vec3, css:Vec2)->Option<GazeRibbon>{
    if !css.is_finite()||css.min_element()<=0.{return None;}
    let qa=vp*a.extend(1.);let qb=vp*b.extend(1.);
    if !qa.is_finite()||!qb.is_finite(){return None;}
    // Clip the center line to the frustum before division. In particular,
    // a line crossing the camera/near plane cannot create an enormous wedge.
    let planes=|p:Vec4|[p.w+p.x,p.w-p.x,p.w+p.y,p.w-p.y,p.z,p.w-p.z,p.w-0.01];
    let (av,bv)=(planes(qa),planes(qb));let mut t0=0f32;let mut t1=1f32;
    for i in 0..av.len(){
        if av[i]<0.&&bv[i]<0.{return None;}
        if av[i]<0.{t0=t0.max(av[i]/(av[i]-bv[i]));}
        else if bv[i]<0.{t1=t1.min(av[i]/(av[i]-bv[i]));}
    }
    if t0>=t1{return None;}
    let (a,b)=(qa.lerp(qb,t0),qa.lerp(qb,t1));
    let to_screen=|p:Vec4|Vec2::new(p.x/p.w,p.y/p.w)*css*0.5;
    let delta=to_screen(b)-to_screen(a);
    if !delta.is_finite()||delta.length_squared()<0.01{return None;}
    let normal=Vec2::new(-delta.y,delta.x).normalize();
    let offset=normal*GAZE_WIDTH_CSS/css;
    let world=|p:Vec4,sign:f32|{
        let p=inverse*Vec4::new(p.x+offset.x*p.w*sign,p.y+offset.y*p.w*sign,p.z,p.w);
        (p.is_finite()&&p.w.abs()>1e-8).then_some(p.truncate()/p.w)
    };
    let points=[world(a,1.)?,world(a,-1.)?,world(b,1.)?,world(b,-1.)?];
    if !points.iter().all(|p|p.is_finite()){return None;}
    let widths=std::array::from_fn(|i| {
        let l=to_screen(vp*points[i*2].extend(1.));let r=to_screen(vp*points[i*2+1].extend(1.));l.distance(r)
    });
    if widths.iter().any(|w|!w.is_finite()||*w>1.5){return None;}
    Some(GazeRibbon{points,span:[t0,t1],widths})
}
#[cfg(test)]
mod gaze_width_tests {
    use super::*;
    #[test]fn perspective_and_scope_do_not_widen_a_gaze_ray(){
        for (fov,w,h,css) in [(90.,1920,1080,Vec2::new(1280.,720.)),(40.,1170,390,Vec2::new(780.,260.)),(10.,600,360,Vec2::new(400.,240.))] {
            let mut view=View::new(Vec3::ZERO,Vec3::ZERO);view.fov=fov;
            let vp=gs_render::camera::view_projection(&view,w,h);
            for (a,b) in [(Vec3::new(5.,0.2,0.),Vec3::new(800.,20.,5.)),(Vec3::new(-20.,0.,0.),Vec3::new(400.,10.,0.))] {
                let r=thin_gaze_ribbon(vp,vp.inverse(),a,b,css).expect("visible beam");
                assert!(r.widths.iter().all(|w|(*w-GAZE_WIDTH_CSS).abs()<0.01),"{:?}",r.widths);
            }
        }
        let view=View::new(Vec3::ZERO,Vec3::ZERO);let vp=gs_render::camera::view_projection(&view,800,600);
        assert!(thin_gaze_ribbon(vp,vp.inverse(),Vec3::new(-20.,0.,0.),Vec3::new(-5.,1.,0.),Vec2::new(800.,600.)).is_none());
    }
}

/// Observer-only visualization of the *recorded pose*, not an actual shot,
/// impact, target, or client input. Pose pitch is the same model-to-eye
/// conversion used by the in-eye replay camera. The GPU depth-tests the
/// translucent world-space ribbons, and the matching BSP stops them at
/// static walls and currently present opaque brush instances.
pub fn gaze_beams(dot:SpriteHandle,scene:&mut Scene,world:&gs_world::World,frame:&Value,view:&View,exclude:Option<u64>,origins:&HashMap<u64,Vec3>,w:u32,h:u32)->Value {
    if frame["replayGazeBeams"]!=true||frame["matchMapCrc"]!=true{return json!([]);}
    let Some(players)=frame["players"].as_array()else{return json!([]);};
    let Some(hull)=world.hull(0,0)else{return json!([]);};
    let vp=gs_render::camera::view_projection(view,w,h);let inverse=vp.inverse();
    let css=frame["replayXrayAim"]["css"].as_array().filter(|a|a.len()==2).and_then(|a|{
        let p=Vec2::new(a[0].as_f64()? as f32,a[1].as_f64()? as f32);
        (p.is_finite()&&p.min_element()>0.).then_some(p)
    }).unwrap_or(Vec2::new(w.max(1)as f32,h.max(1)as f32));
    let local=&frame["pov"];
    let recorded_eye_slot=local["cameraPlayer"].as_u64().filter(|n|(1..=32).contains(n)&&matches!(local["cameraPlayerSource"].as_str(),Some("recordedObserverTarget"|"recordedViewEntity"|"recordedLocalPlayer")));
    // Reuse transforms and hull bounds once per submitted frame. Reject
    // disjoint local segment AABBs before the expensive recursive hull trace.
    let brushes:Vec<_>=scene.brushes.iter().filter(|b|b.rendermode==RenderMode::Normal).filter_map(|b|{
        let model=world.models.get(b.model)?;
        Some((b.transform().inverse(),world.hull(b.model,0)?,Vec3::from(model.mins),Vec3::from(model.maxs)))
    }).collect();
    let mut vertices=Vec::new();let mut rows=Vec::new();
    for p in players.iter().take(32) {
        let Some(slot)=p["slot"].as_u64().filter(|n|(1..=32).contains(n))else{continue;};
        if Some(slot)==exclude||!matches!(p["solid"].as_i64(),Some(2|3))||p["health"].as_f64().is_some_and(|h|h<=0.)||p["flags"].as_i64().is_some_and(|f|f&1!=0){continue;}
        let (Some(mut origin),Some(angles))=(vec3(&p["origin"]).map(Vec3::from),vec3(&p["angles"]))else{continue;};
        origin.z+=if p["hull"].as_i64()==Some(1){12.}else{17.};
        let pitch=(-3.*((angles[0]+180.).rem_euclid(360.)-180.)).clamp(-89.,89.);
        let mut eye_angles=Vec3::new(pitch,angles[1],0.);
        let mut source="recordedModelPose";
        // When the recorded refdef explicitly identifies this actor's eyes it
        // is more precise than the model pitch (which is protocol-quantized).
        if recorded_eye_slot==Some(slot){
            if let (Some(eye),Some(eye_ang))=(vec3(&local["origin"]),vec3(&local["angles"])){
                origin=Vec3::from(eye);eye_angles=Vec3::from(eye_ang);source="recordedRefdef";
            }
        }
        let (forward,_,_)=gs_render::camera::angle_vectors(eye_angles);
        let mut origin_source="estimatedEye";
        if let Some(muzzle)=origins.get(&slot){
            let t=hull.trace(origin.to_array(),muzzle.to_array(),muzzle.to_array(),gs_world::Variant::Sv);
            if !t.startsolid&&t.fraction>=0.999 {
                origin=*muzzle;origin_source="posedMuzzleAttachment";
            }
        }
        let end=origin+forward*1024.;
        let tr=hull.trace(origin.to_array(),end.to_array(),end.to_array(),gs_world::Variant::Sv);
        if tr.startsolid||!tr.fraction.is_finite(){continue;}
        let mut fraction=tr.fraction.clamp(0.,1.);
        let mut brush_checks=0;
        for (t,bh,lo,hi) in &brushes {
            let a=t.transform_point3(origin);
            let b=t.transform_point3(origin.lerp(end,fraction));
            if a.min(b).cmpgt(*hi).any()||a.max(b).cmplt(*lo).any(){continue;}
            brush_checks+=1;
            let tr=bh.trace(a.to_array(),b.to_array(),b.to_array(),gs_world::Variant::Sv);
            if tr.startsolid{fraction=0.;break;}
            if tr.fraction.is_finite(){fraction*=tr.fraction.clamp(0.,1.);}
        }
        let length=1024.*fraction;
        if length<=12.{continue;} // no ribbon buried in the actor or wall
        let a=origin+forward*if origin_source=="posedMuzzleAttachment"{1.}else{8.};let b=origin+forward*(length-1.);
        let ribbon=thin_gaze_ribbon(vp,inverse,a,b,css);
        let team=frame["replayGazeTeams"][slot.to_string()].as_str().unwrap_or("");
        let rgb=match team{"CT"=>[0.35,0.70,0.98],"TERRORIST"=>[1.,0.68,0.30],_=>[0.78,0.82,0.86]};
        let v=|p:Vec3,alpha|gs_render::studio::StudioVertex{pos:p.to_array(),uv:[0.5,0.5],color:[rgb[0],rgb[1],rgb[2],alpha]};
        let widths=ribbon.as_ref().map(|r|r.widths);
        if let Some(r)=ribbon{
            let alpha=|s:f32|0.55+(0.18-0.55)*s;
            let [al,ar,bl,br]=std::array::from_fn(|i|v(r.points[i],alpha(r.span[i/2])));
            vertices.extend([al,ar,bl,ar,br,bl]);
        }
        rows.push(json!({"slot":slot,"team":team,"origin":origin.to_array(),"end":b.to_array(),"direction":forward.to_array(),"source":source,"originSource":origin_source,"clippedByMap":fraction<1.,"brushHullChecks":brush_checks,"opaqueBrushes":brushes.len(),"screenWidthCss":widths}));
    }
    if !vertices.is_empty(){scene.effects.push(gs_render::EffectBatch{sprite:dot,frame:0,blend:gs_render::EffectBlend::Alpha,vertices});}
    json!(rows)
}

/// Project recorded grenade track segments with homogeneous frustum clipping.
/// No trajectory is extrapolated; teleports/entity reuse were split in decoder.
pub fn grenade_trails(frame:&Value,view:&View,w:u32,h:u32)->Value {
    let vp=gs_render::camera::view_projection(view,w,h);let mut output=Vec::new();
    let Some(trails)=frame["trails"].as_array()else{return json!([]);};
    for track in trails.iter().take(32){
        let Some(points)=track["points"].as_array()else{continue;};let mut segments=Vec::new();
        for pair in points.windows(2).take(512) {
            let (Some(a),Some(b))=(vec3(&pair[0][1]),vec3(&pair[1][1]))else{continue;};
            let qa=vp*Vec3::from(a).extend(1.);let qb=vp*Vec3::from(b).extend(1.);
            let planes=|p:glam::Vec4|[p.w+p.x,p.w-p.x,p.w+p.y,p.w-p.y,p.z,p.w-p.z,p.w-0.01];
            let (av,bv)=(planes(qa),planes(qb));let mut t0=0f32;let mut t1=1f32;let mut valid=true;
            for i in 0..av.len(){if av[i]<0.&&bv[i]<0.{valid=false;break;}if av[i]<0.{t0=t0.max(av[i]/(av[i]-bv[i]));}else if bv[i]<0.{t1=t1.min(av[i]/(av[i]-bv[i]));}}
            if !valid||t0>t1{continue;}let (a,b)=(qa.lerp(qb,t0),qa.lerp(qb,t1));
            let point=|p:glam::Vec4|[(p.x/p.w+1.)*0.5,(1.-p.y/p.w)*0.5];
            let age=(view.time-pair[1][0].as_f64().unwrap_or(view.time))as f32;
            if age<0.||age>5.{continue;}segments.push(json!([point(a),point(b),(1.-age/5.).clamp(0.1,1.)]));
        }
        if !segments.is_empty(){output.push(json!({"slot":track["slot"],"owner":track["owner"],"model":track["model"],"segments":segments}));}
    }json!(output)
}

/// Client-only transient poses are reconstructed from recorded effect messages using
/// the pinned native effect implementation. Original RNG/time integration and base
/// palette are not in the demo; an explicitly approximate color ramp is used for
/// these known CS blood effect indices. Geometry uses the real map point hull.
struct RecordedTentEnv<'a> {
    world: &'a gs_world::World,
    models: [Option<gs_effects::ModelInfo>; 3],
}
impl gs_effects::Env for RecordedTentEnv<'_> {
    fn model(&self,index:i32)->Option<gs_effects::ModelInfo>{
        usize::try_from(index).ok().and_then(|i|self.models.get(i)).copied().flatten()
    }
    fn model_by_name(&self,_:&str)->Option<gs_effects::ModelInfo>{None}
    fn entity(&self,_:i32)->Option<gs_effects::EntityInfo>{None}
    fn trace(&self,start:[f32;3],end:[f32;3],_:i32)->gs_effects::Trace{
        let t=self.world.hull(0,0).map(|h|h.trace(start,end,end,gs_world::Variant::Sv));
        match t {
            Some(t)=>gs_effects::Trace{fraction:if t.startsolid{0.}else{t.fraction},
                endpos:if t.startsolid{start}else{t.endpos},normal:t.plane_normal,ent:0,ent_info:0},
            None=>gs_effects::Trace{fraction:1.,endpos:end,normal:[0.;3],ent:0,ent_info:0},
        }
    }
    fn box_in_pvs(&self,_:[f32;3],_:[f32;3])->bool{true}
    fn max_clients(&self)->i32{32}
}
fn sprite_info(s:&Sprite,id:u32)->gs_effects::ModelInfo{
    let radius=s.max_width.max(s.max_height).max(1)as f32/2.;
    gs_effects::ModelInfo{id:gs_effects::ModelId(id),kind:gs_effects::ModelKind::Sprite,
        frames:s.frames.len().max(1)as i32,mins:[-radius;3],maxs:[radius;3]}
}
fn studio_info(s:&StudioModel,id:u32)->gs_effects::ModelInfo{
    let frames=s.bodyparts.iter().fold(1usize,|n,p|n.saturating_mul(p.models.len().max(1))).clamp(1,65536)as i32;
    gs_effects::ModelInfo{id:gs_effects::ModelId(id),kind:gs_effects::ModelKind::Studio,
        frames,mins:s.bbmin,maxs:s.bbmax}
}
/// The approved stock resource catalog does not contain gfx/palette.lmp.
/// These two observed CS effect indices are rendered with a restrained red ramp;
/// other palette indices are not guessed.
fn replay_blood_palette(index:i32)->Option<[u8;768]>{
    if !matches!(index,223|247){return None;}
    let mut pal=[0u8;768];
    for i in 0..10{
        let c=(index+i)&255;
        let v=(120+i*7) as u8;
        pal[c as usize*3..c as usize*3+3].copy_from_slice(&[v,22,18]);
    }
    Some(pal)
}
fn replay_effect_seed(time:f64,org:[f32;3],salt:u32)->i32{
    org.iter().fold(time.to_bits() as u32^salt,|seed,v|seed.rotate_left(5)^v.to_bits()).max(1)as i32
}
/// Return submitted geometry counts for reproducible replay diagnostics. A missing
/// asset or unknown palette entry is skipped rather than inventing an exact effect.
pub fn recorded_tents(
    sprites:&Sprites,models:&HashMap<String,(Arc<StudioModel>,StudioHandle)>,
    renderer:&Renderer,scene:&mut Scene,world:&gs_world::World,frame:&Value,
    view:&View,w:u32,h:u32,sky_color:[f32;3],sky_vec:[f32;3],
)->Value{
    let mut spray_count=0usize;
    let mut fragment_count=0usize;
    let mut brass_count=0usize;
    let mut particle_vertices=0usize;
    let mut markers=Vec::new();
    let Some(events)=frame["effects"].as_array()else{return json!({"bloodSprites":0,"breakFragments":0,"recordedBrass":0,"bloodParticleVertices":0,"events":[]});};
    let (forward,right,up)=gs_render::camera::angle_vectors(view.angles);
    let params=gs_effects::ViewParams{origin:view.origin.to_array(),forward:forward.to_array(),right:right.to_array(),up:up.to_array(),world_to_screen:gs_render::camera::view_projection(view,w,h).to_cols_array(),gravity:frame["lighting"]["gravity"].as_f64().filter(|v|*v>=0.&&*v<=2000.).unwrap_or(800.) as f32};
    for e in events.iter().filter(|e|matches!(e["kind"].as_str(),Some("bloodSprite"|"bloodStream"|"breakModel"|"recordedBrass"))).take(16) {
        let Some(t)=e["time"].as_f64()else{continue;};
        let age=view.time-t;
        // Bound worst-case replay reconstruction work for malformed recordings.
        if !(0.0..8.0).contains(&age){continue;}
        let Some(org)=vec3(&e["origin"]).filter(|v|v.iter().all(|n|n.is_finite()&&n.abs()<1e6))else{continue;};
        let kind=e["kind"].as_str().unwrap_or("");
        let mut env=RecordedTentEnv{world,models:[None;3]};
        let spray=e["sprite"].as_str().and_then(|n|sprites.get(n));
        let drop=e["dropSprite"].as_str().and_then(|n|sprites.get(n));
        let fragment=e["model"].as_str().and_then(|n|models.get(n));
        env.models[1]=spray.map(|(s,_)|sprite_info(s,1)).or_else(||fragment.map(|(s,_)|studio_info(s,1)));
        env.models[2]=drop.map(|(s,_)|sprite_info(s,2));
        let pal=if matches!(kind,"breakModel"|"recordedBrass"){[0u8;768]}else{
            let Some(pal)=replay_blood_palette(number(e,"colorIndex")as i32)else{continue;};pal
        };
        let mut fx=gs_effects::Effects::new(&pal,gs_effects::EngineRng::new(replay_effect_seed(t,org,0x542a8e77)));
        fx.set_time(0.,0.);
        match kind {
            "bloodSprite"=>{
                let size=number(e,"scale").clamp(0.,64.);
                if size<=0.||spray.is_none()&&drop.is_none(){continue;}
                fx.blood_sprite(&env,org,number(e,"colorIndex")as i32,1,2,size);
            },
            "bloodStream"=>{
                let Some(dir)=vec3(&e["direction"]).filter(|v|v.iter().all(|n|n.is_finite()&&n.abs()<10.))else{continue;};
                fx.blood_stream(org,dir,number(e,"colorIndex")as i32,number(e,"speed").clamp(0.,255.)as i32);
            },
            "recordedBrass"=>{
                if fragment.is_none(){continue;}
                let Some(vel)=vec3(&e["velocity"]).filter(|v|v.iter().all(|n|n.is_finite()&&n.abs()<1e5))else{continue;};
                fx.temp_model(org,vel,[0.,number(e,"rotation"),0.],2.,env.models[1],number(e,"sound").clamp(0.,2.)as i32);
            },
            "breakModel"=>{
                if fragment.is_none(){continue;}
                let Some(size)=vec3(&e["size"]).filter(|s|s.iter().all(|v|v.is_finite()&&*v>=0.&&*v<=4096.))else{continue;};
                let Some(vel)=vec3(&e["velocity"]).filter(|v|v.iter().all(|n|n.is_finite()&&n.abs()<1e5))else{continue;};
                fx.break_model(&env,org,size,vel,number(e,"randomVelocity").clamp(0.,2550.),number(e,"life").clamp(0.,25.5),
                    number(e,"count").clamp(0.,100.)as i32,1,number(e,"flags")as i32);
            },
            _=>continue,
        }
        let mut now=0.;
        while now<age{
            let next=(now+1./60.).min(age);
            fx.set_time(next,now);
            if kind=="bloodStream"{let _=fx.draw(&env,&params,&[]);}else{fx.update_tents(&env,params.gravity);}
            now=next;
        }
        fx.set_time(age,age);
        let before=[spray_count,fragment_count,particle_vertices,brass_count];
        if kind=="bloodStream"{
            let geometry=fx.draw(&env,&params,&[]);
            let vertices=geometry.particles.into_iter().map(|v|gs_render::studio::StudioVertex{pos:v.pos,uv:v.uv,color:v.color});
            let n=scene.particles.len();
            scene.particles.extend(vertices.take(12000usize.saturating_sub(n)));
            particle_vertices+=scene.particles.len()-n;
        }else{
            fx.update_tents(&env,params.gravity);
            for tent in fx.visible_tents(){
                let Some(model)=tent.model else{continue;};
                if !tent.origin.iter().chain(tent.angles.iter()).all(|v|v.is_finite()){continue;}
                let mode=RenderMode::from_i32(tent.rendermode);
                let blend=if mode==RenderMode::Normal{1.}else{(tent.renderamt as f32/255.).clamp(0.,1.)};
                if model.kind==gs_effects::ModelKind::Sprite{
                    let Some((_,handle))=(if model.id.0==1{spray}else{drop})else{continue;};
                    if scene.sprites.len()>=256||tent.scale<=0.||blend<=0.{continue;}
                    scene.sprites.push(SpriteDraw{sprite:*handle,frame:tent.frame,origin:tent.origin,
                        angles:tent.angles,scale:tent.scale,rendermode:mode,blend,color:tent.rendercolor});
                    spray_count+=1;
                }else if model.kind==gs_effects::ModelKind::Studio{
                    let Some((model,handle))=fragment else{continue;};
                    if fragment_count+brass_count>=256{continue;}
                    let rotation=gs_studio::pose::entity_rotation(tent.origin,tent.angles);
                    let pose=gs_studio::pose::setup_bones(model,&gs_studio::pose::AnimState::default(),&rotation,&gs_studio::pose::PoseParams{time:view.time,interpolate:false,mirror:false});
                    if pose.bones.is_empty(){continue;}
                    let light=renderer.studio_light(&gs_render::studio::LightTarget{origin:tent.origin,effects:0,model_flags:model.flags,renderfx:0,iuser4:0},&view.light_styles,sky_color,sky_vec,&[]).unwrap_or(gs_render::StudioLight::FULLBRIGHT);
                    scene.studios.push(gs_render::StudioDraw{model:*handle,bones:pose.bones,origin:tent.origin,light,local_lights:Vec::new(),body:tent.body,skin:tent.skin,rendermode:mode,blend,view_model:false,mirrored:false,shell:None,tint:None});
                    if kind=="recordedBrass"{brass_count+=1;}else{fragment_count+=1;}
                }
            }
        }
        let counts=[spray_count-before[0],fragment_count-before[1],particle_vertices-before[2],brass_count-before[3]];
        if counts.iter().any(|&n|n>0){
            markers.push(json!({"kind":kind,"time":t,"origin":org,"counts":counts,"estimatedClientSimulation":true,"paletteExact":matches!(kind,"breakModel"|"recordedBrass")}));
        }
    }
    json!({"bloodSprites":spray_count,"breakFragments":fragment_count,"recordedBrass":brass_count,"bloodParticleVertices":particle_vertices,"events":markers})
}

/// ClCorpse carries an explicit model, pose origin, angles, sequence and
/// animation offset. Preserve those values and the original model animation.
/// The optional local-client fall/sinking motion is not a recorded fact.
pub fn recorded_corpses(
    models:&HashMap<String,(Arc<StudioModel>,StudioHandle)>,renderer:&Renderer,
    scene:&mut Scene,frame:&Value,view:&View,sky_color:[f32;3],sky_vec:[f32;3],
)->Value{
    let mut rows=Vec::new();
    let Some(corpses)=frame["corpses"].as_array()else{return json!(rows);};
    for e in corpses.iter().take(64){
        let Some((model,handle))=e["model"].as_str().and_then(|n|models.get(n))else{continue;};
        let (Some(origin),Some(angles),Some(time))=(vec3(&e["origin"]),vec3(&e["angles"]),e["time"].as_f64())else{continue;};
        let sequence=number(e,"sequence")as i32;
        let age=view.time-time;
        if !(0.0..609.0).contains(&age)||sequence<0||sequence as usize>=model.sequences.len(){continue;}
        let animtime=(time+f64::from(number(e,"animationDelay")))as f32;
        // The native corpse starts frame=0 and advances the studio animation
        // using the recorded animation offset; its nonlooping death sequence
        // remains at the last pose. The position itself stays as recorded.
        let state=gs_studio::pose::AnimState{sequence,frame:age.min(255.)as f32,animtime,
            prev_animtime:animtime,framerate:1.,prev_sequence:sequence,..Default::default()};
        let rotation=gs_studio::pose::entity_rotation(origin,angles);
        let pose=gs_studio::pose::setup_bones(model,&state,&rotation,&gs_studio::pose::PoseParams{time:view.time,interpolate:true,mirror:false});
        if pose.bones.is_empty(){continue;}
        let light=renderer.studio_light(&gs_render::studio::LightTarget{origin,effects:0,model_flags:model.flags,renderfx:0,iuser4:0},&view.light_styles,sky_color,sky_vec,&[]).unwrap_or(gs_render::StudioLight::FULLBRIGHT);
        scene.studios.push(gs_render::StudioDraw{model:*handle,bones:pose.bones,origin,light,local_lights:Vec::new(),body:number(e,"body")as i32,skin:0,rendermode:RenderMode::Normal,blend:1.,view_model:false,mirrored:false,shell:None,tint:None});
        rows.push(json!({"slot":e["slot"],"origin":origin,"angles":angles,"sequence":sequence,"animtime":animtime,
            "model":e["model"],"time":time,"positionSource":"ClCorpse","settlingReconstructed":false}));
    }
    json!(rows)
}
