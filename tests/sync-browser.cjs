// The converter's input and the Point Picker hold one list of points. A change on
// either tab shows on the other: places, names, order, deletions and the route switch.
const {chromium,webkit,devices}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const server=http.createServer((req,res)=>{const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root+path.sep))return res.writeHead(403).end();fs.readFile(file,(err,data)=>{if(err)return res.writeHead(404).end();res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.geojson':'application/json'})[path.extname(file)]||'application/octet-stream');res.end(data);});});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));try{
for(const [engine,mobile] of [[chromium,false],[webkit,true]]){
 const browser=await engine.launch();try{
 const context=await browser.newContext({...mobile?devices['iPhone 13']:{viewport:{width:1280,height:1000}},serviceWorkers:'block'}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/where',r=>r.fulfill({json:{lat:1.35,lon:103.82,timezone:'Asia/Singapore'}}));
 await page.route(/tile\.openstreetmap\.org|tile\.opentopomap\.org|services\.arcgisonline\.com/,r=>r.abort());
 await page.route('**/beacon.min.js',r=>r.fulfill({contentType:'application/javascript',body:''}));
 await page.addInitScript(()=>addEventListener('DOMContentLoaded',()=>{if(!window.L)return;const make=L.map;L.map=(...args)=>{const m=make(...args);if(args[0]==='fieldMap')window.fm=m;return m;};}));
 await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);await page.waitForFunction(()=>window.fm);
 const picker=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('mike-golf-romeo-field-v1')));
 const rows=()=>page.evaluate(()=>[...document.querySelectorAll('#fromRows .trow')].map(r=>({a:r.querySelector('.a').value,b:r.querySelector('.b').value,name:r.querySelector('.nm').value})).filter(r=>r.a||r.b||r.name));
 const names=()=>page.evaluate(()=>[...document.querySelectorAll('#fieldPoints .trow:not(.blank) .nm')].map(el=>el.value));
 const paste=text=>page.evaluate(text=>{const e=new Event('paste',{bubbles:true,cancelable:true});Object.defineProperty(e,'clipboardData',{value:{getData:()=>text}});document.querySelector('#fromRows .a').dispatchEvent(e);},text);

 // ---- picker to converter ----
 await page.evaluate(()=>fm.setView([1.3512345,103.8212345],16,{animate:false}));await page.click('#fieldAdd');
 await page.evaluate(()=>fm.setView([1.3567891,103.8267891],16,{animate:false}));await page.click('#fieldAdd');
 await page.locator('#fieldPoints .nm').nth(0).fill('Alpha');await page.locator('#fieldPoints .nm').nth(0).blur();
 const placed=(await picker()).points;assert.equal(placed.length,2);
 await page.click('#tab-conv');
 assert.deepEqual((await rows()).map(r=>r.name),['Alpha',''],'points added on the map are the converter\'s rows');
 await page.waitForFunction(()=>document.querySelectorAll('#toRows .trow:not(.placeholder)').length===2);
 assert.equal(await page.locator('.overlay.open').count(),0);

 // ---- converter to picker: a name, without moving the point off where it was put ----
 await page.locator('#fromRows .nm').nth(1).fill('Bravo');await page.locator('#fromRows .nm').nth(1).blur();
 await page.click('#tab-field');
 assert.deepEqual(await names(),['Alpha','Bravo'],'a name typed in the converter shows in the picker');
 const renamed=(await picker()).points;
 assert.deepEqual(renamed.map(p=>[p.lat,p.lon]),placed.map(p=>[p.lat,p.lon]),'a row rounds its point; the picker keeps the exact place');
 await page.waitForFunction(()=>[...document.querySelectorAll('#fieldMap .chosen-point-label')].some(el=>el.textContent==='Bravo'));

 // ---- the route switch, both ways ----
 await page.check('#fieldRoute');await page.click('#tab-conv');assert.equal(await page.isChecked('#measureRoute'),true);
 await page.uncheck('#measureRoute');await page.click('#tab-field');assert.equal(await page.isChecked('#fieldRoute'),false);

 // ---- converter to picker: a deleted row, then a moved point ----
 await page.click('#tab-conv');await page.locator('#fromRows .del').nth(0).click();
 await page.click('#tab-field');assert.deepEqual(await names(),['Bravo'],'a row deleted in the converter leaves the picker');
 assert.deepEqual((await picker()).points.map(p=>[p.lat,p.lon]),[[placed[1].lat,placed[1].lon]]);
 await page.click('#tab-conv');await page.click('#clearAll');
 await page.click('#tab-field');assert.equal((await picker()).points.length,0,'clearing the converter clears the picker');
 await page.click('#tab-conv');await paste('1.35, 103.82 Charlie\n1.36, 103.83 Delta');await page.click('#convertBtn');
 await page.click('#tab-field');assert.deepEqual(await names(),['Charlie','Delta'],'points pasted into the converter are on the map');
 const pasted=(await picker()).points;assert.ok(Math.abs(pasted[0].lat-1.35)<1e-6&&Math.abs(pasted[1].lon-103.83)<1e-6);

 // ---- picker to converter: clearing, and Undo on each side ----
 await page.click('#fieldClear');await page.click('#tab-conv');
 assert.deepEqual(await rows(),[],'clearing the picker empties the converter');assert.equal(await page.locator('#fromSys').inputValue(),'auto');
 await page.click('#tab-field');await page.click('#fieldUndo');assert.deepEqual(await names(),['Charlie','Delta']);
 await page.click('#tab-conv');assert.deepEqual((await rows()).map(r=>r.name),['Charlie','Delta'],'Undo in the picker brings the rows back');
 await page.click('#undoBtn');await page.click('#tab-field');assert.deepEqual(await names(),[],'Undo in the converter takes the points off the map again');
 await page.click('#fieldUndo');assert.deepEqual(await names(),['Charlie','Delta']);

 // ---- a reload opens on the same list on both tabs ----
 await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.fm);
 assert.deepEqual(await names(),['Charlie','Delta']);await page.click('#tab-conv');assert.deepEqual((await rows()).map(r=>r.name),['Charlie','Delta']);
 assert.deepEqual(errors,[]);console.log(`${mobile?'Mobile WebKit':'Desktop Chromium'}: one list: picker and converter share places, names, deletions, pastes, the route switch, Undo and reload passed`);
 }finally{await browser.close();}
}
}finally{server.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
