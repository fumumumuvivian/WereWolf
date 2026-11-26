// 动物园 / 动物梦境角色测试（按 RULES.md）。运行：node --test tests/game.test.mjs tests/zoo.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { newRoom, apply, publicOf, viewsOf, GameError } from '../supabase/functions/game/index.ts';

const clone = (x) => JSON.parse(JSON.stringify(x));
const throws = (fn, re) => assert.throws(fn, (e) => e instanceof GameError && re.test(e.message));

// 指定每个座位的身份（不随机），座位 i 的玩家 id 是 'u'+i，u0 是房主
function fixed(roles, rules = {}) {
  const counts = {}; roles.forEach((r) => (counts[r] = (counts[r] || 0) + 1));
  const n = roles.length;
  let S = newRoom('u0'), t = 1e12;
  const run = (uid, a, dt = 0) => { t += dt; const s2 = clone(S); apply(s2, uid, a, t); S = s2; return S; };
  run('u0', { action: 'config', n, settings: { counts, custom: [], rules } });
  for (let i = 0; i < n; i++) run('u' + i, { action: 'sit', seat: i, name: 'P' + i });
  run('u0', { action: 'start' });
  S.roles = [...roles];
  const pub = () => publicOf(clone(S)), views = () => viewsOf(clone(S));
  // 推进夜晚直到某一步睁眼或天亮；途中其他真实身份做最省事的操作
  const auto = (uid, a) => {
    const ops = { seer: a.res ? { op: 'fin' } : { op: 'check', t: S.alive.findIndex((x, i) => x && 'u' + i !== uid) }, fox: a.res ? { op: 'fin' } : { op: 'fcheck', t: 0 }, gargoyle: a.res ? (a.solo ? (a.gk ? { op: 'noKill' } : { op: 'gk' }) : { op: 'fin' }) : { op: 'check', t: S.alive.findIndex((x, i) => x && 'u' + i !== uid) }, guard: { op: 'guardNone' }, wolves: { op: 'noKill' }, cupid: { op: 'link', ts: [0, 1] } };
    run(uid, { action: 'act', ...(ops[a.k] || { op: 'fin' }) });
  };
  const until = (label) => {
    for (let g = 0; g < 400; g++) {
      const p = pub(); if (p.phase !== 'night') return p;
      if (p.nstage === 'step' && p.step.r === label) return p;
      if (p.nstage === 'step') { const e = Object.entries(views()).find(([, x]) => x.act); if (e) { auto(e[0], e[1].act); continue; } }
      run('u0', { action: 'tick' }, 1000);
    }
    throw new Error('stuck');
  };
  const act = (label, i, a) => { const p = until(label); assert.equal(p.step?.r, label, '没等到 ' + label); run('u' + i, { action: 'act', ...a }); };
  const nextNight = () => { run('u0', { action: 'noExile' }); run('u0', { action: 'night' }); };
  return { get S() { return S; }, run, pub, views, until, act, nextNight };
}

test('企鹅冰到狼 → 狼队不能刀；熊左右有狼会咆哮；冰熊则不咆哮', () => {
  // 1狼 2熊 3羊驼 4企鹅 5狼 6羊驼
  const g = fixed(['wolf', 'bear', 'alpaca', 'penguin', 'wolf', 'alpaca']);
  g.run('u0', { action: 'night' });
  g.act('企鹅', 3, { op: 'freeze', t: 4 });
  g.until('狼人');
  const v = g.views().u0.act;
  assert.equal(v.k, 'blocked');
  assert.match(v.msg, /5 号狼被企鹅冰冻/);
  throws(() => g.run('u0', { action: 'act', op: 'kill', t: 2 }), /不能用/);
  g.run('u0', { action: 'act', op: 'fin' });
  const p = g.until('__dawn__');
  assert.match(p.msg, /平安夜/);
  assert.match(p.msg, /熊咆哮了/);
  g.nextNight();
  g.until('企鹅');
  throws(() => g.run('u3', { action: 'act', op: 'freeze', t: 4 }), /不能选/); // 不能连续两晚冰同一人
  throws(() => g.run('u3', { action: 'act', op: 'freeze', t: 3 }), /不能选/); // 不能冰自己
  g.run('u3', { action: 'act', op: 'freeze', t: 1 });
  g.act('狼人', 0, { op: 'noKill' });
  assert.match(g.until('__dawn__').msg, /熊没有咆哮/);
});

test('熊：只看左右最近的活人，石像鬼不算', () => {
  // 1石像鬼 2熊 3羊驼 4羊驼 5狼 6羊驼
  const g = fixed(['gargoyle', 'bear', 'alpaca', 'alpaca', 'wolf', 'alpaca']);
  g.run('u0', { action: 'night' });
  g.act('狼人', 4, { op: 'kill', t: 2 });
  assert.match(g.until('__dawn__').msg, /熊没有咆哮/);
  g.run('u0', { action: 'exile', t: 3 }); // 熊右边最近的活人变成 5 号狼
  g.run('u0', { action: 'night' });
  g.act('狼人', 4, { op: 'noKill' });
  assert.match(g.until('__dawn__').msg, /熊咆哮了/);
});

test('子狐：第二晚起、一局一次；迷惑狼美人 → 她不能魅惑，狼队照常刀', () => {
  const g = fixed(['wolf', 'wolfbeauty', 'kitfox', 'alpaca', 'alpaca', 'alpaca', 'alpaca']);
  g.run('u0', { action: 'night' });
  assert.ok(!g.S.steps.some((s) => s.k === 'kitfox'));
  g.act('狼人', 0, { op: 'noKill' });
  g.act('狼美人', 1, { op: 'fin' });
  g.until('__dawn__'); g.nextNight();
  g.act('子狐', 2, { op: 'kcharm', t: 1 });
  g.act('狼人', 0, { op: 'kill', t: 3 });
  g.until('狼美人');
  assert.equal(g.views().u1.act.k, 'blocked');
  g.run('u1', { action: 'act', op: 'fin' });
  assert.match(g.until('__dawn__').msg, /4号/);
  g.nextNight();
  g.until('子狐');
  assert.equal(g.views().u2.act, null); // 用过了：只是假睁眼
});

test('子狐迷惑普通狼 → 当晚狼队不能刀', () => {
  const g = fixed(['wolf', 'wolf', 'kitfox', 'alpaca', 'alpaca', 'alpaca']);
  g.run('u0', { action: 'night' });
  g.act('狼人', 0, { op: 'noKill' });
  g.until('__dawn__'); g.nextNight();
  g.act('子狐', 2, { op: 'kcharm', t: 1 });
  g.until('狼人');
  assert.match(g.views().u0.act.msg, /子狐迷惑/);
});

test('河豚被放逐 → 翻牌带走投它的人；狼王被河豚带走不能开枪', () => {
  const g = fixed(['wolfking', 'puffer', 'alpaca', 'alpaca', 'wolf', 'bear', 'alpaca']);
  g.run('u0', { action: 'night' });
  g.act('狼人', 4, { op: 'noKill' });
  g.until('__dawn__');
  g.run('u0', { action: 'voteOpen' });
  [0, 2, 4, 6].forEach((i) => g.run('u' + i, { action: 'vote', t: 1 }));
  g.run('u0', { action: 'voteClose' });
  g.run('u0', { action: 'exile', t: 1 });
  throws(() => g.run('u2', { action: 'reveal' }), /不能翻牌/);
  g.run('u1', { action: 'reveal' });
  const p = g.pub();
  assert.deepEqual(p.alive.map((x, i) => x ? i : -1).filter((i) => i >= 0), [3, 5]);
  assert.ok(!g.S.shots.includes(0));
  assert.equal(p.winner, '好人阵营获胜');
});

test('河豚被刀 → 翻牌 → 当天狼美人被放逐不带人', () => {
  const g = fixed(['wolfbeauty', 'puffer', 'alpaca', 'alpaca', 'wolf', 'bear', 'alpaca', 'alpaca']);
  g.run('u0', { action: 'night' });
  g.act('狼人', 4, { op: 'kill', t: 1 });
  g.act('狼美人', 0, { op: 'charm', t: 2 });
  g.until('__dawn__');
  g.run('u1', { action: 'reveal' });
  assert.match(g.pub().msg, /魅惑失效/);
  g.run('u0', { action: 'exile', t: 0 });
  assert.ok(g.S.alive[2], '被魅惑的 3 号不应殉情');
});

test('狼美人：被毒带人；狼队不能刀她', () => {
  const g = fixed(['wolfbeauty', 'witch', 'alpaca', 'alpaca', 'wolf', 'knight', 'alpaca', 'alpaca']);
  g.run('u0', { action: 'night' });
  g.until('狼人');
  throws(() => g.run('u0', { action: 'act', op: 'kill', t: 0 }), /不能选/);
  g.run('u0', { action: 'act', op: 'noKill' });
  g.act('狼美人', 0, { op: 'charm', t: 2 });
  g.act('女巫', 1, { op: 'poison', t: 0 });
  assert.deepEqual(g.until('__dawn__').recent, [0, 2]);
});

test('狼美人被骑士决斗 → 不带人', () => {
  const g = fixed(['wolfbeauty', 'knight', 'alpaca', 'alpaca', 'wolf', 'bear', 'alpaca', 'alpaca']);
  g.run('u0', { action: 'night' });
  g.act('狼人', 4, { op: 'noKill' });
  g.act('狼美人', 0, { op: 'charm', t: 2 });
  g.until('__dawn__');
  g.run('u1', { action: 'duel', t: 0 });
  assert.ok(!g.S.alive[0]); assert.ok(g.S.alive[2]);
});

test('白猫：被刀先翻牌，当天放逐结束后才出局；翻牌后不能被投', () => {
  const g = fixed(['wolf', 'whitecat', 'alpaca', 'alpaca', 'wolf', 'bear', 'alpaca']);
  g.run('u0', { action: 'night' });
  g.act('狼人', 0, { op: 'kill', t: 1 });
  const p = g.until('__dawn__');
  assert.ok(p.alive[1]);
  assert.equal(p.cat, 1);
  assert.match(p.msg, /白猫/);
  assert.doesNotMatch(p.msg, /平安夜/);
  throws(() => g.run('u0', { action: 'exile', t: 1 }), /不能被放逐/);
  g.run('u0', { action: 'voteOpen' });
  assert.ok(!g.pub().vote.cands.includes(1));
  assert.ok(g.pub().vote.voters.includes(1)); // 白猫还能投票
  g.run('u0', { action: 'voteCancel' });
  g.run('u0', { action: 'exile', t: 2 });
  assert.ok(!g.S.alive[1], '放逐结束后白猫出局');
  assert.match(g.pub().msg, /白猫到期/);
});

test('白猫被放逐 → 翻牌，到第二天放逐结束后出局', () => {
  const g = fixed(['wolf', 'whitecat', 'alpaca', 'alpaca', 'wolf', 'bear', 'alpaca']);
  g.run('u0', { action: 'night' });
  g.act('狼人', 0, { op: 'noKill' });
  g.until('__dawn__');
  g.run('u0', { action: 'exile', t: 1 });
  assert.ok(g.S.alive[1]);
  g.run('u0', { action: 'night' });
  g.act('狼人', 0, { op: 'noKill' });
  g.until('__dawn__');
  assert.ok(g.S.alive[1]);
  g.run('u0', { action: 'noExile' });
  assert.ok(!g.S.alive[1]);
});

test('狐狸：查连续三个座位（首尾相连）；三个都是好人就失去能力', () => {
  const g = fixed(['alpaca', 'fox', 'alpaca', 'alpaca', 'wolf', 'alpaca']);
  g.run('u0', { action: 'night' });
  g.act('狼人', 4, { op: 'noKill' });
  g.act('狐狸', 1, { op: 'fcheck', t: 5 });
  assert.deepEqual(g.views().u1.act.res, { seats: [4, 5, 0], wolf: true });
  g.run('u1', { action: 'act', op: 'fin' });
  g.until('__dawn__'); g.nextNight();
  g.act('狼人', 4, { op: 'noKill' });
  g.act('狐狸', 1, { op: 'fcheck', t: 1 });
  assert.equal(g.views().u1.act.res.wolf, false);
  g.run('u1', { action: 'act', op: 'fin' });
  g.until('__dawn__'); g.nextNight();
  g.act('狼人', 4, { op: 'noKill' });
  g.until('狐狸');
  assert.equal(g.views().u1.act, null);
});

test('乌鸦：第二天第一轮放逐投票 +1，PK 不加', () => {
  const g = fixed(['wolf', 'crow', 'alpaca', 'alpaca', 'wolf', 'bear', 'alpaca']);
  g.run('u0', { action: 'night' });
  g.act('狼人', 0, { op: 'noKill' });
  g.act('乌鸦', 1, { op: 'curse', t: 3 });
  g.until('__dawn__');
  g.run('u0', { action: 'voteOpen' });
  g.run('u0', { action: 'vote', t: 2 });
  g.run('u0', { action: 'voteClose' });
  const l = g.pub().voteLog[0];
  assert.equal(l.tally[3].n, 1); assert.ok(l.tally[3].crow);
  assert.deepEqual(l.top, [2, 3]);
  g.run('u0', { action: 'voteOpen', cands: [2, 3] });
  g.run('u0', { action: 'voteClose' });
  assert.equal(g.pub().voteLog[1].tally[3], undefined);
});

test('首夜无刀；好人狼人同时达成胜利判狼人赢', () => {
  const g = fixed(['wolf', 'seer', 'alpaca', 'alpaca'], { firstNoKill: true });
  g.run('u0', { action: 'night' });
  g.until('狼人');
  assert.match(g.views().u0.act.msg, /首夜无刀/);
  g.run('u0', { action: 'act', op: 'fin' });
  g.until('__dawn__');
  g.S.alive[1] = false; // 预言家（唯一的神）已出局
  g.run('u0', { action: 'mKill', t: 0 }); // 最后一只狼也出局 → 两边同时达成
  assert.equal(g.pub().winner, '狼人阵营获胜');
});

test('公开状态和别人的视图里看不到身份', () => {
  const g = fixed(['wolf', 'bear', 'penguin', 'kitfox', 'puffer', 'whitecat', 'alpaca', 'wolfbeauty', 'wolfking']);
  g.run('u0', { action: 'night' });
  const p = g.pub();
  assert.equal(p.reveal, null);
  const txt = JSON.stringify({ ...p, settings: null });
  assert.ok(!/"key"|"roles"|"role"/.test(txt), '公开状态里不应有身份字段');
  const v = g.views();
  assert.equal(v.u1.role.key, 'bear'); assert.equal(v.u1.wolves, undefined);
  assert.deepEqual(v.u0.wolves, [0, 7, 8]);
});
