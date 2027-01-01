//! Offline replay-only outline compositing. Capture *world/brush* occlusion
//! before submitting any players, so a model cannot occlude its own triangles.
//! Include reconstructed smoke occlusion, then suppress unobscured player pixels.
use crate::studio::StudioVertex;
use std::{mem::size_of,num::NonZeroU64,ops::Range};
const MASK:wgpu::TextureFormat=wgpu::TextureFormat::Rgba8Unorm;
const DEPTH:wgpu::TextureFormat=wgpu::TextureFormat::Depth32Float;
const SHADER:&str=r#"
@group(0) @binding(0) var<uniform> transform:mat4x4<f32>;
struct Input{@location(0) pos:vec3<f32>,@location(1) uv:vec2<f32>,@location(2) color:vec4<f32>};
struct Output{@builtin(position) pos:vec4<f32>,@location(0) color:vec4<f32>,@location(1) world:vec3<f32>,@location(2) health:vec2<f32>,@location(3) detail:f32};
struct Smoke { eye_count:vec4<f32>, puffs:array<vec4<f32>,256> };
@group(0) @binding(1) var<uniform> smoke:Smoke;
fn smoke_hidden(world:vec3<f32>)->bool {
 // Test the finite camera-to-fragment segment, not the infinite sight ray.
 // A player in front of the smoke is not hidden; an actor in the volume is.
 let delta=world-smoke.eye_count.xyz;
 let len2=dot(delta,delta);
 if len2<0.0001{return false;}
 for(var i=0u;i<u32(smoke.eye_count.w);i++){
   let puff=smoke.puffs[i];
   let offset=puff.xyz-smoke.eye_count.xyz;
   let t=clamp(dot(offset,delta)/len2,0.,1.);
   let diff=offset-delta*t;
   if dot(diff,diff)<puff.w*puff.w{return true;}
 }
 return false;
}
@vertex fn mask_vs(v:Input)->Output {var o:Output;o.pos=transform*vec4<f32>(v.pos,1.);o.color=v.color;o.world=v.pos;o.health=v.uv;
 // Projected height as a fraction of viewport height. 72 units is an
 // ordinary standing GoldSrc player. This adapts to FOV, not pixel density.
 let vertical=length(vec3<f32>(transform[0].y,transform[1].y,transform[2].y));
 o.detail=smoothstep(0.045,0.12,36.*vertical/max(o.pos.w,1.));return o;}
// RG sum encodes the volume lighting, RG ratio encodes team and aim focus.
// B still carries the lost-HP coverage, A geometric coverage. No extra
// texture, geometry upload or pass is needed.
fn hidden_color(v:Output,normal:vec3<f32>)->vec4<f32>{
 let f=clamp(v.color.a,0.,1.);
 let is_ct=v.color.r>v.color.g;
 let is_t=v.color.g>v.color.r;
 let team=select(select(0.5,1.-0.18*f,is_t),0.18*f,is_ct);
 // Team strength encodes red opacity independently of lost-HP height.
 let red_opacity=clamp((v.color.r+v.color.g-0.6)/0.4,0.,1.);
 var light=0.;
 if v.detail>0.001 {
   let eye=normalize(smoke.eye_count.xyz-v.world);
   let n=normalize(normal+vec3<f32>(0.,0.,0.000001));
   let facing=abs(dot(n,eye));
   // Facing and elevated directional illumination reveal the actual posed
   // arms, head, weapon and torso. A light rim reveals grazing surfaces.
   let top=abs(dot(n,normalize(vec3<f32>(0.35,-0.5,0.8))));
   let rim=pow(1.-clamp(facing,0.,1.),2.);
   let geometric=clamp(0.28+0.48*top+0.24*rim,0.,1.);
   // GoldSrc's real bone-transformed normals are interpolated by the
   // rasterizer. Face normals only cover unusual flat/glow-shell meshes.
   let smooth_light=select(geometric,v.color.b,v.color.b>0.001);
   light=v.detail*smooth_light;
 }
 let amplitude=0.4+0.6*light;
 let damage=clamp(v.health.y,0.,1.);
 let lost=select(0.,1.-smoothstep(damage-0.007,damage+0.007,v.health.x),damage>0.);
 return vec4<f32>(vec2<f32>(1.-team,team)*amplitude,lost*red_opacity,1.);
}
@fragment fn mask_fs(v:Output)->@location(0) vec4<f32>{
 let n=cross(dpdx(v.world),dpdy(v.world));return hidden_color(v,n);
}
@fragment fn smoke_fs(v:Output)->@location(0) vec4<f32>{
 let n=cross(dpdx(v.world),dpdy(v.world));if !smoke_hidden(v.world){discard;}return hidden_color(v,n);
}
@fragment fn visible_fs(v:Output)->@location(0) vec4<f32>{if smoke_hidden(v.world){discard;}return vec4<f32>(0.,0.,0.,1.);}
"#;
const OUTLINE:&str=r#"
@group(0) @binding(0) var mask:texture_2d<f32>;
@group(0) @binding(1) var visible:texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4<f32>{
 let p=array<vec2<f32>,3>(vec2<f32>(-1.,-1.),vec2<f32>(3.,-1.),vec2<f32>(-1.,3.));return vec4<f32>(p[i],0.,1.);
}
fn hidden_at(px:vec2<i32>)->vec4<f32>{
 let v=textureLoad(visible,px,0).a;
 return textureLoad(mask,px,0)*(1.-v);
}
// Resolve including MSAA coverage. The amplitude floor is 102/255 exactly
// in RGBA8. Tiny deviations at partial-coverage samples are quantization.
fn amplitude(v:vec4<f32>)->f32{
 if v.a<=0.001{return 0.;}
 return (v.r+v.g)/v.a;
}
fn volume(v:vec4<f32>)->f32{
 return clamp((amplitude(v)-0.405)/0.595,0.,1.);
}
fn team_ratio(v:vec4<f32>)->f32 {
 return v.g/max(v.r+v.g,0.001);
}
fn focus(v:vec4<f32>)->f32 {
 if v.a<=0.001{return 0.;}
 let t=team_ratio(v);
 if t>0.3&&t<0.7{return 0.;}
 return clamp((min(t,1.-t)/0.18-0.02)/0.98,0.,1.);
}
fn team_tint(v:vec4<f32>,f:f32)->vec3<f32>{
 if v.a<=0.001{return vec3<f32>(0.);}
 let t=team_ratio(v);
 let blue=vec3<f32>(0.34,0.68,0.98);
 let gold=vec3<f32>(0.98,0.73,0.25);
 let neutral=vec3<f32>(0.72,0.78,0.84);
 let base=select(select(neutral,gold,t>=0.7),blue,t<=0.3);
 return mix(base,vec3<f32>(1.),f*0.16);
}
@fragment fn fs(@builtin(position) frag:vec4<f32>)->@location(0) vec4<f32>{
 let dims=vec2<i32>(textureDimensions(mask));let px=clamp(vec2<i32>(frag.xy),vec2<i32>(0),dims-1);
 // Do not paint even the outer contour on visible portions of a model.
 if textureLoad(visible,px,0).a>0.001{return vec4<f32>(0.);}
 let center=hidden_at(px);
 var best=center;
 var halo=center.a;
 var outer_coverage=center.a;
 var inner_coverage=center.a;
 // Distinct thin contour and soft falloff around it. The bounded 5x5
 // neighborhood remains shared with the glow; only covered interiors need
 // four extra cardinal taps to keep the near silhouette rim readable.
 let radius=select(2.80,2.95,dims.y>=900);
 if center.a<0.999 {
  for(var y=-2;y<=2;y=y+1){for(var x=-2;x<=2;x=x+1){
   let distance=sqrt(f32(x*x+y*y));
   if distance>=radius{continue;}
   let v=hidden_at(clamp(px+vec2<i32>(x,y),vec2<i32>(0),dims-1));
   let weight=v.a*(1.-smoothstep(0.,radius,distance));
   if weight>halo || (abs(weight-halo)<0.0001&&focus(v)>focus(best)+0.01) {halo=weight;best=v;}
   if distance<=1.42 {outer_coverage=max(outer_coverage,v.a);inner_coverage=min(inner_coverage,v.a);}
  }}
 }else{
  inner_coverage=min(inner_coverage,hidden_at(clamp(px+vec2<i32>(1,0),vec2<i32>(0),dims-1)).a);
  inner_coverage=min(inner_coverage,hidden_at(clamp(px+vec2<i32>(-1,0),vec2<i32>(0),dims-1)).a);
  inner_coverage=min(inner_coverage,hidden_at(clamp(px+vec2<i32>(0,1),vec2<i32>(0),dims-1)).a);
  inner_coverage=min(inner_coverage,hidden_at(clamp(px+vec2<i32>(0,-1),vec2<i32>(0),dims-1)).a);
 }
 let fill_focus=focus(center);let edge_focus=focus(best);
 let damage=select(0.,clamp(center.b/max(center.a,0.001),0.,1.),center.a>0.001);
 let lit=volume(center);
 // Distant actors keep a cheap flat translucent team fill plus the
 // contrasting contour; only near actors receive surface detail.
 let volume_alpha=center.a*(0.15+lit*0.69);
 let focus_alpha=volume_alpha+(1.-volume_alpha)*center.a*fill_focus*0.44;
 let damage_alpha=center.a*damage*(0.68+0.12*fill_focus);
 let fill_alpha=damage_alpha+focus_alpha*(1.-damage_alpha);
 let damage_tint=mix(vec3<f32>(0.65,0.045,0.055),vec3<f32>(0.96,0.19,0.18),fill_focus);
 let body_tint=mix(team_tint(center,fill_focus),vec3<f32>(1.),lit*0.17);
 let fill_rgb=(damage_tint*damage_alpha+body_tint*focus_alpha*(1.-damage_alpha))/max(fill_alpha,0.001);
 // The dark outer stroke is intentionally independent of the bright
 // inner rim and colored glow. This preserves contrast on bright smoke
 // and light walls while still reading against dark world geometry.
 let glow_alpha=pow(clamp(halo-center.a,0.,1.),0.8)*(0.90+0.1*edge_focus);
 let outer_stroke=clamp(outer_coverage-center.a,0.,1.)*(0.78+0.08*edge_focus);
 let inner_stroke=clamp(center.a-inner_coverage,0.,1.)*(0.82+0.10*fill_focus);
 let tint=team_tint(best,edge_focus);
 let shadow_tint=mix(vec3<f32>(0.045,0.055,0.07),tint,0.12);
 let rim_tint=mix(team_tint(center,fill_focus),vec3<f32>(1.),0.30);
 let back_alpha=outer_stroke+glow_alpha*(1.-outer_stroke);
 let back_rgb=shadow_tint*outer_stroke+tint*glow_alpha*(1.-outer_stroke);
 let base_alpha=fill_alpha+back_alpha*(1.-fill_alpha);
 let base_rgb=fill_rgb*fill_alpha+back_rgb*(1.-fill_alpha);
 let alpha=inner_stroke+base_alpha*(1.-inner_stroke);
 if alpha<=0.001{return vec4<f32>(0.);}
 let rgb=(rim_tint*inner_stroke+base_rgb*(1.-inner_stroke))/alpha;
 return vec4<f32>(clamp(rgb,vec3<f32>(0.),vec3<f32>(1.)),alpha);
}
// Low-cost contour-only mode: four cardinal neighbors, rather than the
// illuminated interior and 5x5 halo. Keep the existing depth/smoke mask
// and contrasting dark outer edge, without painting visible model pixels.
@fragment fn fs_outline(@builtin(position) frag:vec4<f32>)->@location(0) vec4<f32>{
 let dims=vec2<i32>(textureDimensions(mask));let px=clamp(vec2<i32>(frag.xy),vec2<i32>(0),dims-1);
 if textureLoad(visible,px,0).a>0.001{return vec4<f32>(0.);}
 let center=hidden_at(px);
 var inner=center.a;var best=center;
 let offsets=array<vec2<i32>,4>(vec2<i32>(1,0),vec2<i32>(-1,0),vec2<i32>(0,1),vec2<i32>(0,-1));
 for(var i=0u;i<4u;i++){
  let sample=hidden_at(clamp(px+offsets[i],vec2<i32>(0),dims-1));
  inner=min(inner,sample.a);
  if sample.a>best.a{best=sample;}
 }
 let rim=clamp(center.a-inner,0.,1.)*0.92;
 let outer=clamp(best.a-center.a,0.,1.)*0.78;
 let alpha=rim+outer*(1.-rim);
 if alpha<=0.001{return vec4<f32>(0.);}
 let tint=team_tint(center,focus(center));
 let outline=mix(vec3<f32>(0.045,0.055,0.07),team_tint(best,focus(best)),0.12);
 let color=(mix(tint,vec3<f32>(1.),0.22)*rim+outline*outer*(1.-rim))/alpha;
 return vec4<f32>(color,alpha);
}
"#;
pub(crate) struct ReplayOutline {
    size:(u32,u32),samples:u32,mask:wgpu::TextureView,msaa:Option<wgpu::TextureView>,
    visible:wgpu::TextureView,visible_msaa:Option<wgpu::TextureView>,
    mask_pipeline:wgpu::RenderPipeline,mask_group:wgpu::BindGroup,
    visible_pipeline:wgpu::RenderPipeline,visible_group:wgpu::BindGroup,
    smoke_pipeline:wgpu::RenderPipeline,smoke_group:wgpu::BindGroup,smoke_buffer:wgpu::Buffer,
    composite:wgpu::RenderPipeline,composite_group:wgpu::BindGroup,
    contour:wgpu::RenderPipeline,contour_group:wgpu::BindGroup,
}
impl ReplayOutline {
    pub(crate) fn new(device:&wgpu::Device,size:(u32,u32),samples:u32,format:wgpu::TextureFormat,frame:&wgpu::Buffer)->Self{
        let texture=|samples,usage|device.create_texture(&wgpu::TextureDescriptor{label:Some("replay occlusion mask"),size:wgpu::Extent3d{width:size.0,height:size.1,depth_or_array_layers:1},mip_level_count:1,sample_count:samples,dimension:wgpu::TextureDimension::D2,format:MASK,usage,view_formats:&[]}).create_view(&Default::default());
        let mask=texture(1,wgpu::TextureUsages::RENDER_ATTACHMENT|wgpu::TextureUsages::TEXTURE_BINDING);
        let msaa=(samples>1).then(||texture(samples,wgpu::TextureUsages::RENDER_ATTACHMENT));
        let visible=texture(1,wgpu::TextureUsages::RENDER_ATTACHMENT|wgpu::TextureUsages::TEXTURE_BINDING);
        let visible_msaa=(samples>1).then(||texture(samples,wgpu::TextureUsages::RENDER_ATTACHMENT));
        let shader=device.create_shader_module(wgpu::ShaderModuleDescriptor{label:Some("replay outline mask"),source:wgpu::ShaderSource::Wgsl(SHADER.into())});
        let attributes=wgpu::vertex_attr_array![0=>Float32x3,1=>Float32x2,2=>Float32x4];
        let pipeline=|label,compare,bias,fragment|device.create_render_pipeline(&wgpu::RenderPipelineDescriptor{
            label:Some(label),layout:None,vertex:wgpu::VertexState{module:&shader,entry_point:Some("mask_vs"),compilation_options:Default::default(),buffers:&[Some(wgpu::VertexBufferLayout{array_stride:size_of::<StudioVertex>() as u64,step_mode:wgpu::VertexStepMode::Vertex,attributes:&attributes})]},
            primitive:wgpu::PrimitiveState{front_face:wgpu::FrontFace::Cw,cull_mode:Some(wgpu::Face::Back),..Default::default()},
            depth_stencil:Some(wgpu::DepthStencilState{format:DEPTH,depth_write_enabled:Some(false),depth_compare:Some(compare),stencil:Default::default(),bias}),
            multisample:wgpu::MultisampleState{count:samples,..Default::default()},fragment:Some(wgpu::FragmentState{module:&shader,entry_point:Some(fragment),compilation_options:Default::default(),targets:&[Some(wgpu::ColorTargetState{format:MASK,blend:None,write_mask:wgpu::ColorWrites::ALL})]}),multiview_mask:None,cache:None});
        let mask_pipeline=pipeline("replay world-hidden mask",wgpu::CompareFunction::Greater,wgpu::DepthBiasState::default(),"mask_fs");
        let visible_pipeline=pipeline("replay visible-player mask",wgpu::CompareFunction::LessEqual,wgpu::DepthBiasState{constant:-1,slope_scale:0.0,clamp:0.0},"visible_fs");
        let smoke_pipeline=pipeline("replay smoke-hidden mask",wgpu::CompareFunction::Always,wgpu::DepthBiasState::default(),"smoke_fs");
        let smoke_buffer=device.create_buffer(&wgpu::BufferDescriptor{label:Some("replay smoke puffs"),size:257*16,usage:wgpu::BufferUsages::UNIFORM|wgpu::BufferUsages::COPY_DST,mapped_at_creation:false});
        let group=|p:&wgpu::RenderPipeline,with_smoke:bool|{
            let mut entries=vec![wgpu::BindGroupEntry{binding:0,resource:wgpu::BindingResource::Buffer(wgpu::BufferBinding{buffer:frame,offset:0,size:NonZeroU64::new(64)})}];
            if with_smoke{entries.push(wgpu::BindGroupEntry{binding:1,resource:smoke_buffer.as_entire_binding()});}
            device.create_bind_group(&wgpu::BindGroupDescriptor{label:Some("replay mask camera"),layout:&p.get_bind_group_layout(0),entries:&entries})
        };
        let mask_group=group(&mask_pipeline,true);
        let visible_group=group(&visible_pipeline,true);
        let smoke_group=group(&smoke_pipeline,true);
        let shader=device.create_shader_module(wgpu::ShaderModuleDescriptor{label:Some("replay outline edge"),source:wgpu::ShaderSource::Wgsl(OUTLINE.into())});
        let composite_pipeline=|entry|device.create_render_pipeline(&wgpu::RenderPipelineDescriptor{label:Some("replay contour composition"),layout:None,vertex:wgpu::VertexState{module:&shader,entry_point:Some("vs"),compilation_options:Default::default(),buffers:&[]},primitive:Default::default(),depth_stencil:None,multisample:Default::default(),fragment:Some(wgpu::FragmentState{module:&shader,entry_point:Some(entry),compilation_options:Default::default(),targets:&[Some(wgpu::ColorTargetState{format,blend:Some(wgpu::BlendState::ALPHA_BLENDING),write_mask:wgpu::ColorWrites::ALL})]}),multiview_mask:None,cache:None});
        let textures=|p:&wgpu::RenderPipeline|device.create_bind_group(&wgpu::BindGroupDescriptor{label:Some("replay outline textures"),layout:&p.get_bind_group_layout(0),entries:&[
            wgpu::BindGroupEntry{binding:0,resource:wgpu::BindingResource::TextureView(&mask)},
            wgpu::BindGroupEntry{binding:1,resource:wgpu::BindingResource::TextureView(&visible)},
        ]});
        let composite=composite_pipeline("fs");
        let contour=composite_pipeline("fs_outline");
        let composite_group=textures(&composite);
        let contour_group=textures(&contour);
        Self{size,samples,mask,msaa,visible,visible_msaa,mask_pipeline,mask_group,visible_pipeline,visible_group,smoke_pipeline,smoke_group,smoke_buffer,composite,composite_group,contour,contour_group}
    }
    pub(crate) fn matches(&self,size:(u32,u32),samples:u32)->bool {self.size==size&&self.samples==samples}
    pub(crate) fn set_smoke(&self,queue:&wgpu::Queue,eye:[f32;3],puffs:&[[f32;4]]){
        let count=puffs.len().min(256);
        let header=[eye[0],eye[1],eye[2],count as f32];
        queue.write_buffer(&self.smoke_buffer,0,bytemuck::cast_slice(&header));
        if count>0{queue.write_buffer(&self.smoke_buffer,16,bytemuck::cast_slice(&puffs[..count]));}
    }
    /// The depth attachment contains only the world and opaque brush models.
    pub(crate) fn draw_hidden(&self,encoder:&mut wgpu::CommandEncoder,depth:&wgpu::TextureView,vertices:&wgpu::Buffer,range:Range<u32>,smoke:bool){
        self.draw_mask(encoder,depth,vertices,range.clone(),0);
        if smoke {self.draw_mask(encoder,depth,vertices,range,2);}
    }
    /// The depth attachment now also contains visible players. Mask their
    /// pixels, including overlapping players, to preserve the original image.
    pub(crate) fn draw_visible(&self,encoder:&mut wgpu::CommandEncoder,depth:&wgpu::TextureView,vertices:&wgpu::Buffer,range:Range<u32>){
        self.draw_mask(encoder,depth,vertices,range,1);
    }
    fn draw_mask(&self,encoder:&mut wgpu::CommandEncoder,depth:&wgpu::TextureView,vertices:&wgpu::Buffer,range:Range<u32>,kind:u8){
        let visible=kind==1;
        let (mask,msaa,pipeline,group)=match kind{
            1=>(&self.visible,&self.visible_msaa,&self.visible_pipeline,&self.visible_group),
            2=>(&self.mask,&self.msaa,&self.smoke_pipeline,&self.smoke_group),
            _=>(&self.mask,&self.msaa,&self.mask_pipeline,&self.mask_group),
        };
        let mut pass=encoder.begin_render_pass(&wgpu::RenderPassDescriptor{label:Some(if visible{"visible player mask"}else{"world-hidden player mask"}),
            color_attachments:&[Some(wgpu::RenderPassColorAttachment{view:msaa.as_ref().unwrap_or(mask),depth_slice:None,resolve_target:msaa.as_ref().map(|_|mask),ops:wgpu::Operations{load:if kind==2{wgpu::LoadOp::Load}else{wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT)},store:wgpu::StoreOp::Store}})],
            depth_stencil_attachment:Some(wgpu::RenderPassDepthStencilAttachment{view:depth,depth_ops:Some(wgpu::Operations{load:wgpu::LoadOp::Load,store:wgpu::StoreOp::Store}),stencil_ops:None}),
            timestamp_writes:None,occlusion_query_set:None,multiview_mask:None});
        pass.set_pipeline(pipeline);pass.set_bind_group(0,group,&[]);pass.set_vertex_buffer(0,vertices.slice(..));pass.draw(range,0..1);
    }
    pub(crate) fn composite(&self,encoder:&mut wgpu::CommandEncoder,target:&wgpu::TextureView,outline_only:bool){
        let mut pass=encoder.begin_render_pass(&wgpu::RenderPassDescriptor{label:Some("composite world-hidden player outlines"),color_attachments:&[Some(wgpu::RenderPassColorAttachment{view:target,depth_slice:None,resolve_target:None,ops:wgpu::Operations{load:wgpu::LoadOp::Load,store:wgpu::StoreOp::Store}})],depth_stencil_attachment:None,timestamp_writes:None,occlusion_query_set:None,multiview_mask:None});
        let (pipeline,group)=if outline_only{(&self.contour,&self.contour_group)}else{(&self.composite,&self.composite_group)};
        pass.set_pipeline(pipeline);pass.set_bind_group(0,group,&[]);pass.draw(0..3,0..1);
    }
}
