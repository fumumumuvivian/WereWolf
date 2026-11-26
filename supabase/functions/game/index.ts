// @ts-nocheck
// 狼人杀联网版 · 服务器端法官（Supabase Edge Function「game」）
// 规则以仓库里的 RULES.md 为准。
// 所有身份、夜间操作都只存在 room_secrets 表里（前端读不到）。
// 每次操作后：公开状态写进 rooms.pub，每位玩家能看到的东西写进 player_views（RLS 只允许本人读）。
// 本文件前半部分是纯游戏逻辑（无网络依赖，可在 Node 里测试），最后是 Deno 网络处理。

export const ROLES = {
  wolf: { n: '狼人', t: 'wolf', k: 'w', d: '每晚和狼队友一起选一名玩家击杀，可以空刀。白天可以自爆，直接进入黑夜。' },
  wolfbeauty: { n: '狼美人', t: 'wolf', k: 'w', d: '和狼队一起刀人，之后单独睁眼魅惑一名玩家（魅惑只管当晚到第二天）。你被放逐、被开枪带走或被毒时，被魅惑的人跟着出局；被骑士决斗、被河豚带走、殉情则不带人。不能自爆，狼队也不能刀你。' },
  wolfking: { n: '狼王', t: 'wolf', k: 'w', d: '被刀、被放逐或被开枪带走时，可以开枪带走一名玩家；被毒、自爆、殉情、决斗、被河豚带走则不能开枪。' },
  whitewolf: { n: '白狼王', t: 'wolf', k: 'w', d: '白天可以自爆，并带走一名玩家。' },
  gargoyle: { n: '石像鬼', t: 'wolf', k: 'w', d: '不和狼队见面，也不参与刀人。每晚查验一名玩家的具体身份。其他狼人全部出局后，由你在夜里刀人。不能自爆。不会让熊咆哮。' },
  seer: { n: '预言家', t: 'good', k: 'g', d: '每晚查验一名玩家，得知他是好人还是狼人。' },
  witch: { n: '女巫', t: 'good', k: 'g', d: '一瓶解药、一瓶毒药，每晚最多用一瓶。解药救当晚被刀的人，毒药毒死一名玩家。解药用掉后不再告知刀口。' },
  hunter: { n: '猎人', t: 'good', k: 'g', d: '被刀或被放逐出局时可以开枪带走一名玩家；被毒或殉情不能开枪。' },
  guard: { n: '守卫', t: 'good', k: 'g', d: '每晚守护一名玩家使其不被狼刀；可以守自己，不能连续两晚守同一人。同守同救也会死。' },
  idiot: { n: '白痴', t: 'good', k: 'g', d: '被放逐时翻牌免死，之后留在场上但失去投票权。' },
  knight: { n: '骑士', t: 'good', k: 'g', d: '白天可翻牌决斗一名玩家：对方是狼，狼出局并立即进入黑夜；对方是好人，骑士出局。每局一次。' },
  gravekeeper: { n: '守墓人', t: 'good', k: 'g', d: '从第二晚起，每晚得知上一个白天被放逐的玩家是好人还是狼人。' },
  cupid: { n: '丘比特', t: 'good', k: 'g', d: '第一晚连两名玩家成为情侣（可以连自己）。一方出局另一方殉情。若情侣是一狼一好人，情侣和丘比特变成第三方，要活到最后才算赢。' },
  bear: { n: '熊', t: 'good', k: 'g', d: '夜里不睁眼。每天天亮，如果你左右两边最近的活人里有狼（石像鬼除外），就公布“熊咆哮了”。你出局或当晚被冰冻则不咆哮。' },
  penguin: { n: '企鹅', t: 'good', k: 'g', d: '每晚冰冻一名玩家（不能冰自己，不能连续两晚冰同一人，可以不冰），他当晚技能失效。冰到任何一只狼，整个狼队当晚不能刀人。' },
  kitfox: { n: '子狐', t: 'good', k: 'g', d: '第二晚起可以用，一局一次：迷惑一名玩家。迷惑普通狼或狼王 → 当晚狼队不能刀人；迷惑狼美人 → 她当晚不能魅惑；迷惑石像鬼 → 他天亮出局；迷惑好人没有效果。' },
  puffer: { n: '河豚', t: 'good', k: 'g', d: '一局一次。被放逐时可以翻牌，带走这一轮所有投你的人；夜里被狼刀死，第二天可以翻牌，让狼美人当天的魅惑失效。被魅惑带走或殉情不能翻牌。' },
  whitecat: { n: '白猫', t: 'good', k: 'g', d: '不管怎么出局，都先翻牌，继续留在场上发言和投票，到下一次放逐投票结束后才真正出局。翻牌后不会被刀、被投、被技能选中。' },
  fox: { n: '狐狸', t: 'good', k: 'g', d: '每晚选一个座位，查它和左右相邻共三个座位里有没有狼（可以包括自己和已出局的座位）。查到三个都是好人，就永久失去能力。' },
  crow: { n: '乌鸦', t: 'good', k: 'g', d: '每晚诅咒一名玩家（可以不诅咒），第二天第一轮放逐投票里他额外多 1 票。' },
  villager: { n: '平民', t: 'good', k: 'v', d: '没有技能，夜里全程闭眼。白天靠发言和投票找出狼人。' },
  rabbit: { n: '兔兔', t: 'good', k: 'v', d: '平民：没有技能，夜里全程闭眼。白天靠发言和投票找出狼人。' },
  alpaca: { n: '羊驼', t: 'good', k: 'v', d: '平民：没有技能，夜里全程闭眼。白天靠发言和投票找出狼人。' },
};
const ORDER = Object.keys(ROLES);
const DEFAULT_PRESET = '动物梦境 15人';
const DEFAULT_COUNTS = { wolf: 3, wolfbeauty: 1, wolfking: 1, bear: 1, kitfox: 1, puffer: 1, whitecat: 1, penguin: 1, alpaca: 5 };
const CAUSE = { kill: '夜里被刀', poison: '被毒', vote: '被放逐', love: '情侣殉情', charm: '魅惑殉情', shot: '被开枪带走', explode: '自爆', duel: '决斗', boom: '被白狼王带走', manual: '房主手动', puffer: '被河豚带走', kit: '被子狐迷惑', cat: '白猫到期' };
// 无论这个身份在不在场、死没死，念的词都一样，避免靠语音听出真假
const PROMPT = { cupid: '请选择两名玩家连成情侣', lovers: '请看手机，确认你们是情侣', penguin: '请选择今晚要冰冻的玩家', guard: '请选择今晚要守护的玩家', kitfox: '请决定是否使用迷惑', wolves: '请互相确认队友，选择今晚要击杀的玩家', beauty: '请选择今晚要魅惑的玩家', witch: '请看手机决定是否用药', seer: '请选择要查验的玩家', fox: '请选择要查验的位置', crow: '请选择今晚要诅咒的玩家', gargoyle: '请选择要查验的玩家', gravekeeper: '请看手机', hunter: '请看手机确认你的开枪状态', wolfking: '请看手机确认你的开枪状态' };
// 被企鹅冰冻后会失效的夜间技能
const FREEZABLE = new Set(['guard', 'kitfox', 'beauty', 'witch', 'seer', 'fox', 'crow', 'gargoyle', 'gravekeeper', 'custom']);
const OPEN_MIN = 8000, OPEN_SPREAD = 17000, CLOSE_MS = 3500, DARK_MS = 5000;

export class GameError extends Error {}
const fail = (m) => { throw new GameError(m); };
const rnd = (n) => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; };
const str = (v, max) => String(v ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);

export function newRoom(host) {
  const n = 15;
  return { phase: 'lobby', host, n, seats: Array(n).fill(null), settings: { preset: DEFAULT_PRESET, counts: { ...DEFAULT_COUNTS }, custom: [], rules: { selfSave: false, tucheng: false, firstNoKill: false, kitTell: false } }, sayId: 0, say: '' };
}

/* ---------- 当前请求的上下文（apply 是同步的，不会交错） ---------- */
let S, NOW, SAID, NEWS;
const key = (i) => S.roles[i];
const role = (k) => ROLES[k] || S.settings.custom.find((c) => c.id === k) || { n: '?', t: 'good', k: 'v', d: '' };
const R = (i) => role(key(i));
const nm = (i) => `${i + 1}号${S.names[i] ? ' ' + S.names[i] : ''}`;
const seats = (f) => S.roles.map((_, i) => i).filter(f);
const aliveOf = (k) => seats((i) => S.alive[i] && key(i) === k);
const has = (k) => S.roles.includes(k);
const wolfTeam = (i) => R(i).t === 'wolf';
const pack = () => seats((i) => S.alive[i] && wolfTeam(i) && key(i) !== 'gargoyle');
const isWolfCheck = (i) => { const r = R(i); return r.seer ? r.seer === 'wolf' : r.t === 'wolf'; };
const isCat = (i) => !!(S.cat && !S.cat.done && S.cat.seat === i); // 已翻牌的白猫
const target = (i) => S.alive[i] && !isCat(i); // 能被刀、被投、被技能选中
const log = (t) => S.log.push(t);
const note = (i, t) => S.notes[i].push(t);
const when = () => (S.phase === 'night' ? `第${S.night}夜` : `第${S.night}天`);
const say = (t) => { S.say = SAID ? S.say + '。' + t : t; S.sayId++; SAID = true; };
const seatOf = (uid) => S.seats.findIndex((s) => s && s.uid === uid);
const nums = (a) => a.map((x) => x + 1 + '号').join('、');

/* ---------- 夜晚 ---------- */
function buildSteps(n) {
  const st = [], p = (k, r) => st.push({ k, r });
  if (n === 1 && has('cupid')) { p('cupid', '丘比特'); p('lovers', '情侣'); }
  if (has('penguin')) p('penguin', '企鹅');
  if (has('guard')) p('guard', '守卫');
  if (has('kitfox') && n > 1) p('kitfox', '子狐');
  p('wolves', '狼人');
  if (has('wolfbeauty')) p('beauty', '狼美人');
  if (has('witch')) p('witch', '女巫');
  if (has('seer')) p('seer', '预言家');
  if (has('fox')) p('fox', '狐狸');
  if (has('crow')) p('crow', '乌鸦');
  if (has('gargoyle')) p('gargoyle', '石像鬼');
  if (has('gravekeeper') && n > 1) p('gravekeeper', '守墓人');
  S.settings.custom.forEach((c) => { if (c.wake && c.t !== 'wolf' && has(c.id) && (!c.first || n === 1)) p('c:' + c.id, c.n); });
  if (has('hunter')) p('hunter', '猎人');
  if (has('wolfking')) p('wolfking', '狼王');
  return st;
}
const kOf = (st) => (st.k.startsWith('c:') ? 'custom' : st.k);
function real(st) {
  if (st.k === 'lovers') return !!S.lovers;
  if (st.k === 'wolves') return pack().length > 0;
  if (st.k === 'beauty') return aliveOf('wolfbeauty').length > 0;
  if (st.k === 'kitfox') return aliveOf('kitfox').length > 0 && !S.kitUsed;
  if (st.k === 'fox') return aliveOf('fox').length > 0 && !S.foxLost;
  if (st.k.startsWith('c:')) return aliveOf(st.k.slice(2)).length > 0;
  return aliveOf(st.k).length > 0;
}
function actorsOf(st) {
  if (st.k === 'wolves') return pack();
  if (st.k === 'lovers') return (S.lovers || []).filter((i) => S.alive[i] && !S.ss.ok.includes(i));
  if (st.k === 'beauty') return aliveOf('wolfbeauty');
  if (st.k.startsWith('c:')) return aliveOf(st.k.slice(2));
  return aliveOf(st.k);
}
// 这一步因为冰冻 / 迷惑 / 首夜无刀而不能行动时，返回给本人看的提示
function blocked(st, i) {
  const k = kOf(st);
  if (k === 'wolves') {
    const f = S.tn.freeze;
    if (f != null && pack().includes(f)) return `${f + 1} 号狼被企鹅冰冻，今晚狼队不能刀人`;
    if (S.tn.kitWolf) return '今晚狼队被子狐迷惑，不能刀人';
    if (S.night === 1 && S.settings.rules.firstNoKill) return '首夜无刀：今晚只认识队友，不刀人';
    return null;
  }
  if (FREEZABLE.has(k) && S.tn.freeze === i) return '你被企鹅冰冻了，今晚技能无效';
  if (k === 'beauty' && S.tn.kitBeauty) return '你被子狐迷惑了，今晚不能魅惑';
  return null;
}
const curStep = () => (S.phase === 'night' && S.nstage !== 'dark' ? S.steps[S.si] : null);

function startNight() {
  S.lastExiled = S.exiledToday ?? null; S.exiledToday = null; S.shots = []; S.msg = ''; S.recent = []; S.timerEnd = null; S.vote = null; S.puffWin = null;
  S.night++; S.charm = null;
  S.tn = { kill: null, guard: null, save: false, poison: null, freeze: null, kitWolf: false, kitBeauty: false, kitGarg: null };
  S.steps = buildSteps(S.night); S.si = -1;
  S.phase = 'night'; S.nstage = 'dark'; S.until = NOW + DARK_MS; say('天黑请闭眼');
}
function openNext() {
  S.si++; S.ss = { done: false, picks: {}, res: null, gk: 0, ok: [] };
  if (S.si >= S.steps.length) return dawn();
  const st = S.steps[S.si]; st.fake = !real(st); S.nstage = 'step';
  if (st.k === 'lovers') S.loversShown = true;
  S.until = NOW + OPEN_MIN + rnd(OPEN_SPREAD + 1);
  say(`${st.r}请睁眼，${PROMPT[st.k] || '请看手机行动'}`);
}
function closeStep() { S.nstage = 'closing'; S.until = NOW + CLOSE_MS; say(`${S.steps[S.si].r}请闭眼`); }
function markDone() { S.ss.done = true; if (NOW >= S.until) closeStep(); }
function tick() {
  if (S.phase !== 'night' || NOW < S.until) return;
  if (S.nstage === 'step') { if (S.steps[S.si].fake || S.ss.done) closeStep(); }
  else openNext();
}
function bearRoar() {
  const b = seats((i) => key(i) === 'bear')[0];
  if (b == null) return null;
  if (!S.alive[b] || S.tn.freeze === b) return false;
  const near = (dir) => { for (let s = 1; s < S.n; s++) { const j = (((b + dir * s) % S.n) + S.n) % S.n; if (j === b) return null; if (S.alive[j]) return j; } return null; };
  return [near(-1), near(1)].some((j) => j != null && wolfTeam(j) && key(j) !== 'gargoyle');
}
function dawn() {
  const d = [], { kill, guard, save, poison, kitGarg } = S.tn;
  if (kill != null) { const g = guard === kill; if (g === save) die(kill, 'kill', d); }
  if (poison != null) die(poison, 'poison', d);
  if (kitGarg != null) die(kitGarg, 'kit', d);
  S.lastGuard = guard; S.lastFreeze = S.tn.freeze;
  S.recent = d.sort((a, b) => a - b); S.phase = 'day'; S.dayOver = false; S.nstage = null; S.until = null;
  const parts = [d.length ? `昨晚出局：${d.map((i) => nm(i)).join('、')}` : NEWS.length ? '' : '昨晚是平安夜', ...NEWS];
  const roar = bearRoar();
  if (roar != null) { parts.push(roar ? '熊咆哮了！' : '熊没有咆哮'); log(`第${S.night}天：${roar ? '熊咆哮了' : '熊没有咆哮'}`); }
  S.msg = parts.filter(Boolean).join('。');
  say('天亮了，请大家睁眼'); // 只在夜里说话；结果看手机，不念出来
  checkWin();
}
function lastVotersFor(i) {
  const l = [...S.voteLog].reverse().find((x) => x.day === S.night && x.kind === 'exile');
  return l && l.tally[i] ? l.tally[i].from.filter((x) => x !== i) : [];
}
function die(i, cause, d) {
  if (!S.alive[i]) return;
  if (isCat(i) && cause !== 'cat' && cause !== 'manual') return; // 翻牌的白猫不会再被其他方式带走
  const k = key(i);
  if (k === 'whitecat' && !S.cat && cause !== 'manual') {
    // 白猫：先翻牌，到下一次放逐投票结束后才真正出局
    const after = S.phase !== 'day' ? S.night : (!S.dayOver && cause !== 'vote' ? S.night : S.night + 1);
    S.cat = { seat: i, after, done: false };
    log(`${when()}：${nm(i)}（白猫）${CAUSE[cause]}，翻牌，第${after}天放逐投票后出局`);
    NEWS.push(`${i + 1} 号翻牌：白猫，继续留在场上发言和投票，第 ${after} 天放逐投票结束后出局`);
    return;
  }
  if (isCat(i)) S.cat.done = true;
  S.alive[i] = false; d.push(i); log(`${when()}：${nm(i)}（${R(i).n}）${CAUSE[cause]}`);
  if ((k === 'hunter' || k === 'wolfking') && ['kill', 'vote', 'shot', 'boom', 'manual'].includes(cause)) S.shots.push(i);
  if (S.sheriff === i) S.badge = i;
  if (k === 'puffer' && !S.pufferUsed && (cause === 'vote' || cause === 'kill')) S.puffWin = { seat: i, kind: cause, day: S.night, voters: cause === 'vote' ? lastVotersFor(i) : [] };
  if (S.lovers && S.lovers.includes(i)) { const o = S.lovers.find((x) => x !== i); if (o != null) die(o, 'love', d); }
  if (k === 'wolfbeauty' && S.charm != null && ['vote', 'shot', 'poison', 'boom'].includes(cause) && S.charmCutDay !== S.night) die(S.charm, 'charm', d);
}
// 白猫到期：下一次放逐投票结束后真正出局
function catCheck(d) {
  if (S.cat && !S.cat.done && S.night >= S.cat.after) { const c = S.cat.seat; die(c, 'cat', d); return c; }
  return null;
}
function checkWin() {
  const al = seats((i) => S.alive[i]);
  const cross = S.lovers && (R(S.lovers[0]).t === 'wolf') !== (R(S.lovers[1]).t === 'wolf');
  const third = new Set(seats((i) => R(i).t === 'third'));
  if (cross) { S.lovers.forEach((i) => third.add(i)); seats((i) => key(i) === 'cupid').forEach((i) => third.add(i)); }
  const tAl = al.filter((i) => third.has(i));
  const w = al.filter((i) => !third.has(i) && R(i).t === 'wolf').length;
  const allG = seats((i) => !third.has(i) && R(i).t === 'good');
  const gods = allG.filter((i) => R(i).k !== 'v'), vils = allG.filter((i) => R(i).k === 'v');
  const gA = gods.filter((i) => S.alive[i]).length, vA = vils.filter((i) => S.alive[i]).length;
  const wolfWin = !tAl.length && (S.settings.rules.tucheng ? gA + vA === 0 : ((gods.length && gA === 0) || (vils.length && vA === 0)));
  const goodWin = !tAl.length && w === 0;
  let win = null;
  if (tAl.length && tAl.length === al.length) win = '第三方获胜';
  else if (wolfWin) win = '狼人阵营获胜'; // 和好人同时达成时判狼人赢
  else if (goodWin) win = '好人阵营获胜';
  else if (!al.length) win = '同归于尽，平局';
  if (win) { S.winner = win; S.phase = 'end'; S.timerEnd = null; S.vote = null; }
  return win;
}
function afterDay(d, msg, over) {
  const parts = [msg, ...NEWS];
  if (over) {
    S.dayOver = true;
    const d2 = [], c = catCheck(d2);
    if (c != null) { parts.push(`${c + 1} 号白猫到期出局` + (d2.length > 1 ? `，${nums(d2.slice(1))}随之出局` : '')); d = d.concat(d2); }
  }
  S.recent = d; S.msg = parts.filter(Boolean).join('。'); checkWin();
}

/* ---------- 白天投票：每人在自己手机上投，房主结束后公开票型 ---------- */
function voteOpen(kind, cands) {
  if (S.vote) fail('已经在投票了');
  if (kind === 'exile' && S.dayOver) fail('今天的放逐已经结束');
  const al = seats((i) => S.alive[i]);
  const ok = (x) => S.alive[x] && !(kind === 'exile' && isCat(x)); // 翻牌的白猫不能被投
  const picked = (Array.isArray(cands) ? cands.map(Number) : []).filter((x, k, arr) => Number.isInteger(x) && ok(x) && arr.indexOf(x) === k);
  if (kind === 'sheriff' && !picked.length) fail('先选出警上的候选人');
  const pk = kind === 'exile' && picked.length > 0;
  const cs = picked.length ? picked.sort((a, b) => a - b) : al.filter(ok);
  // 放逐：白痴翻牌后不能投；PK 时台上的人不投；警长竞选：上警的人不投
  const voters = al.filter((i) => !(kind === 'exile' && S.noVote.includes(i)) && !(picked.length && cs.includes(i)));
  if (!voters.length) fail('没有人可以投票');
  S.vote = { kind, pk, cands: cs, voters, ballots: {} };
  S.msg = kind === 'sheriff' ? '警长投票开始，请在手机上投票' : pk ? 'PK 投票开始，请在手机上投票' : '放逐投票开始，请在手机上投票';
}
function voteClose() {
  const v = S.vote; if (!v) fail('现在没有在投票');
  const tally = {}, abstain = [];
  v.voters.forEach((i) => {
    const t = v.ballots[i];
    if (t == null || t < 0) { abstain.push(i); return; }
    const w = v.kind === 'exile' && S.sheriff === i ? 1.5 : 1;
    (tally[t] = tally[t] || { n: 0, from: [] }).n += w; tally[t].from.push(i);
  });
  // 乌鸦：被诅咒的人在第二天第一轮放逐投票里多 1 票（PK 不加）
  const c = S.curse;
  if (v.kind === 'exile' && !v.pk && c && c.day === S.night && v.cands.includes(c.seat)) { (tally[c.seat] = tally[c.seat] || { n: 0, from: [] }).n += 1; tally[c.seat].crow = true; }
  const max = Math.max(0, ...Object.values(tally).map((x) => x.n));
  const top = Object.keys(tally).map(Number).filter((t) => tally[t].n === max && max > 0).sort((a, b) => a - b);
  const name = v.kind === 'sheriff' ? '警长投票' : v.pk ? 'PK 投票' : '放逐投票';
  S.voteLog.push({ day: S.night, name, kind: v.kind, tally, abstain, top, sheriff: v.kind === 'exile' ? S.sheriff : null });
  S.vote = null;
  const res = !top.length ? '没有人得票' : top.length > 1 ? `${nums(top)} 平票（${max} 票）` : `${top[0] + 1} 号得票最多（${max} 票）`;
  if (v.kind === 'sheriff' && top.length === 1) { S.sheriff = top[0]; S.badge = null; S.msg = `${name}结束：${top[0] + 1} 号当选警长`; log(`${when()}：${nm(top[0])} 当选警长`); }
  else S.msg = `${name}结束：${res}。票型见下方`;
  log(`${when()}：${name}：` + (Object.keys(tally).map((t) => `${+t + 1}号←${tally[t].from.map((x) => x + 1).join('、')}${tally[t].crow ? '+乌鸦' : ''}`).join('；') || '全部弃票') + (abstain.length ? `；弃票 ${abstain.map((x) => x + 1).join('、')}` : ''));
}

function deal() {
  const pool = [];
  [...ORDER, ...S.settings.custom.map((c) => c.id)].forEach((k) => { for (let j = 0; j < (S.settings.counts[k] || 0); j++) pool.push(k); });
  for (let i = pool.length - 1; i > 0; i--) { const j = rnd(i + 1); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  Object.assign(S, {
    roles: pool, names: S.seats.map((s) => s.name), alive: pool.map(() => true), night: 0, log: [], notes: pool.map(() => []),
    potion: { save: true, poison: true }, lastGuard: null, lovers: null, loversShown: false, charm: null, lastExiled: null, exiledToday: null,
    noVote: [], idiotShown: false, knightUsed: false, sheriff: null, badge: null, shots: [], msg: '', recent: [], dayOver: false,
    phase: 'ready', nstage: null, until: null, steps: [], si: -1, ss: null, tn: null, timerEnd: null, winner: null, vote: null, voteLog: [],
    lastFreeze: null, kitUsed: false, foxLost: false, curse: null, cat: null, puffWin: null, pufferUsed: false, charmCutDay: null,
  });
}
const GAME_KEYS = ['roles', 'names', 'alive', 'night', 'log', 'notes', 'potion', 'lastGuard', 'lovers', 'loversShown', 'charm', 'lastExiled', 'exiledToday', 'noVote', 'idiotShown', 'knightUsed', 'sheriff', 'badge', 'shots', 'msg', 'recent', 'dayOver', 'nstage', 'until', 'steps', 'si', 'ss', 'tn', 'timerEnd', 'winner', 'vote', 'voteLog', 'lastFreeze', 'kitUsed', 'foxLost', 'curse', 'cat', 'puffWin', 'pufferUsed', 'charmCutDay'];

/* ---------- 输入校验 ---------- */
function cleanSettings(a) {
  const custom = (Array.isArray(a.custom) ? a.custom : []).slice(0, 12).map((c) => {
    const t = ['good', 'wolf', 'third'].includes(c.t) ? c.t : 'good';
    return { id: /^c\d{1,16}$/.test(c.id) ? c.id : 'c' + rnd(1e9), n: str(c.n, 8) || '自定义', t, k: t === 'wolf' ? 'w' : c.k === 'v' ? 'v' : 'g', seer: ['good', 'wolf'].includes(c.seer) ? c.seer : undefined, wake: !!c.wake, first: !!c.first, d: str(c.d, 200) };
  });
  const ids = new Set([...ORDER, ...custom.map((c) => c.id)]);
  const counts = {};
  Object.entries(a.counts || {}).forEach(([k, v]) => { if (ids.has(k)) counts[k] = Math.max(0, Math.min(20, Math.floor(+v) || 0)); });
  const r = a.rules || {};
  return { preset: str(a.preset, 20), counts, custom, rules: { selfSave: !!r.selfSave, tucheng: !!r.tucheng, firstNoKill: !!r.firstNoKill, kitTell: !!r.kitTell } };
}
function seatArg(v, f, msg = '这个座位不能选') { const i = Number(v); if (!Number.isInteger(i) || i < 0 || i >= S.n || !f(i)) fail(msg); return i; }
const alive = (i) => S.alive[i];

/* ---------- 动作入口 ---------- */
export function apply(state, uid, a, now = Date.now()) {
  S = state; NOW = now; SAID = false; NEWS = [];
  const op = a.action, me = seatOf(uid), isHost = uid === S.host;
  const hostOnly = () => { if (!isHost) fail('只有房主可以操作'); };
  const phase = (...p) => { if (!p.includes(S.phase)) fail('现在不能做这个操作'); };

  switch (op) {
    case 'sync': return {};
    /* 大厅 */
    case 'sit': {
      phase('lobby');
      const i = seatArg(a.seat, () => true);
      if (S.seats[i] && S.seats[i].uid !== uid) fail('这个座位有人了');
      const name = str(a.name, 8);
      S.seats = S.seats.map((s) => (s && s.uid === uid ? null : s));
      S.seats[i] = { uid, name };
      return {};
    }
    case 'stand': phase('lobby'); S.seats = S.seats.map((s) => (s && s.uid === uid ? null : s)); return {};
    case 'kick': hostOnly(); phase('lobby'); S.seats[seatArg(a.seat, () => true)] = null; return {};
    case 'config': {
      hostOnly(); phase('lobby');
      const n = Math.floor(+a.n);
      if (!(n >= 3 && n <= 20)) fail('人数要在 3 到 20 之间');
      for (let i = n; i < S.seats.length; i++) if (S.seats[i]) fail(`${i + 1} 号座位上还有人，先让他换座位`);
      S.seats = Array.from({ length: n }, (_, i) => S.seats[i] || null); S.n = n;
      S.settings = cleanSettings(a.settings || {});
      return {};
    }
    case 'start': {
      hostOnly(); phase('lobby', 'end');
      const c = S.settings.counts, total = Object.values(c).reduce((x, y) => x + y, 0);
      if (total !== S.n) fail(`身份牌 ${total} 张，要等于人数 ${S.n}`);
      if (S.seats.some((s) => !s)) fail('还有空座位');
      if (!Object.keys(c).some((k) => c[k] > 0 && role(k).t === 'wolf')) fail('至少要有一张狼人阵营的牌');
      deal(); return {};
    }
    case 'lobby': hostOnly(); GAME_KEYS.forEach((k) => delete S[k]); S.phase = 'lobby'; return {};
    /* 夜晚推进 */
    case 'night': {
      hostOnly(); phase('ready', 'day');
      if (S.vote) fail('还在投票，先结束投票');
      // 白天结束时白猫到期（如果今天没有进行放逐就直接天黑）
      if (S.phase === 'day') { const d = [], c = catCheck(d); if (c != null) { S.recent = d; S.msg = `${c + 1} 号白猫到期出局`; if (checkWin()) return {}; } }
      startNight(); return {};
    }
    case 'tick': if (me < 0 && !isHost) fail('你不在这个房间'); tick(); return {};
    case 'skip':
      hostOnly(); phase('night');
      if (NOW < S.until) fail('再等几秒');
      if (S.nstage === 'step') closeStep(); else openNext();
      return {};
    case 'act': return nightAct(me, a);
    /* 白天：投票和房主确认 */
    case 'exile': {
      hostOnly(); phase('day'); if (S.dayOver) fail('今天的放逐已经结束'); if (S.vote) fail('还在投票，先结束投票');
      const i = seatArg(a.t, target, '这个人不能被放逐'); S.exiledToday = i;
      if (key(i) === 'idiot' && !S.idiotShown) { S.idiotShown = true; S.noVote.push(i); log(`${when()}：${nm(i)} 被放逐，翻牌白痴免死`); afterDay([], `${i + 1} 号翻牌：白痴，免于出局，之后没有投票权`, 1); }
      else { const d = []; die(i, 'vote', d); afterDay(d, `${i + 1} 号被放逐` + (d.length > 1 ? `，${nums(d.slice(1))}随之出局` : '') + (S.puffWin && S.puffWin.seat === i ? `。${i + 1} 号可以在自己手机上决定要不要翻牌` : ''), 1); }
      return {};
    }
    case 'voteOpen': hostOnly(); phase('day'); voteOpen(a.kind === 'sheriff' ? 'sheriff' : 'exile', a.cands); return {};
    case 'voteClose': hostOnly(); phase('day'); voteClose(); return {};
    case 'voteCancel': hostOnly(); phase('day'); if (!S.vote) fail('现在没有在投票'); S.vote = null; S.msg = '投票已取消'; return {};
    case 'vote': {
      phase('day'); const v = S.vote;
      if (!v) fail('现在没有在投票');
      if (!v.voters.includes(me)) fail('这一轮你没有投票权');
      const t = Number(a.t);
      if (t !== -1 && !v.cands.includes(t)) fail('只能投给候选人');
      v.ballots[me] = t; return {};
    }
    case 'noExile': hostOnly(); phase('day'); if (S.dayOver) fail('今天的放逐已经结束'); if (S.vote) fail('还在投票，先结束投票'); afterDay([], '今天无人出局', 1); return {};
    case 'setSheriff': { hostOnly(); phase('day'); const i = seatArg(a.t, alive); S.sheriff = i; S.badge = null; S.msg = `${i + 1} 号当选警长`; return {}; }
    case 'noSheriff': hostOnly(); phase('day'); S.sheriff = null; S.badge = null; return {};
    case 'passBadge': { hostOnly(); phase('day'); if (S.badge == null) fail('现在没有要移交的警徽'); const i = seatArg(a.t, alive); S.sheriff = i; S.badge = null; S.msg = `警徽移交给 ${i + 1} 号`; return {}; }
    case 'tearBadge': hostOnly(); phase('day'); S.sheriff = null; S.badge = null; S.msg = '警徽被撕毁'; return {};
    case 'mKill': { hostOnly(); phase('day'); const i = seatArg(a.t, alive); const d = []; die(i, 'manual', d); afterDay(d, `${i + 1} 号被手动设为出局`, 0); return {}; }
    case 'mRevive': { hostOnly(); phase('day'); const i = seatArg(a.t, (x) => !S.alive[x]); S.alive[i] = true; log(`${when()}：${nm(i)} 被手动复活`); S.msg = `${i + 1} 号被手动复活`; return {}; }
    case 'timer': { hostOnly(); phase('day', 'ready'); const s = Math.floor(+a.s) || 0; S.timerEnd = s > 0 ? NOW + Math.min(s, 600) * 1000 : null; return {}; }
    /* 白天：玩家自己发动技能（人人界面一样，服务器判断能不能用） */
    case 'shoot': {
      phase('day'); if (!S.shots.includes(me)) fail('你现在不能开枪');
      const t = seatArg(a.t, (x) => target(x) && x !== me); S.shots = S.shots.filter((x) => x !== me);
      const d = []; die(t, 'shot', d); afterDay(d, `${me + 1} 号开枪带走 ${t + 1} 号` + (d.length > 1 ? `，${nums(d.slice(1))}随之出局` : ''), 0);
      return {};
    }
    case 'noShoot': phase('day'); if (!S.shots.includes(me)) fail('你现在不能开枪'); S.shots = S.shots.filter((x) => x !== me); S.msg = `${me + 1} 号选择不开枪`; return {};
    case 'explode': {
      phase('day'); if (me < 0 || !S.alive[me] || isCat(me)) fail('你不能自爆');
      const k = key(me);
      if (R(me).t !== 'wolf' || k === 'gargoyle' || k === 'wolfbeauty') fail('你不能自爆');
      if (S.vote) S.vote = null; // 自爆打断投票
      const d = [];
      if (k === 'whitewolf' && a.t != null) { const t = seatArg(a.t, (x) => target(x) && x !== me); die(me, 'explode', d); die(t, 'boom', d); afterDay(d, `白狼王 ${me + 1} 号自爆并带走 ${t + 1} 号，请进入黑夜`, 1); }
      else { die(me, 'explode', d); afterDay(d, `${me + 1} 号自爆，跳过今天的放逐，请进入黑夜`, 1); }
      return {};
    }
    case 'duel': {
      phase('day'); if (me < 0 || !S.alive[me] || key(me) !== 'knight' || S.knightUsed) fail('你不能决斗');
      const t = seatArg(a.t, (x) => target(x) && x !== me), d = []; S.knightUsed = true;
      if (R(t).t === 'wolf') { die(t, 'duel', d); afterDay(d, `骑士 ${me + 1} 号决斗 ${t + 1} 号：${t + 1} 号是狼人，出局，立即进入黑夜`, 1); }
      else { die(me, 'duel', d); afterDay(d, `骑士 ${me + 1} 号决斗 ${t + 1} 号：${t + 1} 号是好人，骑士以死谢罪`, 0); }
      return {};
    }
    case 'reveal': {
      // 河豚翻牌：被放逐 → 带走投它的人；夜里被刀 → 今天狼美人魅惑失效
      phase('day'); const w = S.puffWin;
      if (!w || w.seat !== me || w.day !== S.night || S.pufferUsed) fail('你现在不能翻牌');
      S.pufferUsed = true; S.puffWin = null;
      if (w.kind === 'vote') {
        const d = []; w.voters.forEach((x) => die(x, 'puffer', d));
        log(`${when()}：${nm(me)} 翻牌河豚，带走 ${w.voters.length ? nums(w.voters) : '无人'}`);
        afterDay(d, w.voters.length ? `${me + 1} 号翻牌：河豚！投它的 ${nums(w.voters)} 一起出局` + (d.length > w.voters.length ? `，${nums(d.filter((x) => !w.voters.includes(x)))}随之出局` : '') : `${me + 1} 号翻牌：河豚，但这一轮没有记录到投它的人`, 0);
      } else {
        S.charmCutDay = S.night; log(`${when()}：${nm(me)} 翻牌河豚，今天狼美人魅惑失效`);
        afterDay([], `${me + 1} 号翻牌：河豚。今天狼美人的魅惑失效`, 0);
      }
      return {};
    }
  }
  fail('未知操作');
}

function nightAct(me, a) {
  const st = curStep();
  if (!st || S.nstage !== 'step' || st.fake || S.ss.done || !actorsOf(st).includes(me)) fail('现在不是你行动的时候');
  const ss = S.ss, o = a.op, k = kOf(st);
  const bad = () => fail('这个操作现在不能用');
  const pickT = (f = () => true) => seatArg(a.t, (x) => target(x) && f(x));
  const b = blocked(st, me);
  if (b) { if (o !== 'fin') bad(); if (k === 'wolves') log(`${when()}：${b}`); else note(me, `${when()}：${b}`); markDone(); return {}; }
  const notBeauty = (x) => key(x) !== 'wolfbeauty';
  switch (k) {
    case 'cupid': {
      if (o !== 'link') bad();
      const ts = Array.isArray(a.ts) ? a.ts.map(Number) : [];
      if (ts.length !== 2 || ts[0] === ts[1] || !ts.every((x) => Number.isInteger(x) && target(x))) fail('请选两名不同的玩家');
      S.lovers = ts; log(`第1夜：丘比特连接 ${nm(ts[0])} 和 ${nm(ts[1])}`); note(me, `第1夜：你把 ${nm(ts[0])} 和 ${nm(ts[1])} 连成了情侣`); markDone(); break;
    }
    case 'lovers': if (o !== 'fin') bad(); ss.ok.push(me); if (!actorsOf(st).length) markDone(); break;
    case 'penguin':
      if (o === 'freeze') { const t = pickT((x) => x !== me && x !== S.lastFreeze); S.tn.freeze = t; log(`${when()}：企鹅冰冻 ${nm(t)}`); note(me, `${when()}：冰冻 ${nm(t)}`); }
      else if (o === 'fin') { log(`${when()}：企鹅没有冰冻`); }
      else bad();
      markDone(); break;
    case 'guard':
      if (o === 'guard') { const t = pickT((x) => x !== S.lastGuard); S.tn.guard = t; log(`${when()}：守卫守护 ${nm(t)}`); note(me, `${when()}：守护 ${nm(t)}`); }
      else if (o === 'guardNone') { S.tn.guard = null; log(`${when()}：守卫空守`); note(me, `${when()}：空守`); }
      else bad();
      markDone(); break;
    case 'kitfox':
      if (o === 'kcharm') {
        if (ss.res != null) bad();
        const t = pickT((x) => x !== me), kk = key(t); S.kitUsed = true;
        let eff = false;
        if (wolfTeam(t)) { eff = true; if (kk === 'wolfbeauty') S.tn.kitBeauty = true; else if (kk === 'gargoyle') S.tn.kitGarg = t; else S.tn.kitWolf = true; }
        log(`${when()}：子狐迷惑 ${nm(t)}（${eff ? '生效' : '无效'}）`); note(me, `${when()}：迷惑 ${nm(t)}` + (S.settings.rules.kitTell ? `，${eff ? '生效了' : '没有效果'}` : ''));
        if (S.settings.rules.kitTell) { ss.res = eff; break; }
      } else if (o !== 'fin') bad();
      markDone(); break;
    case 'wolves':
    case 'gargoyle': {
      if (k === 'gargoyle' && o === 'check') { if (ss.res != null) bad(); const t = pickT((x) => x !== me); ss.res = t; log(`${when()}：石像鬼查验 ${nm(t)} → ${R(t).n}`); note(me, `${when()}：查验 ${nm(t)} 是 ${R(t).n}`); break; }
      if (k === 'gargoyle' && o === 'gk') { if (ss.res == null || pack().length) bad(); ss.gk = 1; break; }
      if (k === 'gargoyle' && o === 'fin') { if (ss.res == null || !pack().length) bad(); markDone(); break; }
      if (k === 'gargoyle' && (ss.res == null || pack().length || !ss.gk)) bad();
      if (o === 'wpick') { ss.picks[me] = pickT(notBeauty); break; }
      if (o === 'kill') { const t = pickT(notBeauty); S.tn.kill = t; log(`${when()}：${k === 'gargoyle' ? '石像鬼' : '狼人'}击杀 ${nm(t)}`); }
      else if (o === 'noKill') { S.tn.kill = null; log(`${when()}：${k === 'gargoyle' ? '石像鬼' : '狼人'}空刀`); }
      else bad();
      markDone(); break;
    }
    case 'beauty':
      if (o === 'charm') { const t = pickT((x) => x !== me); S.charm = t; log(`${when()}：狼美人魅惑 ${nm(t)}`); note(me, `${when()}：魅惑 ${nm(t)}`); }
      else if (o !== 'fin') bad();
      markDone(); break;
    case 'witch': {
      const kill = S.tn.kill;
      if (o === 'save') {
        if (!S.potion.save || kill == null || (kill === me && !S.settings.rules.selfSave)) bad();
        S.tn.save = true; S.potion.save = false; log(`${when()}：女巫用解药救 ${nm(kill)}`); note(me, `${when()}：用解药救了 ${nm(kill)}`);
      } else if (o === 'poison') {
        if (!S.potion.poison) bad();
        const t = pickT((x) => x !== me); S.tn.poison = t; S.potion.poison = false; log(`${when()}：女巫毒 ${nm(t)}`); note(me, `${when()}：毒了 ${nm(t)}`);
      } else if (o !== 'fin') bad();
      markDone(); break;
    }
    case 'seer':
      if (o === 'check') { if (ss.res != null) bad(); const t = pickT((x) => x !== me); ss.res = t; const w = isWolfCheck(t); log(`${when()}：预言家查验 ${nm(t)} → ${w ? '狼人' : '好人'}`); note(me, `${when()}：查验 ${nm(t)} 是${w ? '狼人' : '好人'}`); break; }
      if (o !== 'fin' || ss.res == null) bad();
      markDone(); break;
    case 'fox':
      if (o === 'fcheck') {
        if (ss.res != null) bad();
        const t = seatArg(a.t, () => true), three = [t - 1, t, t + 1].map((x) => ((x % S.n) + S.n) % S.n);
        const w = three.some(wolfTeam); ss.res = { seats: three, wolf: w };
        if (!w) S.foxLost = true;
        log(`${when()}：狐狸查验 ${nums(three)} → ${w ? '有狼' : '没有狼（失去能力）'}`);
        note(me, `${when()}：查 ${nums(three)}：${w ? '有狼' : '没有狼，你失去了能力'}`); break;
      }
      if (o !== 'fin' || ss.res == null) bad();
      markDone(); break;
    case 'crow':
      if (o === 'curse') { const t = pickT((x) => x !== me); S.curse = { seat: t, day: S.night }; log(`${when()}：乌鸦诅咒 ${nm(t)}`); note(me, `${when()}：诅咒 ${nm(t)}`); }
      else if (o !== 'fin') bad();
      markDone(); break;
    case 'custom':
      if (o === 'crec') { const t = pickT(); log(`${when()}：${st.r}选择了 ${nm(t)}`); note(me, `${when()}：选择了 ${nm(t)}`); }
      else if (o !== 'fin') bad();
      markDone(); break;
    default: if (o !== 'fin') bad(); markDone();
  }
  return {};
}

/* ---------- 公开状态 / 个人视图 ---------- */
export function publicOf(state) {
  S = state;
  const base = { phase: S.phase, host: S.host, n: S.n, seats: S.seats.map((s) => (s ? { uid: s.uid, name: s.name } : null)), settings: S.settings, say: { id: S.sayId, text: S.say } };
  if (S.phase === 'lobby') return base;
  const st = curStep();
  return {
    // 注意：不公开 until（每步的随机最短时长），否则能从开发者工具里看出哪一步是“假睁眼”
    ...base, alive: S.alive, night: S.night, nstage: S.nstage, step: st ? { r: st.r } : null,
    msg: S.msg, recent: S.recent, sheriff: S.sheriff, badge: S.badge, dayOver: S.dayOver, noVote: S.noVote,
    knight: has('knight') && !S.knightUsed, puffer: has('puffer') && !S.pufferUsed, cat: S.cat && !S.cat.done ? S.cat.seat : null,
    timerEnd: S.timerEnd, winner: S.winner,
    // 投票中只公开“谁已经投了”，投给谁要等房主结束后才公开
    vote: S.vote ? { kind: S.vote.kind, pk: S.vote.pk, cands: S.vote.cands, voters: S.vote.voters, voted: Object.keys(S.vote.ballots).map(Number) } : null,
    voteLog: S.voteLog || [],
    reveal: S.phase === 'end' ? { roles: S.roles.map((k) => { const r = role(k); return { n: r.n, t: r.t }; }), lovers: S.lovers, log: S.log } : null,
  };
}
function viewOf(i) {
  const r = R(i), k = key(i);
  const v = { seat: i, role: { key: k, n: r.n, t: r.t, d: r.d || '' }, notes: S.notes[i], act: null };
  if (r.t === 'wolf' && k !== 'gargoyle') v.wolves = seats((x) => R(x).t === 'wolf' && key(x) !== 'gargoyle');
  if (S.lovers && S.loversShown && S.lovers.includes(i)) v.lover = S.lovers.find((x) => x !== i) ?? i;
  if (k === 'whitewolf') v.whitewolf = true;
  if (S.vote && S.vote.ballots[i] != null) v.myVote = S.vote.ballots[i];
  const st = curStep();
  if (st && S.nstage === 'step' && !st.fake && !S.ss.done && actorsOf(st).includes(i)) v.act = actOf(st, i);
  return v;
}
function actOf(st, i) {
  const ss = S.ss, k = kOf(st), a = { k, r: st.r };
  const b = blocked(st, i);
  if (b) return { k: 'blocked', r: st.r, msg: b, pack: k === 'wolves' ? pack() : undefined };
  const no = seats((x) => !target(x)); // 不能被选的人（出局、已翻牌白猫）
  a.no = no;
  if (k === 'lovers') a.lovers = S.lovers;
  if (k === 'penguin') a.last = S.lastFreeze;
  if (k === 'guard') a.lastGuard = S.lastGuard;
  if (k === 'kitfox' && ss.res != null) a.res = ss.res;
  if (k === 'wolves') { a.pack = pack(); a.picks = ss.picks; a.no = no.concat(seats((x) => key(x) === 'wolfbeauty')); }
  if (k === 'witch') {
    const kill = S.tn.kill;
    a.info = S.potion.save ? (kill == null ? '今晚没有人被刀' : `今晚被刀的是 ${nm(kill)}`) : '解药已用完，今晚不告知刀口';
    a.kill = S.potion.save ? kill : null; a.save = S.potion.save; a.poison = S.potion.poison;
    a.canSave = S.potion.save && kill != null && (kill !== i || S.settings.rules.selfSave);
  }
  if (k === 'seer' && ss.res != null) a.res = { seat: ss.res, wolf: isWolfCheck(ss.res) };
  if (k === 'fox' && ss.res != null) a.res = ss.res;
  if (k === 'gargoyle') { a.solo = !pack().length; a.gk = ss.gk; if (ss.res != null) a.res = { seat: ss.res, n: R(ss.res).n }; a.no = no.concat(seats((x) => key(x) === 'wolfbeauty')); }
  if (k === 'gravekeeper') { a.e = S.lastExiled; if (a.e != null) a.wolf = isWolfCheck(a.e); }
  if (k === 'hunter' || k === 'wolfking') a.ok = S.tn.poison !== i;
  if (k === 'custom') a.d = role(st.k.slice(2)).d || '';
  return a;
}
export function viewsOf(state) {
  S = state;
  const out = {};
  if (S.phase === 'lobby') return out;
  S.seats.forEach((s, i) => { if (s) out[s.uid] = viewOf(i); });
  return out;
}

/* ---------- 网络（只在 Supabase Edge Function / Deno 里运行） ---------- */
const D = globalThis.Deno;
if (D?.serve) {
  const URL = D.env.get('SUPABASE_URL');
  let SECRET = D.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!SECRET) { try { SECRET = Object.values(JSON.parse(D.env.get('SUPABASE_SECRET_KEYS') || '{}'))[0]; } catch (_) {} }
  const dbHeaders = () => ({ apikey: SECRET, ...(SECRET.startsWith('sb_') ? {} : { Authorization: `Bearer ${SECRET}` }), 'Content-Type': 'application/json' });
  const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
  const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
  const rpc = async (fn, body) => { const r = await fetch(`${URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers: dbHeaders(), body: JSON.stringify(body) }); const t = await r.text(); if (!r.ok) throw Object.assign(new Error(t), { status: r.status, body: t }); return t ? JSON.parse(t) : null; };

  async function userId(req) {
    const auth = req.headers.get('Authorization') || '';
    if (!auth.startsWith('Bearer ')) return null;
    const apikey = req.headers.get('apikey') || D.env.get('SUPABASE_ANON_KEY') || SECRET;
    const r = await fetch(`${URL}/auth/v1/user`, { headers: { Authorization: auth, apikey } });
    if (!r.ok) return null;
    return (await r.json())?.id || null;
  }

  D.serve(async (req) => {
    if (req.method === 'OPTIONS') return json({ ok: true });
    try {
      const uid = await userId(req);
      if (!uid) return json({ error: '登录失效，请刷新页面' }, 401);
      const a = await req.json();
      if (a.action === 'create') {
        const st = newRoom(uid);
        for (let t = 0; t < 8; t++) {
          const code = String(1000 + rnd(9000));
          try { const id = await rpc('ww_create', { p_code: code, p_host: uid, p_state: st, p_pub: publicOf(st) }); return json({ ok: true, id, code, now: Date.now() }); }
          catch (e) { if (!String(e.body).includes('23505')) throw e; }
        }
        return json({ error: '房间太多了，请再试一次' }, 503);
      }
      if (typeof a.room !== 'string' || !/^[0-9a-f-]{36}$/.test(a.room)) return json({ error: '房间不存在' }, 400);
      for (let attempt = 0; attempt < 6; attempt++) {
        const r = await fetch(`${URL}/rest/v1/room_secrets?room_id=eq.${a.room}&select=state,ver`, { headers: dbHeaders() });
        const rows = await r.json();
        if (!r.ok || !rows.length) return json({ error: '房间不存在' }, 404);
        const { state, ver } = rows[0], before = JSON.stringify(state);
        let reply;
        try { reply = apply(state, uid, a, Date.now()); }
        catch (e) { if (e instanceof GameError) return json({ error: e.message, now: Date.now() }, 400); throw e; }
        if (JSON.stringify(state) === before) return json({ ok: true, ...reply, now: Date.now() });
        const ok = await rpc('ww_commit', { p_room: a.room, p_ver: ver, p_state: state, p_pub: publicOf(state), p_views: viewsOf(state) });
        if (ok) return json({ ok: true, ...reply, now: Date.now() });
      }
      return json({ error: '操作太快了，请再点一次' }, 409);
    } catch (e) {
      console.error(e);
      return json({ error: '服务器出错：' + String(e.message || e).slice(0, 200) }, 500);
    }
  });
}
