const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const context=vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname,'../map-export.js'),'utf8'),context);
test('a PNG keeps the shape of its map, grows toward Full HD and is never shrunk',()=>{
 const cases=[
  // [container, expected] — a square map stays square, only smaller.
  [[1920,1080],[1920,1080]],
  [[1080,1920],[1080,1920]],
  [[400,400],[1080,1080]],
  [[390,620],[1080,1716]],
  // Already larger than Full HD: kept at its own size, because an export coarser
  // than the screen it came from is worse than a screenshot.
  [[2560,1440],[2560,1440]],
  [[1170,2532],[1170,2532]],
  [[5000,1000],[5000,1000]],
 ];
 for(const [[x,y],[width,height]] of cases){
  const output=context.createMapSnapshot.dimensions({x,y});
  assert.equal(output.width,width,`${x}x${y} width`);assert.equal(output.height,height,`${x}x${y} height`);
  assert.ok(Math.abs(output.width/output.height-x/y)<.001,`${x}x${y} ratio`);
  assert.ok(output.scale>=1,`${x}x${y} must never render below its own resolution`);
 }
});
test('a PNG is never coarser than the screen it was taken from',()=>{
 const d=context.createMapSnapshot.dimensions;
 // A phone map at three device pixels to one: the screen is finer than Full HD.
 assert.equal(d({x:390,y:620},3).width,1170);assert.equal(d({x:390,y:620},3).height,1860);
 assert.equal(d({x:1000,y:700},2).width,2000);
 // Held to an edge a canvas can carry, and to three to one.
 assert.equal(d({x:2560,y:1440},2).width,4096);assert.equal(d({x:390,y:620},4).width,1170);
 // A coarse screen still grows toward Full HD.
 assert.equal(d({x:400,y:400},1).width,1080);
});
