// Same view without and with HBAO, plus the shade on its own. LEVEL, SPOT
module.exports = async (p, shot) => { const L = +process.env.LEVEL, s = +process.env.SPOT; await p.setViewportSize({ width: 820, height: 477 }); await p.waitForTimeout(150);
  await p.evaluate(([L, s]) => { littleFish.quality(L); littleFish.play(true); littleFish.warp(s); littleFish.look.pitch = littleFish.look.sp = -.22; document.body.insertAdjacentHTML('beforeend', '<style>#hud,#fps{display:none}</style>'); for (let k = 0; k < 4; k++) littleFish.step(.03); }, [L, s]);
  const snap = async (n, f) => { await p.evaluate(f); await p.evaluate(() => littleFish.draw()); await p.screenshot({ path: `${process.argv[2]}/${n}${L}_${s}.png`, timeout: 60000 }); };
  const old = process.env.OLD; await snap(old ? 'aoOld' : 'aoNew', () => {}); if (!old) await snap('aoRaw', () => { const P = littleFish.post, m = P.mOut; m.fragmentShader = m.fragmentShader.replace(/gl_FragColor=vec4\(pow\(c,vec3\(1\.\/2\.2\)\)\*uFade,1\.\);/, 'gl_FragColor=vec4(vec3(texture2D(tAO,vUv).r),1.);'); m.needsUpdate = true; });
  console.log(L, s, 'gl error', await p.evaluate(() => littleFish.post.r.getContext().getError())); };
