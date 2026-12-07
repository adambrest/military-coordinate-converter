/* Render the current geographic frame on a larger, isolated map. */
(function(root){
 'use strict';
 // The PNG keeps the shape of the map it came from, so a square map gives a square
 // image. A small map is enlarged toward Full HD to pull in finer tiles; a map already
 // larger than that is left at its own size rather than shrunk, because an export
 // coarser than the screen it was taken from is worse than a screenshot, and a phone
 // held in portrait is exactly the case that would have lost.
 // Nor is it coarser than the screen's own pixels (a phone has three to each CSS
 // pixel), up to an edge every browser's canvas can hold.
 const MAX_EDGE=1920,MAX_SHORT_EDGE=1080,MIN_EDGE=64,FLASH_MS=450,MAX_DENSE_EDGE=4096;
 function dimensions(size,ratio=1){
  const long=Math.max(size.x,size.y),short=Math.min(size.x,size.y);
  const dense=Math.min(ratio||1,3,MAX_DENSE_EDGE/long);
  const scale=Math.max(1,Math.min(MAX_EDGE/long,MAX_SHORT_EDGE/short),dense);
  const width=Math.max(1,Math.floor(size.x*scale)),height=Math.max(1,Math.floor(size.y*scale));
  return {width,height,scale:Math.min(width/size.x,height/size.y)};
 }
 // The white blink of a phone screenshot, over the map being saved. The pointer is
 // hidden for as long as it lasts, to show that it is not part of the picture.
 function flash(container){
  const el=document.createElement('div'),page=document.documentElement;
  el.className='snapshot-flash';container.append(el);page.classList.add('snapshot-flashing');
  const fade=el.animate?.([{opacity:.95},{opacity:0}],{duration:FLASH_MS,easing:'ease-out'});
  // A hidden tab pauses the animation; the timer keeps the download from waiting on it.
  const wait=new Promise(resolve=>setTimeout(resolve,FLASH_MS+(fade?150:0)));
  return Promise.race([fade?fade.finished.catch(()=>{}):wait,wait]).then(()=>{el.remove();page.classList.remove('snapshot-flashing');});
 }
 const copyContent=value=>value?.cloneNode?value.cloneNode(true):value;
 const textSelector='.leaflet-tooltip,.country-name,.broad-name,.grid-label-edge';
 // The white edge is a fifth of the letter height: enough to lift text off any ground,
 // not so much that small letters fill in.
 // Text on a white backing of its own needs no edge.
 function drawText(ctx,text,x,y,font='600 14px system-ui',align='left',edge=true){
  ctx.save();ctx.font=font;ctx.textAlign=align;ctx.textBaseline='top';ctx.lineJoin='round';ctx.strokeStyle='white';ctx.lineWidth=Math.max(2,parseFloat(font.match(/([\d.]+)px/)?.[1]||14)*.2);if(edge)ctx.strokeText(text,x,y);ctx.fillStyle='#172b40';ctx.fillText(text,x,y);ctx.restore();
 }
 // Everything written on the picture is sized by how much larger than the screen it
 // is drawn (u), so it reads the size it did on the map instead of shrinking as the
 // image grows. Point names and grid numbers are already that size in the stage.
 function annotations(stage,canvas,map,credits,u=1){
  const ctx=canvas.getContext('2d'),base=stage.getBoundingClientRect();
  // html2canvas leaves its offscreen-stage translation on the context.
  ctx.save();ctx.setTransform(1,0,0,1,0,0);
  for(const el of stage.querySelectorAll(textSelector)){
   const style=getComputedStyle(el),box=el.getBoundingClientRect();
   if(style.display==='none'||style.visibility==='hidden'||el.classList.contains('off')||!box.width)continue;
   const sized=el.matches('.chosen-point-label,.grid-label-edge'),shown=parseFloat(style.fontSize);
   const fontSize=sized?shown:Math.max(13,shown*u),font=`${style.fontWeight} ${fontSize}px ${style.fontFamily}`;
   const padX=sized?parseFloat(style.paddingLeft||0):0,padY=sized?parseFloat(style.paddingTop||0):0;
   const leading=sized?parseFloat(style.lineHeight)||fontSize:fontSize*1.3;
   // A long name stacks at the width it stacks at on the map.
   const limit=sized?(parseFloat(style.maxWidth)||Infinity)-2*padX:Math.max(40,box.width);
   ctx.font=font;const lines=[];let line='';
   for(const word of el.textContent.trim().split(/\s+/)){
    const next=line?line+' '+word:word;
    if(line&&ctx.measureText(next).width>limit){lines.push(line);line=word;}else line=next;
   }
   if(line)lines.push(line);
   const x=box.left-base.left+box.width/2;let y=box.top-base.top-(fontSize-shown)/2;
   // Point names and grid numbers sit on the white backing they have on the map. It is
   // measured from the letters as this canvas draws them, never from the page's box:
   // the two can set the same font a little differently, and the backing has to fit
   // what is actually drawn, every line of it.
   if(sized){
    const width=Math.max(...lines.map(text=>ctx.measureText(text).width))+2*padX,height=lines.length*leading+2*padY;
    const left=x-width/2,top=box.top-base.top+box.height/2-height/2;ctx.beginPath();
    if(ctx.roundRect)ctx.roundRect(left,top,width,height,4*u);else ctx.rect(left,top,width,height);
    ctx.fillStyle='rgba(255,255,255,.92)';ctx.fill();ctx.lineWidth=Math.max(1,u/2);ctx.strokeStyle='rgba(30,58,95,.25)';ctx.stroke();
    y=top+padY+(leading-fontSize)/2;
   }
   for(const text of lines){drawText(ctx,text,x,y,font,'center',!sized);y+=leading;}
  }
  // Draw a metric ruler in the exported frame, independent of hidden UI controls.
  const maxWidth=Math.min(160*u,canvas.width/3),mid=canvas.height/2;
  const meters=map.distance(map.containerPointToLatLng([0,mid]),map.containerPointToLatLng([maxWidth,mid]));
  const power=10**Math.floor(Math.log10(meters)),fraction=meters/power;
  const distance=([1,2,3,5,10].filter(n=>n<=fraction).at(-1)||1)*power;
  const width=maxWidth*distance/meters,x=18*u,y=canvas.height-18*u;
  ctx.beginPath();ctx.moveTo(x,y-7*u);ctx.lineTo(x,y);ctx.lineTo(x+width,y);ctx.lineTo(x+width,y-7*u);ctx.lineWidth=5*u;ctx.strokeStyle='white';ctx.stroke();ctx.lineWidth=2*u;ctx.strokeStyle='#172b40';ctx.stroke();
  drawText(ctx,distance>=1000?`${distance/1000} km`:`${Number(distance.toPrecision(3))} m`,x,y-27*u,`600 ${14*u}px system-ui`);
  // Provider attribution is visible as well as retained in PNG metadata.
  const small=`${11*u}px system-ui`;ctx.font=small;let line='',lines=[];
  for(const word of credits.split(/\s+/)){const next=line?line+' '+word:word;if(line&&ctx.measureText(next).width>canvas.width*.6){lines.push(line);line=word;}else line=next;}if(line)lines.push(line);
  lines.forEach((line,i)=>drawText(ctx,line,canvas.width-12*u,canvas.height-12*u-(lines.length-i)*14*u,small,'right'));
  ctx.restore();
 }
 function cloneLayer(layer,target,screenZoom,scale=1){
  if(layer.snapshotFactory){layer.snapshotFactory(target,{screenZoom,scale});return;}
  const options={...layer.options,interactive:false};delete options.renderer;
  // Dots and lines are sized in screen pixels, so they grow with the picture too.
  if(layer instanceof L.Path&&Number.isFinite(options.weight))options.weight*=scale;
  let copy;
  if(layer instanceof L.TileLayer){
   copy=new layer.constructor(layer._url,{...options,crossOrigin:'anonymous',keepBuffer:0,maxZoom:30,minZoom:0});
   MapSupport.seamless(copy);
   copy.snapshotErrors=new Set();
   copy.on('tileerror',e=>copy.snapshotErrors.add(e.coords.x+':'+e.coords.y+':'+e.coords.z));
   copy.on('tileload',e=>copy.snapshotErrors.delete(e.coords.x+':'+e.coords.y+':'+e.coords.z));
  }else if(layer instanceof L.Circle){copy=L.circle(layer.getLatLng(),{...options,radius:layer.getRadius()});}
  else if(layer instanceof L.CircleMarker){copy=L.circleMarker(layer.getLatLng(),{...options,radius:layer.getRadius()*scale});}
  else if(layer instanceof L.Polygon){copy=L.polygon(layer.getLatLngs(),options);}
  else if(layer instanceof L.Polyline){copy=L.polyline(layer.getLatLngs(),options);}
  else if(layer instanceof L.Marker){
   const icon=layer.options.icon;
   if(icon instanceof L.DivIcon)options.icon=L.divIcon({...icon.options,html:copyContent(icon.options.html)});
   copy=L.marker(layer.getLatLng(),options);
  }
  if(!copy)return;
  const tooltip=layer.getTooltip?.();
  if(tooltip&&layer.isTooltipOpen())copy.bindTooltip(copyContent(tooltip.getContent()),{...tooltip.options,interactive:false,offset:L.point(tooltip.options.offset||[0,0]).multiplyBy(scale)});
  copy.addTo(target);return copy;
 }
 function crc32(bytes){let crc=0xffffffff;for(const b of bytes){crc^=b;for(let n=0;n<8;n++)crc=crc&1?0xedb88320^(crc>>>1):crc>>>1;}return (crc^0xffffffff)>>>0;}
 async function metadata(blob,credits,frame){
  const bytes=new Uint8Array(await blob.arrayBuffer());
  const value=new TextEncoder().encode('Source\0\0\0\0\0'+credits+'\nView: '+JSON.stringify(frame));
  const chunk=new Uint8Array(value.length+12),view=new DataView(chunk.buffer);
  view.setUint32(0,value.length);chunk.set([105,84,88,116],4);chunk.set(value,8);view.setUint32(chunk.length-4,crc32(chunk.subarray(4,-4)));
  // IHDR is always the first PNG chunk (33 bytes including the signature).
  return new Blob([bytes.subarray(0,33),chunk,bytes.subarray(33)],{type:'image/png'});
 }
 root.createMapSnapshot=function(source,{onStatus=()=>{},basemap}={}){
  let busy=false;
  const say=(text,kind)=>onStatus(text,kind);
  const button=MapSupport.mapButton(source,{position:'topleft',className:'map-save-image',title:'Snapshot current view',icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="4"/></svg>',onClick:()=>save()});
  async function save({points=[],fit=false}={}){
   if(busy)return;busy=true;button.busy(true);
   let target,stage;
   try{
    source.stop();
    const size=source.getSize();if(!size.x||!size.y)throw Error('Open the map before taking a snapshot.');
    const center=source.getCenter(),zoom=source.getZoom(),frame={center:{lat:center.lat,lon:center.lng},zoom,bounds:source.getBounds().toBBoxString()};
    // A collapsed container would otherwise be blown up to a nonsense zoom and save a
    // blank frame that looks like a successful export.
    if(Math.min(size.x,size.y)<MIN_EDGE)throw Error('The map is too small to snapshot. Make the map larger and try again.');
    const flashed=flash(source.getContainer());
    const {width,height,scale}=dimensions(size,root.devicePixelRatio);let exportZoom=zoom+Math.log2(scale);
    // Capture the layer set now; asynchronous tile loading must not refit the live map.
    const layers=[];source.eachLayer(layer=>layers.push(layer));
    const base=fit&&basemap?.();if(base&&!layers.includes(base))layers.push(base);
    const credits=[...new Set(layers.map(layer=>layer.getAttribution?.()).filter(Boolean))].join(' | ');
    const plain=document.createElement('div');plain.innerHTML=credits;
    const creditText=plain.textContent+' '+[...plain.querySelectorAll('a[href]')].map(a=>a.href).join(' ');
    say('Preparing '+width+' × '+height+' snapshot…');
    stage=document.createElement('div');stage.className='snapshot-stage';stage.style.width=width+'px';stage.style.height=height+'px';stage.style.setProperty('--snapshot-scale',scale);document.body.append(stage);
    for(const name of ['map-broad','labels-off'])stage.classList.toggle(name,(!fit||name==='labels-off')&&source.getContainer().classList.contains(name));
    target=L.map(stage,{zoomSnap:0,zoomAnimation:false,fadeAnimation:false,attributionControl:false,zoomControl:false,preferCanvas:true,trackResize:false,maxZoom:30,minZoom:0,dragging:false,scrollWheelZoom:false,doubleClickZoom:false,touchZoom:false,keyboard:false}).setView(center,exportZoom,{animate:false});
    if(fit&&points.length){
     target.fitBounds(points.map(p=>[p.lat,p.lon]),{padding:[40*scale,40*scale],maxZoom:16+Math.log2(scale),animate:false});
     exportZoom=target.getZoom();const fitted=target.getCenter();frame.center={lat:fitted.lat,lon:fitted.lng};frame.zoom=exportZoom-Math.log2(scale);frame.bounds=target.getBounds().toBBoxString();
    }
    for(const [name,pane] of Object.entries(source.getPanes())){
     if(!target.getPane(name))target.createPane(name);
     if(pane.style.zIndex)target.getPane(name).style.zIndex=pane.style.zIndex;
    }
    const tiles=[];
    for(const layer of layers){
     // The grid is told the zoom this frame has on screen, so it draws the lines the
     // map shows there and no finer ones for the larger image.
     const copy=cloneLayer(layer,target,Math.round(frame.zoom),scale);if(copy instanceof L.TileLayer)tiles.push(copy);
    }
    MapSupport.labelLayout(target).run();
    // Use the deepest imagery which covers this entire frame, not just its center.
    for(const tile of tiles.filter(tile=>tile._url.includes('World_Imagery'))){
     try{
      const native=await MapSupport.imageryZoom(target.getCenter().lat,target.getCenter().lng,width,height,url=>fetch(url,{signal:AbortSignal.timeout(5000)}),exportZoom);
      // Re-added rather than redrawn: Leaflet's redraw() takes the map's zoom unrounded,
      // and at this frame's fractional zoom it asks Esri for tiles like /tile/17.8/…,
      // which come back as "Map data not yet available" placeholders.
      if(native!==tile.options.maxNativeZoom){tile.options.maxNativeZoom=native;tile.snapshotErrors.clear();tile.remove();tile.addTo(target);}
     }catch(_){/* The already-established native ceiling remains usable. */}
    }
    const deadline=Date.now()+30000;
    while(tiles.some(tile=>tile.isLoading())){
     if(Date.now()>deadline)throw Error('Snapshot tiles took too long to load. Try again when the connection improves.');
     await new Promise(resolve=>setTimeout(resolve,100));
    }
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    if(tiles.some(tile=>tile.snapshotErrors.size))throw Error('Some snapshot tiles are unavailable. Try another layer or a smaller area.');
    for(const tile of stage.querySelectorAll('img.leaflet-tile'))if(!tile.complete||!tile.naturalWidth)throw Error('Some snapshot tiles are unavailable. Try another layer or a smaller area.');
    for(const canvas of stage.querySelectorAll('canvas'))canvas.toDataURL();
    const canvas=await root.html2canvas(stage,{useCORS:true,allowTaint:false,logging:false,scale:1,width,height,windowWidth:width,windowHeight:height,ignoreElements:el=>el.classList?.contains('leaflet-control')||el.matches?.(textSelector)});
    annotations(stage,canvas,target,plain.textContent,scale);
    const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!png)throw Error('The device could not create a snapshot at this size.');
    const blob=await metadata(png,creditText,frame),url=URL.createObjectURL(blob),link=document.createElement('a');
    await flashed;
    link.href=url;link.download='mike-golf-romeo-map.png';link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);say('');
    return {width,height,frame};
   }catch(error){say(error.message||'Could not save the snapshot.','error');}
   finally{target?.remove();stage?.remove();busy=false;button.busy(false);}
  }
  return {save};
 };
 root.createMapSnapshot.dimensions=dimensions;
})(globalThis);
