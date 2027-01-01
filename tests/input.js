// Real loop, real clicks and keys
module.exports = async p => {
  const s = () => p.evaluate(() => ({ st: littleFish.s.state, lock: !!document.pointerLockElement, z: +littleFish.pos.z.toFixed(1), y: +littleFish.pos.y.toFixed(1), yaw: +littleFish.look.yaw.toFixed(2), v: +littleFish.vel.length().toFixed(1), shot: littleFish.s.scale }));
  await p.setViewportSize({ width: 480, height: 300 }); await p.goto(p.url().replace('?manual', '')); await p.waitForFunction(() => window.littleFish?.s.state === 'menu');
  await p.waitForTimeout(1500); await p.click('#play'); await p.waitForTimeout(800); console.log('play', await s());
  await p.keyboard.down('KeyW'); await p.waitForTimeout(2500); console.log('W', await s());
  await p.mouse.move(300, 150); await p.mouse.move(340, 150, { steps: 4 }); await p.waitForTimeout(500); console.log('look', await s());
  await p.keyboard.press('ShiftLeft'); await p.waitForTimeout(250); console.log('dash', await s());
  await p.keyboard.down('Space'); await p.waitForTimeout(1500); await p.keyboard.up('Space'); console.log('up', await s());
  await p.keyboard.press('KeyP'); await p.waitForTimeout(400); const a = await s(); await p.waitForTimeout(500); console.log('pause', a, 'frozen', (await s()).z === a.z);
  await p.click('#resume'); await p.waitForTimeout(1500); console.log('resume', await s());
  // pointer lock refused: steer by cursor position instead
  await p.evaluate(() => { HTMLCanvasElement.prototype.requestPointerLock = () => Promise.reject(new Error('no')); document.exitPointerLock(); }); await p.waitForTimeout(600); await p.click('#resume').catch(() => {}); await p.waitForTimeout(500); const b = await s();
  await p.mouse.move(440, 150, { steps: 3 }); await p.waitForTimeout(1200); console.log('no lock', b, await s());
};
