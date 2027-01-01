// The goodbye wave at the door, and each move of the show at the finish line
module.exports = async (p, shot) => {
  const q = `for(const k of ['tip','fps']) document.getElementById(k).style.visibility='hidden'; const L=littleFish, go=(n)=>{for(let k=0;k<n;k++){L.step(.03);L.wake();}}, aim=(v)=>{const x=v.x-L.pos.x,y=v.y-L.pos.y,z=v.z-L.pos.z;L.look.yaw=L.look.sy=Math.atan2(-x,-z);L.look.pitch=L.look.sp=Math.atan2(y,Math.hypot(x,z));};`;
  for (const [n, k] of [['c0', 0], ['c1', 1]]) await shot(n, `{${q} L.herdMode(); const h=L.W().homes[${k}]; L.pos.copy(h.front).lerp(L.path[h.i-8],.6); L.vel.set(0,0,0); let c=0; const K=L.herd.kids[${k}]; while(!(K.step===1&&K.w>.9)&&c++<200){L.pos.copy(h.front).lerp(L.path[h.i-8],.6);aim(h.front);go(1);} document.getElementById('msg').style.visibility='hidden';}`);
  const won = (T, first) => `{${q} ${first ? 'document.getElementById("play").click(); L.warp(L.s.END); L.step(.05);' : ''} let c=0; while(L.winT()%8.6<${T}&&c++<400) L.step(.03);}`;
  for (const [n, T] of [['c2', .95], ['c3', 2.7], ['c4', 5.1], ['c5', 7.5]]) await shot(n, won(T, n === 'c2'));
  await p.setViewportSize({ width: 390, height: 760 }); await p.waitForTimeout(150); await shot('c6', `{${q} L.step(.01);}`);
};
