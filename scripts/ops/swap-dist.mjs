// 把常驻服务换成另一套构建产物：换新版、退回旧版都用它。步骤和背景见 docs/运维/常驻服务换新版.md。
//
// 用法：node <仓库>/scripts/ops/swap-dist.mjs <来源目录> --keep <目录> --home <数据目录> [--wait]
//   <来源目录>  里面有 packages/core/dist、packages/daemon/dist、packages/cli/dist、apps/web/dist 四个目录
//   --keep      仓库里现在那四个目录挪到这里（同样的布局，退回时把它当来源目录再跑一次）；要和仓库在同一个盘
//   --home      服务的数据目录，必须写；这个数据目录的服务必须是从脚本所在的仓库跑的
//   --wait      池子不空就每 5 秒看一次，一直等到空；不加时不空直接退出
//
// 顺序：池子空 → 在线快照库 → 先把新文件改名挪进仓库 → 再确认一次池子空（不空就原样挪回去）→ 通知旧服务退出 →
// 拉起新服务。新文件先就位再停服务：别的项目的会话一直在调 fleet，服务不在时任何 fleet 命令都会自动把它拉起来，
// 这样不管是谁拉起的，起来的都是新的。旧服务退出不结束苦工进程，下次启动接管，所以停的那一下即使挤进来一个活也不会丢。
// 新服务 60 秒内起不来：结束挂着的服务进程，把原来那套挪回去并拉起，再报错退出。
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const PARTS = ["packages/core/dist", "packages/daemon/dist", "packages/cli/dist", "apps/web/dist"];
const MARKERS = [
  "packages/core/dist/index.js",
  "packages/daemon/dist/main.js",
  "packages/cli/dist/main.js",
  "apps/web/dist/index.html",
];
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    keep: { type: "string" },
    home: { type: "string" },
    wait: { type: "boolean", default: false },
  },
});
// --home 必须写：不写就落到正式数据目录的话，演练时少写一个参数就成了正式换。
if (positionals.length !== 1 || values.keep === undefined || values.home === undefined) {
  console.error(
    "用法：node scripts/ops/swap-dist.mjs <来源目录> --keep <目录> --home <数据目录> [--wait]",
  );
  process.exit(3);
}
const SOURCE = resolve(positionals[0]);
const KEEP = resolve(values.keep);
const HOME = resolve(values.home);
/** 新服务第一次启动要迁移库、迁移前还要备份，给足时间。 */
const START_TIMEOUT_MS = 60_000;

function log(message) {
  console.log(`${new Date().toLocaleTimeString("zh-CN", { hour12: false })} ${message}`);
}

function fail(message) {
  log(`停下：${message}`);
  process.exit(1);
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// ---- 开始前的检查：不碰仓库、不碰服务 ----

for (const marker of MARKERS) {
  if (!existsSync(join(SOURCE, marker))) fail(`来源目录缺 ${marker}`);
  if (!existsSync(join(REPO, marker))) fail(`仓库里缺 ${marker}，现在跑的不是一套完整的构建产物`);
}
for (const part of PARTS) {
  if (existsSync(join(KEEP, part))) fail(`${join(KEEP, part)} 已经存在，换个 --keep`);
}

/** daemon.json 每次现读：别的项目的命令可能刚把服务拉起来。令牌只放进请求头，不打印。 */
function readDaemonInfo() {
  try {
    return JSON.parse(readFileSync(join(HOME, "daemon.json"), "utf8"));
  } catch {
    return null;
  }
}

async function api(info, path, init = {}) {
  const response = await fetch(`http://127.0.0.1:${info.port}${path}`, {
    ...init,
    headers: { "x-fleet-token": info.token },
    signal: AbortSignal.timeout(5000),
  });
  return response;
}

async function health(info) {
  try {
    const response = await api(info, "/api/health");
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

/** 还在干活的：各池工作中和排队中的苦工、正在跑一轮的会话（旧版没有会话接口，当作没有）。 */
async function busyReport(info) {
  const response = await api(info, "/api/pools");
  if (!response.ok) throw new Error(`读池子失败：${response.status}`);
  const busy = [];
  for (const pool of await response.json()) {
    if (pool.running > 0 || pool.queued > 0) {
      busy.push(`${pool.id} 工作 ${pool.running}、排队 ${pool.queued}`);
    }
  }
  const sessions = await api(info, "/api/sessions");
  if (sessions.ok) {
    const running = (await sessions.json()).filter((session) => session.state === "busy");
    if (running.length > 0) busy.push(`${running.length} 条会话在跑一轮`);
  }
  return busy;
}

function renameWithRetry(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  for (let attempt = 1; ; attempt += 1) {
    try {
      renameSync(from, to);
      return;
    } catch (error) {
      // 杀毒软件或别的进程刚好开着里面的文件时会短暂失败，稍等再试。
      if (attempt >= 20 || !["EPERM", "EBUSY", "EACCES"].includes(error.code)) throw error;
      // 同步等 100 毫秒，让改名这一段保持连续。
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
}

/** 先把仓库里的挪去 KEEP，再把来源的挪进仓库；中途失败就把已经挪过的原样挪回去再抛出。 */
function swapIn() {
  const done = [];
  try {
    for (const part of PARTS) {
      renameWithRetry(join(REPO, part), join(KEEP, part));
      done.push([join(REPO, part), join(KEEP, part)]);
    }
    for (const part of PARTS) {
      renameWithRetry(join(SOURCE, part), join(REPO, part));
      done.push([join(SOURCE, part), join(REPO, part)]);
    }
  } catch (error) {
    undo(done);
    throw error;
  }
  return done;
}

function undo(done) {
  for (const [from, to] of [...done].reverse()) renameWithRetry(to, from);
}

function userVersion() {
  const db = new DatabaseSync(join(HOME, "fleet.db"), { readOnly: true });
  try {
    return db.prepare("PRAGMA user_version").get().user_version;
  } finally {
    db.close();
  }
}

/** 进程的完整命令行；拿不到时返回空串。 */
function commandLineOf(pid) {
  const result =
    process.platform === "win32"
      ? spawnSync(
          "powershell.exe",
          [
            "-NoProfile",
            "-Command",
            `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`,
          ],
          { encoding: "utf8", windowsHide: true },
        )
      : spawnSync("ps", ["-o", "args=", "-p", String(pid)], { encoding: "utf8" });
  return (result.stdout ?? "").trim();
}

const comparable = (text) => text.replaceAll("\\", "/").toLowerCase();

function processAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

// ---- 等空档、换文件 ----

const oldInfo = readDaemonInfo();
const oldHealth = oldInfo === null ? null : await health(oldInfo);
if (oldInfo === null || oldHealth === null) fail("服务没在跑；这个脚本只管换正在跑的服务");
// 换的是脚本所在仓库里的文件，所以这个数据目录的服务必须是从这个仓库跑的。
// 用正式仓库的脚本配测试数据目录（或者反过来）会换错仓库，这里直接拦下。
const daemonEntry = join(REPO, "packages/daemon/dist/main.js");
if (!comparable(commandLineOf(oldHealth.pid)).includes(comparable(daemonEntry))) {
  fail(`${HOME} 的服务（进程 ${oldHealth.pid}）不是从 ${daemonEntry} 跑的，换错仓库了`);
}
log(`现在的服务：进程 ${oldHealth.pid}，${oldHealth.startedAt} 起的，库版本 ${userVersion()}`);

let lastReport = "";
let lastReportAt = 0;
let swapped = [];
for (;;) {
  const busy = await busyReport(oldInfo);
  if (busy.length === 0) {
    const snapshot = join(KEEP, "fleet.db.snapshot");
    mkdirSync(KEEP, { recursive: true });
    const source = new DatabaseSync(join(HOME, "fleet.db"), { readOnly: true });
    try {
      await backup(source, snapshot);
    } finally {
      source.close();
    }
    swapped = swapIn();
    const again = await busyReport(oldInfo).catch((error) => [String(error)]);
    if (again.length === 0) {
      log(`池子空；库快照在 ${snapshot}；新文件已就位`);
      break;
    }
    undo(swapped);
    log(`换文件那一下又来了活（${again.join("；")}），已原样挪回去`);
  } else {
    const report = busy.join("；");
    if (report !== lastReport || Date.now() - lastReportAt > 60_000) {
      log(`还有活：${report}`);
      lastReport = report;
      lastReportAt = Date.now();
    }
  }
  if (!values.wait) fail("池子不空，这次不换（加 --wait 一直等到空）");
  await sleep(5000);
}

// ---- 停旧的、起新的 ----

const stop = await api(oldInfo, "/api/shutdown", { method: "POST" }).catch((error) => error);
if (!(stop instanceof Response) || !stop.ok) {
  // 旧服务还在跑：把文件原样挪回去，让仓库里的文件和正在跑的进程保持一致。
  undo(swapped);
  fail(`通知旧服务退出失败（${stop instanceof Response ? stop.status : stop}），文件已原样挪回去`);
}
const stopDeadline = Date.now() + 30_000;
while (processAlive(oldHealth.pid) && Date.now() < stopDeadline) await sleep(200);
if (processAlive(oldHealth.pid))
  fail(`旧服务（进程 ${oldHealth.pid}）30 秒没退出；新文件已在仓库里，旧的在 ${KEEP}`);
log("旧服务已退出");

/** 用仓库里现在的命令行拉起服务，等到一个不是 excludePid 的服务能探活；60 秒没等到返回 null。 */
async function startAndWait(excludePid) {
  const starter = spawn(
    process.execPath,
    [join(REPO, "packages/cli/dist/main.js"), "daemon", "start"],
    { env: { ...process.env, FLEET_HOME: HOME }, stdio: "ignore", windowsHide: true },
  );
  await new Promise((done) => starter.on("exit", done));
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const info = readDaemonInfo();
    const current = info === null ? null : await health(info);
    if (current !== null && current.pid !== excludePid) return current;
    await sleep(500);
  }
  return null;
}

/** 结束这个数据目录下从本仓库跑的服务进程：起不来但还挂着的（比如卡在迁移里）也算。 */
function killDaemonsOfHome() {
  const listing =
    process.platform === "win32"
      ? spawnSync(
          "powershell.exe",
          [
            "-NoProfile",
            "-Command",
            'Get-CimInstance Win32_Process -Filter "Name=\'node.exe\'" | ForEach-Object { "$($_.ProcessId) $($_.CommandLine)" }',
          ],
          { encoding: "utf8", windowsHide: true },
        ).stdout
      : spawnSync("ps", ["-eo", "pid=,args="], { encoding: "utf8" }).stdout;
  const home = comparable(HOME);
  const homeArgs = [`--home ${home} `, `--home "${home}"`];
  for (const line of (listing ?? "").split(/\r?\n/)) {
    const match = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (match === null) continue;
    const command = `${comparable(match[2]).trim()} `;
    if (
      command.includes(comparable(daemonEntry)) &&
      homeArgs.some((arg) => command.includes(arg))
    ) {
      try {
        process.kill(Number(match[1]));
        log(`结束了挂着的服务进程 ${match[1]}`);
      } catch {
        // 已经自己退出了
      }
    }
  }
}

const daemonLog = join(HOME, "daemon.log");
const newHealth = await startAndWait(oldHealth.pid);
if (newHealth === null) {
  // 仓库里是新文件、没有服务在跑：别的项目每调一次 fleet 都会去拉一个起不来的服务。
  // 马上换回原来那套并拉起，让大家先接着用；原因去日志里查。
  log(`新服务 ${START_TIMEOUT_MS / 1000} 秒内没起来，换回原来那套`);
  killDaemonsOfHome();
  undo(swapped);
  const back = await startAndWait(oldHealth.pid);
  if (back === null) {
    fail(`换回去的那套也没起来，看 ${daemonLog}；仓库里现在是原来那套，新的在 ${SOURCE}`);
  }
  fail(
    `新服务起不来，已换回原来那套：进程 ${back.pid}，库版本 ${userVersion()}。原因看 ${daemonLog}`,
  );
}
log(`新服务：进程 ${newHealth.pid}，${newHealth.startedAt} 起的，库版本 ${userVersion()}`);
log(`换下来的那套在 ${KEEP}，退回时把它当来源目录再跑一次这个脚本`);
