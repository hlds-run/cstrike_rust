//! Browser-specific canvas and memory asset boundary. Core rendering remains in gs-render.
mod replay_effects;
mod replay_review_geometry;
use glam::Vec3;
use gs_assets::{MapAssets, RgbaImage, SkyBox};
use gs_formats::{bsp::Bsp, entities, wad::Wad};
use gs_render::{
    BrushInstance, Gpu, RenderMode, Renderer, Scene, StudioDraw, StudioHandle, StudioLight, View,
};
use gs_studio::{
    StudioModel,
    pose::{
        AnimState, PlayerGait, PoseParams, entity_rotation, merge_bones, save_bones, setup_bones,
        setup_player_bones,
    },
};
use js_sys::{Array, Uint8Array};
use serde_json::Value;
use std::{collections::HashMap, sync::Arc};
use wasm_bindgen::prelude::*;
use wasm_bindgen::JsCast;
use web_sys::{HtmlCanvasElement, OffscreenCanvas};

fn err(e: impl std::fmt::Display) -> JsValue {
    JsValue::from_str(&e.to_string())
}

// These BSP brushes are gameplay volumes, not visible mesh objects. They
// must stay hidden even when an HLTV packet includes their brush model index.
fn invisible_brush(e: &entities::Entity) -> bool {
    let class=e.classname();
    class.starts_with("trigger_") || matches!(class,
        "func_buyzone" | "func_bomb_target" | "func_hostage_rescue" |
        "func_escapezone" | "func_vip_safetyzone" | "func_ladder" |
        "func_mortar_field" | "env_bubbles")
}

fn brush_instances(entities: &[entities::Entity]) -> Vec<BrushInstance> {
    entities
        .iter()
        .filter_map(|e| {
            let model = e.brush_model().filter(|&m| m > 0)?;
            if invisible_brush(e) {
                return None;
            }
            let num = |key: &str| {
                e.get(key)
                    .and_then(|v| v.parse::<i32>().ok())
                    .unwrap_or_default()
            };
            let mode = num("rendermode");
            let amount = num("renderamt");
            if mode != 0 && amount == 0 {
                return None;
            }
            Some(BrushInstance {
                model,
                origin: e.vec3("origin").map_or(Vec3::ZERO, Vec3::from),
                angles: e.vec3("angles").map_or(Vec3::ZERO, Vec3::from),
                rendermode: RenderMode::from_i32(mode),
                blend: if mode == 0 {
                    1.
                } else {
                    amount.clamp(0, 255) as f32 / 255.
                },
                color: e
                    .vec3("rendercolor")
                    .unwrap_or([255.; 3])
                    .map(|c| c.clamp(0., 255.) as u8),
                wave: 0.,
                frame: 0.,
                elsewhere: false,
            })
        })
        .collect()
}

// A packet entity can be absent merely because of POV visibility. Do not
// hide all missing brush entities. A recorded BreakModel with unique matching
// static breakable geometry is evidence of the map object's destruction.
#[derive(Debug)]
struct BreakableBrush { model:usize, center:Vec3, extent:Vec3, gib:Option<String> }
fn breakable_brushes(entities:&[entities::Entity],bsp:&Bsp)->Vec<BreakableBrush>{
    entities.iter().filter(|e|e.classname()=="func_breakable").filter_map(|e|{
        let model=e.brush_model().filter(|&m|m>0)?;
        let m=bsp.models.get(model)?;
        let origin=Vec3::from(e.vec3("origin").unwrap_or([0.;3]));
        if e.vec3("angles").is_some_and(|a|a.iter().any(|v|v.abs()>0.01)){return None;}
        let (min,max)=(Vec3::from(m.mins),Vec3::from(m.maxs));
        let (center,extent)=((min+max)*0.5+origin,max-min);
        if !center.is_finite()||!extent.is_finite()||extent.min_element()<=0.{return None;}
        Some(BreakableBrush{model,center,extent,gib:e.get("gibmodel").map(|s|s.to_ascii_lowercase())})
    }).collect()
}
fn destroyed_brushes(candidates:&[BreakableBrush],frame:&Value)->std::collections::HashSet<usize>{
    let mut destroyed=std::collections::HashSet::new();
    if frame["matchMapCrc"]!=true{return destroyed;}
    let Some(events)=frame["breakEvents"].as_array()else{return destroyed;};
    for event in events.iter().take(256){
        if event["kind"]!="breakModel"{continue;}
        let (Some(center),Some(extent))=(vec3(&event["origin"]).map(Vec3::from),vec3(&event["size"]).map(Vec3::from))else{continue;};
        if !center.is_finite()||!extent.is_finite()||extent.min_element()<=0.{continue;}
        let mut matches=candidates.iter().filter(|b|(center-b.center).abs().max_element()<=2.&&
            // GoldSrc expands the server break bounds by one unit on each side.
            (extent-b.extent).abs().max_element()<=3.&&b.gib.as_ref().is_none_or(|g|event["model"].as_str().is_some_and(|s|g.eq_ignore_ascii_case(s))));
        if let Some(b)=matches.next(){if matches.next().is_none(){destroyed.insert(b.model);}}
    }
    destroyed
}
#[cfg(test)]
#[test]
fn breakable_match_requires_unique_geometry_and_verified_map(){
    let a=BreakableBrush{model:1,center:Vec3::ZERO,extent:Vec3::splat(64.),gib:Some("models/gibs.mdl".into())};
    let mut frame=serde_json::json!({"matchMapCrc":true,"breakEvents":[{"kind":"breakModel","origin":[0,0,0],"size":[66,66,66],"model":"models/gibs.mdl"}]});
    assert!(destroyed_brushes(&[a],&frame).contains(&1));
    let a=BreakableBrush{model:1,center:Vec3::ZERO,extent:Vec3::splat(64.),gib:None};
    let b=BreakableBrush{model:2,center:Vec3::ZERO,extent:Vec3::splat(64.),gib:None};
    assert!(destroyed_brushes(&[a,b],&frame).is_empty());
    let a=BreakableBrush{model:1,center:Vec3::ZERO,extent:Vec3::splat(64.),gib:None};
    frame["matchMapCrc"]=false.into();assert!(destroyed_brushes(&[a],&frame).is_empty());
}

fn load_map(name: &str, data: &[u8], wad: Vec<u8>, sky: Array) -> Result<MapAssets, JsValue> {
    if data.len() > 64 * 1024 * 1024 || wad.len() > 64 * 1024 * 1024 {
        return Err(err("Map asset exceeds 64 MiB"));
    }
    let bsp = Bsp::parse(data).map_err(err)?;
    let entities = entities::parse(&bsp.entities).map_err(err)?;
    let w = if wad.is_empty() {
        None
    } else {
        Some(Wad::parse(wad).map_err(err)?)
    };
    let textures = bsp
        .textures
        .iter()
        .map(|t| {
            let t = t.as_ref()?;
            if t.data.is_some() {
                Some(t.clone())
            } else {
                w.as_ref()?.miptex(&t.name)?.ok()
            }
        })
        .collect();
    let sky = if sky.length() == 6 {
        let mut faces = Vec::new();
        for v in sky.iter() {
            let bytes = Uint8Array::new(&v).to_vec();
            if bytes.len() > 4 * 1024 * 1024 {
                return Err(err("Sky face exceeds 4 MiB"));
            }
            let decoder = image::load_from_memory_with_format(&bytes, image::ImageFormat::Tga)
                .map_err(err)?
                .into_rgba8();
            let (width, height) = decoder.dimensions();
            if width > 2048 || height > 2048 {
                return Err(err("Sky dimensions are too large"));
            }
            let mut pixels = decoder.into_raw();
            for rgba in pixels.chunks_exact_mut(4) {
                rgba[3] = 255;
            }
            faces.push(RgbaImage {
                width,
                height,
                pixels,
            });
        }
        let faces = faces
            .try_into()
            .map_err(|_| err("Sky requires six faces"))?;
        Some(SkyBox {
            name: name.into(),
            faces,
        })
    } else {
        None
    };
    Ok(MapAssets {
        name: name.into(),
        bsp,
        entities,
        textures,
        sky,
    })
}
fn vec3(v: &Value) -> Option<[f32; 3]> {
    let a = v.as_array()?;
    if a.len() != 3 {
        return None;
    }
    let r = [
        a[0].as_f64()? as f32,
        a[1].as_f64()? as f32,
        a[2].as_f64()? as f32,
    ];
    r.iter()
        .all(|n| n.is_finite() && n.abs() < 1e6)
        .then_some(r)
}

/// Only an explicitly identified living local POV has the recorder's input.
fn is_living_local_pov(local:&Value,camera_player:Option<u64>)->bool {
    let Some(slot)=local["slot"].as_u64().filter(|n|(1..=32).contains(n))else{return false;};
    camera_player==Some(slot)&&local["spectator"]==false&&local["intermission"]==false
        &&local["health"].as_i64().is_some_and(|h|h>0)
        &&local["observerMode"].as_i64().is_none_or(|m|m==0)
        &&matches!(local["cameraPlayerSource"].as_str(),Some("recordedLocalPlayer"|"recordedViewEntity"))
}
fn local_refdef_punch(local:&Value,camera_player:Option<u64>)->Option<Vec3>{
    if !is_living_local_pov(local,camera_player){return None;}
    vec3(&local["refdefPunch"]).filter(|p|p.iter().all(|v|v.abs()<=45.)).map(Vec3::from)
}
/// cl_viewangles is the recorded pre-shake client view, not physical mouse input.
/// Reject missing/implausible values rather than invent an input sample.
fn local_client_angles(local:&Value,refdef:Vec3)->Option<Vec3>{
    let a=Vec3::from(vec3(&local["clientAngles"])?);
    let d=(a-refdef).to_array().map(|x|(x+180.).rem_euclid(360.)-180.);
    (a.x.abs()<=90.1&&a.z.abs()<=45.&&d.iter().all(|x|x.abs()<=90.)).then_some(a)
}
/// Raw simulated eye removes positional bob and applied screen shake while
/// preserving player movement/duck height. Bound proximity to the real refdef.
fn local_simulation_eye(local:&Value,refdef:Vec3)->Option<Vec3>{
    let height=Vec3::from(vec3(&local["viewHeight"])?);
    let sim=Vec3::from(vec3(&local["simulationOrigin"])?);
    let eye=sim+height+Vec3::splat(0.03125);
    (height.abs().max_element()<=64.&&eye.distance(refdef)<=64.).then_some(eye)
}

/// Smooth only the recorded animation fraction between matching samples. Do not
/// cross sequence changes or interpolate through a non-looping restart.
fn recorded_anim_frame(model: &StudioModel, p: &Value, sequence: i32) -> f32 {
    let start = p["frame"].as_f64().unwrap_or_default() as f32;
    let Some(seq) = usize::try_from(sequence)
        .ok()
        .and_then(|i| model.sequences.get(i))
    else {
        return start;
    };
    let Some(end) = p["animationTarget"]["nextFrame"].as_f64().map(|f| f as f32) else {
        return start;
    };
    let fraction = p["animationTarget"]["fraction"]
        .as_f64()
        .unwrap_or(0.)
        .clamp(0., 1.) as f32;
    if !(0.0..=256.).contains(&start) || !(0.0..=256.).contains(&end) {
        return start;
    }
    let mut delta = end - start;
    if delta < -128. && seq.flags & gs_studio::model::STUDIO_LOOPING != 0 {
        delta += 256.;
    }
    if !(0.0..=128.).contains(&delta) {
        return start;
    }
    let v = start + delta * fraction;
    if seq.flags & gs_studio::model::STUDIO_LOOPING != 0 {
        v.rem_euclid(256.)
    } else {
        v.min(255.)
    }
}


// A sound can establish a melee action, not the original client RNG or the
// input button. Look up the stock model's labels instead of applying indices
// to an incompatible custom model. Unknown/shared cues get a generic melee
// gesture, never a claimed primary or secondary attack.
// Stock viewmodels name their native deployment sequences "draw",
// "draw_unsil" or "deploy". A custom model without such a sequence stays
// untouched rather than being assigned a made-up stock index.
fn deploy_label(label:&str)->bool{
    let l=label.to_ascii_lowercase();l=="deploy"||l.starts_with("draw")
}
fn un_silenced_hint(model:&StudioModel,hint:Option<i32>)->bool{
    hint.and_then(|seq|usize::try_from(seq).ok()).and_then(|seq|model.sequences.get(seq))
        .map_or(true,|s|{let l=s.label.to_ascii_lowercase();l.ends_with("_unsil")||l=="detach_silencer"})
}
fn deploy_sequence(model:&StudioModel,hint:Option<i32>)->Option<usize>{
    if let Some(seq)=hint.and_then(|s|usize::try_from(s).ok()).filter(|&s|model.sequences.get(s).is_some_and(|d|deploy_label(&d.label))){return Some(seq);}
    let exact=|label:&str|model.sequences.iter().position(|s|s.label.eq_ignore_ascii_case(label));
    if un_silenced_hint(model,hint){if let Some(seq)=exact("draw_unsil"){return Some(seq);}}
    exact("draw").or_else(||exact("deploy")).or_else(||model.sequences.iter().position(|s|deploy_label(&s.label)))
}
fn deploy_pose(model:&StudioModel,time:f64,at:Option<f64>,hint:Option<i32>,body:i32)->Option<(i32,f32,i32)>{
    let elapsed=(time-at?)as f32;
    let seq=deploy_sequence(model,hint)?;
    let desc=&model.sequences[seq];
    if desc.numframes<=1||!desc.fps.is_finite()||desc.fps<=0.{return None;}
    let duration=(desc.numframes-1)as f32/desc.fps;
    if !(0. ..=duration).contains(&elapsed){return None;}
    Some((seq as i32,(elapsed/duration*256.).clamp(0.,255.),body))
}
fn knife_sound_pose(model:&StudioModel,event:&Value,now:f64)->Option<(i32,f32,i32)> {
    if event["source"]!="recordedKnifeSound" || event["weapon"]!="knife" { return None; }
    let label=match event["knifeAttack"].as_str()? {
        "stab"=>"stab",
        "swing"|"unknown"=>if event["variant"].as_i64()==Some(1) {"midslash2"}else{"midslash1"},
        _=>return None,
    };
    let seq=model.sequences.iter().position(|s|s.label.eq_ignore_ascii_case(label))?;
    let desc=&model.sequences[seq];
    if desc.numframes<=1||!desc.fps.is_finite()||desc.fps<=0. {return None;}
    let elapsed=(now-event["time"].as_f64()?)as f32;
    let duration=(desc.numframes-1)as f32/desc.fps;
    if !(0. ..=duration).contains(&elapsed) {return None;}
    Some((seq as i32,(elapsed/duration*256.).clamp(0.,255.),2))
}

// The server uses PLAYER_ATTACK1 for both knife actions. Preserve recorded
// entity shoot sequences and their fractions; reconstruct the same generic
// player gesture only when an original cue exists but the transmitted pose
// is still the corresponding knife aim sequence.
fn knife_player_pose(model:&StudioModel,p:&Value,now:f64)->Option<(i32,f32)> {
    if p["weapon"].as_str() != Some("models/p_knife.mdl") || p["solid"].as_i64()==Some(0) ||
       p["health"].as_i64().is_some_and(|h|h<=0) {return None;}
    let event=&p["viewEvent"];
    if event["weapon"]!="knife" {return None;}
    if event["source"]=="recordedKnifeSound" {
        if !matches!(event["knifeAttack"].as_str(),Some("swing"|"stab"|"unknown")) {return None;}
    } else if !matches!(event["sequence"].as_i64(),Some(1|2|4|5|6|7)) {return None;}
    let current=model.sequences.get(usize::try_from(p["sequence"].as_i64()?).ok()?)?;
    let label=if current.label.eq_ignore_ascii_case("crouch_aim_knife") {"crouch_shoot_knife"}
        else if current.label.eq_ignore_ascii_case("ref_aim_knife") {"ref_shoot_knife"}
        else {return None;};
    let seq=model.sequences.iter().position(|s|s.label.eq_ignore_ascii_case(label))?;
    let desc=&model.sequences[seq];
    if desc.numframes<=1||!desc.fps.is_finite()||desc.fps<=0. {return None;}
    let duration=(desc.numframes-1)as f32/desc.fps;
    let elapsed=(now-event["time"].as_f64()?)as f32;
    // Stop at the native model's sequence duration; a newer cue or a change
    // away from knife aim also terminates this presentation-only fallback.
    if !(0. ..=duration).contains(&elapsed) {return None;}
    Some((seq as i32,(elapsed/duration*256.).clamp(0.,255.)))
}

enum BrowserCanvas {
    Html(HtmlCanvasElement),
    Offscreen(OffscreenCanvas),
}
impl BrowserCanvas {
    fn width(&self) -> u32 {
        match self { Self::Html(c) => c.width(), Self::Offscreen(c) => c.width() }
    }
    fn height(&self) -> u32 {
        match self { Self::Html(c) => c.height(), Self::Offscreen(c) => c.height() }
    }
    fn resize(&self, width: u32, height: u32) {
        if width != self.width() {
            match self { Self::Html(c) => c.set_width(width), Self::Offscreen(c) => c.set_width(width) }
        }
        if height != self.height() {
            match self { Self::Html(c) => c.set_height(height), Self::Offscreen(c) => c.set_height(height) }
        }
    }
    fn target(&self) -> wgpu::SurfaceTarget<'static> {
        match self {
            Self::Html(c) => wgpu::SurfaceTarget::Canvas(c.clone()),
            Self::Offscreen(c) => wgpu::SurfaceTarget::OffscreenCanvas(c.clone()),
        }
    }
}
fn spray_digest(s:&str)->Option<[u8;16]>{
    if s.len()!=32||!s.bytes().all(|b|b.is_ascii_hexdigit()){return None;}
    let mut hash=[0u8;16];
    for (i,b) in hash.iter_mut().enumerate(){*b=u8::from_str_radix(s.get(i*2..i*2+2)?,16).ok()?;}
    Some(hash)
}

#[wasm_bindgen]
pub struct BrowserRenderer {
    canvas: BrowserCanvas,
    surface: wgpu::Surface<'static>,
    gpu: Gpu,
    config: wgpu::SurfaceConfiguration,
    renderer: Renderer,
    scene: Scene,
    initial_brushes: Vec<BrushInstance>,
    breakables: Vec<BreakableBrush>,
    invisible_brush_models: std::collections::HashSet<usize>,
    spatial: gs_world::World,
    model_visibility: i32,
    shadow_lift: f32,
    view_animation: Option<(i32, f32, bool)>,
    camera_pose: Value,
    samples: u32,
    right_hand: bool,
    models: HashMap<String, (Arc<StudioModel>, StudioHandle)>,
    sprites: replay_effects::Sprites,
    tracer_dot: gs_render::SpriteHandle,
    decal_names: std::collections::HashSet<String>,
    decal_state: Value,
    estimated_decal_polygons: usize,
    verified_sprays: HashMap<[u8;16],gs_formats::miptex::MipTex>,
    manual_sprays: HashMap<usize,([u8;16],gs_formats::miptex::MipTex)>,
    spray_stats: Value,
    hd_sources: Vec<Option<(String,u32,u32,Option<Vec<bool>>)>>,
    hd_sky: Option<(u32,u32)>,
    hd_active: HashMap<usize,usize>,
}
#[wasm_bindgen]
impl BrowserRenderer {
    pub async fn create(
        canvas: JsValue,
        name: String,
        bsp: Vec<u8>,
        wad: Vec<u8>,
        sky: Array,
        backend: String,
        requested_samples: u32,
    ) -> Result<BrowserRenderer, JsValue> {
        let canvas = if let Some(c) = canvas.dyn_ref::<OffscreenCanvas>() {
            BrowserCanvas::Offscreen(c.clone())
        } else if let Some(c) = canvas.dyn_ref::<HtmlCanvasElement>() {
            BrowserCanvas::Html(c.clone())
        } else {
            return Err(err("Unsupported render canvas"));
        };
        let map = load_map(&name, &bsp, wad, sky)?;
        let mut descriptor = wgpu::InstanceDescriptor::new_without_display_handle();
        descriptor.backends = match backend.as_str() {
            "webgpu" => wgpu::Backends::BROWSER_WEBGPU,
            "webgl2" if cfg!(feature = "webgl-fallback") => wgpu::Backends::GL,
            _ => return Err(err("Requested browser GPU backend not built")),
        };
        let instance = wgpu::Instance::new(descriptor);
        let surface = instance
            .create_surface(canvas.target())
            .map_err(err)?;
        // Browser renderer needs no native plugin/storage/compute features. A WebGL 2
        // device has zero storage/compute limits, so never request desktop defaults.
        let gpu = if backend == "webgl2" {
            let adapter = instance
                .request_adapter(&wgpu::RequestAdapterOptions {
                    power_preference: wgpu::PowerPreference::HighPerformance,
                    force_fallback_adapter: false,
                    compatible_surface: Some(&surface),
                    apply_limit_buckets: false,
                })
                .await
                .map_err(err)?;
            let limits = wgpu::Limits::downlevel_webgl2_defaults()
                .using_resolution(adapter.limits())
                .using_alignment(adapter.limits());
            let (device, queue) = adapter
                .request_device(&wgpu::DeviceDescriptor {
                    label: Some("gs-render WebGL 2"),
                    required_features: wgpu::Features::empty(),
                    required_limits: limits,
                    ..Default::default()
                })
                .await
                .map_err(err)?;
            Gpu {
                instance,
                adapter,
                device,
                queue,
            }
        } else {
            Gpu::new(instance, Some(&surface), &[]).await.map_err(err)?
        };
        let size = (canvas.width().max(1), canvas.height().max(1));
        let mut config = surface
            .get_default_config(&gpu.adapter, size.0, size.1)
            .ok_or_else(|| err("Canvas surface is unavailable"))?;
        config.format = surface
            .get_capabilities(&gpu.adapter)
            .formats
            .into_iter()
            .find(|f| {
                matches!(
                    f,
                    wgpu::TextureFormat::Bgra8Unorm | wgpu::TextureFormat::Rgba8Unorm
                )
            })
            .ok_or_else(|| err("No linear 8-bit canvas format"))?;
        config.present_mode = wgpu::PresentMode::AutoVsync;
        surface.configure(&gpu.device, &config);
        let color = gpu.adapter.get_texture_format_features(config.format).flags;
        let depth = gpu.adapter.get_texture_format_features(wgpu::TextureFormat::Depth32Float).flags;
        let samples = if requested_samples >= 4
            && color.sample_count_supported(4)
            && color.contains(wgpu::TextureFormatFeatureFlags::MULTISAMPLE_RESOLVE)
            && depth.sample_count_supported(4) { 4 } else { 1 };
        let mut renderer = Renderer::new(&gpu.device, &gpu.queue, config.format, samples);
        renderer.set_gamma(gs_render::gamma::GammaSettings {
            brightness: 1.0,
            ..Default::default()
        });
        renderer.load_map(&map).map_err(err)?;
        // Keep the native texture-upload gamma and set brighter replay
        // lightmaps after loading, just as the interactive gamma control does.
        renderer.set_gamma(gs_render::gamma::GammaSettings {
            gamma: 2.7,
            brightness: 1.5,
            ..Default::default()
        });
        let tracer_dot = renderer.upload_tiles("replay_tracer_dot_approximation", &[(1, 1, vec![255; 4])]);
        let initial_brushes = brush_instances(&map.entities);
        let breakables=breakable_brushes(&map.entities,&map.bsp);
        let invisible_brush_models=map.entities.iter().filter(|e|invisible_brush(e)).filter_map(|e|e.brush_model()).collect();
        let scene = Scene {
            brushes: initial_brushes.clone(),
            ..Default::default()
        };
        let spatial = gs_world::World::from_bsp(&map.bsp);
        let hd_sources=map.textures.iter().map(|t|t.as_ref().and_then(|t|t.data.as_ref().map(|d|(t.name.clone(),t.width,t.height,t.is_masked().then(|| d.mips[0].iter().map(|&i|i==255).collect()))))).collect();
        let hd_sky=map.sky.as_ref().map(|s|(s.faces[0].width,s.faces[0].height));
        Ok(Self {
            canvas,
            surface,
            gpu,
            config,
            renderer,
            scene,
            initial_brushes,
            breakables,
            invisible_brush_models,
            spatial,
            model_visibility: 48,
            shadow_lift: 0.75,
            view_animation: None,
            camera_pose: Value::Null,
            samples,
            right_hand: true,
            models: HashMap::new(),
            sprites: HashMap::new(),
            tracer_dot,
            decal_names: std::collections::HashSet::new(),
            decal_state: Value::Null,
            estimated_decal_polygons: 0,
            verified_sprays: HashMap::new(),
            manual_sprays: HashMap::new(),
            spray_stats: Value::Null,
            hd_sources,hd_sky,hd_active:HashMap::new(),
        })
    }
    pub fn resize(&self, width: u32, height: u32) {
        self.canvas.resize(width.max(1), height.max(1));
    }
    pub fn backend(&self) -> String {
        match self.gpu.adapter.get_info().backend {
            wgpu::Backend::BrowserWebGpu => "webgpu".into(),
            wgpu::Backend::Gl => "webgl2".into(),
            b => format!("{b:?}"),
        }
    }
    pub fn samples(&self) -> u32 { self.samples }
    pub fn camera_pose(&self) -> String { self.camera_pose.to_string() }
    pub fn view_animation(&self) -> String {
        self.view_animation
            .map(|(seq, frame, firing)| {
                serde_json::json!({"sequence":seq,"frame":frame,"event":firing}).to_string()
            })
            .unwrap_or("null".into())
    }
    pub fn set_right_hand(&mut self, value: bool) {
        self.right_hand = value;
    }
    pub fn set_model_visibility(&mut self, value: i32) {
        self.model_visibility = value.clamp(0, 128);
    }
    pub fn set_shadow_lift(&mut self, value: f32) {
        self.shadow_lift = if value.is_finite() { value.clamp(0., 1.) } else { 0.75 };
    }
    pub fn set_gamma(&mut self, gamma: f32, brightness: f32) {
        let settings = gs_render::gamma::GammaSettings {
            gamma: gamma.clamp(1.8, 3.),
            brightness: brightness.clamp(0., 2.),
            ..Default::default()
        };
        self.renderer.set_gamma(settings);
    }
    /// Match only hashes actually recorded by the DEM. The user's local HPAK
    /// stays in the browser, and unrelated cached logo images are never decoded.
    pub fn hd_replace_texture(&mut self,index:usize,name:&str,source_width:u32,source_height:u32,width:u32,height:u32,bytes:Vec<u8>)->Result<(),JsValue> {
        let Some(Some((expected,w,h,mask)))=self.hd_sources.get(index) else {return Err(err("HD source texture absent"));};
        let size=usize::try_from(u64::from(width)*u64::from(height)*4).map_err(err)?;
        if !expected.eq_ignore_ascii_case(name)||*w!=source_width||*h!=source_height||width!=source_width.saturating_mul(4)||height!=source_height.saturating_mul(4)||width==0||height==0||width>2048||height>2048||bytes.len()!=size {
            return Err(err("HD texture dimensions/name mismatch"));
        }
        // Cutouts retain exact binary alpha in the offline pack. Opaque textures must stay opaque.
        if bytes.chunks_exact(4).enumerate().any(|(i,p)|{
            let original=(i/(width as usize)/4)*(source_width as usize)+(i%(width as usize))/4;
            let transparent=mask.as_ref().and_then(|m|m.get(original)).copied().unwrap_or(false);
            p[3]!=if transparent{0}else{255}
        }){return Err(err("HD texture alpha mask mismatch"));}
        let existing=self.hd_active.get(&index).copied().unwrap_or(0);
        if self.hd_active.values().sum::<usize>().saturating_sub(existing).saturating_add(size)>192*1024*1024{return Err(err("HD texture budget exceeded"));}
        if !self.renderer.replace_world_texture_reversible(index,&RgbaImage{width,height,pixels:bytes}){return Err(err("HD texture GPU upload rejected"));}
        self.hd_active.insert(index,size);
        Ok(())
    }
    pub fn hd_replace_sky(&mut self,source_width:u32,source_height:u32,width:u32,height:u32,faces:Array)->Result<(),JsValue>{
        if self.hd_sky!=Some((source_width,source_height))||width!=source_width.saturating_mul(4)||height!=source_height.saturating_mul(4)||width!=height||width==0||width>2048||faces.length()!=6{return Err(err("HD sky source/dimensions mismatch"));}
        let size=(width as usize)*(height as usize)*4;
        if self.hd_active.values().sum::<usize>().saturating_add(size*6)>192*1024*1024{return Err(err("HD sky budget exceeded"));}
        let mut images=Vec::new();
        for f in faces.iter(){let data=Uint8Array::new(&f).to_vec();if data.len()!=size||data.chunks_exact(4).any(|p|p[3]!=255){return Err(err("HD sky bytes invalid"));}images.push(RgbaImage{width,height,pixels:data});}
        let images:[RgbaImage;6]=images.try_into().map_err(|_|err("HD sky requires six images"))?;
        if !self.renderer.replace_sky_reversible(&images){return Err(err("HD sky GPU upload rejected"));}
        self.hd_active.insert(usize::MAX,size*6);
        Ok(())
    }
    pub fn hd_restore(&mut self){self.renderer.restore_world_images();self.hd_active.clear();}

    pub fn add_spray_archive(&mut self,bytes:Vec<u8>,hashes:&str)->Result<String,JsValue>{
        use md5::{Digest,Md5};
        if hashes.len()>131072{return Err(err("Too many requested spray hashes"));}
        let hashes:Vec<String>=serde_json::from_str(hashes).map_err(err)?;
        let required:std::collections::HashSet<[u8;16]>=hashes.iter().take(1024).filter_map(|s|spray_digest(s)).collect();
        let logos=gs_formats::custom_logo::hpak_logos(&bytes,&required).map_err(err)?;
        for (hash,data) in logos{
            let actual:[u8;16]=Md5::digest(data).into();
            if actual==hash&&self.verified_sprays.len()<256{
                if let Some(texture)=gs_formats::custom_logo::decal_texture(data){
                    self.verified_sprays.insert(hash,texture);
                }
            }
        }
        let matched=required.iter().filter(|h|self.verified_sprays.contains_key(*h)).count();
        self.decal_state=Value::Null;
        Ok(serde_json::json!({"requested":required.len(),"matched":matched}).to_string())
    }
    /// Explicit, unverified per-slot replacement for a replay with no logo bytes.
    pub fn add_spray_wad(&mut self,slot:u32,bytes:Vec<u8>)->Result<String,JsValue>{
        use md5::{Digest,Md5};
        if !(1..=32).contains(&slot){return Err(err("Choose player slot 1–32"));}
        let texture=gs_formats::custom_logo::decal_texture(&bytes).ok_or_else(||err("Invalid GoldSrc tempdecal.wad"))?;
        let hash:[u8;16]=Md5::digest(&bytes).into();
        let info=serde_json::json!({"width":texture.width,"height":texture.height,"hash":hash.iter().map(|b|format!("{b:02x}")).collect::<String>()});
        self.manual_sprays.insert(slot as usize-1,(hash,texture));
        self.decal_state=Value::Null;
        Ok(info.to_string())
    }
    pub fn remove_spray_wad(&mut self,slot:u32){
        if (1..=32).contains(&slot){
            self.manual_sprays.remove(&(slot as usize-1));
            self.renderer.remove_custom_decals(slot as usize-1);
            self.decal_state=Value::Null;
        }
    }
    pub fn add_model(&mut self, name: String, bytes: Vec<u8>) -> Result<(), JsValue> {
        if name=="wads/decals.wad" {
            if bytes.len()>4*1024*1024 {return Err(err("Decal WAD exceeds 4 MiB"));}
            let wad=gs_formats::wad::Wad::parse(bytes).map_err(err)?;
            let mut merged=gs_render::decal::DecalWad::default();merged.merge(&wad);
            self.decal_names=merged.entries.iter().filter(|e|e.texture.is_some()).map(|e|e.name.clone()).collect();
            self.renderer.set_decal_wad(merged); self.decal_state=Value::Null;self.estimated_decal_polygons=0;self.spray_stats=Value::Null;return Ok(());
        }
        if name.ends_with(".spr") {
            return replay_effects::upload(&mut self.renderer, &mut self.sprites, name, bytes);
        }
        if self.models.contains_key(&name) {
            return Ok(());
        }
        if bytes.len() > 16 * 1024 * 1024 {
            return Err(err("Model exceeds 16 MiB"));
        }
        let model = StudioModel::parse(Arc::<[u8]>::from(bytes)).map_err(err)?;
        if model.needs_texture_model() {
            return Err(err("External model textures are not loaded"));
        }
        let model = Arc::new(model);
        let handle = self.renderer.upload_studio(model.clone());
        self.models.insert(name, (model, handle));
        Ok(())
    }
    /// Present one decoded replay frame. Positions and animation fields are recorded data;
    /// incomplete gait reconstruction is intentionally not claimed as client parity.
    pub fn draw(
        &mut self,
        frame_json: &str,
        slot: u32,
        third_person: bool,
    ) -> Result<u32, JsValue> {
        self.view_animation = None;
        self.camera_pose = Value::Null;
        let frame: Value = serde_json::from_str(frame_json).map_err(err)?;
        let players = frame["players"]
            .as_array()
            .ok_or_else(|| err("No decoded player list"))?;
        // The browser may supply a camera explicitly decoded from recorded
        // director metadata. It is an observer pose, never a player or weapon.
        let director=&frame["directorCamera"];
        let director_pose=vec3(&director["origin"]).zip(vec3(&director["angles"]))
            .zip(director["fov"].as_f64().filter(|v|*v>=1.&&*v<180.))
            .filter(|((origin,angles),_)|origin.iter().chain(angles.iter()).all(|v|v.is_finite()&&v.abs()<1e6));
        let third_person=third_person||director_pose.is_some();
        let director_target=serde_json::json!({"origin":director["origin"],"angles":director["angles"],"slot":0,"solid":0});
        let local = &frame["pov"];
        let recorded_pov = !third_person
            && local["slot"].as_u64().is_some_and(|id| slot == 0 || id == u64::from(slot))
            && vec3(&local["origin"]).is_some()
            && vec3(&local["angles"]).is_some();
        // An in-eye spectator sees another player's eyes while the recorded
        // refdef viewentity may still be the original recording client.
        // Explicit null denotes a non-player camera, not an unknown fallback.
        let camera_player = if local.get("cameraPlayer").is_some() {
            local["cameraPlayer"].as_u64().filter(|v|*v>0)
        } else {
            local["viewEntity"].as_u64().filter(|v|*v>0).or_else(||local["slot"].as_u64())
        };
        let fallback_target = serde_json::json!({"slot":local["cameraPlayer"].as_u64().or_else(||local["slot"].as_u64()),"origin":local["origin"],
            "angles":local["angles"],"health":local["health"],"solid":2});
        let target = if director_pose.is_some(){&director_target} else if recorded_pov {
            players.iter().find(|p| camera_player.is_some() && p["slot"].as_u64()==camera_player).unwrap_or(&fallback_target)
        } else if slot == 0 {
            match players.first() { Some(p)=>p, None=>return Ok(0) }
        } else {
            match players.iter().find(|p| p["slot"].as_u64()==Some(u64::from(slot))) { Some(p)=>p, None=>return Ok(0) }
        };
        let origin = vec3(&target["origin"]).ok_or_else(|| err("Missing player origin"))?;
        let angles = vec3(&target["angles"]).unwrap_or([0.; 3]);
        let spectator_eye=recorded_pov&&camera_player.is_some()&&camera_player!=local["slot"].as_u64();
        let alive = if spectator_eye {
            // The recorder may be dead; the observed camera's player is alive.
            target["health"].as_i64().is_none_or(|h|h>0) && target["solid"].as_i64().is_none_or(|solid|solid!=0)
        } else if recorded_pov { local["health"].as_i64().is_none_or(|h|h>0) }
            else { target["solid"].as_i64().is_none_or(|solid|solid!=0) };
        let height = if !alive {-8.} else if target["hull"].as_i64()==Some(1) {12.} else {17.};
        let mut origin = Vec3::from(origin) + Vec3::Z*height;
        let model_pitch = (angles[0]+180.).rem_euclid(360.)-180.;
        let pitch=(-3.*model_pitch).clamp(-89.,89.);
        let mut view_angles=Vec3::new(pitch,angles[1],if alive {angles[2]} else {80.});
        if recorded_pov {
            origin = Vec3::from(vec3(&local["origin"]).unwrap());
            view_angles = Vec3::from(vec3(&local["angles"]).unwrap());
        }
        // Native V_CalcNormalRefdef positions/orients the weapon from
        // the input angles before adding punch to the eye's view angles.
        let input_view_angles=view_angles;
        let original_eye=origin;
        let stable_aim=frame["replayPunch"]==false&&!third_person&&alive;
        let recorded_punch=if recorded_pov{local_refdef_punch(local,camera_player)}else{None};
        let removed_punch=recorded_punch.filter(|_|stable_aim);
        let own=recorded_pov&&is_living_local_pov(local,camera_player);
        let clean_client=if stable_aim&&own{local_client_angles(local,input_view_angles)}else{None};
        let clean_eye=if stable_aim&&own{local_simulation_eye(local,original_eye)}else{None};
        // A remote observer's refdef cannot supply the recorder's input for
        // that other player. Use an actual recorded target model only if it exists.
        let clean_remote=stable_aim&&spectator_eye&&players.iter().any(|p|camera_player.is_some()&&p["slot"].as_u64()==camera_player&&vec3(&p["origin"]).is_some()&&vec3(&p["angles"]).is_some()&&p["solid"].as_i64().is_some_and(|n|n!=0));
        if let Some(a)=clean_client{view_angles=a;}
        else if let Some(punch)=removed_punch{view_angles-=punch;}
        else if clean_remote||stable_aim&&!recorded_pov{view_angles=Vec3::new(pitch,angles[1],0.);}
        if let Some(eye)=clean_eye{origin=eye;}
        else if clean_remote{origin=Vec3::from(vec3(&target["origin"]).unwrap())+Vec3::Z*height;}
        // HLTV only records event offsets, not continuous spectator punch.
        let mut replay_punch=Vec3::ZERO;
        if !recorded_pov&&!third_person&&alive&&frame["replayPunch"]!=false {
            let event=&target["viewEvent"];
            if event["fire"]==true {
                let t=frame["time"].as_f64().unwrap_or_default();
                if let Some(at)=event["time"].as_f64(){
                    let age=(t-at)as f32;
                    if (0. ..=0.24).contains(&age) {
                        let raw=vec3(&event["viewPunch"]).map(Vec3::from).unwrap_or(Vec3::ZERO);
                        let kick=if raw.length_squared()<0.01{Vec3::new(-1.1,0.,0.)}else{raw.clamp(Vec3::splat(-5.),Vec3::splat(5.))};
                        replay_punch=kick*(1.-age/0.24).powi(2);
                        view_angles+=replay_punch;
                    }
                }
            }
        }
        if let Some(((pos,ang),_))=director_pose {
            origin=Vec3::from(pos);view_angles=Vec3::from(ang);
        }else if third_person {
            view_angles = Vec3::new(12., angles[1], 0.);
            let (forward, _, _) = gs_render::camera::angle_vectors(view_angles);
            let desired = origin - forward * 70.;
            if let Some(hull) = self.spatial.hull(0, 0) {
                let trace = hull.trace(
                    origin.to_array(),
                    desired.to_array(),
                    desired.to_array(),
                    gs_world::Variant::Sv,
                );
                if !trace.startsolid {
                    origin = Vec3::from(trace.endpos)
                        + if trace.fraction < 1. {
                            forward * 4.
                        } else {
                            Vec3::ZERO
                        };
                }
            }
        }
        let mut view = View::new(origin, view_angles);
        view.shadow_lift = self.shadow_lift;
        view.time = frame["time"].as_f64().unwrap_or_default();
        let estimated_eye=!recorded_pov&&!third_person&&alive;
        let bob_elapsed=target["gait"]["bobElapsed"].as_f64().filter(|v|v.is_finite()&&*v>=0.);
        let bob=if estimated_eye&&frame["replayBob"]==true {
            let velocity=vec3(&target["gait"]["viewVelocity"]).or_else(||vec3(&target["velocity"])).unwrap_or([0.;3]);
            bob_elapsed.map_or(0.,|elapsed|gs_render::camera::replay_weapon_bob(elapsed,velocity))
        }else{0.};
        // The exact recorded refdef already contains the original client
        // offsets, including bob. Only reconstructed HLTV/other-player
        // in-eye cameras receive the native nudge/estimated vertical term.
        let camera_bob=if stable_aim{0.}else{bob};
        if estimated_eye{view.origin+=gs_render::camera::replay_bob_camera_offset(camera_bob);}
        let lighting = &frame["lighting"];
        if let Some(patterns) = lighting["patterns"].as_array() {
            let styles = patterns
                .iter()
                .take(64)
                .map(|p| p.as_str().unwrap_or_default().to_owned())
                .collect::<Vec<_>>();
            view.light_styles = gs_render::lightmap::animate_styles(&styles, view.time);
        }
        let sky_color = vec3(&lighting["skyColor"]).unwrap_or([0.; 3]);
        let sky_vec = vec3(&lighting["skyVec"]).unwrap_or([0.; 3]);
        if let Some(z) = lighting["zmax"]
            .as_f64()
            .filter(|z| *z >= 64. && *z <= 65536.)
        {
            view.zfar = z as f32;
        }
        if let Some(w) = lighting["waveHeight"].as_f64().filter(|w| w.abs() <= 256.) {
            view.wave_height = w as f32;
        }
        if let Some((_,fov))=director_pose{view.fov=fov as f32;}else if !third_person {
            if let Some(fov) = (if recorded_pov {&local["fov"]} else {&target["fov"]}).as_f64().filter(|v| *v >= 1. && *v <= 179.) {
                view.fov = fov as f32;
            }
        }
        if recorded_pov { view.fog.underwater = local["waterlevel"].as_i64().is_some_and(|v|v>2); }
        // Keep the recording's weapon/optic state independent of observer
        // magnification. All world-space draws and projected overlay geometry
        // use the new projection, not a rescaled low-resolution framebuffer.
        let recorded_fov=view.fov;
        let viewport_zoom=frame["replayViewportZoom"].as_f64().filter(|z|z.is_finite()).unwrap_or(1.).clamp(1.,6.) as f32;
        let in_eye=!third_person&&alive&&(!recorded_pov||camera_player.is_some()&&local["intermission"]!=true);
        let base_fov=gs_render::camera::replay_first_person_fov(recorded_fov,frame["replayFirstPersonFov"].as_f64().map(|f|f as f32),in_eye);
        view.fov=gs_render::camera::replay_zoom_fov(base_fov,viewport_zoom);
        self.camera_pose=serde_json::json!({"origin":view.origin.to_array(),"angles":view.angles.to_array(),
            "fov":recorded_fov,"baseProjectionFov":base_fov,"projectionFov":view.fov,"viewportZoom":viewport_zoom,"recorded":recorded_pov,"gunOrigin":null,"bob":bob,"punch":replay_punch.to_array(),"punchSource":if clean_client.is_some(){"recordedClientAngles"}else if clean_remote{"recordedObserverModelAngles"}else if removed_punch.is_some(){"recordedRefdefPunchRemoved"}else if recorded_pov{"recordedRefdef"}else if replay_punch.length_squared()>0.{"eventVisualEstimate"}else{"none"},
            "recordedPunch":recorded_punch.map(|p|p.to_array()),"removedPunch":removed_punch.map(|p|p.to_array()),"stableAim":stable_aim,"eyeSource":if clean_eye.is_some(){"recordedSimulationEye"}else if clean_remote{"recordedModelEye"}else if recorded_pov{"recordedRefdef"}else if stable_aim{"stableModelEye"}else{"renderedEye"}});
        self.camera_pose["bobSource"]=serde_json::json!(if recorded_pov{"recordedRefdef"}else if !estimated_eye||frame["replayBob"]!=true{"disabled"}else if bob_elapsed.is_some(){"estimatedContinuousActor"}else{"unavailable"});
        if estimated_eye{self.camera_pose["bobElapsed"]=serde_json::json!(bob_elapsed);}
        if director_pose.is_some(){
            self.camera_pose["directorSource"]=director["source"].clone();
        }
        let target_slot=if third_person{None}else if recorded_pov{camera_player}else{target["slot"].as_u64()};
        self.camera_pose["firstPersonPlayer"]=serde_json::json!(target_slot);
        self.camera_pose["firstPersonPlayerSource"]=if recorded_pov{local["cameraPlayerSource"].clone()}else{serde_json::json!("selectedPlayer")};
        let mut hidden_attached=Vec::new();
        let mut xray_objectives=Vec::new();
        let mut xray_grenades=Vec::new();
        let mut rendered_players=Vec::new();
        let mut review_hitboxes=Vec::new();
        self.scene.studios.clear();
        self.scene.replay_xray.clear();
        self.scene.replay_outline_only=frame["replayXrayMode"]=="outline";
        self.scene.replay_smoke.clear();
        self.scene.sprites.clear();
        self.scene.effects.clear();
        self.scene.particles.clear();
        self.scene.dlights.clear();
        self.scene.brushes.clone_from(&self.initial_brushes);
        let destroyed=destroyed_brushes(&self.breakables,&frame);
        self.scene.brushes.retain(|b|!destroyed.contains(&b.model));
        let mut destroyed_ids=destroyed.iter().copied().collect::<Vec<_>>();destroyed_ids.sort_unstable();
        self.camera_pose["destroyedBrushes"]=serde_json::json!(destroyed_ids);
        if let Some(entities) = frame["entities"].as_array() {
            for p in entities {
                let Some(name) = p["model"].as_str() else {
                    continue;
                };
                // Keep dropped weapons, flying grenades and other owned
                // entities; suppress only world weapon models actually attached
                // to the player whose eyes supply this first-person camera.
                if target_slot.is_some_and(|id|p["owner"].as_u64()==Some(id)||p["aiment"].as_u64()==Some(id))
                    && name.to_ascii_lowercase().starts_with("models/p_") {
                    hidden_attached.push(p["slot"].clone());continue;
                }
                let (Some(pos), Some(angles)) = (vec3(&p["origin"]), vec3(&p["angles"])) else {
                    continue;
                };
                let int = |k: &str| p[k].as_i64().unwrap_or_default() as i32;
                let float = |k: &str| p[k].as_f64().unwrap_or_default() as f32;
                let mode = int("mode");
                let blend = if mode == 0 {
                    1.
                } else {
                    int("amount").clamp(0, 255) as f32 / 255.
                };
                if let Some(n) = name
                    .strip_prefix('*')
                    .and_then(|v| v.parse::<usize>().ok())
                    .filter(|&n| n > 0 && n < self.spatial.models.len())
                {
                    if frame["matchMapCrc"].as_bool() != Some(true) || self.invisible_brush_models.contains(&n) || destroyed.contains(&n) {
                        continue;
                    }
                    let color = p["color"]
                        .as_array()
                        .and_then(|v| {
                            Some([
                                v.first()?.as_u64()? as u8,
                                v.get(1)?.as_u64()? as u8,
                                v.get(2)?.as_u64()? as u8,
                            ])
                        })
                        .unwrap_or([255; 3]);
                    let brush = BrushInstance {
                        model: n,
                        origin: Vec3::from(pos),
                        angles: Vec3::from(angles),
                        rendermode: RenderMode::from_i32(mode),
                        blend,
                        color,
                        wave: float("scale"),
                        frame: float("frame"),
                        elsewhere: false,
                    };
                    if let Some(original) = self.scene.brushes.iter_mut().find(|b| b.model == n) {
                        *original = brush;
                    } else {
                        self.scene.brushes.push(brush);
                    }
                } else if let Some((_, handle)) = self.sprites.get(name) {
                    let color = replay_effects::color(&p["color"]);
                    let mut scale=float("scale");let mut amount=blend;
                    if RenderMode::from_i32(mode)==RenderMode::Glow {
                        // The native GL glow pass has no depth test, so apply
                        // R_TraceGlow visibility before submitting its sprite.
                        let dist=(Vec3::from(pos)-view.origin).length();
                        if replay_effects::glow_occluded(&self.spatial,&self.scene.brushes,view.origin.to_array(),pos) {continue;}
                        if int("renderfx")!=14 {scale=dist*0.005;amount*= (19000./(dist*dist).max(1.)).clamp(0.05,1.);}
                    }
                    self.scene.sprites.push(gs_render::SpriteDraw {sprite:*handle,frame:float("frame"),origin:pos,angles,scale,rendermode:RenderMode::from_i32(mode),blend:amount,color});
                } else if let Some((model, handle)) = self.models.get(name) {
                    let rotation = entity_rotation(pos, angles);
                    let state = AnimState {
                        sequence: int("sequence"),
                        frame: recorded_anim_frame(model, p, int("sequence")),
                        controller: [127; 4],
                        ..Default::default()
                    };
                    let pose = setup_bones(
                        model,
                        &state,
                        &rotation,
                        &PoseParams {
                            time: view.time,
                            interpolate: false,
                            mirror: false,
                        },
                    );
                    if pose.bones.is_empty() {
                        continue;
                    }
                    let light = self
                        .renderer
                        .studio_light(
                            &gs_render::studio::LightTarget {
                                origin: pos,
                                effects: 0,
                                model_flags: model.flags,
                                renderfx: 0,
                                iuser4: 0,
                            },
                            &view.light_styles,
                            sky_color,
                            sky_vec,
                            &[],
                        )
                        .unwrap_or(StudioLight::FULLBRIGHT);
                    // Only recorded world MDL entities, never held/view
                    // models or guessed trajectories. The same depth/smoke
                    // mask preserves unobstructed pixels.
                    let objective=if name.eq_ignore_ascii_case("models/w_backpack.mdl"){Some("dropped")}
                        else if name.eq_ignore_ascii_case("models/w_c4.mdl"){Some("planted")}else{None};
                    let grenade=if name.eq_ignore_ascii_case("models/w_flashbang.mdl"){Some("flashbang")}
                        else if name.eq_ignore_ascii_case("models/w_hegrenade.mdl"){Some("hegrenade")}
                        else if name.eq_ignore_ascii_case("models/w_smokegrenade.mdl"){Some("smokegrenade")}else{None};
                    if frame["replayXray"]==true&&!self.scene.replay_outline_only&&blend>0. {
                        let index=self.scene.studios.len();
                        if let Some(state)=objective {
                            self.scene.replay_xray.push((index,[0.,1.,0.,0.65],0.,index));
                            xray_objectives.push(serde_json::json!({"slot":p["slot"],"model":name,"state":state}));
                        }else if let Some(kind)=grenade {
                            // A spent canister may still physically bounce
                            // after its recorded deployment. Do not mark it
                            // as a live grenade again.
                            let spent=frame["trails"].as_array().is_some_and(|tracks|tracks.iter().any(|t|
                                t["slot"]==p["slot"]&&t["model"]==p["model"]&&t["deployed"].as_f64().is_some_and(|time|time<=view.time)));
                            if !spent {
                                let owner=p["owner"].as_u64().unwrap_or_default();
                                let team=frame["replayGazeTeams"][owner.to_string()].as_str().or_else(||frame["players"].as_array()
                                    .and_then(|players|players.iter().find(|actor|actor["slot"].as_u64()==Some(owner))).and_then(|actor|actor["team"].as_str()));
                                let color=match team{Some("CT")=>[1.,0.,0.,0.8],Some("TERRORIST")=>[0.,1.,0.,0.8],_=>[0.5,0.5,0.,0.]};
                                self.scene.replay_xray.push((index,color,0.,index));
                                xray_grenades.push(serde_json::json!({"slot":p["slot"],"model":name,"kind":kind,"owner":owner,"team":team}));
                            }
                        }
                    }
                    self.scene.studios.push(StudioDraw {
                        model: *handle,
                        bones: pose.bones,
                        origin: pos,
                        light,
                        local_lights: Vec::new(),
                        body: int("body"),
                        skin: int("skin"),
                        rendermode: RenderMode::from_i32(mode),
                        blend,
                        view_model: false,
                        mirrored: false,
                        shell: None,
                        tint: None,
                    });
                }
            }
        }

        // The HUD and the 3D silhouette use the same projected actor bounds.
        // Compute them after packet brush entities, before skinned players;
        // the subsequent effects do not change the world/brush occlusion set.
        let w=self.canvas.width().max(1);let h=self.canvas.height().max(1);
        let review_vp=(frame["replayMdlHitboxes"]==true).then(||gs_render::camera::view_projection(&view,w,h));
        let mut projected_actors=replay_effects::actors(&self.models,&self.spatial,&self.scene.brushes,players,&view,w,h,if third_person{None}else{target_slot});
        let aim=&frame["replayXrayAim"];
        let aim_center=aim["center"].as_array().and_then(|v|{
            Some([v.first()?.as_f64()? as f32,v.get(1)?.as_f64()? as f32])
        }).filter(|v|v.iter().all(|n|(0. ..=1.).contains(n)));
        let aim_css=aim["css"].as_array().and_then(|v|{
            Some([v.first()?.as_f64()? as f32,v.get(1)?.as_f64()? as f32])
        }).filter(|v|v.iter().all(|n|(1. ..=16384.).contains(n)));
        let focus_enabled=frame["replayXray"]==true&&aim["enabled"]==true&&!third_person&&alive&&target_slot.is_some();
        let mut focus_by_slot=std::collections::BTreeMap::new();
        if let Some(rows)=projected_actors.as_array_mut(){
            for row in rows{
                let Some(slot)=row["slot"].as_u64()else{continue;};
                let pair=|key:&str|row[key].as_array().and_then(|a|Some([a.first()?.as_f64()? as f32,a.get(1)?.as_f64()? as f32]));
                let focus=if focus_enabled {
                    pair("min").zip(pair("max")).zip(aim_center.zip(aim_css))
                        .map_or(0.,|((min,max),(center,css))|replay_effects::aim_focus(min,max,center,css))
                }else{0.};
                row["aimFocus"]=serde_json::json!(focus);
                focus_by_slot.insert(slot,focus);
            }
        }
        let mut xray_slots=Vec::new();
        let mut knife_actors=Vec::new();
        let mut gaze_origins=HashMap::new();
        for p in players {
            // The corpse is a separate recorded client object. Avoid drawing
            // the same dead player entity over its corpse when its packet pose remains.
            let dead=p["solid"].as_i64()==Some(0)||p["health"].as_i64().is_some_and(|h|h<=0);
            if dead&&frame["corpses"].as_array().is_some_and(|rows|rows.iter().any(|e|e["slot"]==p["slot"]&&e["model"].as_str().is_some_and(|n|self.models.contains_key(n)))){continue;}
            if target_slot.is_some() && p["slot"].as_u64() == target_slot {
                continue;
            }
            let Some(name) = p["model"].as_str() else {
                continue;
            };
            let Some((model, handle)) = self.models.get(name) else {
                continue;
            };
            let Some(pos) = vec3(&p["origin"]) else {
                continue;
            };
            let angles = vec3(&p["angles"]).unwrap_or([0.; 3]);
            let int = |k: &str| p[k].as_i64().unwrap_or_default() as i32;
            let float = |k: &str| p[k].as_f64().unwrap_or_default() as f32;
            let mut a = AnimState {
                sequence: int("sequence"),
                frame: recorded_anim_frame(model, p, int("sequence")),
                animtime: float("animtime"),
                framerate: float("framerate"),
                ..Default::default()
            };
            if p["weapon"].as_str()==Some("models/p_knife.mdl") {
                let fallback=knife_player_pose(model,p,view.time);
                if let Some((seq,phase))=fallback{a.sequence=seq;a.frame=phase;}
                knife_actors.push(serde_json::json!({"slot":p["slot"],"sequence":a.sequence,"frame":a.frame,
                    "source":if fallback.is_some(){"recordedKnifeCue"}else{"recordedEntitySequence"},
                    "label":model.sequences.get(a.sequence.max(0) as usize).map(|s|s.label.as_str())}));
            }
            for (key, dst) in [
                ("controller", a.controller.as_mut_slice()),
                ("blending", a.blending.as_mut_slice()),
            ] {
                if let Some(v) = p[key].as_array() {
                    for (x, y) in dst.iter_mut().zip(v) {
                        *x = y.as_u64().unwrap_or_default().min(255) as u8;
                    }
                }
            }
            // Reconstruct the native gait phase from the recorded movement history.
            let gseq = int("gaitsequence");
            let movement = &p["gait"];
            let yaw = movement["yaw"].as_f64().unwrap_or(f64::from(angles[1])) as f32;
            if let Some(b) = movement["blending"].as_array() {
                for (dst, src) in a.blending.iter_mut().zip(b) {
                    *dst = src.as_u64().unwrap_or(127).min(255) as u8;
                }
            }
            if gseq == 0 {
                a.controller = [127; 4];
            }
            let rotation = entity_rotation(pos, [0., yaw, angles[2]]);
            let gaitframe = model
                .sequences
                .get(gseq.max(0) as usize)
                .map(|s| {
                    let count = s.numframes.max(1) as f32;
                    let travel = movement["distance"].as_f64().unwrap_or(0.) as f32;
                    let elapsed = movement["elapsed"].as_f64().unwrap_or(0.) as f32;
                    let phase = if s.linearmovement[0] > 0. {
                        travel / s.linearmovement[0] * count
                    } else {
                        elapsed * s.fps
                    };
                    if phase.is_finite() {
                        phase.rem_euclid(count)
                    } else {
                        0.
                    }
                })
                .unwrap_or(0.);
            let mut gait = PlayerGait {
                gaitsequence: gseq,
                last_gaitsequence: gseq,
                gaityaw: yaw,
                gaitframe,
                ..Default::default()
            };
            let pose = setup_player_bones(
                model,
                &a,
                &mut gait,
                &rotation,
                &PoseParams {
                    time: view.time,
                    interpolate: false,
                    mirror: false,
                },
            );
            if pose.bones.is_empty() {
                continue;
            }
            let mut light = self
                .renderer
                .studio_light(
                    &gs_render::studio::LightTarget {
                        origin: pos,
                        effects: int("effects"),
                        model_flags: model.flags,
                        renderfx: 0,
                        iuser4: 0,
                    },
                    &view.light_styles,
                    sky_color,
                    sky_vec,
                    &[],
                )
                .unwrap_or(StudioLight::FULLBRIGHT);
            light.ambient = light.ambient.max(self.model_visibility);
            let xray_first=self.scene.studios.len();
            if let Some((weapon, weapon_handle)) =
                p["weapon"].as_str().and_then(|n| self.models.get(n))
            {
                let cached = save_bones(model, &pose.bones);
                let bones = merge_bones(
                    weapon,
                    &AnimState::default(),
                    &cached,
                    &rotation,
                    &PoseParams {
                        time: view.time,
                        interpolate: false,
                        mirror: false,
                    },
                );
                if !bones.is_empty() {
                    if frame["replayGazeBeams"]==true {
                        // Only explicitly named muzzle/flash bones, never
                        // assume arbitrary attachment zero is a gun muzzle.
                        if let Some(slot)=p["slot"].as_u64() {
                            if let Some(at)=weapon.attachments.iter().find(|at|{
                                usize::try_from(at.bone).ok().and_then(|i|weapon.bones.get(i))
                                    .is_some_and(|b|matches!(b.name.to_ascii_lowercase().as_str(),"flash"|"muzzle"|"muzzleflash"))
                            }) {
                                if let Some(b)=usize::try_from(at.bone).ok().and_then(|i|bones.get(i)){
                                    let p=Vec3::from(gs_studio::anim::transform(b,at.org));
                                    if p.is_finite()&&p.distance(Vec3::from(pos))<96.{gaze_origins.insert(slot,p);}
                                }
                            }
                        }
                    }
                    self.scene.studios.push(StudioDraw {
                        model: *weapon_handle,
                        bones,
                        origin: pos,
                        light,
                        local_lights: Vec::new(),
                        body: 0,
                        skin: 0,
                        rendermode: RenderMode::from_i32(0),
                        blend: 1.,
                        view_model: false,
                        mirrored: false,
                        shell: None,
                        tint: None,
                    });
                }
            }
            let active=p["health"].as_f64().is_none_or(|h|h>0.)&&p["flags"].as_i64().is_none_or(|f|f&1==0)&&p["solid"].as_i64()!=Some(0);
            if frame["replayXray"]==true && active {
                let focus=p["slot"].as_u64().and_then(|slot|focus_by_slot.get(&slot).copied()).unwrap_or_default();
                let actual_damage=p["health"].as_f64().filter(|h|h.is_finite()&&*h>0.).map_or(0.,|h|(1.-h.clamp(0.,100.)/100.) as f32);
                // Review playback uses independent height and opacity. Old
                // direct frame consumers without a pulse map retain the
                // static HP preview. Unknown HP never creates a red pulse.
                let (damage,opacity)=if let Some(pulses)=frame.get("replayXrayDamage"){
                    let pulse=&pulses[p["slot"].as_u64().unwrap_or_default().to_string()];
                    let extent=pulse["extent"].as_f64().filter(|x|x.is_finite()).unwrap_or_default().clamp(0.,1.) as f32;
                    let opacity=pulse["opacity"].as_f64().filter(|x|x.is_finite()).unwrap_or_default().clamp(0.,1.) as f32;
                    (extent.min(actual_damage),opacity)
                }else{(actual_damage,1.)};
                let strength=0.6+0.4*opacity;
                let color=match p["team"].as_str(){Some("CT")=>[strength,0.,0.,focus],Some("TERRORIST")=>[0.,strength,0.,focus],_=>[strength*0.5,strength*0.5,0.,focus]};
                let body=self.scene.studios.len();
                for i in xray_first..=body{self.scene.replay_xray.push((i,color,damage,body));}
                if let Some(slot)=p["slot"].as_u64(){xray_slots.push(slot);}
            }
            if active {if let Some(vp)=review_vp{review_hitboxes.push(replay_review_geometry::mdl_hitboxes(model,&pose.bones,vp,&p["slot"]));}}
            rendered_players.push(p["slot"].clone());
            self.scene.studios.push(StudioDraw {
                model: *handle,
                bones: pose.bones,
                origin: pos,
                light,
                local_lights: Vec::new(),
                body: int("body"),
                skin: int("skin"),
                rendermode: RenderMode::from_i32(0),
                blend: 1.,
                view_model: false,
                mirrored: false,
                shell: None,
                tint: None,
            });
        }
        self.camera_pose["knifeActors"]=serde_json::json!(knife_actors);
        self.camera_pose["renderedPlayers"]=serde_json::json!(rendered_players);
        self.camera_pose["hiddenAttachedWeapons"]=serde_json::json!(hidden_attached);
        let vm_name = if recorded_pov {
            local["viewModel"].as_str().map(str::to_owned)
        } else {
            target["weapon"].as_str().and_then(|n| n.strip_prefix("models/p_"))
                .map(|n|format!("models/v_{n}"))
        };
        let scoped_weapon = vm_name.as_deref().is_some_and(|n| {
            ["v_awp","v_scout","v_g3sg1","v_sg550"].iter().any(|w|n.contains(w)) && recorded_fov<=89.
        });
        let eligible = if recorded_pov {
            alive && camera_player.is_some() && local["intermission"].as_bool()!=Some(true) && local["viewModelIndex"].as_i64().is_some_and(|v|v>0)
        } else { alive && target["health"].as_f64()!=Some(0.) };
        if !third_person && eligible && !scoped_weapon {
            if let Some((weapon,(model,handle))) = vm_name.as_deref()
                .and_then(|n| self.models.get(n).map(|m|(n.trim_start_matches("models/v_"),m)))
            {
                let idle = model
                    .sequences
                    .iter()
                    .position(|s| s.label.eq_ignore_ascii_case("idle"))
                    .unwrap_or(0) as i32;
                let event = &target["viewEvent"];
                let event_weapon = event["weapon"].as_str().unwrap_or_default();
                let deploy_time=(if recorded_pov{&local["weaponDeployTime"]}else{&target["weaponDeployTime"]}).as_f64()
                    .filter(|t|t.is_finite()&&*t<=view.time);
                let current_event_time=event["time"].as_f64();
                let event_after_switch=deploy_time.is_none_or(|t|current_event_time.is_some_and(|e|e>=t-0.12));
                let weapon_hint=weapon.strip_suffix(".mdl").filter(|w|*w==event_weapon)
                    .and_then(|_|event["sequence"].as_i64()).and_then(|s|i32::try_from(s).ok());
                let direct_pose = event["sequence"].as_i64().and_then(|seq| {
                    if !event_after_switch || !weapon
                        .strip_suffix(".mdl")
                        .is_some_and(|w| w == event_weapon)
                    {
                        return None;
                    }
                    let desc = model.sequences.get(usize::try_from(seq).ok()?)?;
                    let elapsed = (view.time - event["time"].as_f64()?) as f32;
                    let duration = (desc.numframes - 1).max(1) as f32 / desc.fps.max(1.);
                    if !(0.0..=duration).contains(&elapsed) {
                        return None;
                    }
                    Some((
                        seq as i32,
                        (elapsed / duration * 256.).clamp(0., 255.),
                        event["body"].as_i64().unwrap_or(2) as i32,
                    ))
                });
                let sound_pose=(!recorded_pov&&weapon=="knife.mdl"&&event_after_switch).then(||knife_sound_pose(model,event,view.time)).flatten();
                let event_pose=direct_pose.or(sound_pose);
                let recorded_pose = recorded_pov.then(|| {
                    let seq=i32::try_from(local["weaponAnimation"].as_i64()?).ok()?;
                    let desc=model.sequences.get(usize::try_from(seq).ok()?)?;
                    let body=local["weaponBody"].as_i64().unwrap_or(0) as i32;
                    let elapsed=local["weaponAnimationTime"].as_f64().map(|t|(view.time-t).max(0.) as f32).unwrap_or(0.);
                    let duration=(desc.numframes-1).max(1) as f32/desc.fps.max(1.);
                    let phase=elapsed/duration;
                    let frame=if desc.flags&1!=0 {phase.rem_euclid(1.)*256.} else {(phase*256.).clamp(0.,255.)};
                    Some((seq,frame,body))
                }).flatten();
                let local_hint=recorded_pose.map(|(s,_,_)|s);
                let local_label=local_hint.and_then(|s|model.sequences.get(s as usize)).map(|d|d.label.as_str());
                let local_timed=local["weaponAnimationTime"].as_f64().is_some_and(|t|deploy_time.is_none_or(|d|t>=d-0.25));
                // Do not override any actual timed local animation, or a
                // recorded non-idle clientdata sequence (fire/reload/etc).
                // A draw index without timing may use the known model cut.
                let local_can_deploy=recorded_pov&&!local_timed&&
                    local_label.is_none_or(|l|deploy_label(l)||l.to_ascii_lowercase().starts_with("idle"));
                let player_reload=!recorded_pov&&target["model"].as_str().and_then(|n|self.models.get(n))
                    .and_then(|(m,_)|target["sequence"].as_i64().and_then(|s|usize::try_from(s).ok()).and_then(|s|m.sequences.get(s)))
                    .is_some_and(|d|d.label.to_ascii_lowercase().contains("reload"));
                let hint=if recorded_pov{local_hint}else{weapon_hint};
                let inferred=if local_can_deploy||(!recorded_pov&&event_pose.is_none()&&!player_reload){
                    deploy_pose(model,view.time,deploy_time,hint,if recorded_pov{local["weaponBody"].as_i64().unwrap_or(0)as i32}else{0})
                }else{None};
                let exact=if recorded_pov{
                    // A clientdata-only draw index without a time must not
                    // freeze at the first keyframe after the known cut ends.
                    if local_can_deploy&&deploy_time.is_some()&&local_label.is_some_and(deploy_label){None}else{recorded_pose}
                }else{event_pose};
                let deploy_used=inferred.is_some();
                let idle=if !recorded_pov||deploy_time.is_some(){
                    if un_silenced_hint(model,hint){model.sequences.iter().position(|d|d.label.eq_ignore_ascii_case("idle_unsil")).map_or(idle,|s|s as i32)}else{idle}
                }else{idle};
                let idle_frame=model.sequences.get(idle as usize).filter(|s|s.flags&1!=0&&s.numframes>1&&s.fps>0.).map_or(0.,|s|((view.time as f32*s.fps/(s.numframes-1)as f32).rem_euclid(1.))*256.);
                // Explicit activity dominates; fallback only fills a missing
                // pose after a recorded weapon transition, never after a seek.
                let pose=if deploy_used{inferred}else{exact};
                let (sequence,anim_frame,body,firing)=pose.map(|(s,f,b)|(s,f,b,true)).unwrap_or((idle,idle_frame,0,false));
                self.view_animation = Some((sequence, anim_frame, firing));
                if deploy_used{
                    let recorded_index=recorded_pov&&local_label.is_some_and(deploy_label);
                    self.camera_pose["weaponDeploy"]=serde_json::json!({"source":if recorded_index{"recordedDeploySequenceEstimatedPhase"}else{"estimatedWeaponDeploy"},"time":deploy_time,
                        "sequence":sequence,"label":model.sequences.get(sequence as usize).map(|d|d.label.as_str()),"estimated":true});
                }
                if !recorded_pov&&weapon=="knife.mdl"&&firing&&!deploy_used {
                    self.camera_pose["knifeView"]=serde_json::json!({
                        "source":if sound_pose.is_some(){"recordedKnifeSound"}else{"recordedKnifeEvent"},
                        "attack":if sound_pose.is_some(){event["knifeAttack"].clone()}else{Value::Null},
                        "time":event["time"],"sequence":sequence,
                        "label":model.sequences.get(sequence.max(0) as usize).map(|s|s.label.as_str()),
                        "estimated":sound_pose.is_some(),
                    });
                }
                let state = AnimState {
                    sequence,
                    frame: anim_frame,
                    controller: [127; 4],
                    ..Default::default()
                };
                let mirror = if weapon.starts_with("knife.") {
                    !self.right_hand
                } else {
                    self.right_hand
                };
                let mut gun_view=view.clone();
                if recorded_pov {
                    if let Some(gun)=vec3(&local["gunOrigin"]){gun_view.origin=Vec3::from(gun);}
                    // DEM stores the eye/gun position and refdef angles, but
                    // not the final studio gun angles. Preserve both recorded
                    // positions; reconstruct only the orientation term when
                    // the observed position differential supports it.
                    if let Some(punch)=vec3(&local["refdefPunch"]).filter(|p|p.iter().all(|v|v.abs()<=45.)){
                        // Use the original recorded camera basis even when
                        // the observer has already removed punch from the eye.
                        let pre=input_view_angles-Vec3::from(punch);
                        let client=vec3(&local["clientAngles"]).map(Vec3::from);
                        let basis=if spectator_eye{pre}else{client.unwrap_or(pre)};
                        let cross=vec3(&local["crosshairAngles"]).filter(|p|p.iter().all(|v|v.abs()<=90.)).map(Vec3::from).unwrap_or(Vec3::ZERO);
                        let recovered=vec3(&local["gunOrigin"]).and_then(|_|gs_render::camera::replay_recorded_bob(original_eye,gun_view.origin,basis)
                            .or_else(||gs_render::camera::replay_recorded_bob(original_eye,gun_view.origin,pre)));
                        let recovered_bob=recovered.map_or(0.,|(b,_)|b);
                        gun_view.angles=Vec3::new(pre.x-cross.x*0.25,pre.y+cross.y,basis.z)
                            +gs_render::camera::replay_bob_gun_angle_offset(recovered_bob);
                        self.camera_pose["gunAngleSource"]=serde_json::json!("recordedRefdefOrientationEstimate");
                        self.camera_pose["recordedBob"]=serde_json::json!(recovered.map(|(b,_)|b));
                        self.camera_pose["recordedBobResidual"]=serde_json::json!(recovered.map(|(_,r)|r));
                    }
                } else {
                    // Start from the unbobbed eye and unpunched angles. A
                    // cl_bob=0/Stable view retains the native -1 gun offset.
                    gun_view.origin=view.origin-gs_render::camera::replay_bob_camera_offset(camera_bob)
                        +gs_render::camera::replay_bob_gun_offset_for_camera(input_view_angles,bob,camera_bob);
                    gun_view.angles=input_view_angles+gs_render::camera::replay_bob_gun_angle_offset(bob);
                    self.camera_pose["gunAngleSource"]=serde_json::json!("estimatedNativeInEye");
                }
                let rotation=gs_render::camera::camera_viewmodel_rotation(&gun_view);
                let pose = setup_bones(
                    model,
                    &state,
                    &rotation,
                    &PoseParams {
                        time: view.time,
                        interpolate: false,
                        mirror,
                    },
                );
                if !pose.bones.is_empty() {
                    self.camera_pose["gunOrigin"]=serde_json::json!(gun_view.origin.to_array());self.camera_pose["gunAngles"]=serde_json::json!(gun_view.angles.to_array());
                    if firing&&!deploy_used&&weapon!="knife.mdl" {replay_effects::muzzle(&self.sprites,&mut self.scene,model,&pose.bones,sequence,anim_frame); }
                    let mut light = self
                        .renderer
                        .studio_light(
                            &gs_render::studio::LightTarget {
                                origin: gun_view.origin.to_array(),
                                effects: 0,
                                model_flags: model.flags,
                                renderfx: 0,
                                iuser4: 0,
                            },
                            &view.light_styles,
                            sky_color,
                            sky_vec,
                            &[],
                        )
                        .unwrap_or(StudioLight::FULLBRIGHT);
                    light.ambient = light.ambient.max(self.model_visibility);
                    self.scene.studios.push(StudioDraw {
                        model: *handle,
                        bones: pose.bones,
                        origin: gun_view.origin.to_array(),
                        light,
                        local_lights: Vec::new(),
                        body,
                        skin: 0,
                        rendermode: RenderMode::from_i32(0),
                        blend: 1.,
                        view_model: true,
                        mirrored: mirror,
                        shell: None,
                        tint: None,
                    });
                }
            }
        }
        // A historical geometry mismatch is not a valid placement reference.
        // Estimated marks are separate, bounded and rendered before actual decals.
        let decal_state=if frame["matchMapCrc"]==true&&(!self.decal_names.is_empty()||!self.manual_sprays.is_empty()||!self.verified_sprays.is_empty()){
            serde_json::json!({"recorded":frame["decals"],"estimated":if frame["replayEstimatedDecals"]==false{Value::Null}else{frame["estimatedDecals"].clone()}})
        }else{Value::Null};
        if self.decal_state!=decal_state {
            self.renderer.clear_replay_decals();
            self.estimated_decal_polygons=0;
            let (mut verified,mut manual,mut fallback,mut missing)=(0,0,0,0);
            for (key,limit) in [("estimated",256),("recorded",512)] {
                if let Some(rows)=decal_state[key].as_array(){for e in rows.iter().take(limit) {
                    let Some(pos)=vec3(&e["origin"])else{continue;};
                    let (index,flags)=if e["kind"]=="spray"{
                        let Some(slot)=e["player"].as_u64().filter(|&n|(1..=32).contains(&n)).map(|n|n as usize-1)else{continue;};
                        let hash=e["customHash"].as_str().and_then(spray_digest);
                        let exact=hash.and_then(|h|self.verified_sprays.get(&h).map(|tex|(h,tex)));
                        let replacement=self.manual_sprays.get(&slot).map(|(h,tex)|(*h,tex));
                        let index=if let Some((h,tex))=exact.or(replacement){
                            if hash==Some(h){verified+=1;}else{manual+=1;}
                            self.renderer.custom_decal(slot,h,tex)
                        }else if let Some(name)=e["name"].as_str().filter(|n|self.decal_names.contains(*n)){
                            fallback+=1;self.renderer.decal_index(name)
                        }else{missing+=1;continue;};
                        (index,gs_render::decal::flags::CUSTOM)
                    }else{
                        let Some(name)=e["name"].as_str().filter(|n|self.decal_names.contains(*n))else{continue;};
                        (self.renderer.decal_index(name),if e["permanent"]==true{gs_render::decal::flags::PERMANENT}else{0})
                    };
                    let seed=pos.iter().fold(e["time"].as_f64().unwrap_or_default().to_bits() as u32,|seed,v|seed.rotate_left(5)^v.to_bits()).max(1) as i32;
                    let rng=gs_effects::EngineRng::new(seed);
                    self.renderer.decal_shoot(index,0,0,[0.;3],[0.;3],pos,flags,&mut |lo,hi|rng.float(lo,hi));
                }}
                if key=="estimated" {self.estimated_decal_polygons=self.renderer.decal_polygon_count();}
            }
            self.spray_stats=serde_json::json!({"verified":verified,"manual":manual,"stockFallback":fallback,"missing":missing});
            self.decal_state=decal_state;
        }
        self.camera_pose["sprays"]=self.spray_stats.clone();
        self.camera_pose["decalPolygons"]=serde_json::json!(self.renderer.decal_polygon_count());
        self.camera_pose["estimatedDecalPolygons"]=serde_json::json!(self.estimated_decal_polygons);
        self.camera_pose["localShells"]=replay_effects::shells(&self.models,&mut self.scene,&self.spatial,&frame,view.time,recorded_pov&&alive&&!spectator_eye,self.right_hand);
        self.camera_pose["recordedCorpses"]=replay_effects::recorded_corpses(&self.models,&self.renderer,&mut self.scene,&frame,&view,sky_color,sky_vec);
        self.camera_pose["effectMarkers"] = replay_effects::effects(&self.sprites,&mut self.scene,&self.spatial,&frame,view.time);
        self.camera_pose["smokeOccluders"]=serde_json::json!(self.scene.replay_smoke.len());
        self.camera_pose["effectStreakVertices"] = serde_json::json!(replay_effects::streaks(self.tracer_dot, &mut self.scene, &frame, &view, w, h));
        self.camera_pose["recordedTentEffects"] = replay_effects::recorded_tents(&self.sprites,&self.models,&self.renderer,&mut self.scene,&self.spatial,&frame,&view,w,h,sky_color,sky_vec);
        self.camera_pose["effectSpriteCount"] = serde_json::json!(self.scene.sprites.len());
        self.camera_pose["xrayMode"] = serde_json::json!(if frame["replayXray"]!=true {"off"}else if self.scene.replay_outline_only{"outline"}else{"full"});
        self.camera_pose["xrayModels"] = serde_json::json!(xray_slots);
        self.camera_pose["xrayObjectives"] = serde_json::json!(xray_objectives);
        self.camera_pose["xrayGrenades"] = serde_json::json!(xray_grenades);
        self.camera_pose["gazeBeams"]=replay_effects::gaze_beams(self.tracer_dot,&mut self.scene,&self.spatial,&frame,&view,target_slot,&gaze_origins,w,h);
        self.camera_pose["grenadeTrails"] = replay_effects::grenade_trails(&frame,&view,w,h);
        self.camera_pose["reviewHitboxes"]=serde_json::json!(review_hitboxes);
        self.camera_pose["reviewHistory"]=replay_review_geometry::historical_geometry(&self.models,&frame,&view,w,h);
        if !recorded_pov&&!third_person&&alive&&frame["replayFlash"]!=false {
            if let Some(slot)=target["slot"].as_u64(){
                self.camera_pose["estimatedFlash"]=replay_effects::estimated_flash(&self.spatial,&self.scene.brushes,&frame,view.time,slot);
            }
        }
        self.camera_pose["actors"] = projected_actors;
        if w != self.config.width || h != self.config.height {
            self.config.width = w;
            self.config.height = h;
            self.surface.configure(&self.gpu.device, &self.config);
        }
        // Model light applies to all actual studio draws, including props and corpses.
        for draw in &mut self.scene.studios {
            draw.light.ambient = draw.light.ambient.max(self.model_visibility);
        }
        let tex = match self.surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(f)
            | wgpu::CurrentSurfaceTexture::Suboptimal(f) => f,
            wgpu::CurrentSurfaceTexture::Lost | wgpu::CurrentSurfaceTexture::Outdated => {
                self.surface.configure(&self.gpu.device, &self.config);
                return Err(err("Canvas surface changed; retry 3D"));
            }
            _ => return Err(err("Canvas frame unavailable")),
        };
        let target = tex.texture.create_view(&Default::default());
        self.renderer
            .render(&target, (w, h), &view, &self.scene, None);
        self.gpu.queue.present(tex);
        Ok(self.scene.studios.len() as u32)
    }
}
#[wasm_bindgen(start)]
pub fn init_panic_hook() {
    console_error_panic_hook::set_once();
}
