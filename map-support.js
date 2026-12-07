/* Shared map presentation and offline regional context. */
(function(root){
  const regions=[
    {id:'sg',name:'Singapore',lat:1.35,lon:103.82,zoom:11},
    {id:'thailand',name:'Thailand · Sai Yok',lat:14.00287,lon:99.24459,zoom:9},
    {id:'taiwan',name:'Taiwan',lat:23.7,lon:120.95,zoom:8},
    {id:'australia',name:'Australia · Shoalwater Bay',lat:-22.65,lon:150.35,zoom:9},
    {id:'brunei',name:'Brunei',lat:4.65,lon:114.75,zoom:9}
  ];
  const TIMEZONE_VIEWS={
    'Asia/Singapore':[1.35,103.82], 'Asia/Kuala_Lumpur':[3.14,101.69],
    'Asia/Kuching':[1.55,110.34], 'Asia/Brunei':[4.90,114.94],
    'Asia/Bangkok':[13.76,100.50], 'Asia/Taipei':[25.03,121.56],
    'Asia/Hong_Kong':[22.32,114.17], 'Asia/Tokyo':[35.68,139.69],
    'Australia/Brisbane':[-27.47,153.03], 'Australia/Sydney':[-33.87,151.21],
    'Australia/Melbourne':[-37.81,144.96], 'Australia/Perth':[-31.95,115.86],
    'Europe/London':[51.51,-0.13], 'America/New_York':[40.71,-74.01],
    'America/Los_Angeles':[34.05,-118.24]
  };
  function baseView(timezone=Intl.DateTimeFormat().resolvedOptions().timeZone){
    const point=TIMEZONE_VIEWS[timezone];
    return point?{lat:point[0],lon:point[1],zoom:10}:{lat:20,lon:0,zoom:2};
  }
  // One lookup per page and source: the converter and both maps share the answer
  // instead of each asking the network.
  const lookups=new Map();
  function approximateLocation(options){
    const helper=(options&&options.helper)||'';
    if(!lookups.has(helper)){
      const found=lookup(helper);lookups.set(helper,found);
      // A stand-in (offline, refused, timed out) is not kept, so a later map asks again.
      found.ready.then(p=>{if(!p||!p.time)lookups.delete(helper);});
    }
    return lookups.get(helper);
  }
  function lookup(helper){
    const key='map-base-location-v1';
    let deviceZone='';
    let guess={lat:20,lon:0,zoom:2};
    try{
      deviceZone=Intl.DateTimeFormat().resolvedOptions().timeZone;
      guess=baseView(deviceZone);
    }catch(_){}
    const settled=p=>({current:()=>p,ready:Promise.resolve(p)});
    const valid=p=>p&&Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&Math.abs(p.lat)<=85&&Math.abs(p.lon)<=180;
    try{const saved=JSON.parse(sessionStorage.getItem(key));if(valid(saved)&&Date.now()-saved.time<21600000)return settled(saved);}catch(_){}
    // The IP answer is the accurate one and is preferred whenever it arrives; the
    // timezone view stands in meanwhile so the map never waits on the network.
    if(typeof fetch!=='function'||globalThis.navigator?.onLine===false)return settled(guess);
    // Our own endpoint when there is one: it answers from the nearest edge rather
    // than across the world, and asking it means no third party is told anything.
    const source=helper
      ?{url:helper.replace(/\/$/,'')+'/where',read:d=>({lat:d.lat,lon:d.lon,zone:d.timezone})}
      :{url:'https://ipapi.co/json/',read:d=>({lat:d.latitude,lon:d.longitude,zone:d.timezone})};
    // Only coarse coordinates are retained. No IP address or fingerprint is stored.
    const ready=Promise.resolve().then(()=>{
      const controller=typeof AbortController==='function'?new AbortController():null;
      // The timer is always cleared so a pending lookup cannot hold the page open.
      const timer=controller?setTimeout(()=>controller.abort(),2000):0;
      const options2={credentials:'omit',referrerPolicy:'no-referrer'};
      if(controller)options2.signal=controller.signal;
      return fetch(source.url,options2).finally(()=>clearTimeout(timer));
    })
      .then(r=>{if(!r.ok)throw Error();return r.json();})
      .then(data=>{const answer=source.read(data)||{};const p={lat:answer.lat,lon:answer.lon};if(!valid(p))return guess;
        // An address says where the network leaves the internet, which on a mobile
        // carrier can be another country entirely; the device clock says where its
        // owner believes they are. When the two disagree the clock is the safer of
        // the pair, so the map stays put rather than jumping abroad.
        if(answer.zone&&deviceZone&&answer.zone!==deviceZone)return guess;
        guess={lat:Math.round(p.lat*100)/100,lon:Math.round(p.lon*100)/100,zoom:10,time:Date.now()};
        try{sessionStorage.setItem(key,JSON.stringify(guess));}catch(_){}return guess;
      }).catch(()=>guess);
    return {current:()=>guess,ready};
  }
  // Tiles covering a small box around a point, at the zooms the pickers open on.
  function tileUrls(lat,lon,zooms,radius){
    const urls=[];
    for(const z of zooms){
      const count=2**z;
      const cx=Math.floor((longitude(lon)+180)/360*count);
      const radians=Math.max(-85,Math.min(85,lat))*Math.PI/180;
      const cy=Math.floor((1-Math.asinh(Math.tan(radians))/Math.PI)/2*count);
      for(let dx=-radius;dx<=radius;dx++)for(let dy=-radius;dy<=radius;dy++){
        const x=((cx+dx)%count+count)%count,y=cy+dy;
        if(y<0||y>=count)continue;
        urls.push('https://tile.openstreetmap.org/'+z+'/'+x+'/'+y+'.png');
        urls.push(imageryService+'/tile/'+z+'/'+y+'/'+x);
      }
    }
    return urls;
  }
  // Warms the service worker tile cache so the pickers open on ready imagery.
  // Metered and very slow connections are left alone.
  async function prefetchTiles(point,options){
    const {zooms=[9,11,13],radius=1,concurrency=4,request=globalThis.fetch}=options||{};
    if(typeof request!=='function'||!point)return 0;
    const connection=globalThis.navigator?.connection;
    // Only a fast link warms the cache: on 3G the reader's own requests need the bandwidth.
    if(connection?.saveData||/(^|-)[23]g$/.test(connection?.effectiveType||''))return 0;
    const urls=tileUrls(point.lat,point.lon,zooms,radius);
    let index=0,stored=0;
    const worker=async()=>{
      while(index<urls.length){
        const url=urls[index++];
        try{await request(url,{mode:'no-cors',credentials:'omit'});stored++;}catch(_){}
      }
    };
    await Promise.all(Array.from({length:Math.min(concurrency,urls.length)},worker));
    return stored;
  }
  function marker(map,p,onClick){
    const label=document.createElement('span');label.textContent=p.name||'Point '+p.number;
    const pin=L.circleMarker([p.lat,p.lon],{radius:6,color:'#fff',weight:1.5,fillColor:'#2563eb',fillOpacity:1,interactive:!!onClick,labelRank:p.number??1e6})
      .bindTooltip(label,{permanent:true,direction:'top',offset:[0,-5],className:'map-point-label chosen-point-label'})
      .on('click',e=>{L.DomEvent.stopPropagation(e);onClick?.(p);});
    // A name that stacks leaves its box as wide as the limit it wrapped at, wider than
    // any of its lines. The box is brought in to the longest line, then put back over
    // the point, so the white backing always fits the words.
    pin.on('tooltipopen',e=>{
      const box=e.tooltip.getElement();if(!box)return;
      box.style.width='';
      const style=getComputedStyle(box),edges=['paddingLeft','paddingRight','borderLeftWidth','borderRightWidth'].reduce((sum,k)=>sum+(parseFloat(style[k])||0),0);
      const fitted=Math.ceil(label.getBoundingClientRect().width+edges);
      if(fitted<box.getBoundingClientRect().width-1){box.style.width=fitted+'px';e.tooltip.update();}
    });
    const wrap=()=>pin.setLatLng([p.lat,p.lon+360*Math.round((map.getCenter().lng-p.lon)/360)]);
    pin.on('add',()=>{wrap();map.on('moveend',wrap);});pin.on('remove',()=>map.off('moveend',wrap));
    return pin;
  }
  // Point names never sit on one another. Each label tries above its point, then to
  // the side, below and the corners, and takes the first place clear of labels and
  // points already placed; point 1 chooses first. With nowhere clear it steps aside
  // until the reader zooms in. The choice to show names at all is shared by both maps.
  const LABELS_KEY="map-point-labels-v1";
  function labelsWanted(){try{return localStorage.getItem(LABELS_KEY)!=="off";}catch(_){return true;}}
  // Every map with a Labels switch follows one setting, so turning it on or off in one
  // place (or the app doing so) shows on the other map too, without a reload.
  const labelMaps=new Set();
  function setLabels(on){try{localStorage.setItem(LABELS_KEY,on?"on":"off");}catch(_){}for(const follow of labelMaps)follow(on);}
  // Settings the app turns on when what the reader is doing calls for them. Turning
  // one back off afterward is an answer, so that rule stays quiet for the rest of the
  // session (this tab). Kept in memory as well, for when storage is refused.
  const AUTO_KEY="map-auto-settings-v1";
  let autoState;
  function autoRules(){
    if(!autoState){try{autoState=JSON.parse(sessionStorage.getItem(AUTO_KEY))||{};}catch(_){autoState={};}}
    return autoState;
  }
  function autoSetting(name){
    const save=()=>{try{sessionStorage.setItem(AUTO_KEY,JSON.stringify(autoState));}catch(_){}};
    return {
      allowed:()=>!autoRules()[name]?.declined,
      // True when the app may turn the setting on; records that it did.
      fire(){const s=autoRules();if(s[name]?.declined)return false;s[name]={fired:true};save();return true;},
      // The reader turned it off. Only an answer to a setting the app turned on.
      turnedOff(){const s=autoRules();if(s[name]?.fired){s[name]={declined:true};save();}}
    };
  }
  const labelsRule=autoSetting("labels");
  // A point was given a name: with labels off it would not show, so turn them on.
  function pointNamed(){
    if(labelsWanted()||!labelsRule.allowed())return false;
    labelsRule.fire();setLabels(true);return true;
  }
  // A click on the map does nothing while the crosshair is in use, so a few clicks in a
  // row usually mean someone expects a click to add a point. Tap to add is offered in a
  // small corner note that closes by itself, at most once a session across both maps.
  const TAP_TIP_KEY="map-tap-tip-v1";let tapTipShown=false;
  function tapTip(map,{toggle}){
    let times=[],control=null,timer,lone=null;
    const shown=()=>{try{return tapTipShown||sessionStorage.getItem(TAP_TIP_KEY)==="1";}catch(_){return tapTipShown;}};
    function hide(){clearTimeout(timer);control?.remove();control=null;}
    function show(){
      tapTipShown=true;try{sessionStorage.setItem(TAP_TIP_KEY,"1");}catch(_){}
      control=L.control({position:"topright"});
      control.onAdd=()=>{
        const box=L.DomUtil.create("div","map-tap-tip");box.setAttribute("role","status");
        L.DomUtil.create("span","",box).textContent="Add points by tapping the map?";
        const yes=L.DomUtil.create("button","map-tap-tip-yes",box);yes.type="button";yes.textContent="Turn on Tap to add";
        const no=L.DomUtil.create("button","map-tap-tip-close",box);no.type="button";no.textContent="×";no.setAttribute("aria-label","Dismiss");
        L.DomEvent.disableClickPropagation(box);
        yes.addEventListener("click",()=>{hide();toggle.checked=true;toggle.dispatchEvent(new Event("change",{bubbles:true}));});
        no.addEventListener("click",hide);
        return box;
      };
      control.addTo(map);timer=setTimeout(hide,9000);
    }
    toggle.addEventListener("change",()=>{if(toggle.checked)hide();});
    // Clicks that zoom the map are not attempts to add a point. A zoom of any kind
    // starts the count again, and a click counts only once it has stood alone: a second
    // one straight after it makes the pair a double click, and neither is counted.
    const DOUBLE=400;
    map.on("zoomstart",()=>{clearTimeout(lone);lone=null;times=[];});
    return {
      // A click on the map while Tap to add is off.
      tap(){
        if(control||shown())return;
        if(lone){clearTimeout(lone);lone=null;return;}
        const now=Date.now();
        lone=setTimeout(()=>{
          lone=null;if(control||shown())return;
          times=times.filter(t=>now-t<10000);times.push(now);
          if(times.length>=3){times=[];show();}
        },DOUBLE);
      },
      hide(){clearTimeout(lone);lone=null;hide();}
    };
  }
  // Points added one after another quickly (5 in 15 seconds) read as a route being
  // traced. A retracted add (a double tap that became a zoom) does not count.
  function quickAdds(count=5,within=15000){
    let times=[];
    return {
      add(){const now=Date.now();times=times.filter(t=>now-t<within);times.push(now);return times.length>=count;},
      retract(){times.pop();}
    };
  }
  const PLACES=[["top",[0,-5]],["right",[6,0]],["left",[-6,0]],["bottom",[0,5]],["top",[14,-5]],["top",[-14,-5]],["bottom",[14,5]],["bottom",[-14,5]]];
  function labelLayout(map,{toggle}={}){
    let on=labelsWanted(),frame=0;
    const container=map.getContainer();
    const box=(dir,p,w,h,[dx,dy])=>{
      const x=p.x+dx,y=p.y+dy;
      if(dir==="top")return {x:x-w/2,y:y-h-6,w,h};
      if(dir==="bottom")return {x:x-w/2,y:y+6,w,h};
      if(dir==="right")return {x:x+6,y:y-h/2,w,h};
      return {x:x-w-6,y:y-h/2,w,h};
    };
    const clash=(a,b)=>a.x<b.x+b.w+2&&b.x<a.x+a.w+2&&a.y<b.y+b.h+2&&b.y<a.y+a.h+2;
    function layout(){
      container.classList.toggle("labels-off",!on);
      if(!on||!map._loaded)return;
      const size=map.getSize(),labels=[];
      map.eachLayer(l=>{
        const t=l.getTooltip?.();
        if(!t||!/chosen-point-label/.test(t.options.className||"")||!t.getElement?.())return;
        const p=map.latLngToContainerPoint(l.getLatLng());
        if(p.x<-60||p.y<-60||p.x>size.x+60||p.y>size.y+60)return;
        labels.push({l,t,p});
      });
      labels.sort((a,b)=>(a.l.options.labelRank??1e6)-(b.l.options.labelRank??1e6));
      const placed=[];
      labels.forEach(({t,p},k)=>{
        const el=t.getElement(),w=el.offsetWidth,h=el.offsetHeight;
        let pick=null;
        for(const [dir,off] of PLACES){
          const r=box(dir,p,w,h,off);
          if(placed.some(q=>clash(q,r)))continue;
          if(labels.some((o,j)=>j!==k&&o.p.x>r.x-5&&o.p.x<r.x+r.w+5&&o.p.y>r.y-5&&o.p.y<r.y+r.h+5))continue;
          pick={dir,off,r};break;
        }
        el.classList.toggle("label-aside",!pick);
        if(!pick)return;
        const o=t.options.offset;
        if(t.options.direction!==pick.dir||!o||o.x!==pick.off[0]||o.y!==pick.off[1]){t.options.direction=pick.dir;t.options.offset=L.point(pick.off);t.update();}
        placed.push(pick.r);
      });
    }
    const run=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(layout);};
    map.on("zoomend moveend resize layeradd",run);
    if(toggle){
      toggle.checked=on;
      labelMaps.add(next=>{on=next;toggle.checked=next;layout();});
      toggle.addEventListener("change",()=>{if(!toggle.checked)labelsRule.turnedOff();setLabels(toggle.checked);});
    }
    return {run,visible:()=>on};
  }
  // The grid starts off and, once set, stays as the reader left it on both maps.
  const GRID_KEY="map-grid-v1";
  function gridToggle(input,onChange){
    const read=()=>{try{input.checked=localStorage.getItem(GRID_KEY)==="on";}catch(_){input.checked=false;}};
    read();
    input.addEventListener("change",()=>{try{localStorage.setItem(GRID_KEY,input.checked?"on":"off");}catch(_){}onChange?.();});
    // Each map picks up a change made on the other when it is next opened.
    return {sync(){const was=input.checked;read();if(was!==input.checked)onChange?.();}};
  }
  function context(map,onClick){
    const land=L.layerGroup().addTo(map),pins=L.layerGroup();
    for(const c of Object.values(root.MAP_CONTEXT||{})){
      for(const poly of c.land||[])L.polygon(poly.map(p=>[p[1],p[0]]),{pane:'offlineLand',color:'#a8bcc2',weight:.6,fillColor:'#f3f3eb',fillOpacity:1,interactive:false}).addTo(land);
      for(const p of c.landmarks||[])marker(map,p,onClick).addTo(pins);
    }
    const update=()=>{if(map.getZoom()>=8){if(!map.hasLayer(pins))pins.addTo(map);}else if(map.hasLayer(pins))map.removeLayer(pins);};
    map.on('zoomend',update);return {update};
  }
  // Leaflet's maxBounds keeps the whole viewport inside the box, so a zoomed-in
  // crosshair stops well short of a country's edge. Expanding the box by half a
  // screen in every direction limits the map center - the crosshair - instead.
  const LAT_EDGE=85.0511287798;
  // A lon span wide enough that worldCopyJump still slides freely across copies.
  const latitudeOnly=()=>L.latLngBounds(L.latLng(-LAT_EDGE,-1080),L.latLng(LAT_EDGE,1080));
  function clampLatitude(map){map.setMaxBounds(latitudeOnly());map.options.maxBoundsViscosity=1;}
  function limitCenter(map){
    let box=null,applied=null;
    const apply=()=>{
      // Re-applying bounds can nudge the view, which fires the events that brought us
      // here, so the latitude clamp is set once and left alone until a box replaces it.
      if(!box){if(applied!=="lat"){applied="lat";map.setMaxBounds(latitudeOnly());}return;}
      const zoom=map.getZoom(),half=map.getSize().divideBy(2);
      const sw=map.project(box.getSouthWest(),zoom).add([-half.x,half.y]);
      const ne=map.project(box.getNorthEast(),zoom).add([half.x,-half.y]);
      const limit=L.latLngBounds(map.unproject(sw,zoom),map.unproject(ne,zoom));
      if(applied&&applied!=="lat"&&applied.equals(limit,1e-9))return;
      applied=limit;map.setMaxBounds(limit);
    };
    map.on("zoomend resize",apply);
    return bounds=>{box=bounds?L.latLngBounds(bounds):null;applied=null;apply();return box;};
  }
  function longitude(lon){return ((lon+180)%360+360)%360-180;}
  function worlds(map){const b=map.getBounds();return Array.from({length:Math.ceil((b.getEast()+180)/360)-Math.floor((b.getWest()+180)/360)},(_,i)=>360*(Math.floor((b.getWest()+180)/360)+i));}
  function repeatGeometry(data,offset){
    const coords=v=>typeof v[0]==='number'?[v[0]+offset,...v.slice(1)]:v.map(coords);
    return {type:'FeatureCollection',features:data.features.map(f=>({...f,geometry:{...f.geometry,coordinates:coords(f.geometry.coordinates)}}))};
  }
  function squareZoom(map){
    const size=map.getSize(),pixels=Math.max(80,Math.min(size.x,size.y)-40),latitude=Math.min(80,Math.abs(map.getCenter().lat));
    return Math.max(3,Math.min(10,Math.floor(Math.log2(pixels*156543.03392*Math.cos(latitude*Math.PI/180)/140000))));
  }
  // Safari can label touch-generated clicks as mouse clicks, so detect taps
  // from touch events directly. Mouse double-click stays a separate path.
  function pointGestures(map,{onTap}={}){
    // Only double-click/tap zooms toward the pointer. Wheel and +/- keep the center.
    map.options.scrollWheelZoom='center';
    let first=null,active=null,lastTouch=0;
    const container=map.getContainer(),reset=()=>{first=null;active=null;};
    let rollback=null,clickTime=0,clickPoint=null;
    const queue=[];let zooming=false;
    function drain(){
      if(zooming||!queue.length)return;
      const {point,delta}=queue.shift(),target=Math.max(map.getMinZoom(),Math.min(map.getMaxZoom(),map.getZoom()+delta));
      if(target===map.getZoom()){drain();return;}
      zooming=true;
      map.once('zoomend',()=>{zooming=false;requestAnimationFrame(drain);});
      map.setZoomAround(point,target,{animate:!root.matchMedia?.('(prefers-reduced-motion: reduce)').matches});
    }
    function zoom(point,delta){
      // The first tap is immediate; a second tap retracts that provisional point.
      if(rollback&&Date.now()-clickTime<500){rollback();rollback=null;}
      queue.push({point,delta});drain();
    }
    map.on('click',e=>{
      if(!onTap||e.originalEvent?.detail>1)return;
      const now=Date.now();
      if(clickPoint&&now-clickTime<400&&e.containerPoint.distanceTo(clickPoint)<35)return;
      clickTime=now;clickPoint=e.containerPoint;rollback=onTap(e.latlng)||null;
    });
    map.doubleClickZoom.disable();
    map.on('dblclick',e=>{if(Date.now()-lastTouch<700)return;zoom(e.containerPoint,e.originalEvent?.shiftKey?-1:1);});
    container.addEventListener('touchstart',e=>{
      lastTouch=Date.now();
      if(e.touches.length!==1){reset();return;}
      const t=e.touches[0];active={id:t.identifier,x:t.clientX,y:t.clientY,time:lastTouch};
    },{passive:true});
    container.addEventListener('touchmove',e=>{
      if(!active)return;
      const t=[...e.touches].find(t=>t.identifier===active.id);
      if(e.touches.length!==1||!t||Math.hypot(t.clientX-active.x,t.clientY-active.y)>12)reset();
    },{passive:true});
    container.addEventListener('touchend',e=>{
      lastTouch=Date.now();const start=active;active=null;
      if(!start||e.touches.length||lastTouch-start.time>300){first=null;return;}
      const t=[...e.changedTouches].find(t=>t.identifier===start.id);
      if(!t||Math.hypot(t.clientX-start.x,t.clientY-start.y)>12){first=null;return;}
      if(first&&lastTouch-first.time<=400&&Math.hypot(t.clientX-first.x,t.clientY-first.y)<=35){
        first=null;e.preventDefault();zoom(map.mouseEventToContainerPoint(t),1);
      }else first={x:t.clientX,y:t.clientY,time:lastTouch};
    },{passive:false});
    container.addEventListener('touchcancel',reset,{passive:true});
    map.on('dragstart zoomstart',reset);
    return ()=>{reset();rollback=null;queue.length=0;};
  }
  function pointTarget(map,{tapMode,onChange}){
    let mouse=null,last=null;
    const coarse=()=>root.matchMedia?.('(pointer: coarse)').matches;
    const point=p=>({lat:p.lat,lon:longitude(p.lng??p.lon)});
    const current=()=>tapMode()?(mouse&&!coarse()?point(map.containerPointToLatLng(mouse)):last||point(map.getCenter())):point(map.getCenter());
    const update=()=>onChange?.(current());
    map.on('mousemove',e=>{if(!coarse()){mouse=e.containerPoint;if(tapMode())update();}});
    map.on('mouseout',()=>{mouse=null;update();});
    map.on('move',update);
    return {current,update,clicked(p){last=point(p);update();}};
  }
  const imageryService='https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer';
  const tileAvailability=new Map();
  async function imageryZoom(lat,lon,width,height,request=fetch,viewZoom=null){
    // Check every tile needed by the viewport at each candidate detail level.
    // Requests cannot cross Esri's 128-tile bundle boundaries.
    for(let z=viewZoom===null?19:Math.min(19,Math.ceil(viewZoom));z>=1;z--){
      const count=2**z,x=(longitude(lon)+180)/360*count;
      const radians=Math.max(-85,Math.min(85,lat))*Math.PI/180;
      const y=(1-Math.asinh(Math.tan(radians))/Math.PI)/2*count;
      const factor=viewZoom===null?1:2**(z-viewZoom);
      const left=Math.floor(x-width*factor/512),right=Math.floor(x+width*factor/512);
      const top=Math.max(0,Math.floor(y-height*factor/512)),bottom=Math.min(count-1,Math.floor(y+height*factor/512));
      const checks=[];
      for(let row=top;row<=bottom;){
        const h=Math.min(bottom-row+1,128-row%128);
        for(let col=left;col<=right;){
          const wrapped=((col%count)+count)%count,w=Math.min(right-col+1,128-wrapped%128,count-wrapped);
          const url=imageryService+'/tilemap/'+z+'/'+row+'/'+wrapped+'/'+w+'/'+h+'?f=json';
          if(!tileAvailability.has(url)){
            const promise=request(url).then(r=>{if(!r.ok&&r.status!==422)throw Error('Coverage unavailable');return r.json();}).then(data=>{
              if(data.error?.code===422)return false;
              if(!Array.isArray(data.data)||data.data.length!==w*h)throw Error('Incomplete imagery coverage');
              return data.data.every(value=>value===1);
            }).catch(error=>{tileAvailability.delete(url);throw error;});
            tileAvailability.set(url,promise);
            if(tileAvailability.size>256)tileAvailability.delete(tileAvailability.keys().next().value);
          }
          checks.push(tileAvailability.get(url));col+=w;
        }
        row+=h;
      }
      if((await Promise.all(checks)).every(Boolean))return z;
    }
    return 1;
  }
  function trainingArea(map){
    map.createPane('trainingArea').style.zIndex='300';
    // The credit travels with the layer, so it is only shown while the area is.
    const area=L.geoJSON(null,{pane:'trainingArea',interactive:false,style:{color:'#64748b',weight:1.5,dashArray:'6 5',fill:false},
      attribution:'© <a href="https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Location/Places/FeatureServer/17">State of Queensland</a>'});
    let extent=null;
    const update=()=>{
      const show=!!extent&&map.getZoom()>=6&&map.getBounds().intersects(extent);
      if(show&&!map.hasLayer(area))area.addTo(map);else if(!show&&map.hasLayer(area))map.removeLayer(area);
    };
    fetch('vendor/shoalwater.geojson').then(r=>{if(!r.ok)throw Error();return r.json();}).then(data=>{area.addData(data);extent=area.getBounds();update();}).catch(()=>{});
    map.on('zoomend moveend',update);
  }
  // Shared basemaps, so every map surface agrees on url, zoom ceiling and credit.
  // Street avoids the dense building hatching of the optional topo layer.
  // OpenTopoMap stops at zoom 17; enlarge its tiles beyond that ceiling.
  const BASEMAPS={
    topo:{label:"Topo",url:"https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",subdomains:"abc",maxNativeZoom:17,toned:true,
      attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, SRTM · &copy; <a href="https://opentopomap.org/">OpenTopoMap</a> (<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC-BY-SA</a>)'},
    street:{label:"Street",url:"https://tile.openstreetmap.org/{z}/{x}/{y}.png",maxNativeZoom:19,
      attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'},
    satellite:{label:"Satellite",url:imageryService+"/tile/{z}/{y}/{x}",maxNativeZoom:17,
      attribution:'Imagery &copy; <a href="https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9">Esri, Vantor, Earthstar Geographics, GIS User Community</a>'}
  };
  const DEFAULT_BASEMAP="street";
  const basemapIds=Object.keys(BASEMAPS);
  // An unknown or dropped id falls back to the default rather than leaving a blank map.
  function basemapId(value){return BASEMAPS[value]?value:DEFAULT_BASEMAP;}
  // OpenTopoMap fills every building with one flat dark gray and draws its roads in
  // full orange, which is what makes a town shout over the ground around it. Its
  // lettering is pure black on a white halo and its hillshade is pale gray, so a
  // tone curve that only touches the band between them lifts buildings (#2b2b2b to
  // #555) to a soft gray with a darker edge and leaves names and relief alone.
  const TOPO_TONE=(()=>{
    const table=new Uint8ClampedArray(256),knots=[[0,0],[26,26],[40,196],[108,214],[136,140],[255,255]];
    for(let v=0,i=1;v<256;v++){
      while(knots[i][0]<v)i++;
      const [a,fa]=knots[i-1],[b,fb]=knots[i];table[v]=fa+(fb-fa)*(v-a)/(b-a);
    }
    return table;
  })();
  function softenTopo(data){
    for(let i=0;i<data.length;i+=4){
      const r=data[i],g=data[i+1],b=data[i+2],hi=Math.max(r,g,b);
      if(hi-Math.min(r,g,b)<14){const d=TOPO_TONE[hi]-hi;data[i]=r+d;data[i+1]=g+d;data[i+2]=b+d;continue;}
      // Color keeps its meaning (water, forest, road class) at a lower volume.
      const l=.299*r+.587*g+.114*b;
      for(let c=0;c<3;c++){const v=l+(data[i+c]-l)*.88;data[i+c]=v+(255-v)*.04;}
    }
  }
  // Built on first use: this file loads before Leaflet in some contexts.
  let TonedTiles=null;
  const tonedTiles=()=>TonedTiles||(TonedTiles=L.TileLayer.extend({
    createTile(coords,done){
      const size=this.getTileSize(),tile=document.createElement("canvas");
      tile.width=size.x;tile.height=size.y;tile.setAttribute("role","presentation");
      // Leaflet discards a tile of another zoom that is not yet complete, so the flag
      // has to exist on the canvas or finished tiles vanish at the start of a zoom.
      tile.complete=false;
      const url=this.getTileUrl(coords);
      const draw=(img,cors)=>{
        const ctx=tile.getContext("2d",{willReadFrequently:true});
        ctx.drawImage(img,0,0,size.x,size.y);
        if(cors){try{const pixels=ctx.getImageData(0,0,size.x,size.y);softenTopo(pixels.data);ctx.putImageData(pixels,0,0);return;}catch(_){}}
        // Without CORS the pixels cannot be read, so a flatter filter stands in.
        tile.classList.add("tone-fallback");
      };
      const load=cors=>{
        const img=new Image();
        if(cors)img.crossOrigin="anonymous";
        img.onload=()=>{draw(img,cors);tile.complete=true;done(null,tile);};
        img.onerror=e=>{if(cors)load(false);else{tile.complete=true;done(e,tile);}};
        img.src=url;
      };
      load(true);
      return tile;
    }
  }));
  // A one-CSS-pixel overlap covers subpixel gaps during pinch zoom without
  // giving hundreds of tiles separate GPU compositing layers on mobile.
  function seamless(layer){
    const init=layer._initTile;
    layer._initTile=function(tile){init.call(this,tile);const size=this.getTileSize();tile.style.width=(size.x+1)+"px";tile.style.height=(size.y+1)+"px";};
    return layer;
  }
  function basemap(id,options){
    const spec=BASEMAPS[basemapId(id)];
    // Fetched with CORS, tiles are cached as plain responses. Opaque ones are charged
    // about 7 MB each against the browser's storage quota, so the tile cache filled the
    // quota long before it reached its tile limit and quietly stopped storing.
    const settings={maxNativeZoom:spec.maxNativeZoom,attribution:spec.attribution,crossOrigin:"anonymous",...options};
    if(spec.subdomains)settings.subdomains=spec.subdomains;
    if(spec.className)settings.className=[spec.className,options&&options.className].filter(Boolean).join(" ");
    return seamless(spec.toned?new (tonedTiles())(spec.url,settings):L.tileLayer(spec.url,settings));
  }
  // A button that asks the device where it is and goes there. The opening view still
  // uses the coarse IP/timezone estimate, so the permission prompt only ever appears
  // because someone pressed this - it is never asked for on load.
  const LOCATE_MESSAGES={
    1:"Location permission is off for this site. Turn it on to jump to where you are.",
    2:"Your location is unavailable right now. Try again in the open, or move the map yourself.",
    3:"Finding your location took too long. Try again, or move the map yourself."
  };
  // One shape for every small control that sits with the zoom buttons.
  function mapButton(map,{position="bottomright",title,label,icon,className="",onClick}){
    let button;
    const control=L.control({position});
    control.onAdd=function(){
      const box=L.DomUtil.create("div","leaflet-bar map-button "+className);
      button=L.DomUtil.create("a","",box);
      button.href="#";button.title=title;
      button.setAttribute("role","button");button.setAttribute("aria-label",label||title);
      button.innerHTML=icon;
      L.DomEvent.disableClickPropagation(box);
      L.DomEvent.on(button,"click",e=>{L.DomEvent.stop(e);onClick();});
      return box;
    };
    control.addTo(map);
    return {node:()=>button,busy(on){button&&button.classList.toggle("busy",!!on);},
            disable(off){button&&button.classList.toggle("off",!!off);}};
  }
  // Zooms to hold everything that has been collected, however far apart it is.
  function autoZoom(map,getPoints,{position="bottomright",maxZoom=16}={}){
    const button=mapButton(map,{position,className:"map-autozoom",title:"Auto-Zoom to the points",
      label:"Auto-Zoom to the points",
      icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9V4h5M21 9V4h-5M3 15v5h5M21 15v5h-5"/><circle cx="12" cy="12" r="2.4"/></svg>',
      onClick(){
        const points=(getPoints()||[]).filter(p=>p&&Number.isFinite(p.lat)&&Number.isFinite(p.lon));
        if(!points.length)return;
        map.fitBounds(L.latLngBounds(points.map(p=>[p.lat,p.lon])),
          {padding:[35,35],maxZoom:Math.min(maxZoom,map.getMaxZoom()),animate:false});
      }});
    const sync=()=>button.disable(!((getPoints()||[]).length));
    sync();return {sync,go:()=>button.node()&&button.node().click()};
  }
  // Tracking is explicit. Fresh fixes replace older ones even when accuracy worsens;
  // retaining only the best fix would leave a moving user behind.
  function locate(map,{position="bottomright",maxZoom=16,beforeCenter}={}){
    let layer,watch=null,timer,expiry,active=false,following=false,last=null,note,text,recenter,errorText='',generation=0;
    const status=L.control({position:"bottomleft"});
    status.onAdd=()=>{
      note=L.DomUtil.create("div","map-location-status");note.hidden=true;
      text=L.DomUtil.create("span","",note);text.setAttribute("role","status");
      recenter=L.DomUtil.create("button","",note);recenter.type="button";recenter.textContent="Follow";recenter.hidden=true;
      L.DomEvent.disableClickPropagation(note);recenter.onclick=()=>{if(last){following=true;center(last,true);render();}};
      return note;
    };status.addTo(map);
    const button=mapButton(map,{position,className:"map-locate",title:"Turn location tracking on",label:"Turn location tracking on",
      icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3 3 10.53v.98l6.84 2.65L12.48 21h.98L21 3z"/></svg>',onClick:()=>active?stop():go()});
    button.node().setAttribute('aria-pressed','false');
    function render(){
      note.hidden=!active&&!errorText;
      if(errorText){text.textContent=errorText+(last?' · '+Math.max(0,Math.floor((Date.now()-last.timestamp)/1000))+'s ago':'');note.classList.add('stale');recenter.hidden=true;return;}
      if(!active)return;
      const age=last?Math.max(0,Math.floor((Date.now()-last.timestamp)/1000)):null;
      note.classList.toggle('stale',!last||age>15||last.coords.accuracy>50);
      text.textContent=last?(age>15?'Last fix':'Tracking')+' · ±'+Math.ceil(last.coords.accuracy)+' m · '+(age===0?'now':age+'s ago'):'Finding location…';
      recenter.hidden=!last||following;
    }
    function stop(message=''){
      active=false;following=false;generation++;clearInterval(timer);clearTimeout(expiry);
      if(watch!==null)navigator.geolocation.clearWatch(watch);watch=null;
      if(layer){layer.remove();layer=null;}last=null;errorText=message;
      button.busy(false);button.node().setAttribute('aria-pressed','false');button.node().title='Turn location tracking on';button.node().setAttribute('aria-label','Turn location tracking on');render();
      if(message)expiry=setTimeout(()=>{errorText='';render();},10000);
    }
    function center(p,initial){
      beforeCenter?.();
      if(initial)map.fitBounds(L.latLng(p.coords.latitude,p.coords.longitude).toBounds(Math.max(p.coords.accuracy*2,40)),{padding:[30,30],maxZoom:Math.min(maxZoom,map.getMaxZoom()),animate:false});
      else map.panTo([p.coords.latitude,p.coords.longitude],{animate:false});
    }
    function go(){
      if(active)return;
      if(!navigator.geolocation){stop('Location is unavailable on this device.');return;}
      active=true;following=true;last=null;errorText='';clearTimeout(expiry);button.busy(true);
      button.node().setAttribute('aria-pressed','true');button.node().title='Turn location tracking off';button.node().setAttribute('aria-label','Turn location tracking off');render();
      timer=setInterval(render,1000);
      const token=++generation;
      watch=navigator.geolocation.watchPosition(p=>{
        if(!active||token!==generation)return;
        const {latitude:lat,longitude:lon,accuracy}=p.coords;
        if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180||!Number.isFinite(accuracy)||accuracy<=0||!Number.isFinite(p.timestamp)||Date.now()-p.timestamp>10000||last&&p.timestamp<last.timestamp)return;
        const initial=!last;last=p;errorText='';button.busy(false);
        if(layer)layer.remove();
        layer=L.layerGroup([
          L.circle([lat,lon],{radius:accuracy,color:'#2563eb',weight:1,opacity:.5,fillColor:'#2563eb',fillOpacity:.1,interactive:false}),
          L.circleMarker([lat,lon],{radius:6,color:'#fff',weight:3,fillColor:'#2563eb',fillOpacity:1,interactive:false})
        ]).addTo(map);
        if(following)center(p,initial);render();
      },error=>{
        if(!active||token!==generation)return;
        if(error.code===1){stop(LOCATE_MESSAGES[1]);return;}
        errorText=last?'Signal lost · last fix ±'+Math.ceil(last.coords.accuracy)+' m':LOCATE_MESSAGES[error.code]||LOCATE_MESSAGES[2];button.busy(false);render();
      },{enableHighAccuracy:true,timeout:25000,maximumAge:0});
    }
    map.on('dragstart',()=>{if(active){following=false;render();}});
    const visibility=()=>{if(document.hidden)stop();};document.addEventListener('visibilitychange',visibility);
    map.on('unload',()=>{stop();document.removeEventListener('visibilitychange',visibility);});
    return {go,clear:()=>stop()};
  }
  function fullscreen(map){
    const container=map.getContainer(),host=container.closest('.point-modal,.field-map-panel,.ao-modal')||container.parentElement;
    let previousOverflow="",active=false;
    // A grid warning or other dialog must stay reachable when a map tap opens it.
    const dialogs=new MutationObserver(()=>{if(active&&[...document.querySelectorAll('.overlay.open')].some(el=>!el.contains(host)))set(false,false);});
    const icon=on=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+(on?'M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5':'M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5')+'"/></svg>';
    const button=mapButton(map,{position:"topleft",className:"map-fullscreen",title:"Maximize map",icon:icon(false),onClick:()=>set(!active)});
    button.node().setAttribute('aria-pressed','false');
    // A full-screen map is also left by the × where a window's close button sits; it
    // shows only while the map is maximized.
    mapButton(map,{position:"topright",className:"map-fullscreen-close",title:"Restore map size",icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',onClick:()=>set(false)});
    function set(on,focus=true){
      if(on===active)return;active=on;
      const center=map.getCenter(),zoom=map.getZoom(),before=host.getBoundingClientRect();
      if(on){previousOverflow=document.body.style.overflow;document.body.style.overflow="hidden";dialogs.observe(document.body,{subtree:true,attributes:true,attributeFilter:["class"]});}
      else{document.body.style.overflow=previousOverflow;dialogs.disconnect();}
      host.classList.toggle("map-fullscreen-active",on);
      button.node().setAttribute("aria-label",on?"Restore map size":"Maximize map");button.node().title=on?"Restore map size":"Maximize map";button.node().setAttribute("aria-pressed",String(on));button.node().innerHTML=icon(on);
      map.invalidateSize({pan:false});map.setView(center,zoom,{animate:false});
      if(host.animate&&!root.matchMedia?.('(prefers-reduced-motion: reduce)').matches){
        const after=host.getBoundingClientRect();
        host.animate([{transformOrigin:'top left',transform:`translate(${before.left-after.left}px,${before.top-after.top}px) scale(${before.width/after.width},${before.height/after.height})`,opacity:.8},{transformOrigin:'top left',transform:'none',opacity:1}],{duration:220,easing:'ease-out'});
      }
      if(focus)button.node().focus();
    }
    document.addEventListener("keydown",e=>{
      if(!active)return;
      if(e.key==="Escape"){e.preventDefault();e.stopImmediatePropagation();set(false);}
      if(e.key==="Tab"){
        const nodes=[...host.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href],[tabindex="0"]')].filter(node=>node.getClientRects().length&&!node.classList.contains('off'));
        if(nodes.length){e.preventDefault();e.stopImmediatePropagation();const i=nodes.indexOf(document.activeElement);nodes[(i+(e.shiftKey?-1:1)+nodes.length)%nodes.length].focus();}
      }
    },true);
    map.on("unload",()=>set(false));return {exit:()=>set(false)};
  }
  function saveImage(map,options){return root.createMapSnapshot(map,options);}
  // Far enough out, a street map is a whole country's worth of roads and names on a
  // screen where none of it can be acted on. The bundled outlines say where you are
  // with none of the clutter and ask nothing of the network. Cool grays and a soft
  // water blue keep it readable without competing with the points drawn on top.
  const BROAD = {
    water:"#d9e2e8", land:"#eceeec", border:"#9fb0bb", coast:"#8da0ad", label:"#4c5a64"
  };
  let countryData=null,countryLoad=null;
  function countryShapes(){
    if(!countryLoad)countryLoad=fetch("vendor/countries.geojson")
      .then(r=>{if(!r.ok)throw Error();return r.json();})
      .then(data=>(countryData=data)).catch(()=>null);
    return countryLoad;
  }
  function broadView(map,{pane="broadLand"}={}){
    const land=L.geoJSON(null,{pane,interactive:false,
      style:{color:BROAD.border,weight:.7,fillColor:BROAD.land,fillOpacity:1}});
    const names=L.layerGroup();
    let drawnFor="",want={land:false,names:false};
    function paint(){
      if(!countryData)return;
      const copies=worlds(map),key=copies.join(",");
      if(drawnFor!==key){
        land.clearLayers();
        for(const offset of copies)land.addData(repeatGeometry(countryData,offset));
        drawnFor=key;
      }
      names.clearLayers();
      if(!want.names)return;
      const zoom=map.getZoom(),bounds=map.getBounds();
      for(const feature of countryData.features){
        const p=feature.properties||{};
        if(!Number.isFinite(p.LABEL_X)||!Number.isFinite(p.LABEL_Y))continue;
        if(zoom<(p.MIN_LABEL||0))continue;
        for(const offset of copies){
          if(!bounds.contains([p.LABEL_Y,p.LABEL_X+offset]))continue;
          const text=document.createElement("span");text.textContent=p.NAME;
          L.marker([p.LABEL_Y,p.LABEL_X+offset],{interactive:false,keyboard:false,
            icon:L.divIcon({className:"broad-name",html:text.outerHTML,iconSize:[120,20],iconAnchor:[60,10]})}).addTo(names);
        }
      }
    }
    function apply(){
      const on=(layer,yes)=>{if(yes&&!map.hasLayer(layer))layer.addTo(map);else if(!yes&&map.hasLayer(layer))layer.remove();};
      on(land,want.land&&!!countryData);
      on(names,want.names&&!!countryData);
      if(want.land||want.names)paint();
    }
    map.on("zoomend moveend",apply);
    return {
      // The caller decides how much of the world to fall back to at each zoom.
      show(next){
        want=next;
        if(!countryData&&(next.land||next.names))countryShapes().then(apply);
        else apply();
      },
      colors:BROAD
    };
  }
  root.MapSupport={regions,approximateLocation,tileUrls,prefetchTiles,marker,context,limitCenter,longitude,worlds,repeatGeometry,squareZoom,pointGestures,pointTarget,imageryZoom,trainingArea,DEFAULT_BASEMAP,basemapIds,basemapId,basemap,locate,fullscreen,saveImage,mapButton,autoZoom,clampLatitude,broadView,softenTopo,seamless,labelLayout,gridToggle,labelsWanted,pointNamed,autoSetting,quickAdds,tapTip};
})(globalThis);
