//! A POV recorder's own packet entity can be a zero-origin placeholder:
//! the client's predicted body position is instead captured in ref_params.
//! Resolve the presentation actor once, before camera, radar, and renderer
//! selection. Keep the unmodified packet origin and animation receipt.
use serde_json::{json,Value};

fn vec3(v:&Value)->Option<[f64;3]> {
    let a=v.as_array()?;
    if a.len()!=3{return None;}
    let p=[a[0].as_f64()?,a[1].as_f64()?,a[2].as_f64()?];
    p.iter().all(|n|n.is_finite()&&n.abs()<1e6).then_some(p)
}
fn local_origin(pov:&Value)->Option<[f64;3]> {
    let slot=pov["slot"].as_i64()?;
    if !(1..=32).contains(&slot)||pov["cameraPlayer"].as_i64()!=Some(slot)
        ||pov["spectator"]!=false||pov["intermission"]!=false
        ||pov["health"].as_i64().is_none_or(|h|h<=0)
        ||pov["observerMode"].as_i64().is_some_and(|m|m!=0)
        ||!matches!(pov["cameraPlayerSource"].as_str(),Some("recordedLocalPlayer"|"recordedViewEntity")){
        return None;
    }
    let body=vec3(&pov["simulationOrigin"])?;
    let eye=vec3(&pov["origin"])?;
    let height=vec3(&pov["viewHeight"])?;
    if height.iter().any(|n|n.abs()>64.){return None;}
    // Refdef may contain bob, punch, and native epsilon. A nearby simulated
    // eye is independent confirmation of the correct body; don't treat an
    // uninitialized simulation vector in an external camera as its body.
    let d=(0..3).map(|i|(eye[i]-body[i]-height[i]).powi(2)).sum::<f64>();
    (d<=64.*64.).then_some(body)
}
pub(crate) fn resolve(players:&mut Vec<Value>,roster:&[Value],pov:&Value){
    let Some(slot)=pov["slot"].as_i64().filter(|n|(1..=32).contains(n))else{return;};
    let index=players.iter().position(|p|p["slot"].as_i64()==Some(slot));
    let Some(body)=local_origin(pov) else {
        // Dead/spectating recorder: its refdef now may describe somebody
        // else's camera. Never transplant our body to that camera. Hide only
        // a clearly unusable local packet placeholder, not a valid recorded
        // death pose. ClCorpse events still draw their own exact origin.
        if let Some(i)=index {
            let p=&players[i];
            let no_own_camera=pov["cameraPlayer"].as_i64()!=Some(slot)||pov["health"].as_i64().is_some_and(|h|h<=0)
                ||pov["spectator"]==true||pov["intermission"]==true||pov["observerMode"].as_i64().is_some_and(|m|m!=0);
            let placeholder=vec3(&p["origin"]).is_some_and(|o|o==[0.;3]);
            let hidden=p["solid"].as_i64()==Some(0)&&p["effects"].as_i64().is_some_and(|v|v&128!=0);
            if no_own_camera&&(placeholder||hidden){players.remove(i);}
        }
        return;
    };
    let velocity=vec3(&pov["simulationVelocity"]);
    if let Some(i)=index{
        let p=&mut players[i];
        p["packetOrigin"]=p["origin"].clone();
        p["origin"]=json!(body);
        p["positionSource"]=json!("recordedLocalSimulation");
        p["health"]=pov["health"].clone();
        // Keep player entity bounds, model, sequence, and controller receipt.
        if !matches!(p["solid"].as_i64(),Some(2|3)){p["solid"]=json!(3);}
        if let Some(v)=velocity{
            p["packetVelocity"]=p["velocity"].clone();p["velocity"]=json!(v);
        }
    }else{
        // A missing entity supplies no original animation. If the demo
        // identifies the recorder's model through userinfo, we can still
        // display its evidenced position, with explicitly approximate pose.
        let Some(identity)=roster.iter().find(|p|p["slot"].as_i64()==Some(slot))else{return;};
        let Some(model)=identity["model"].as_str().filter(|s|!s.is_empty())else{return;};
        let Some(angles)=vec3(&pov["clientAngles"]).or_else(||vec3(&pov["angles"]))else{return;};
        let crouched=vec3(&pov["viewHeight"]).is_some_and(|v|v[2]<=13.);
        let z=if crouched{18}else{36};
        let weapon=pov["viewModel"].as_str().and_then(|s|s.strip_prefix("models/v_")).map(|s|format!("models/p_{s}"));
        players.push(json!({"slot":slot,"name":identity["name"],"model":model,
            "origin":body,"positionSource":"recordedLocalSimulation","packetOrigin":null,
            "angles":[-angles[0]/3.,angles[1],0.],"velocity":velocity,"health":pov["health"],"solid":3,
            "weapon":weapon,"sequence":0,"frame":0,"gaitsequence":0,"framerate":1,
            "hull":if crouched{1}else{0},"mins":[-16,-16,-z],"maxs":[16,16,z],
            "controller":[127,127,127,127],"blending":[127,127],"body":0,"skin":0,"effects":0,
            "animationSource":"approximateMissingLocalEntity"}));
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    fn own()->Value{json!({"slot":1,"cameraPlayer":1,"cameraPlayerSource":"recordedViewEntity","health":100,"spectator":false,"intermission":false,"observerMode":0,"simulationOrigin":[-1000,1283,-188],"simulationVelocity":[130,-224,0],"origin":[-999.97,1283.03,-170.97],"clientAngles":[18,-76,0],"viewHeight":[0,0,17]})}
    fn packet()->Value{json!({"slot":1,"model":"guerilla","origin":[0,0,0],"velocity":[0,0,0],"solid":3,"sequence":56,"gaitsequence":4})}
    #[test]fn local_body_anchor_not_packet_placeholder(){
        let mut p=vec![packet(),json!({"slot":2,"origin":[5,9,1]})];let remote=p[1].clone();resolve(&mut p,&[],&own());
        assert_eq!(p[0]["origin"],json!([-1000.,1283.,-188.]));assert_eq!(p[0]["packetOrigin"],json!([0,0,0]));assert_eq!(p[0]["sequence"],56);assert_eq!(p[0]["velocity"],json!([130.,-224.,0.]));assert_eq!(p[1],remote);
    }
    #[test]fn spectator_reference_is_never_used_for_recorder(){
        let mut obs=own();obs["cameraPlayer"]=json!(2);obs["observerMode"]=json!(4);let mut p=vec![packet(),json!({"slot":2,"origin":[5,9,1]})];resolve(&mut p,&[],&obs);assert_eq!(p.len(),1);assert_eq!(p[0]["slot"],2);
        let mut dead=packet();dead["origin"]=json!([10.,-50.,2.]);dead["solid"]=json!(0);let mut p=vec![dead.clone()];resolve(&mut p,&[],&obs);assert_eq!(p[0],dead);
    }
    #[test]fn invalid_refdef_is_not_applied(){
        let mut pov=own();pov["simulationOrigin"]=json!([0.,0.,0.]);let mut p=vec![packet()];resolve(&mut p,&[],&pov);assert_eq!(p[0],packet());
    }
    #[test]fn missing_packet_entity_uses_only_recorded_identity_and_position(){
        let mut p=vec![];resolve(&mut p,&[],&own());assert!(p.is_empty());
        resolve(&mut p,&[json!({"slot":1,"model":"guerilla","name":"POV"})],&own());assert_eq!(p[0]["origin"],json!([-1000.,1283.,-188.]));assert_eq!(p[0]["animationSource"],"approximateMissingLocalEntity");
    }
}
