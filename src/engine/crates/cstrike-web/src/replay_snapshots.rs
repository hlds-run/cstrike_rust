//! Lazy inspection of Core's retained decoded entity state, independently of
//! interpolated render frames. Registered numeric fields only; no raw payloads,
//! private strings or fabricated unavailable fields are returned.
use gs_common::layout::{entity_state as es,delta_description as dd};
use gs_hltv::{delta::{Delta,Field,dt},world::{World,Frame,Ent}};
use serde_json::{json,Value};
use std::collections::BTreeMap;
use crate::i32_at;
const ENTITY_PAGE:usize=16;
const SCHEMA_LIMIT:usize=64;
pub const GROUP:&str="Entity snapshot";
pub const ID:&str="frames";
fn raw_i32(b:&[u8],o:usize)->Option<i32>{Some(i32::from_le_bytes(b.get(o..o.checked_add(4)?)?.try_into().ok()?))}
fn numeric_name(b:&[u8])->Option<&str>{let v=b.split(|&v|v==0).next()?;(!v.is_empty()&&v.len()<=96&&v.iter().all(|c|c.is_ascii_alphanumeric()||matches!(c,b'_'|b'.'|b'['|b']'))).then(||std::str::from_utf8(v).ok()).flatten()}
fn model_name(world:&World,index:i32)->Option<String>{
 let b=world.replay_model_name(index)?;let b=b.split(|&v|v==0).next()?;
 if b.len()>128||b.is_empty(){return None;}
 let v=std::str::from_utf8(b).ok()?;
 if v.starts_with('*')&&v[1..].bytes().all(|c|c.is_ascii_digit())&&v.len()>1{return Some(v.into())}
 if v.contains("..")||!v.bytes().all(|c|c.is_ascii_alphanumeric()||matches!(c,b'_'|b'.'|b'/'|b'-'))||!(v.starts_with("models/")||v.starts_with("sprites/")||v.starts_with("maps/")){return None;}
 Some(v.into())
}
fn base_kind(f:&Field)->u32{f.kind&!dt::SIGNED}
fn kind_name(f:&Field)->&'static str{match base_kind(f){dt::BYTE=>"byte",dt::SHORT=>"short",dt::FLOAT=>"float",dt::INTEGER=>"integer",dt::ANGLE=>"angle",dt::TIMEWINDOW_8=>"timewindow8",dt::TIMEWINDOW_BIG=>"timewindowBig",dt::STRING=>"string",_=>"unknown"}}
fn field_value(f:&Field,ent:&Ent)->Option<Value>{
 let o=f.offset;let signed=f.kind&dt::SIGNED!=0;
 let b=|n:usize|ent.get(o..o.checked_add(n)?);
 Some(match base_kind(f){
  dt::BYTE=>{let v=*b(1)?.first()?;if signed{json!(v as i8)}else{json!(v)}},
  dt::SHORT=>{let v=u16::from_le_bytes(b(2)?.try_into().ok()?);if signed{json!(v as i16)}else{json!(v)}},
  dt::INTEGER=>{let v=u32::from_le_bytes(b(4)?.try_into().ok()?);if signed{json!(v as i32)}else{json!(v)}},
  dt::FLOAT|dt::ANGLE|dt::TIMEWINDOW_8|dt::TIMEWINDOW_BIG=>{let v=f32::from_le_bytes(b(4)?.try_into().ok()?);if !v.is_finite(){return None}json!(v)},
  _=>return None,
 })
}
pub(crate) fn field_label(f:&Field)->Option<&str>{numeric_name(&f.raw[dd::FIELD_NAME..dd::FIELD_NAME+dd::FIELD_NAME_LEN])}
pub(crate) fn schema_fields(d:&Delta)->Vec<Value>{
 d.fields.iter().take(SCHEMA_LIMIT).enumerate().map(|(i,f)|json!({"index":i,"name":field_label(f),"type":kind_name(f),"typeFlags":f.kind,"signed":f.kind&dt::SIGNED!=0,
    "byteOffset":f.offset,"declaredSize":raw_i32(&f.raw,dd::FIELD_SIZE),"significantBits":f.bits,"premultiply":f.pre,
    "postmultiply":f32::from_le_bytes(f.raw[dd::POSTMULTIPLY..dd::POSTMULTIPLY+4].try_into().unwrap()),"valueExcluded":base_kind(f)==dt::STRING})).collect()
}
fn schema_name(world:&World,ent:&Ent)->(&'static str,&'static str){
 let custom=i32_at(ent,es::ENTITY_TYPE)&2!=0;let num=i32_at(ent,es::NUMBER);
 if custom{("custom_entity_state_t","custom")}else if world.is_player_index(num){("entity_state_player_t","player")}else{("entity_state_t","entity")}
}
fn header(frame:&Frame)->Value{
 let source=frame.replay_source;let packet=source.entity_packet;
 json!({"frameSequence":frame.seqnr,"storedTime":frame.time,"sourcePacketSequence":source.packet_sequence,
   "ingestTime":source.ingest_time,"recordedPacketTime":source.has_svc_time.then_some(source.ingest_time),"hasRecordedPacketTime":source.has_svc_time,
   "entityCount":frame.entitynum,"entityService":packet.map(|p|p.service),"deltaSequenceByte":packet.and_then(|p|p.delta_sequence_byte),
   "deltaBaseFrame":packet.and_then(|p|p.delta_base_frame),"entityPayloadOffset":packet.and_then(|p|p.packet_payload_offset),"entityPayloadBytes":packet.and_then(|p|p.packet_payload_bytes),"hasInstancedBaselines":packet.map(|p|p.has_instanced_baselines),"sourceDecodeValid":packet.is_some_and(|p|p.decoded_valid),"stateKind":"storedDecodedSnapshot"})
}
pub fn inventory(world:&World)->Option<Value>{
 let mut n=0usize;let mut indexed=0usize;let mut first=None::<f32>;let mut last=None::<f32>;
 for f in world.frame_ids().iter().filter_map(|&id|world.frame(id)) {n+=1;if f.time.is_finite(){indexed+=1;first=Some(first.map_or(f.time,|t|t.min(f.time)));last=Some(last.map_or(f.time,|t|t.max(f.time)));}}
 (n>0).then(||json!({"group":GROUP,"id":ID,"name":"Stored entity frames","coverage":"Partial","count":n,"indexed":indexed,"first":first,"last":last}))
}
pub fn occurrences(world:&World,id:&str,offset:usize)->Value{
 if id!=ID{return json!({"count":0,"indexed":0,"offset":0,"times":[],"details":[]})}
 let all=world.frame_ids();let count=all.len();let frames=all.iter().filter_map(|&id|world.frame(id)).filter(|f|f.time.is_finite()).collect::<Vec<_>>();
 let indexed=frames.len();let start=offset.min(indexed);let page=&frames[start..(start+100).min(indexed)];
 let times=page.iter().map(|f|f.time).collect::<Vec<_>>();let details=page.iter().map(|f|json!({"match":"storedSnapshot","records":[{"fields":header(f),"notes":["Stored decoded state; not the original network delta field mask."]}],"count":1,"indexed":1,"omitted":0,"snapshotSequence":f.seqnr})).collect::<Vec<_>>();
 json!({"count":count,"indexed":indexed,"offset":start,"times":times,"details":details})
}
pub fn at_time(world:&World,time:f64)->Option<u32>{
 if !time.is_finite(){return None}
 world.frame_ids().iter().filter_map(|&id|world.frame(id)).filter(|f|f.time.is_finite()&&f64::from(f.time)<=time)
   .max_by(|a,b|a.time.total_cmp(&b.time).then(a.seqnr.cmp(&b.seqnr))).map(|f|f.seqnr)
}
pub(crate) fn decoded_wire_value(f:&Field,bits:u32)->Option<Value>{
 let signed=f.kind&dt::SIGNED!=0;
 Some(match base_kind(f){
  dt::BYTE=>if signed{json!(bits as i8)}else{json!(bits as u8)},
  dt::SHORT=>if signed{json!(bits as i16)}else{json!(bits as u16)},
  dt::INTEGER=>if signed{json!(bits as i32)}else{json!(bits)},
  dt::FLOAT|dt::ANGLE|dt::TIMEWINDOW_8|dt::TIMEWINDOW_BIG=>{let v=f32::from_bits(bits);if !v.is_finite(){return None}json!(v)},_=>return None
 })
}
fn frame_header_with_navigation(world:&World,seq:u32)->Option<(usize,Value)>{
 let (id,i,count,previous,next)=world.replay_frame_location(seq)?;let mut result=header(world.frame(id)?);
 result["previousFrame"]=json!(previous);result["nextFrame"]=json!(next);
 result["frameNumber"]=json!(i+1);result["frameCount"]=json!(count);Some((id,result))
}
pub fn wire_summary(world:&World)->Value{
 let mut seen=0usize;let mut retained=0usize;let mut values=0usize;let mut capped=0usize;let mut invalid=0usize;
 for f in world.frame_ids().iter().filter_map(|&id|world.frame(id)){
  let t=&f.replay_wire_trace;seen+=t.seen;retained+=t.records.len();values+=t.values.len();if t.capped{capped+=1;}if !f.replay_source.entity_packet.is_some_and(|p|p.decoded_valid){invalid+=1;}
 }
 json!({"entryCount":seen,"retainedEntries":retained,"retainedNumericValues":values,"cappedFrames":capped,"invalidSourceFrames":invalid,"schemaVersions":world.replay_delta_schemas.len()})
}
pub fn wire(world:&mut World,seq:u32,offset:usize,filter:&str)->Value{
 let Some((id,mut result))=frame_header_with_navigation(world,seq)else{return json!({"available":false,"reason":"Stored frame not found"})};
 let f=world.frame(id).unwrap();let t=&f.replay_wire_trace;
 result["stateKind"]=json!("originalEntityPacketDelta");result["packetEntryCount"]=json!(t.seen);result["retainedPacketEntries"]=json!(t.records.len());result["packetTraceCapped"]=json!(t.capped);
 if !f.replay_source.entity_packet.is_some_and(|p|p.decoded_valid){result["available"]=json!(false);result["reason"]=json!("Original entity packet was not fully decoded; field receipts are unavailable");return result}
 if t.capped&&t.records.is_empty(){result["available"]=json!(false);result["reason"]=json!("Recorded packet fields exceeded the bounded trace storage budget");return result}
 let filter=filter.chars().take(128).collect::<String>().trim().to_ascii_lowercase();let num=filter.parse::<i32>().ok();let mut selected=Vec::new();
 for (ordinal,entry) in t.records.iter().enumerate(){
  let version=entry.schema_version.and_then(|i|world.replay_delta_schemas.get(i as usize));
  let kind=if version.is_some_and(|v|v.name=="custom_entity_state_t"){"custom"}else if world.is_player_index(entry.entity){"player"}else{"entity"};
  let action=match entry.action{0=>"full",1=>"added",2=>"updated",3=>"removed",_=>"unknown"};
  let mut idx=None;
  if let Some(v)=version{if let Some((i,field))=v.delta.fields.iter().enumerate().take(64).find(|(_,f)|f.offset==es::MODELINDEX){
    if entry.numeric_mask&(1u64<<i)!=0{let pos=entry.value_start as usize+(entry.numeric_mask&((1u64<<i)-1)).count_ones()as usize;idx=t.values.get(pos).and_then(|&bits|decoded_wire_value(field,bits)).and_then(|v|v.as_i64().and_then(|v|i32::try_from(v).ok()));}
  }}
  let model=idx.and_then(|idx|model_name(world,idx));
  if !filter.is_empty()&&!num.map_or_else(||match filter.as_str(){"player"|"entity"|"custom"=>kind==filter,"full"|"added"|"updated"|"removed"=>action==filter,_=>kind.contains(&filter)||action.contains(&filter)||version.is_some_and(|v|v.name.contains(&filter))||model.as_ref().is_some_and(|m|m.to_ascii_lowercase().contains(&filter))},|n|n==entry.entity){continue;}
  selected.push((ordinal,entry,version,kind,action,idx,model));
 }
 let total=selected.len();let start=offset.min(total);let mut schemas=BTreeMap::new();
 let rows=selected[start..(start+ENTITY_PAGE).min(total)].iter().map(|(ordinal,e,version,kind,action,idx,model)|{
  let key=version.map(|v|format!("{}@{}",v.name,e.schema_version.unwrap()));
  if let (Some(k),Some(v))=(&key,version){schemas.entry(k.clone()).or_insert_with(||json!({"name":v.name,"version":e.schema_version,"fieldCount":v.field_count,"indexedFields":v.delta.fields.len().min(SCHEMA_LIMIT),"fields":schema_fields(&v.delta)}));}
  let mut fields=Vec::new();let mut pos=e.value_start as usize;
  for i in 0..64{if e.mask&(1u64<<i)==0{continue;}
   let field=version.and_then(|v|v.delta.fields.get(i));let numeric=e.numeric_mask&(1u64<<i)!=0;
   let value=if numeric{let bits=t.values.get(pos).copied();pos+=1;field.zip(bits).and_then(|(f,b)|decoded_wire_value(f,b))}else{None};
   fields.push(json!({"index":i,"name":field.and_then(field_label),"value":value,"available":value.is_some(),"excluded":field.is_some_and(|f|base_kind(f)==dt::STRING)}));
  }
  let baseline=match e.base_kind{0=>"entity baseline",1=>"instanced baseline",2=>"previous entry in full packet",3=>"previous decoded frame",_=>"none"};
  json!({"entryNumber":ordinal+1,"entityId":e.entity,"kind":kind,"schema":key,"schemaAvailable":version.is_some(),"modelIndex":idx,"model":model,"fields":fields,
    "wireAction":action,"baselineSource":baseline,"baselineReference":e.base_ref,"baselineReferenceKind":match e.base_kind{1=>"instancedIndex",0|2|3=>"entityId",_=>"none"},"headerInstancedIndex":e.instanced_index,"headerBaselineOffset":e.baseline_offset,
    "fieldMask":e.mask_bytes.map(|_|format!("0x{:014x}",e.mask)),"fieldMaskBytes":e.mask_bytes,"presentFields":e.mask.count_ones(),"numericFields":e.numeric_mask.count_ones()})
 }).collect::<Vec<_>>();
 result["available"]=json!(true);result["filter"]=json!(filter);result["totalEntities"]=json!(t.seen);result["filteredEntities"]=json!(total);result["offset"]=json!(start);result["pageSize"]=json!(ENTITY_PAGE);result["entities"]=json!(rows);result["schemas"]=json!(schemas);
 result["note"]=json!("Original entity packet entries and exact on-wire field masks. Numeric values are captured at incoming decode before stored-state recompression. Entities/fields carried from the baseline without transmission are not listed; remove entries have no field mask. String values are excluded.");result
}
/// Original sign-on baseline delta entries, including instanced baselines. This
/// is independent of the entity snapshots and does not infer a baseline value
/// from the final world or from fields absent in the original wire mask.
pub fn baseline(world:&World,index:usize,offset:usize,filter:&str)->Value{
 let Some(packet)=world.replay_baseline_packets.get(index)else{return json!({"available":false,"reason":"Original baseline packet receipt not retained"})};
 let trace=&packet.trace;let filter=filter.chars().take(128).collect::<String>().trim().to_ascii_lowercase();
 let id=filter.parse::<i32>().ok();let instance=filter.strip_prefix("instance ").and_then(|v|v.parse::<u8>().ok());
 let mut selected=Vec::new();
 for (ordinal,entry) in trace.entries.iter().enumerate(){
  let d=&entry.delta;let version=d.schema_version.and_then(|i|world.replay_delta_schemas.get(i as usize));
  let kind=if entry.instanced_index.is_some(){"instanced"}else if entry.entity_type.is_some_and(|ty|ty&2!=0){"custom"}else if version.is_some_and(|v|v.name=="entity_state_player_t"){"player"}else{"entity"};
  let model_index=version.and_then(|v|v.delta.fields.iter().enumerate().take(64).find(|(_,f)|f.offset==es::MODELINDEX)).and_then(|(i,f)|{
    if d.numeric_mask&(1u64<<i)==0{return None;}
    let pos=(d.numeric_mask&((1u64<<i)-1)).count_ones()as usize;
    d.values.get(pos).and_then(|&bits|decoded_wire_value(f,bits)).and_then(|v|v.as_i64()).and_then(|v|i32::try_from(v).ok())
  });
  let model=model_index.and_then(|idx|model_name(world,idx));
  if !filter.is_empty()&&!id.map_or_else(||instance.map_or_else(||kind.contains(&filter)||version.is_some_and(|v|v.name.contains(&filter))||model.as_ref().is_some_and(|m|m.to_ascii_lowercase().contains(&filter)),|i|entry.instanced_index==Some(i)),|i|entry.entity==Some(i)){continue;}
  selected.push((ordinal,entry,version,kind,model_index,model));
 }
 let total=selected.len();let start=offset.min(total);let mut schemas=BTreeMap::new();
 let rows=selected[start..(start+ENTITY_PAGE).min(total)].iter().map(|(ordinal,e,version,kind,idx,model)|{
  let key=version.map(|v|format!("{}@{}",v.name,e.delta.schema_version.unwrap()));
  if let (Some(k),Some(v))=(&key,version){schemas.entry(k.clone()).or_insert_with(||json!({"name":v.name,"version":e.delta.schema_version,"fieldCount":v.field_count,"indexedFields":v.delta.fields.len().min(SCHEMA_LIMIT),"fields":schema_fields(&v.delta)}));}
  let receipt=crate::replay_local_client::receipt(world,&e.delta);
  json!({"entryNumber":ordinal+1,"entityId":e.entity,"entityType":e.entity_type,"instancedIndex":e.instanced_index,"kind":kind,"schema":key,"schemaAvailable":version.is_some(),"modelIndex":idx,"model":model,
    "fields":receipt["fields"],"wireAction":"baseline","baselineSource":"zero state","baselineReference":null,"baselineReferenceKind":"none","headerInstancedIndex":null,"headerBaselineOffset":null,
    "fieldMask":receipt["fieldMask"],"fieldMaskBytes":receipt["fieldMaskBytes"],"presentFields":receipt["presentFields"],"numericFields":receipt["numericFields"]})
 }).collect::<Vec<_>>();
 json!({"available":true,"stateKind":"originalSpawnBaselineDelta","baselineReceiptIndex":index,"baselineTime":packet.time,"decoderTimeBase":trace.time_base,"sourcePacketSequence":packet.packet_sequence,
  "packetPayloadOffset":packet.packet_payload_offset,"packetPayloadBytes":packet.packet_payload_bytes,"entityBaselineCount":packet.ordinary_count,"maximumBaselineEntity":packet.maximum_entity,"instancedBaselineCount":packet.instanced_count,
  "totalEntities":trace.seen,"retainedPacketEntries":trace.entries.len(),"packetTraceCapped":trace.capped,"filter":filter,"filteredEntities":total,"offset":start,"pageSize":ENTITY_PAGE,"entities":rows,"schemas":schemas,
  "note":"Original spawn-baseline packet entries and exact field masks, decoded against a zero state with the schema registered at receipt time. Instanced records have no entity number or type header. Numeric values are captured before storing the baseline; untransmitted fields and string values are not inferred."})
}
pub fn entities(world:&mut World,seq:u32,offset:usize,filter:&str)->Value{
 let Some((id,mut result))=frame_header_with_navigation(world,seq)else{return json!({"available":false,"reason":"Stored frame not found"})};
 let Some(snapshot)=world.replay_snapshot(id)else{result["available"]=json!(false);result["reason"]=json!("Source or stored entity framing could not be verified");return result};
 let filter=filter.chars().take(128).collect::<String>().trim().to_ascii_lowercase();let num=filter.parse::<i32>().ok();
 let mut selected=Vec::new();
 for ent in &snapshot.ents{
  let number=i32_at(ent,es::NUMBER);let (schema,kind)=schema_name(world,ent);let d=world.registry.get(schema);
  let idx=d.and_then(|d|d.fields.iter().find(|f|f.offset==es::MODELINDEX)).and_then(|f|field_value(f,ent)).and_then(|v|v.as_i64().and_then(|v|i32::try_from(v).ok()));
  let model=idx.and_then(|idx|model_name(world,idx));
  if !filter.is_empty()&&!num.map_or_else(||match filter.as_str(){"player"|"entity"|"custom"=>kind==filter,_=>kind.contains(&filter)||schema.contains(&filter)||model.as_ref().is_some_and(|m|m.to_ascii_lowercase().contains(&filter))},|n|n==number){continue;}
  selected.push((ent,number,schema,kind,idx,model));
 }
 let total=selected.len();let start=offset.min(total);let mut schemas=BTreeMap::new();
 let rows=selected[start..(start+ENTITY_PAGE).min(total)].iter().map(|(ent,number,schema,kind,idx,model)|{
  let d=world.registry.get(schema);if let Some(d)=d{schemas.entry(*schema).or_insert_with(||json!({"fieldCount":d.fields.len(),"indexedFields":d.fields.len().min(SCHEMA_LIMIT),"fields":schema_fields(d)}));}
  let fields=d.map(|d|d.fields.iter().take(SCHEMA_LIMIT).enumerate().map(|(index,f)|{
   let v=field_value(f,ent);json!({"index":index,"name":field_label(f),"value":v,"available":v.is_some(),"excluded":base_kind(f)==dt::STRING})
  }).collect::<Vec<_>>()).unwrap_or_default();
  json!({"entityId":number,"entityType":i32_at(&ent[..],es::ENTITY_TYPE),"kind":kind,"schema":schema,"modelIndex":idx,"model":model,"fields":fields,"schemaAvailable":d.is_some()})
 }).collect::<Vec<_>>();
 result["available"]=json!(true);result["filter"]=json!(filter);result["totalEntities"]=json!(snapshot.ents.len());result["filteredEntities"]=json!(total);
 result["offset"]=json!(start);result["pageSize"]=json!(ENTITY_PAGE);result["entities"]=json!(rows);result["schemas"]=json!(schemas);
 result["note"]=json!("Core retained decoded entity state using its registered schemas, not an interpolated view or a claim that each value was transmitted in this packet. Baseline/inherited and recompressed values are possible. Only schema-declared numeric fields are shown.");
 result
}
#[cfg(test)]
mod tests{
 use super::*;
 fn field(kind:u32,offset:usize)->Field{Field{raw:[0;dd::SIZE],kind,offset,bits:32,pre:1.}}
 #[test]fn safe_numeric_types_and_bounds(){let mut e=[0;es::SIZE];e[0..4].copy_from_slice(&(-3i32).to_le_bytes());assert_eq!(field_value(&field(dt::INTEGER|dt::SIGNED,0),&e),Some(json!(-3)));assert_eq!(field_value(&field(dt::INTEGER,0),&e),Some(json!(4294967293u32)));e[8..12].copy_from_slice(&42.25f32.to_le_bytes());assert_eq!(field_value(&field(dt::FLOAT,8),&e),Some(json!(42.25)));assert!(field_value(&field(dt::FLOAT,0),&e).is_none());assert!(field_value(&field(dt::FLOAT,es::SIZE-2),&e).is_none());assert!(field_value(&field(dt::STRING,8),&e).is_none());assert!(numeric_name(b"origin[0]\0").is_some());assert!(numeric_name(b"private text").is_none());}
}
