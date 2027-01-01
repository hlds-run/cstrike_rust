//! Local, pure custom spray-logo archive parsing. Never requests a resource
//! from a server and never exposes unrelated cache entries.
use crate::{miptex::{self,MipTex},wad,FormatError};

/// `CustomDecal_Validate` + `Draw_CustomCacheWadInit` + `Draw_ValidateCustomLogo`: a 1024..20480
/// byte WAD3 with exactly one lump ending at the directory, holding a miptex of 1..256 per side
/// with consistent mip offsets and at most 256 palette entries.
pub fn decal_texture(data: &[u8]) -> Option<MipTex> {
    if !(1024..=20480).contains(&data.len()) || data.get(..4)? != b"WAD3" {
        return None;
    }
    let i32_at = |o: usize| data.get(o..o + 4).map(|b| i32::from_le_bytes([b[0], b[1], b[2], b[3]]));
    if i32_at(wad::header::NUM_LUMPS)? != 1 {
        return None;
    }
    let info = usize::try_from(i32_at(wad::header::INFO_TABLE_OFS)?).ok()?;
    if info + wad::lump::RECORD != data.len() {
        return None;
    }
    let (filepos, disksize, size) = (i32_at(info + wad::lump::FILE_POS)?, i32_at(info + wad::lump::DISK_SIZE)?, i32_at(info + wad::lump::SIZE)?);
    if disksize != size || size <= 0 || filepos < wad::header::SIZE as i32 || filepos.checked_add(size)? as usize > info {
        return None;
    }
    let lump = data.get(filepos as usize..(filepos + size) as usize)?;
    let u32_at = |o: usize| lump.get(o..o + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]));
    let (w, h) = (u32_at(miptex::WIDTH)?, u32_at(miptex::HEIGHT)?);
    if !(1..=256).contains(&w) || !(1..=256).contains(&h) {
        return None;
    }
    // The mip offsets follow each other exactly.
    let mut expected = miptex::HEADER_SIZE as u32;
    for level in 0..miptex::MIP_LEVELS {
        if u32_at(miptex::OFFSETS + level * 4)? != expected {
            return None;
        }
        expected += (w >> level).max(1) * (h >> level).max(1);
    }
    let palette = u16::from_le_bytes(lump.get(expected as usize..expected as usize + 2)?.try_into().ok()?);
    if palette > 256 {
        return None;
    }
    let mut tex = MipTex::parse(lump).ok()?;
    // Draw_CustomCacheWadInit names the cached texture "%03i%02i" (-2, n).
    tex.name = "-0200".to_owned();
    tex.data.is_some().then_some(tex)
}

/// Extract only requested logo lumps from an HPAK v1 cache. The caller must
/// verify each returned byte image against its digest before using it.
pub fn hpak_logos<'a>(
    data:&'a [u8],required:&std::collections::HashSet<[u8;16]>,
)->Result<Vec<([u8;16],&'a [u8])>,FormatError>{
    use gs_common::layout::resource as res;
    let bad=|detail:&str|FormatError::Invalid{what:"HPAK",detail:detail.to_owned()};
    let read=|o:usize|data.get(o..o.checked_add(4)?).map(|v|u32::from_le_bytes(v.try_into().ok().unwrap()));
    if data.len()>128*1024*1024||data.get(..4)!=Some(b"HPAK")||read(4)!=Some(1){return Err(bad("invalid header or archive exceeds 128 MiB"));}
    let dir=read(8).ok_or_else(||bad("missing directory"))?as usize;
    let count=read(dir).ok_or_else(||bad("invalid directory"))?as usize;
    if !(1..=32768).contains(&count)||dir<12||dir.checked_add(4+count*(res::SIZE+8)).is_none_or(|end|end>data.len()){return Err(bad("invalid entry count or directory range"));}
    let mut results=Vec::new();
    for i in 0..count {
        let at=dir+4+i*(res::SIZE+8);
        let Some(md5)=data.get(at+res::MD5..at+res::MD5+16).and_then(|v|<[u8;16]>::try_from(v).ok())else{continue;};
        if !required.contains(&md5)||read(at+res::TYPE)!=Some(3)||data[at+res::FLAGS]&4==0{continue;}
        let (Some(offset),Some(size),Some(declared))=(read(at+res::SIZE),read(at+res::SIZE+4),read(at+res::DOWNLOAD_SIZE))else{continue;};
        if size!=declared||!(1024..=20480).contains(&size)||offset<12{continue;}
        let Some(end)=(offset as usize).checked_add(size as usize).filter(|end|*end<=dir)else{continue;};
        if let Some(bytes)=data.get(offset as usize..end){results.push((md5,bytes));}
        if results.len()>=1024{break;}
    }
    Ok(results)
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn only_requested_custom_cache_entries_are_returned(){
        let size=1024usize;let dir=12+size;
        let mut data=vec![0u8;dir+4+144];
        data[..4].copy_from_slice(b"HPAK");
        data[4..8].copy_from_slice(&1u32.to_le_bytes());
        data[8..12].copy_from_slice(&(dir as u32).to_le_bytes());
        data[dir..dir+4].copy_from_slice(&1u32.to_le_bytes());
        let at=dir+4;let digest=[0x17;16];
        data[at+64..at+68].copy_from_slice(&3u32.to_le_bytes());
        data[at+72..at+76].copy_from_slice(&(size as u32).to_le_bytes());
        data[at+76]=4;data[at+77..at+93].copy_from_slice(&digest);
        data[at+136..at+140].copy_from_slice(&12u32.to_le_bytes());
        data[at+140..at+144].copy_from_slice(&(size as u32).to_le_bytes());
        assert!(hpak_logos(&data,&Default::default()).unwrap().is_empty());
        let required=std::collections::HashSet::from([digest]);
        let result=hpak_logos(&data,&required).unwrap();
        assert_eq!(result.len(),1);assert_eq!(result[0].0,digest);assert_eq!(result[0].1.len(),size);
        assert!(decal_texture(result[0].1).is_none());
        data[at+136..at+140].copy_from_slice(&(dir as u32).to_le_bytes());
        assert!(hpak_logos(&data,&required).unwrap().is_empty());
    }
}
