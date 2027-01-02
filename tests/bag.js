// Schoolbags: the group from behind, close-ups from behind and the side, the sketch look, and the wave at the door
module.exports = async (p, shot) => { await p.setViewportSize({ width: 820, height: 477 });
  const q = `for(const k of ['tip','fps','msg']) document.getElementById(k).style.visibility='hidden'; const L=littleFish;`;
  await shot('b0', `{${q} L.herdMode(); L.warp(150); for(let k=0;k<40;k++){L.step(.03);L.wake();}}`);
  const close = (i, a, up) => `{${q} const K=L.herd.kids[${i}], c=L.cam(); c.near=.05; const m=K.m.position, y=K.m.rotation.y+${a}; c.position.set(m.x+Math.sin(y)*1.9,m.y+${up},m.z+Math.cos(y)*1.9); c.lookAt(m.x,m.y+.15,m.z); c.fov=52; c.updateProjectionMatrix(); c.updateMatrixWorld();}`;
  await shot('b1', close(1, .5, .9)); await shot('b2', close(0, 1.35, .5)); await shot('b3', close(4, 2.6, .5));
  await p.evaluate(() => document.getElementById('pSketch').click()); await shot('b4', close(2, .6, .8)); await p.evaluate(() => document.getElementById('pSketch').click());
  await shot('b5', `{${q} L.herdMode(); const h=L.W().homes[1], K=L.herd.kids[1], go=()=>{L.pos.copy(h.front).lerp(L.path[h.i-8],.6); const x=h.front.x-L.pos.x,z=h.front.z-L.pos.z; L.look.yaw=L.look.sy=Math.atan2(-x,-z); L.step(.03);}; let c=0; while(!(K.step===1&&K.w>.9)&&c++<200) go();}`); };
