//! Reachable-floor sketch for a replay radar. This is a conservative static
//! BSP collision walk, not a server navmesh or a prediction of game movement.
use gs_formats::bsp::Bsp;
use gs_world::{Hull,Variant,World,contents};
use serde_json::{Value,json};
use std::collections::{HashMap,HashSet,VecDeque};
const STEP:f32=16.;
const LIMIT:usize=60_000;
#[derive(Clone,Copy)]
struct Cell { x:i32,y:i32,z:f32 }
fn trace(h:&Hull<'_>,a:[f32;3],b:[f32;3])->gs_world::Trace {h.trace(a,b,b,Variant::Pm)}
fn open(h:&Hull<'_>,p:[f32;3])->bool {h.point_contents(h.first,p,false)!=contents::SOLID}
fn ground(h:&Hull<'_>,x:f32,y:f32,start:f32,min:f32)->Option<f32>{
    let a=[x,y,start];let b=[x,y,min];if !open(h,a){return None;}
    let t=trace(h,a,b);(!t.startsolid&&t.fraction<0.999&&t.plane_normal[2]>=0.6).then_some(t.endpos[2]-h.clip_maxs[2])
}
fn key(c:Cell)->(i32,i32,i32){(c.x,c.y,(c.z/8.).round() as i32)}
fn seed(h:&Hull<'_>,x:i32,y:i32,z:f32)->Option<Cell>{
    for rise in [2.,18.,36.,54.,-12.] {
        if let Some(floor)=ground(h,x as f32*STEP,y as f32*STEP,z+rise,z-110.){
            return Some(Cell{x,y,z:floor});
        }
    }
    None
}
fn walk(h:&Hull<'_>,c:Cell,nx:i32,ny:i32)->Option<Cell>{
    let (x,y)=(c.x as f32*STEP,c.y as f32*STEP);
    let (nxw,nyw)=(nx as f32*STEP,ny as f32*STEP);
    let height=h.clip_maxs[2];
    for rise in [1.,18.,34.] {
        let z=c.z+height+rise;
        let a=[x,y,z];let b=[nxw,nyw,z];
        if !open(h,a)||!open(h,b){continue;}
        let t=trace(h,a,b);if t.startsolid||t.fraction<0.999{continue;}
        if let Some(floor)=ground(h,nxw,nyw,z,c.z+height-96.){
            if floor>=c.z-96. && floor<=c.z+35. {return Some(Cell{x:nx,y:ny,z:floor});}
        }
    }
    None
}
pub fn playable(bsp:&Bsp,seeds:&[[f32;3]])->Option<Value>{
    let model=bsp.models.first()?;
    if seeds.is_empty(){return None;}
    let world=World::from_bsp(bsp);
    let hulls=[world.hull(0,1)?,world.hull(0,3)?];
    let mut visited=HashSet::new();let mut queue=VecDeque::new();let mut cells=HashMap::<(i32,i32),f32>::new();
    let in_bounds=|x:i32,y:i32|{let v=[x as f32*STEP,y as f32*STEP];(0..2).all(|i|v[i]>=model.mins[i]-24.&&v[i]<=model.maxs[i]+24.)};
    for p in seeds.iter().take(5000){
        let ix=(p[0]/STEP).round()as i32;let iy=(p[1]/STEP).round()as i32;
        for (dx,dy) in [(0,0),(-1,0),(1,0),(0,-1),(0,1)]{
            let x=ix+dx;let y=iy+dy;if !in_bounds(x,y){continue;}
            for h in &hulls{if let Some(c)=seed(h,x,y,p[2]){if visited.insert(key(c)){queue.push_back(c);}}}
        }
    }
    let seed_count=queue.len();
    while let Some(c)=queue.pop_front(){
        cells.entry((c.x,c.y)).and_modify(|z|*z=z.max(c.z)).or_insert(c.z);
        if visited.len()>=LIMIT{break;}
        for (dx,dy) in [(0,1),(1,0),(0,-1),(-1,0),(1,1),(1,-1),(-1,1),(-1,-1)]{
            let x=c.x+dx;let y=c.y+dy;if !in_bounds(x,y){continue;}
            for h in &hulls {
                if let Some(n)=walk(h,c,x,y){if visited.insert(key(n)){queue.push_back(n);}}
            }
        }
    }
    if cells.len()<30||visited.len()>=LIMIT{return None;}
    let mut rows:Vec<_>=cells.into_iter().map(|((x,y),z)|[x as f32*STEP,y as f32*STEP,z]).collect();
    rows.sort_by(|a,b|a[0].total_cmp(&b[0]).then(a[1].total_cmp(&b[1])));
    Some(json!({"step":STEP,"cells":rows,"seedCount":seed_count,"method":"static-hull-reachability"}))
}

/// Exact planar projection of the recorded BSP submodel surface polygons.
/// Trigger brushes can be clipped or compound. Preserve each nondegenerate
/// face polygon in consistent winding so the browser can fill their union,
/// rather than claiming the model's AABB is the target volume.
pub fn brush_footprint(bsp:&Bsp,model:&gs_formats::bsp::Model,origin:[f32;3])->Vec<Vec<[f32;2]>>{
    let (Ok(first),Ok(count))=(usize::try_from(model.first_face),usize::try_from(model.num_faces))else{return Vec::new()};
    if count>4096{return Vec::new();}
    let Some(faces)=bsp.faces.get(first..first.saturating_add(count)) else{return Vec::new()};
    let mut polys=Vec::new();
    let mut seen=HashSet::new();
    for face in faces {
        let mut points=bsp.face_vertices(face).map(|p|[p[0]+origin[0],p[1]+origin[1]]).collect::<Vec<_>>();
        if points.len()<3||points.len()>256||!points.iter().flatten().all(|v|v.is_finite()&&v.abs()<1e6){continue;}
        points.dedup();
        if points.first()==points.last(){points.pop();}
        if points.len()<3{continue;}
        let area: f64=(0..points.len()).map(|i|{
            let a=points[i];let b=points[(i+1)%points.len()];
            f64::from(a[0])*f64::from(b[1])-f64::from(b[0])*f64::from(a[1])
        }).sum();
        if area.abs()<0.01{continue;}
        // Vertical faces collapse; duplicate projected top/bottom faces share
        // actual BSP vertices. Do not draw repeated outlines.
        if area<0.{points.reverse();}
        let mut key=points.iter().map(|p|p.map(|v|if v==0.{0}else{v.to_bits()})).collect::<Vec<_>>();
        key.sort_unstable();
        if seen.insert(key){polys.push(points);}
    }
    polys
}
