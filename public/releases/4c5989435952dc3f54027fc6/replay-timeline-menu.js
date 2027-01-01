// One compact contextual menu for the main timeline and camera key tracks.
// It never steals native text editing or the viewport's radial menu.
export function createTimelineMenu(viewer,{onOpen=()=>{},onClose=()=>{}}={}){
 const root=document.createElement("div");root.id="timelineContextMenu";root.className="timeline-context-menu";root.setAttribute("role","menu");root.hidden=true;viewer.append(root);
 let anchor=null,point=null,pages=[];
 const open=()=>!root.hidden;
 const buttons=()=>[...root.querySelectorAll("button:not(:disabled)")];
 const focusFirst=()=>buttons()[0]?.focus({preventScroll:true});
 function place(){if(!open())return;const bounds=viewer.getBoundingClientRect(),width=Math.min(280,Math.max(100,Math.min(innerWidth,bounds.width)-16));
  root.style.width=width+"px";root.style.maxHeight=Math.max(80,Math.min(innerHeight,bounds.height)-16)+"px";
  const r=root.getBoundingClientRect(),left=Math.max(8,Math.min(innerWidth-r.width-8,point.x)),top=Math.max(8,Math.min(innerHeight-r.height-8,point.y));
  // Fixed descendants of a fullscreen viewer remain inside that viewer.
  root.style.left=left+"px";root.style.top=top+"px";
 }
 function close(restore=true){if(!open())return;root.hidden=true;pages=[];onClose();if(restore){if(anchor?.isConnected&&anchor.getClientRects().length)anchor.focus({preventScroll:true});else viewer.querySelector("#canvas3d")?.focus({preventScroll:true});}anchor=null;}
 function row(label,attrs={}){const b=document.createElement("button");b.type="button";b.setAttribute("role","menuitem");for(const [k,v] of Object.entries(attrs))b.setAttribute(k,v);b.textContent=label;return b;}
 function render(){const page=pages.at(-1);root.replaceChildren();root.setAttribute("aria-label",page.title);
  const title=document.createElement("div");title.className="timeline-context-title";title.textContent=page.title;
  if(pages.length>1){const back=row("‹ Back");back.className="timeline-context-back";back.onclick=()=>{pages.pop();render();};title.prepend(back);}
  root.append(title);
  for(const item of page.items){if(item.separator){root.append(document.createElement("hr"));continue;}const b=row(item.label,{"data-action":item.id});b.disabled=!!item.disabled;if(item.icon){b.classList.add("timeline-context-icon-row");b.prepend(item.icon());}
   if(item.checked!=null){b.setAttribute("role","menuitemradio");b.setAttribute("aria-checked",String(item.checked));}
   if(item.children){b.setAttribute("aria-haspopup","menu");}
   if(item.hint||item.children){const hint=document.createElement("small");hint.textContent=item.children?"›":item.hint;b.append(hint);}
   if(item.danger)b.dataset.danger="true";
   b.onclick=()=>{if(item.children){pages.push({title:item.label,items:item.children});render();return;}close();item.run?.();};
   root.append(b);
  }place();focusFirst();
 }
 function show(title,items,x,y,focus=document.activeElement){if(open())close(false);anchor=focus;point={x,y};pages=[{title,items}];root.hidden=false;onOpen();render();}
 document.addEventListener("pointerdown",e=>{if(open()&&!root.contains(e.target))close(false);},true);
 root.addEventListener("contextmenu",e=>{e.preventDefault();e.stopPropagation();});
 document.addEventListener("keydown",e=>{if(!open())return;
  e.stopImmediatePropagation();
  if(e.key==="Escape"){e.preventDefault();close();return;}
  if(e.key==="Enter"||e.key===" ")return;
  const list=buttons(),i=list.indexOf(document.activeElement);
  if(e.key==="ArrowLeft"&&pages.length>1){e.preventDefault();pages.pop();render();return;}
  if(e.key==="ArrowRight"&&document.activeElement?.hasAttribute("aria-haspopup")){e.preventDefault();document.activeElement.click();return;}
  const dir=e.key==="ArrowDown"||e.key==="Tab"&&!e.shiftKey?1:e.key==="ArrowUp"||e.key==="Tab"&&e.shiftKey?-1:0;
  e.preventDefault();if(e.key==="Home")list[0]?.focus();else if(e.key==="End")list.at(-1)?.focus();else if(dir&&list.length)list[(i+dir+list.length)%list.length]?.focus();
 },true);
 window.addEventListener("resize",place);window.addEventListener("blur",()=>close(false));document.addEventListener("fullscreenchange",()=>close(false));
 document.addEventListener("visibilitychange",()=>{if(document.hidden)close(false);});
 return {show,close,get open(){return open();}};
}
