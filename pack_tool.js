// ============================================================
// 泡泡消消樂：關卡包校正與檢查工具（Node.js 18 以上）
//
// 用法：
//   node pack_tool.js <index.html> <關卡包.js 或 none> <起始關> <結束關> [試玩次數]
// 例如：
//   node pack_tool.js index.html pack3.js 1001 1500 10
//
// 會做三件事：
//   1. 從 index.html 取出遊戲核心（// ==LOGIC START== 到 // ==LOGIC END==）
//   2. 載入關卡包，執行它的 setup()（讓新玩法也套用到自動試玩）
//   3. 每一關讓自動試玩程式玩很多次，算出每關的 [步數, 目標]，
//      並檢查每一關都能正常開局、隨機走 20 步不會出錯
// 結果寫到 cal_out.json（直接貼進關卡包的 cal: 欄位）
// ============================================================
const fs = require("fs"), vm = require("vm");
const [, , htmlPath, packPath, fromS, toS, runsS] = process.argv;
if (!htmlPath || !fromS || !toS) { console.log("用法：node pack_tool.js index.html pack3.js 1001 1500 [10]"); process.exit(1); }
const FROM = +fromS, TO = +toS, R = +(runsS || 10);

const html = fs.readFileSync(htmlPath, "utf8");
const a = html.indexOf("// ==LOGIC START=="), b = html.indexOf("// ==LOGIC END==");
if (a < 0 || b < 0) { console.log("找不到遊戲核心的標記，請確認 index.html 是最新版"); process.exit(1); }
const ctx = { console, Math, JSON, Date, Array, Object, Set, Map, performance: { now: () => Date.now() } };
vm.createContext(ctx);
vm.runInContext(html.slice(a, b), ctx);

// 讓遊戲知道前面的關卡已經存在（關卡包要接在後面）
let pack = null;
ctx.registerPack = p => { pack = p; };
if (packPath && packPath !== "none" && fs.existsSync(packPath)) {
  vm.runInContext(fs.readFileSync(packPath, "utf8"), ctx);
  if (pack && typeof pack.setup === "function") {
    // 自動試玩時沒有畫面：只提供遊戲核心，畫面相關的部分請在 setup 裡用 api.headless 判斷後略過
    pack.setup({ headless: true, levelSpec: ctx.levelSpec, newState: ctx.newState, sfx: {}, GOAL_ICON: {}, SHAPE_NAMES: ctx.SHAPE_NAMES, TIER_NAMES: [], save: {} });
  }
}
ctx.MAX_LEVEL = TO;
const L = n => vm.runInContext(`levelSpec(${n}, __table)`, ctx);
const run = code => vm.runInContext(code, ctx);

// 目標通過率：第 1 區約 88%，往後慢慢降，最低 30%
const passRate = (t, k) => Math.max(0.3, 0.88 - 0.5 * (t / 19) - 0.03 * (k / 49));
const out = [];
ctx.__table = null;
const t0 = Date.now();
for (let n = FROM; n <= TO; n++) {
  const spec = L(n);
  const kinds = spec.goals.map(g => g.t);
  const idx = Math.max(0, Math.ceil(passRate(spec.tier, spec.k) * R) - 1);
  const single = new Set(kinds).size === 1 && (kinds[0] === "score" || kinds[0] === "collect");
  let entry;
  if (single) {
    ctx.__spec = spec;
    const vals = [];
    for (let r = 0; r < R; r++) {
      const S = run(`botFixed(__spec, ${n * 1000 + r}, __spec.moves)`);
      vals.push(kinds[0] === "score" ? S.score : Math.min(...spec.goals.map(g => S.collected[g.c])));
    }
    vals.sort((x, y) => y - x);
    entry = [spec.moves, kinds[0] === "score" ? Math.max(1000, Math.round(vals[idx] / 100) * 100) : Math.max(8, vals[idx])];
  } else {
    // 有障礙：看自動試玩要幾步才過；太難就減少障礙（第三個數字）
    entry = null;
    for (const f of [1, 0.6, 0.4, 0.25]) {
      ctx.__table = []; ctx.__table[n - 1] = [25, 0, f];
      const sp = L(n); ctx.__spec = sp; ctx.__table = null;
      const need = [];
      for (let r = 0; r < R; r++) need.push(run(`botPlay(__spec, ${n * 1000 + r}, 70)`));
      need.sort((x, y) => x - y);
      const m = Math.min(45, Math.max(12, need[idx]));
      entry = f === 1 ? [m, 0] : [m, 0, f];
      if (need[idx] <= 40) break;
    }
  }
  out.push(entry);
  // 健全性檢查：開局沒有現成連線、隨機走 20 步不出錯
  ctx.__table = []; ctx.__table[n - 1] = entry;
  ctx.__spec = L(n); ctx.__table = null;
  const ok = run(`(() => { const S = newState(__spec, ${n}); if (findComps(S).length) return "開局有現成連線";
    const r = mulberry32(${n}); for (let m = 0; m < 20; m++) { const vm = validMoves(S); if (!vm.length) break; const mv = vm[Math.floor(r() * vm.length)]; playMove(S, mv[0], mv[1]); } return "ok"; })()`);
  if (ok !== "ok") console.log(`⚠ 第 ${n} 關：${ok}`);
  if ((n - FROM) % 25 === 0) console.log(`第 ${n} 關 → ${JSON.stringify(entry)}（已花 ${Math.round((Date.now() - t0) / 1000)} 秒）`);
}
fs.writeFileSync("cal_out.json", JSON.stringify(out));
const capped = out.filter(e => e[0] >= 45).length;
console.log(`完成：${out.length} 關，寫入 cal_out.json。碰到 45 步上限的關卡：${capped}`);
