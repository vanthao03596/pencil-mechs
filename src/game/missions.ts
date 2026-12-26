import { rnd, yawOf } from '../core/math';
import type { MapName } from '../world/maps';
import type { Building } from '../world/buildings';
import type { Mech } from '../mech/mech';
import type { Weather } from '../world/env';
import type { Run, Step } from './run';
import type { Unit } from './unit';

export interface MissionDef {
  n: number; title: string; map: MapName; weather: Weather; place: string; brief: string; tasks: string[]; start: [number, number, number]; par: number; /** seeing distance */ sight: number; endless?: boolean; peaceful?: boolean;
  stars: { text: string; ok: (r: Run) => boolean }[];
  script: (r: Run) => Generator<Step, void, void>; tick?: (r: Run, dt: number) => void; on?: (r: Run, n: string, u: Unit | null) => void; fallen?: (r: Run, b: Building) => void;
}
const N = Math.PI, S = 0; // facing north / south
const armor = (k: number) => ({ text: `Armor above ${Math.round(k * 100)}%`, ok: (r: Run) => r.player.alive && r.player.armorLeft > k });
const under = (sec: number) => ({ text: `Finished in ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`, ok: (r: Run) => r.time < sec });
const goalOk = (id: string, text: string) => ({ text, ok: (r: Run) => r.get(id)?.state === 'done' });
const done = { text: 'Mission done', ok: () => true };

export const MISSIONS: MissionDef[] = [
  { n: 1, title: 'PROVING GROUND', map: 'summer', weather: 'day', place: 'Summer hills, day', brief: 'Learn to walk, shoot, jump and punch. Nobody shoots back.', tasks: ['Walk to the three flags', 'Shoot four targets', 'Hit three balloons with missiles', 'Jump onto the roof', 'Punch three scrap robots'], start: [330, 500, N], par: 300, sight: 900, peaceful: true,
    stars: [done, under(300), under(180)],
    *script(r) {
      const [yx, yz] = r.spot('yard'), [px, pz] = r.spot('practice'); r.goal('walk', 'Walk to the flags', 3); r.goal('shoot', 'Shoot the targets', 4); r.goal('lock', 'Hit balloons with missiles', 3); r.goal('jump', 'Jump onto the roof'); r.goal('punch', 'Punch the scrap robots', 3);
      r.say('WELCOME TO THE PROVING GROUND', 4); const F: [number, number][] = [[yx - 6, yz + 8], [yx - 58, yz - 24], [yx - 30, yz - 78]]; r.hint = 'W A S D - walk where you look.  Mouse - look and turn the torso.'; yield 0.5;
      for (let i = 0; i < 3; i++) { const [x, z] = r.open(...F[i]), f = r.flag(x, z); r.guideTo(x, z, 'Flag'); yield () => r.near(x, z, 8.5); r.unflag(f); r.count('walk', i + 1); r.battle.sound.play('check', x, 5, z, 1); } r.finish('walk');
      const T = [[0, -70], [28, -66], [-30, -60], [52, -52]].map(([a, b]) => { const p = r.open(yx - 30 + a, yz - 78 + b, 1); return r.board(p[0], p[1]); }); r.guideAt(T, 'Target'); r.hint = 'Left mouse button - fire.  1 2 3 4 or mouse wheel - choose a weapon.'; r.say('TARGETS UP', 3); yield () => { r.count('shoot', r.dead(T)); return r.dead(T) === 4; }; r.finish('shoot'); yield 1;
      const B = [[-30, -110, 24, 0xe0563f], [30, -130, 32, 0x4f7fc4], [0, -95, 40, 0xe9b63f]].map(([a, b, h, c]) => r.balloon(yx - 30 + a, yz - 78 + b, h, c)); r.guideAt(B, 'Balloon'); r.hint = 'Point at a balloon and hold until the ring closes.  Right mouse button - missiles.'; r.say('BALLOONS IN THE AIR', 3);
      yield () => { const n = r.dead(B); r.count('lock', n); if (r.player.weapons.every((w) => w.m.kind !== 'missiles' || w.ammo < 4)) r.player.rearm(1); return n === 3; }; r.finish('lock'); yield 1;
      r.guideTo(px, pz, 'Roof', 'jump', 12); r.hint = 'Hold Space - jump jets.  Walk towards the low hall and land on its roof.'; r.say('NOW GET UP THERE', 3); const pad = r.buildings('practice')[0]; yield () => { const p = r.player, b = pad; return p.grounded && p.pos.y > b.y + b.H - 1.5 && Math.abs(b.lx(p.pos.x, p.pos.z)) < b.hx + 1 && Math.abs(b.lz(p.pos.x, p.pos.z)) < b.hz + 1; }; r.finish('jump'); yield 1;
      const R = [[-26, 8], [-34, -10], [-42, 20]].map(([a, b]) => r.scrap(px + a, pz + b)); for (const s of R) s.onHint = () => r.say('ONLY FISTS IMPRESS A SCRAP ROBOT', 2.5); r.guideAt(R, 'Scrap robot', 'punch'); r.hint = 'E - punch.  Walk right up to a scrap robot first.'; r.say('LAST LESSON: THE FIST', 3); yield () => { r.count('punch', r.dead(R)); return r.dead(R) === 3; }; r.finish('punch'); r.end(true);
    } },

  { n: 2, title: 'BORDER VILLAGE', map: 'summer', weather: 'dawn', place: 'Summer hills, dawn', brief: 'Three groups are marching on the village. Stop them and mind the church.', tasks: ['Destroy the three groups', 'Bonus: keep the church standing'], start: [20, 210, N], par: 420, sight: 620,
    stars: [done, goalOk('church', 'Church still standing'), armor(0.5)],
    *script(r) {
      r.goal('g1', 'Destroy the northern group', 4); r.goal('church', 'Keep the church standing', 0, true); r.say('ENEMY COLUMN FROM THE NORTH', 5); const A = [r.tank(30, -300, { goal: [10, -60] }), r.tank(48, -318, { goal: [30, -50] }), r.tank(12, -326, { goal: [-20, -60] }), r.mech('pushpin', 34, -350)]; r.guideAt(A, 'Enemy'); r.hint = 'X - next target.  Right mouse button - missiles, they chase a locked target.'; yield () => { r.count('g1', r.dead(A)); return r.dead(A) >= 4; }; r.finish('g1'); r.hint = '';
      yield 3; r.goal('g2', 'Destroy the eastern group', 5); r.say('SECOND GROUP FROM THE EAST', 5, 'warn'); const B = [r.tank(320, 30, { goal: [70, 20] }), r.tank(338, 50, { goal: [70, 50] }), r.truck(350, 36, [90, 30]), r.mech('scissors', 330, 70), r.mech('pushpin', 360, 10)]; r.guideAt(B, 'Enemy'); yield () => { r.count('g2', r.dead(B)); return r.dead(B) >= 5; }; r.finish('g2');
      r.crates(0, 60); r.say('SUPPLY BOXES DROPPED SOUTH OF THE VILLAGE', 5); yield 9; r.goal('g3', 'Destroy the western group', 5); r.say('LAST GROUP FROM THE WEST', 5, 'warn'); const C = [r.tank(-310, 100, { goal: [-70, 30] }), r.tank(-330, 80, { goal: [-70, 0] }), r.heli(-380, 60), r.mech('binder', -350, 110), r.mech('pushpin', -330, 60)]; r.guideAt(C, 'Enemy'); yield () => { r.count('g3', r.dead(C)); return r.dead(C) >= 5; }; r.finish('g3'); r.end(true);
    }, fallen(r, b) { if (b.tag === 'church') { r.finish('church', false); r.say('THE CHURCH HAS FALLEN', 4, 'warn'); } } },

  { n: 3, title: 'MAIN STREET', map: 'city', weather: 'cityday', place: 'City, day', brief: 'Fight up the main street with a friend, take the town hall and hold the square.', tasks: ['Reach the town hall square', 'Hold the square against the counter-attack', 'Bonus: your friend survives'], start: [6, 560, N], par: 480, sight: 700,
    stars: [done, goalOk('ally', 'Your friend survived'), armor(0.4)],
    *script(r) {
      r.goal('reach', 'Reach the town hall square'); r.goal('ally', 'Your friend survives', 0, true); const id = r.player.def.id === 'stapler' ? 'typewriter' : 'stapler', al = r.mech(id, -10, 585, { team: 0, yaw: N, name: 'SERGEANT CLIP' }); al.dmgMul = 0.42; al.speedMul = 1.15; const ap = r.pilot(al); ap.buddy = r.player; ap.alerted = false; ap.senses.range = 260;
      r.say('SERGEANT CLIP: RIGHT BEHIND YOU', 5); r.tank(-6, 400); r.tank(8, 372); r.mech('pushpin', 0, 350, { asleep: true }); r.tank(-100, 300); const s = r.mech('scissors', 90, 212, { asleep: true }); void s; r.tank(6, 208); r.truck(-8, 236); r.tower(-24, 118, 1, 50); r.mech('pushpin', -8, 104, { asleep: true }); r.tank(14, 96); r.guideTo(0, 40, 'Town hall'); yield () => r.near(0, 40, 46); r.finish('reach'); r.say('THE SQUARE IS OURS', 4, 'good'); r.crates(-22, 44); yield 7;
      r.goal('hold', 'Beat back the counter-attack', 2); r.say('COUNTER-ATTACK FROM THE NORTH', 5, 'warn'); const A: Unit[] = [r.mech('pushpin', -200, -110), r.mech('pushpin', 200, -110), r.tank(-300, 0, { goal: [-60, 20] }), r.tank(-316, 12, { goal: [-60, 40] }), r.heli(0, -380)]; r.guideAt(A, 'Enemy'); yield r.beaten(A); r.count('hold', 1); r.crates(24, 30); r.say('ANOTHER WAVE IS COMING', 4, 'warn'); yield 6;
      const B: Unit[] = [r.mech('eraser', 260, 0), r.mech('scissors', -240, 100), r.tank(300, 100, { goal: [50, 40] })]; r.guideAt(B, 'Enemy'); yield r.beaten(B); r.finish('hold'); r.end(true);
    }, on(r, n, u) { if (n === 'killed' && u?.team === 0 && u.kind === 'mech' && u !== r.player) r.finish('ally', false); } },

  { n: 4, title: 'WINTER DEPOT', map: 'winter', weather: 'frost', place: 'Winter, frosty day', brief: 'Three generators keep the valley warm. Protect them through four waves. Two gun towers help.', tasks: ['Hold out against four waves', 'Keep at least one generator running', 'Bonus: save all three generators'], start: [0, 70, N], par: 540, sight: 650,
    stars: [done, goalOk('all', 'All three generators saved'), armor(0.5)],
    *script(r) {
      const G = ['gen1', 'gen2', 'gen3'].map((k, i) => r.generator(...r.spot(k), 460, 'GENERATOR ' + (i + 1))); r.goal('waves', 'Beat back the waves', 4); r.goal('gen', 'Keep a generator running', 0); r.goal('all', 'Save all three generators', 0, true); r.tower(-72, -40, 0, 150); r.tower(74, 26, 0, 150); const gf = (w: number) => (u: Unit) => (u.kind === 'generator' ? w : 1); r.say('FOUR WAVES ARE ON THEIR WAY', 5);
      const W: (() => Unit[])[] = [
        () => [r.tank(-330, -40, { focus: gf(1.8) }), r.tank(-345, -20, { focus: gf(1.8) }), r.tank(-338, -62, { focus: gf(1.8) }), r.mech('pushpin', -350, -80, { focus: gf(1.1) })],
        () => [r.mech('pushpin', 350, 10), r.mech('scissors', 360, -30, { focus: gf(0.7) }), r.tank(340, 30, { focus: gf(1.8) }), r.heli(420, 0)],
        () => [r.mech('binder', 40, -360, { focus: gf(1.4) }), r.tank(20, -330, { focus: gf(1.8) }), r.tank(60, -330, { focus: gf(1.8) }), r.mech('pushpin', 0, -350)],
        () => [r.mech('eraser', -20, 350, { focus: gf(1.3) }), r.mech('scissors', -60, 340, { focus: gf(0.7) }), r.tank(20, 340, { focus: gf(1.8) }), r.tank(-300, 60, { focus: gf(1.8) })]];
      const from = ['WEST', 'EAST', 'NORTH', 'SOUTH']; void G; yield 4; for (let i = 0; i < 4; i++) { r.wave = i + 1; const U = W[i](); r.say(`WAVE ${i + 1} FROM THE ${from[i]}`, 5, 'warn'); r.guideAt(U, 'Enemy'); yield r.beaten(U); r.count('waves', i + 1); if (i < 3) { r.crates(-10, 62, i > 0); r.say('WAVE BEATEN. BOXES AT THE DEPOT', 5, 'good'); r.guide = null; yield 9; } } r.finish('waves'); r.finish('gen'); r.end(true);
    }, on(r, n, u) { if (n === 'killed' && u?.kind === 'generator') { r.finish('all', false); r.say(u.name + ' DESTROYED', 4, 'warn'); if (!r.battle.units.some((x) => x.kind === 'generator' && x.alive)) { r.finish('gen', false); r.end(false, 'All generators were destroyed.'); } } } },

  { n: 5, title: 'LIGHTS OUT', map: 'city', weather: 'night', place: 'City, moonlit night', brief: 'Bring down three radio masts. Stay out of the searchlights, then get away to the south.', tasks: ['Bring down three radio masts', 'Escape to the south', 'Bonus: never raise the alarm'], start: [-200, 610, N], par: 480, sight: 330,
    stars: [done, goalOk('quiet', 'Alarm never raised'), under(420)],
    *script(r) {
      const M = ['mast1', 'mast2', 'mast3'].map((k) => r.mast(...r.spot(k))); r.goal('masts', 'Bring down the radio masts', 3); r.goal('quiet', 'Do not raise the alarm', 0, true); M.forEach((m, i) => { for (const [dx, dz] of [[46, 40], [-44, 46], [i === 1 ? 50 : -40, -48]]) { const [x, z] = r.open(m.pos.x + dx, m.pos.z + dz, 1); r.light(x, z, yawOf(x - m.pos.x, z - m.pos.z) + rnd(-0.5, 0.5)); } const p = r.mech('pushpin', m.pos.x + 26, m.pos.z - 26, { asleep: true, home: 90 }); void p; r.tank(m.pos.x - 24, m.pos.z + 22, { hold: true }); });
      for (const [x, z, a] of [[0, 330, 0], [0, 130, 1.5], [-200, -100, 2], [100, 240, -1], [-100, 420, 0.4]] as const) r.light(...r.open(x + 12, z + 12, 1), a); for (const l of r.lights) l.onSpot = () => { if (r.alarm) return; r.alarm = true; r.finish('quiet', false); r.say('YOU ARE SPOTTED - ALARM', 5, 'warn'); r.battle.sound.play('siren', r.player.pos.x, 20, r.player.pos.z, 1); for (const m of r.battle.mechs) if (m.team === 1) { r.pilot(m).asleep = false; r.pilot(m).home = null; } const p = r.player.pos; r.mech('pushpin', ...r.open(p.x + 150, p.z - 120)); if (r.battle.difficulty > 0) r.heli(p.x - 220, p.z - 160); if (r.battle.difficulty > 1) r.mech('scissors', ...r.open(p.x - 160, p.z - 150)); };
      r.say('STAY IN THE SHADOWS', 5); r.hint = 'Searchlights can be shot out.  Avoid their beams.'; r.after(14, () => (r.hint = '')); r.guideAt(M, 'Radio mast'); let n = 0; yield () => { const k = r.dead(M); if (k > n) { n = k; r.count('masts', k); if (k < 3) r.crates(r.player.pos.x + 20, r.player.pos.z + 20); } return k === 3; }; r.finish('masts');
      const [x, z] = r.spot('exit'), f = r.flag(x, z); void f; r.goal('exit', 'Escape to the south'); r.guideTo(x, z, 'Way out'); r.say('ALL MASTS DOWN. HEAD SOUTH', 5, 'good'); yield 3; const p = r.player.pos; r.mech('pushpin', ...r.open(p.x + 60, p.z - 170)); r.mech('scissors', ...r.open(p.x - 60, p.z - 190)); yield () => r.near(x, z, 34); r.finish('exit'); r.end(true);
    } },

  { n: 6, title: 'PAPER MILL', map: 'desert', weather: 'evening', place: 'Desert, evening', brief: 'The enemy prints its orders here. Collapse the three factory halls.', tasks: ['Collapse three factory halls', 'Watch out for the gun towers'], start: [30, 420, N], par: 480, sight: 760,
    stars: [done, under(480), armor(0.45)],
    *script(r) {
      r.goal('halls', 'Collapse the factory halls', 3); r.say('KNOCK OUT THE GROUND FLOOR AND A HALL COMES DOWN', 6); for (const [x, z] of [[-40, -90], [44, -92], [-150, -170], [150, -160], [0, -270]]) r.tower(x, z, 1, 42); r.tank(-20, 20, { hold: true }); r.tank(30, 10, { hold: true }); r.tank(-120, -90); r.mech('pushpin', -90, -80, { asleep: true, home: 150 }); r.mech('eraser', 70, -230, { asleep: true, home: 90 }); r.crates(-20, 190); r.after(70, () => r.crates(20, 150)); r.after(150, () => r.crates(-30, 60));
      const tags = ['hall1', 'hall2', 'hall3'], H = tags.map((t) => r.buildings(t)); const left = () => H.filter((h) => !h.every((b) => b.collapsed || b.alive === 0)); const v = r.player.pos.clone(); r.guide = { mode: 'collapse', label: 'Factory hall', at: () => { const l = left(); if (!l.length) return null; l.sort((a, b) => Math.hypot(a[0].x - r.player.pos.x, a[0].z - r.player.pos.z) - Math.hypot(b[0].x - r.player.pos.x, b[0].z - r.player.pos.z)); const b = l[0].find((q) => !q.collapsed)!; r.guide!.tag = b.tag; return v.set(b.x, b.y + b.H * 0.6, b.z); } };
      let n = 0; yield () => { const k = 3 - left().length; if (k > n) { n = k; r.count('halls', k); r.say(`HALL DOWN. ${3 - k} LEFT`, 4, 'good'); if (k === 1) { r.crates(0, 20); r.heli(300, -380); } if (k === 2) { r.crates(20, 10); r.mech('binder', 330, -180); r.mech('scissors', -330, -140); } } return k === 3; }; r.finish('halls'); r.end(true);
    } },

  { n: 7, title: 'BLIZZARD DUEL', map: 'winter', weather: 'blizzard', place: 'Winter, blizzard', brief: 'One on one with the ace OLD ERASER. You will hardly see him. When it hurts, he calls for help.', tasks: ['Destroy Old Eraser', 'Bonus: beat him with half of your armor'], start: [-20, 300, N], par: 300, sight: 135,
    stars: [done, armor(0.5), under(240)],
    *script(r) {
      r.goal('ace', 'Destroy Old Eraser'); const a = r.mech('eraser', 20, 60, { name: 'OLD ERASER', look: 'ace' }); a.dmgMul = 0.27 / r.battle.diff.hp; a.speedMul = 1.25; a.value = 1500; const p = r.pilot(a); p.skill = 1; p.senses.range = 150; r.showBoss = a; r.say('OLD ERASER: I RUB OUT MISTAKES LIKE YOU', 6, 'warn'); r.hint = 'Listen for his steps.  The map shows him only when you can see him.'; r.after(12, () => (r.hint = '')); r.guideAt([a], 'Old Eraser'); yield () => !a.alive || a.health < 0.45;
      if (a.alive) { r.say('OLD ERASER: I NEED HELP OUT HERE!', 5, 'warn'); r.mech('pushpin', ...r.open(a.pos.x + 90, a.pos.z - 60)); r.mech('pushpin', ...r.open(a.pos.x - 90, a.pos.z - 60)); if (r.battle.difficulty === 2) r.mech('scissors', ...r.open(a.pos.x, a.pos.z - 120)); r.crates(r.player.pos.x + 30, r.player.pos.z + 40); } yield () => !a.alive; r.finish('ace'); r.end(true);
    } },

  { n: 8, title: 'THE SHREDDER', map: 'city', weather: 'sunset', place: 'City, sunset', brief: 'A 420 ton paper shredder is walking to the town hall. Break four of its six legs or destroy its center.', tasks: ['Stop the Shredder before the town hall', 'Break four legs or destroy its center'], start: [30, 430, S], par: 330, sight: 700,
    stars: [done, { text: 'Stopped 250 m from the town hall', ok: (r) => !!r.showBoss && r.showBoss.pos.distanceTo(r.world.group.position.clone().set(0, 0, -20)) > 250 }, armor(0.4)],
    *script(r) {
      r.goal('boss', 'Stop the Shredder'); r.goal('legs', 'Legs broken', 4); const b = r.mech('shredder', 300, 640, { yaw: -Math.PI / 2 }), p = r.pilot(b); b.dmgMul = 1 / r.battle.diff.hp; r.showBoss = b; const route: [number, number][] = [[150, 640], [0, 636], [0, 500], [0, 300], [0, 120], [0, 0]]; p.route = route; r.guideAt([b], 'Shredder'); r.countdown = () => `${Math.max(0, Math.round(r.showBoss!.pos.distanceTo(r.world.group.position.clone().set(0, 0, -20)) - 28))} m to the town hall`; r.say('THE SHREDDER IS COMING UP FROM THE SOUTH', 6, 'warn'); r.hint = 'Aim at the legs.  Four broken legs stop it.'; r.after(14, () => (r.hint = '')); r.crates(-8, 440); r.after(30, () => { r.mech('pushpin', -200, 500); r.crates(-8, 330); }); r.after(65, () => r.crates(12, 260)); r.after(95, () => { r.tank(100, 300); r.mech('scissors', -200, 300); r.crates(10, 200); }); r.after(150, () => r.crates(-10, 90));
      yield () => { r.count('legs', b.walker.broken.filter(Boolean).length); if (b.alive && Math.hypot(b.pos.x, b.pos.z + 20) < 36) r.end(false, 'The Shredder reached the town hall.'); return !b.alive; }; if (b.causeOfDeath !== 'legs') { r.get('legs').text = 'Center destroyed'; r.get('legs').of = 0; } r.finish('legs'); r.finish('boss'); r.end(true);
    } },

  { n: 9, title: 'NO END', map: 'city', weather: 'cityday', place: 'City center, day', brief: 'Wave after wave in the city center. Repair and ammo boxes appear after each wave. How long can you last?', tasks: ['Survive as many waves as you can', 'Boxes appear after each wave'], start: [0, 60, S], par: 0, sight: 700, endless: true,
    stars: [{ text: 'Three waves beaten', ok: (r) => r.wave > 3 }, { text: 'Six waves beaten', ok: (r) => r.wave > 6 }, { text: 'Ten waves beaten', ok: (r) => r.wave > 10 }],
    *script(r) {
      r.goal('wave', 'Survive the waves'); r.say('THEY WILL KEEP COMING', 5, 'warn'); yield 4; const cost: [string, number, number][] = [['tank', 1, 1], ['pushpin', 2, 1], ['heli', 2, 2], ['scissors', 4, 3], ['binder', 5, 4], ['eraser', 7, 5]];
      for (let w = 1; ; w++) {
        r.wave = w; r.get('wave').text = `Beat wave ${w}`; let money = 2 + w * 1.9; const U: Unit[] = []; r.say(`WAVE ${w}`, 4, 'warn'); const dirs = [rnd(6.28), rnd(6.28)]; if (w % 10 === 0) { const b = r.mech('shredder', 0, 560); r.pilot(b).route = null; U.push(b); money = 4; }
        while (money >= 1 && U.length < 9) { const c = cost.filter((k) => k[1] <= money && k[2] <= w), k = c[Math.floor(Math.pow(Math.random(), 0.7) * c.length)]; money -= k[1]; const a = dirs[U.length % 2] + rnd(-0.4, 0.4), R = rnd(240, 310), x = Math.sin(a) * R, z = Math.cos(a) * R; U.push(k[0] === 'tank' ? r.tank(x, z) : k[0] === 'heli' ? r.heli(x, z) : (r.mech(k[0], x, z) as Mech)); }
        r.guideAt(U, 'Enemy'); yield r.beaten(U); r.say(`WAVE ${w} BEATEN. TAKE THE BOXES`, 5, 'good'); r.wave = w + 1; r.get('wave').text = 'Take the boxes'; r.guide = null; r.battle.sound.play('check', 0, 5, 0, 1); r.crates(rnd(-28, 28), rnd(20, 60)); for (const u of [...r.battle.units]) if (!u.alive && u !== r.player && r.battle.units.length > 26) r.battle.remove(u); yield 11;
      }
    } },
];
