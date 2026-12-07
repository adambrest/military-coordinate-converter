const {chromium,webkit,devices}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),tile=(()=>{
 const zlib=require('node:zlib');
 const crc=data=>{let c=0xffffffff;for(const b of data){c^=b;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;}return (c^0xffffffff)>>>0;};
 const chunk=(type,data)=>{const body=Buffer.concat([Buffer.from(type),data]),len=Buffer.alloc(4),sum=Buffer.alloc(4);len.writeUInt32BE(data.length);sum.writeUInt32BE(crc(body));return Buffer.concat([len,body,sum]);};
 const header=Buffer.alloc(13);header.writeUInt32BE(256);header.writeUInt32BE(256,4);header[8]=8;header[9]=2;
 const pixels=Buffer.alloc(256*(256*3+1));for(let y=0;y<256;y++)for(let x=0;x<256;x++){const i=y*769+1+x*3;pixels[i]=20;pixels[i+1]=50;pixels[i+2]=30;}
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',zlib.deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
})();
const server=http.createServer((req,res)=>{const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root+path.sep))return res.writeHead(403).end();fs.readFile(file,(err,data)=>{if(err)return res.writeHead(404).end();res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.geojson':'application/json'})[path.extname(file)]||'application/octet-stream');res.end(data);});});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));try{
for(const [engine,mobile] of [[chromium,false],[webkit,true]]){
 const browser=await engine.launch();try{
 const context=await browser.newContext({...mobile?devices['iPhone 13']:{viewport:{width:1280,height:1000}},timezoneId:'Asia/Singapore',serviceWorkers:'block'}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/where',r=>r.fulfill({json:{lat:1.35,lon:103.82,timezone:'Asia/Singapore'}}));
 await page.route(/tile\.openstreetmap\.org|tile\.opentopomap\.org|services\.arcgisonline\.com/,r=>r.fulfill({contentType:'image/png',body:tile}));
 await page.route('**/beacon.min.js',r=>r.fulfill({contentType:'application/javascript',body:''}));
 await page.addInitScript(()=>addEventListener('DOMContentLoaded',()=>{if(!window.L)return;const make=L.map;L.map=(...args)=>{const m=make(...args);if(args[0]==='fieldMap')window.fm=m;if(args[0]==='pointMap')window.pm=m;return m;};}));
 await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);

 const heights=await page.evaluate(()=>['fieldImport','fieldExport','fieldMaps','importGpx','gpxBtn','mapsBtn'].map(id=>{const el=document.getElementById(id);return getComputedStyle(el).height;}));
 // Compact under a mouse, back to the 44px target under a finger: this is used
 // one-handed, in gloves, in a vehicle that is moving.
 assert.ok(heights.every(h=>(mobile?['44px']:['34px','36px']).includes(h)),(mobile?'touch: ':'pointer: ')+heights.join(','));
 assert.equal(await page.locator('[aria-label^="Jump to"]').count(),0);
 await page.click('.field-tools [data-layer="satellite"]');
 await page.evaluate(()=>fm.setView([1.35,103.82],15,{animate:false}));
 await page.waitForFunction(()=>document.querySelectorAll('#fieldMap .leaflet-tile-loaded').length>0);
 await page.click('#fieldMap .map-fullscreen a');
 assert.equal(await page.locator('.map-fullscreen-active').count(),1);
 await page.waitForFunction(()=>{let ready=true;fm.eachLayer(l=>{if(l._url&&(l.isLoading()||Object.values(l._tiles).some(t=>!t.loaded)))ready=false;});return ready;});
 await page.waitForTimeout(260);
 const size=await page.locator('#fieldMap').boundingBox(),viewport=page.viewportSize();
 assert.ok(Math.abs(size.width-viewport.width)<2);assert.ok(size.height<viewport.height);assert.ok(await page.locator('#fieldAdd').isVisible());assert.ok(await page.locator('#fieldGrid').isVisible());assert.equal(await page.locator('#fieldMap .map-fullscreen a').getAttribute('aria-pressed'),'true');
 await page.screenshot({path:'/tmp/feedback-fullscreen-'+(mobile?'mobile':'desktop')+'.png'});
 // Fractional zoom exposes seams on high-density mobile displays. The flat
 // dark fixture makes any light background leak unambiguous in a screenshot.
 await page.evaluate(()=>{const layers=[];fm.eachLayer(l=>{if(l._url)layers.push(l);});window.tiles=layers[0];tiles._setZoomTransform(tiles._levels[tiles._tileZoom],fm.getCenter(),15.35);});
 const shot=await page.screenshot();
 const leaks=await page.evaluate(async data=>{const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);const scale=img.width/innerWidth,d=ctx.getImageData(0,0,img.width,img.height).data;let bad=0;for(let y=Math.ceil(100*scale);y<img.height-100*scale;y++)for(let x=Math.ceil(100*scale);x<img.width-100*scale;x++){if(Math.abs(x-img.width/2)<30*scale&&Math.abs(y-img.height/2)<30*scale)continue;const i=(y*img.width+x)*4;if(d[i]>80||d[i+1]>90||d[i+2]>80)bad++;}return bad;},shot.toString('base64'));
 assert.equal(leaks,0,'fractional satellite zoom must not expose light tile seams');
 await page.evaluate(()=>tiles._setZoomTransform(tiles._levels[tiles._tileZoom],fm.getCenter(),15));
 await page.keyboard.press('Escape');assert.equal(await page.locator('.map-fullscreen-active').count(),0);
 // The × in the top right closes a full-screen map, and is not there otherwise.
 assert.equal(await page.locator('#fieldMap .map-fullscreen-close').isVisible(),false);
 await page.click('#fieldMap .map-fullscreen a');assert.equal(await page.locator('#fieldMap .leaflet-top.leaflet-right .map-fullscreen-close').isVisible(),true);
 await page.click('#fieldMap .map-fullscreen-close a');assert.equal(await page.locator('.map-fullscreen-active').count(),0);assert.equal(await page.locator('#fieldMap .map-fullscreen a').getAttribute('aria-pressed'),'false');
 await page.evaluate(()=>{
   window.cleared=[];
   Object.defineProperty(navigator,'geolocation',{configurable:true,value:{watchPosition(success,error,opts){window.fix=success;window.gpsOptions=opts;return 12;},clearWatch(id){cleared.push(id);}}});
 });
 await page.click('#fieldMap .map-locate a');
 await page.evaluate(()=>fix({timestamp:Date.now()-60000,coords:{latitude:1.3,longitude:104,accuracy:5}}));
 assert.match(await page.locator('#fieldMap .map-location-status').textContent(),/Finding/);
 await page.evaluate(()=>fix({timestamp:Date.now(),coords:{latitude:1.36,longitude:103.83,accuracy:1200}}));
 assert.match(await page.locator('#fieldMap .map-location-status').textContent(),/Tracking.*1200/);
 await page.evaluate(()=>fix({timestamp:Date.now(),coords:{latitude:1.351,longitude:103.821,accuracy:12}}));
 assert.match(await page.locator('#fieldMap .map-location-status').textContent(),/Tracking.*12 m/);
 assert.ok(Math.abs((await page.evaluate(()=>fm.getCenter().lng))-103.821)<.0002);
 assert.deepEqual(await page.evaluate(()=>cleared),[]);assert.equal(await page.evaluate(()=>gpsOptions.maximumAge),0);
 await page.waitForFunction(()=>{let loading=false;fm.eachLayer(l=>{if(l.isLoading?.())loading=true;});return !loading;});
 await page.evaluate(()=>fix({timestamp:Date.now(),coords:{latitude:1.352,longitude:103.822,accuracy:90}}));
 assert.ok(Math.abs((await page.evaluate(()=>fm.getCenter().lng))-103.822)<.0002,'moving fixes replace more accurate old locations');
 await page.evaluate(()=>{fm.fire('dragstart');fm.panTo([1.36,103.83],{animate:false});fix({timestamp:Date.now(),coords:{latitude:1.353,longitude:103.823,accuracy:15}});});
 assert.ok(Math.abs((await page.evaluate(()=>fm.getCenter().lng))-103.83)<.0002,'panning stops following, not tracking');
 await page.click('#fieldMap .map-location-status button');assert.ok(Math.abs((await page.evaluate(()=>fm.getCenter().lng))-103.823)<.0002);
 await page.click('#fieldMap .map-locate a');assert.deepEqual(await page.evaluate(()=>cleared),[12]);
 assert.equal(await page.locator('#fieldMap .map-location-status').isVisible(),false);
 await page.check('#fieldTap');assert.equal(await page.locator('#fieldDone').count(),0);
 await page.uncheck('#fieldTap');await page.click('#fieldAdd');
 await page.evaluate(()=>fm.setView([1.32,103.79],14,{animate:false}));await page.click('#fieldAdd');await page.check('#fieldGrid');
 await page.evaluate(()=>{window.realCapture=html2canvas;window.html2canvas=async()=>{throw Error('Snapshot test failure');};});
 await page.click('#fieldMap .map-save-image a');
 await page.waitForFunction(()=>document.getElementById('fieldStatus').textContent==='Snapshot test failure');
 assert.equal(await page.locator('#fieldMap .map-export-status').count(),0);
 await page.evaluate(()=>{window.html2canvas=realCapture;});
 const original=await page.evaluate(()=>({bounds:fm.getBounds().toBBoxString(),zoom:fm.getZoom()}));
 const currentDownload=page.waitForEvent('download',{timeout:60000});await page.click('#fieldMap .map-save-image a');const currentFile=await currentDownload;
 await currentFile.saveAs('/tmp/current-view-'+(mobile?'mobile':'desktop')+'.png');
 const png=fs.readFileSync(await currentFile.path());const mapBox=await page.locator('#fieldMap').boundingBox(),u=png.readUInt32BE(16)/mapBox.width,density=await page.evaluate(()=>devicePixelRatio);assert.ok(Math.max(png.readUInt32BE(16),png.readUInt32BE(20))<=4096);assert.ok(u>=Math.min(density,3)-.01,'the PNG is at least as fine as the screen');assert.ok(Math.min(png.readUInt32BE(16),png.readUInt32BE(20))>0);assert.ok(png.includes(Buffer.from(original.bounds)),'snapshot metadata retains the exact camera bounds');
 const pixel=await page.evaluate(async data=>{const img=new Image();img.src=data;await img.decode();const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);return [...ctx.getImageData(10,10,1,1).data];},'data:image/png;base64,'+png.toString('base64'));
 const ruler=await page.evaluate(async({data,u})=>{const img=new Image();img.src=data;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);return [...ctx.getImageData(Math.round(30*u),c.height-Math.round(18*u),1,1).data];},{data:'data:image/png;base64,'+png.toString('base64'),u});assert.deepEqual(ruler,[23,43,64,255],'metric ruler is drawn in the PNG at the size it has on screen');
 assert.deepEqual(pixel,[20,50,30,255],'the saved PNG contains the loaded imagery, not an empty canvas');
 assert.ok(png.includes(Buffer.from('Esri')),'credits are retained in metadata');
 assert.deepEqual(await page.evaluate(()=>({bounds:fm.getBounds().toBBoxString(),zoom:fm.getZoom()})),original,'export cannot move the live map');
 assert.equal(await page.locator('#fieldMap .map-export-status').count(),0);assert.equal(await page.locator('#fieldStatus').textContent(),'');
 await page.click('#fieldExportMenu .export-trigger');
 assert.deepEqual(await page.locator('#fieldExportMenu .export-options button').allTextContents(),['Export as GPX','Map image (fit points)','Google Maps']);
 await page.screenshot({path:'/tmp/export-'+(mobile?'mobile':'desktop')+'.png'});
 const download=page.waitForEvent('download',{timeout:60000});await page.click('#fieldSnapshot');
 const file=await download;const fitted=fs.readFileSync(await file.path());assert.equal(fitted.includes(Buffer.from(original.bounds)),false,'Export fits the points instead of preserving the camera');assert.deepEqual(await page.evaluate(()=>({bounds:fm.getBounds().toBBoxString(),zoom:fm.getZoom()})),original);assert.equal(file.suggestedFilename(),'mike-golf-romeo-map.png');await file.saveAs('/tmp/feedback-map-'+(mobile?'mobile':'desktop')+'.png');
 // A snapshot is drawn larger than the screen, at a deeper zoom. Its grid must still be
 // the one on screen: none where the map shows none, the same numbers where it shows some.
 await page.evaluate(()=>{
   window.flashSeen=false;
   new MutationObserver(()=>{if(document.querySelector('#fieldMap .snapshot-flash')&&document.documentElement.classList.contains('snapshot-flashing')&&getComputedStyle(document.body).cursor==='none')flashSeen=true;}).observe(document.getElementById('fieldMap'),{childList:true});
   const capture=html2canvas;
   window.html2canvas=(stage,...rest)=>{window.stageGrid={labels:[...stage.querySelectorAll('.grid-label-edge:not(.off)')].map(el=>el.textContent.length),lined:[...stage.querySelectorAll('.coordinate-grid-tile')].filter(t=>Number(t.dataset.lines)>0).length};return capture(stage,...rest);};
 });
 const lengths=list=>[...new Set(list)].sort().join(',');
 for(const zoom of [12,14]){
  await page.evaluate(z=>{fm.setView([1.32,103.79],z,{animate:false});window.stageGrid=null;window.flashSeen=false;},zoom);
  const live=await page.evaluate(()=>[...document.querySelectorAll('#fieldMap .grid-label-edge:not(.off)')].map(el=>el.textContent.length));
  assert.equal(live.length>0,zoom===14,'the live map shows grid numbers at zoom 14 and none at zoom 12');
  const gridDownload=page.waitForEvent('download',{timeout:60000});await page.click('#fieldMap .map-save-image a');await gridDownload;
  const stage=await page.evaluate(()=>stageGrid);
  assert.equal(lengths(stage.labels),lengths(live),'zoom '+zoom+': the snapshot carries the grid numbers the map shows, no finer and no coarser');
  assert.equal(stage.lined>0,zoom===14,'zoom '+zoom+': the snapshot draws grid lines only where the map does');
  assert.equal(await page.evaluate(()=>flashSeen),true,'the map blinks white with the pointer hidden when a snapshot is taken');
  assert.equal(await page.evaluate(()=>document.querySelectorAll('.snapshot-flash').length+Number(document.documentElement.classList.contains('snapshot-flashing'))),0,'the blink is over, and the pointer back, before the download is offered');
 }
 await page.click('#tab-conv');await page.selectOption('#fromSys','sg');await page.click('#selectMap');
 await page.click('#pointMap .map-locate a');
 await page.evaluate(()=>fix({timestamp:Date.now(),coords:{latitude:1.6,longitude:104.2,accuracy:10}}));
 assert.ok(Math.abs((await page.evaluate(()=>pm.getCenter().lng))-104.2)<.0001,'GPS camera must not be clamped to the selected country');
 await page.click('#pointMap .map-fullscreen a');await page.keyboard.press('Escape');
 assert.equal(await page.locator('.map-fullscreen-active').count(),0);assert.equal(await page.locator('#pointOverlay').isVisible(),true);
 await page.check('#pointTap');assert.equal(await page.locator('#pointDone').isVisible(),true);
 const before=await page.locator('#fromRows .trow').count();
 await page.click('#pointMap .map-fullscreen a');assert.equal(await page.locator('#pointDone').isVisible(),true);
 assert.equal(await page.locator('#pointContinue').isVisible(),false);assert.equal(await page.locator('#pointConfirm').isVisible(),false);
 await page.screenshot({path:'/tmp/revised-done-'+(mobile?'mobile':'desktop')+'.png'});await page.click('#pointDone');
 assert.equal(await page.locator('#pointOverlay').isVisible(),false);assert.equal(await page.locator('#fromRows .trow').count(),before);assert.equal((await page.evaluate(()=>cleared)).length,2,'closing the converter stops tracking');
 await page.selectOption('#fromSys','wgs84');await page.locator('#fromRows .a').first().fill('1.35');await page.locator('#fromRows .b').first().fill('103.82');await page.click('#convertBtn');
 await page.click('#converterExport .export-trigger');
 const outputDownload=page.waitForEvent('download',{timeout:60000});await page.click('#snapshotBtn');
 assert.equal((await outputDownload).suggestedFilename(),'mike-golf-romeo-map.png');
 await page.click('#pointClose');
 await page.click('#converterExport .export-trigger');await page.keyboard.press('Escape');assert.equal(await page.locator('#converterExport dialog').getAttribute('open'),null);
 assert.deepEqual(errors,[]);console.log(`${mobile?'Mobile WebKit':'Desktop Chromium'}: feedback: Done without extra points, grouped exports, full screen, PNG, seam pixels, button sizes and continuous location tracking passed`);
 }finally{await browser.close();}
}
}finally{server.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
