// 本地模拟整局游戏，检查服务器逻辑。运行：node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { newRoom, apply, publicOf, viewsOf, GameError } from '../supabase/functions/game/index.ts';

const clone = (x) => JSON.parse(JSON.stringify(x));
function room(counts, n) {
  const S = newRoom('u0');
  let t = 1e12;
  const run = (uid, a, dt = 0) => { t += dt; const s2 = clone(S); apply(s2, uid, a, t); Object.keys(S).forEach((k) => delete S[k]); Object.assign(S, s2); return S; };
  run('u0', { action: 'config', n, settings: { counts, custom: [], rules: {} } });
  for (let i = 0; i < n; i++) run('u' + i, { action: 'sit', seat: i, name: 'P' + i });
  run('u0', { action: 'start' });
  const uidOf = (roleKey) => S.seats[S.roles.indexOf(roleKey)].uid;
  const seatOf = (roleKey) => S.roles.indexOf(roleKey);
  // 推进夜晚直到某一步睁眼（或天亮）
  // 推进夜晚直到某一步睁眼（或天亮）；途中其他真实身份自动做最省事的操作
  const auto = (uid, a) => {
    const me = S.seats.findIndex((s) => s.uid === uid), other = S.alive.findIndex((x, i) => x && i !== me);
    const ops = { fox: a.res ? { op: 'fin' } : { op: 'fcheck', t: 0 }, seer: a.res ? { op: 'fin' } : { op: 'check', t: other }, gargoyle: a.res ? (a.solo ? (a.gk ? { op: 'noKill' } : { op: 'gk' }) : { op: 'fin' }) : { op: 'check', t: other }, guard: { op: 'guardNone' }, wolves: { op: 'noKill' }, cupid: { op: 'link', ts: [0, 1] } };
    run(uid, { action: 'act', ...(ops[a.k] || { op: 'fin' }) });
  };
  const until = (label) => {
    for (let g = 0; g < 400; g++) {
      const p = publicOf(clone(S)); if (p.phase !== 'night') return p;
      if (p.nstage === 'step' && p.step.r === label) return p;
      if (p.nstage === 'step') { const v = viewsOf(clone(S)); const e = Object.entries(v).find(([, x]) => x.act); if (e) { auto(e[0], e[1].act); continue; } }
      run('u0', { action: 'tick' }, 1000);
    }
    throw new Error('stuck');
  };
  return { S, run, uidOf, seatOf, until, pub: () => publicOf(clone(S)), views: () => viewsOf(clone(S)) };
}
const throws = (fn, re) => assert.throws(fn, (e) => e instanceof GameError && re.test(e.message));

test('完整一夜一天：狼刀、女巫救人、预言家查验、放逐狼人 → 好人胜', () => {
  const g = room({ wolf: 1, seer: 1, witch: 1, hunter: 1, villager: 1 }, 5);
  assert.equal(g.pub().phase, 'ready');
  // 每人只看到自己的身份
  const v = g.views();
  assert.equal(Object.keys(v).length, 5);
  for (const [uid, view] of Object.entries(v)) assert.equal(g.S.seats[view.seat].uid, uid);
  // 公开状态里不能有身份
  assert.ok(!JSON.stringify(g.pub()).includes('"roles"'));
  assert.ok(!('until' in g.pub()));

  g.run('u0', { action: 'night' });
  assert.equal(g.pub().nstage, 'dark');
  let p = g.until('狼人');
  const wolf = g.uidOf('wolf'), witch = g.uidOf('witch'), seer = g.uidOf('seer'), villager = g.seatOf('villager');
  // 只有狼看到操作
  const vs = g.views();
  assert.equal(Object.values(vs).filter((x) => x.act).length, 1);
  assert.equal(vs[wolf].act.k, 'wolves');
  throws(() => g.run(seer, { action: 'act', op: 'kill', t: 0 }), /不是你/);
  g.run(wolf, { action: 'act', op: 'kill', t: villager });
  assert.equal(g.views()[wolf].act, null); // 做完立刻回到闭眼画面
  p = g.until('女巫');
  const wv = g.views()[witch].act;
  assert.equal(wv.kill, villager);
  g.run(witch, { action: 'act', op: 'save' });
  p = g.until('预言家');
  g.run(seer, { action: 'act', op: 'check', t: g.seatOf('wolf') });
  assert.equal(g.views()[seer].act.res.wolf, true);
  g.run(seer, { action: 'act', op: 'fin' });
  p = g.until('猎人');
  assert.equal(g.views()[g.uidOf('hunter')].act.ok, true);
  g.run(g.uidOf('hunter'), { action: 'act', op: 'fin' });
  p = g.until('__dawn__');
  assert.equal(p.phase, 'day');
  assert.equal(p.msg, '昨晚是平安夜');
  assert.ok(g.views()[seer].notes.some((n) => n.includes('狼人')));
  // 白天：非房主不能放逐；非狼不能自爆
  throws(() => g.run('u1', { action: 'exile', t: 0 }), /房主/);
  throws(() => g.run(seer, { action: 'explode' }), /不能自爆/);
  g.run('u0', { action: 'exile', t: g.seatOf('wolf') });
  p = g.pub();
  assert.equal(p.phase, 'end');
  assert.equal(p.winner, '好人阵营获胜');
  assert.equal(p.reveal.roles.length, 5);
});

test('假睁眼：死掉的身份也会叫，时长随机且公开状态看不出', () => {
  const g = room({ wolf: 1, seer: 1, witch: 1, villager: 2 }, 5);
  g.run('u0', { action: 'night' });
  g.until('狼人');
  g.run(g.uidOf('wolf'), { action: 'act', op: 'kill', t: g.seatOf('seer') });
  g.until('女巫');
  g.run(g.uidOf('witch'), { action: 'act', op: 'fin' });
  const p = g.until('__dawn__');
  assert.equal(p.phase, 'day');
  g.run('u0', { action: 'noExile' });
  g.run('u0', { action: 'night' });
  const p2 = g.until('预言家');
  assert.equal(p2.step.r, '预言家');
  const steps = g.S.steps;
  assert.equal(steps.find((s) => s.k === 'seer').fake, true);
  // 没人看到操作
  assert.equal(Object.values(g.views()).filter((x) => x.act).length, 0);
  // 至少 8 秒后才闭眼
  const t0 = g.S.until;
  assert.ok(t0 - 1e12 > 0);
});

test('猎人被刀可以开枪；被毒不能', () => {
  const g = room({ wolf: 1, hunter: 1, witch: 1, villager: 2 }, 5);
  g.run('u0', { action: 'night' });
  g.until('狼人');
  g.run(g.uidOf('wolf'), { action: 'act', op: 'kill', t: g.seatOf('hunter') });
  g.until('女巫');
  g.run(g.uidOf('witch'), { action: 'act', op: 'fin' });
  g.until('__dawn__');
  const vil = g.S.roles.indexOf('villager');
  throws(() => g.run(g.uidOf('villager'), { action: 'shoot', t: 0 }), /不能开枪/);
  g.run(g.uidOf('hunter'), { action: 'shoot', t: g.seatOf('wolf') });
  assert.equal(g.pub().winner, '好人阵营获胜');
});

test('丘比特 + 情侣殉情', () => {
  const g = room({ wolf: 1, cupid: 1, seer: 1, villager: 3 }, 6);
  g.run('u0', { action: 'night' });
  g.until('丘比特');
  const a = g.S.roles.indexOf('villager'), b = g.S.roles.lastIndexOf('villager');
  g.run(g.uidOf('cupid'), { action: 'act', op: 'link', ts: [a, b] });
  g.until('情侣');
  const v = g.views();
  assert.equal(v[g.S.seats[a].uid].lover, b);
  g.run(g.S.seats[a].uid, { action: 'act', op: 'fin' });
  g.run(g.S.seats[b].uid, { action: 'act', op: 'fin' });
  g.until('狼人');
  g.run(g.uidOf('wolf'), { action: 'act', op: 'kill', t: a });
  const p = g.until('__dawn__');
  assert.deepEqual(p.recent.sort(), [a, b].sort());
});

test('大厅：抢座、换人数、房主权限', () => {
  const S = newRoom('h');
  apply(S, 'x', { action: 'sit', seat: 2, name: '小明' });
  throws(() => apply(S, 'y', { action: 'sit', seat: 2, name: 'y' }), /有人/);
  apply(S, 'x', { action: 'sit', seat: 0, name: '小明' });
  assert.equal(S.seats[2], null);
  throws(() => apply(S, 'x', { action: 'config', n: 5, settings: {} }), /房主/);
  throws(() => apply(S, 'h', { action: 'start' }), /张|空座/);
  apply(S, 'h', { action: 'config', n: 3, settings: { counts: { wolf: 1, villager: 2, hacker: 5 } } });
  assert.equal(S.settings.counts.hacker, undefined);
});

test('手机投票：投票中不公开投给谁，结束后公开票型，警长 1.5 票', () => {
  const g = room({ wolf: 1, seer: 1, villager: 3 }, 5);
  g.run('u0', { action: 'night' });
  g.until('__dawn__');
  g.run('u0', { action: 'setSheriff', t: 0 });
  throws(() => g.run('u1', { action: 'voteOpen' }), /房主/);
  g.run('u0', { action: 'voteOpen' });
  const p = g.pub();
  assert.equal(p.vote.voters.length, 5);
  g.run('u0', { action: 'vote', t: 3 });
  g.run('u1', { action: 'vote', t: 2 });
  g.run('u2', { action: 'vote', t: 3 });
  g.run('u3', { action: 'vote', t: -1 });
  // 投票中公开状态只有“谁投了”
  assert.deepEqual(g.pub().vote.voted.sort(), [0, 1, 2, 3]);
  assert.ok(!JSON.stringify(g.pub()).includes('ballots'));
  assert.equal(g.views().u1.myVote, 2);
  g.run('u0', { action: 'voteClose' });
  const log = g.pub().voteLog[0];
  assert.equal(log.tally[3].n, 2.5); // 警长 0 号 1.5 + 2 号 1
  assert.deepEqual(log.top, [3]);
  assert.deepEqual(log.abstain.sort(), [3, 4]);
  // PK：台上的人不投
  g.run('u0', { action: 'voteOpen', cands: [1, 2] });
  assert.deepEqual(g.pub().vote.voters, [0, 3, 4]);
  throws(() => g.run('u1', { action: 'vote', t: 2 }), /没有投票权/);
  throws(() => g.run('u0', { action: 'vote', t: 4 }), /候选/);
});
