// 第四版会话三页接真实服务复验：从服务地址打开名册、群聊、会话详情（消息和工具里的记录），
// 1440 深浅两种主题加 390 浅色截图并查横向溢出；最后停在群聊上，等一条新消息自己出现（不刷新页面）。
// 用法：node scripts/ui/live-sessions.mjs <组名> [标签]；服务地址用 FLEET_URL（默认 http://127.0.0.1:4871）。
// 新消息那一步会打印「等新消息」，这时从别处给组里任意一条会话发一句话。
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { launchBrowser } from "./cdp.mjs";

const BASE = process.env.FLEET_URL ?? "http://127.0.0.1:4871";
const GROUP = process.argv[2];
const TAG = process.argv[3] ?? "live";
if (!GROUP) throw new Error("用法：node scripts/ui/live-sessions.mjs <组名> [标签]");
const OUT = join(process.cwd(), ".fleet", "shots", TAG);
mkdirSync(OUT, { recursive: true });

const sessions = await (await fetch(`${BASE}/api/sessions`)).json();
const members = sessions.filter((session) => session.groupName === GROUP);
if (members.length === 0) throw new Error(`名册里没有组「${GROUP}」`);
const chatHash = `#/sessions/groups/${encodeURIComponent(members[0].projectKey)}/${encodeURIComponent(GROUP)}`;

const browser = await launchBrowser(Number(process.env.CDP_PORT ?? 9344));
const problems = [];
let shots = 0;

const OVERFLOW = `document.documentElement.scrollWidth > document.documentElement.clientWidth`;

async function shoot(name, hash, ready, width, height, theme) {
  await browser.setViewport(width, height);
  await browser.setTheme(theme);
  await browser.open(`${BASE}/${hash}`, 0);
  if (!(await browser.waitFor(ready, 10_000))) {
    problems.push(`${name} ${width} ${theme}：10 秒内没就绪`);
    return;
  }
  await new Promise((resolve) => setTimeout(resolve, 300));
  if (await browser.evaluate(OVERFLOW)) problems.push(`${name} ${width} ${theme}：横向溢出`);
  writeFileSync(join(OUT, `${name}-${width}-${theme}.png`), await browser.screenshot());
  shots += 1;
}

const pages = [
  {
    name: "roster",
    hash: "#/sessions",
    ready: `document.querySelectorAll("[data-session-row]").length === ${sessions.filter((s) => s.removedAt === null).length}`,
  },
  { name: "chat", hash: chatHash, ready: `document.querySelectorAll("[data-message]").length > 0` },
  ...members.flatMap((member) => [
    {
      name: `session-${member.agent}`,
      hash: `#/sessions/${member.id}`,
      ready: `!!document.querySelector("[data-open-hint]") && document.querySelectorAll("[data-message]").length > 0`,
    },
    {
      name: `transcript-${member.agent}`,
      hash: `#/sessions/${member.id}?tab=transcript`,
      ready: `document.querySelectorAll("[data-entry]").length > 0`,
    },
  ]),
];

try {
  for (const page of pages) {
    for (const [width, height, theme] of [
      [1440, 900, "light"],
      [1440, 900, "dark"],
      [390, 844, "light"],
    ]) {
      await shoot(page.name, page.hash, page.ready, width, height, theme);
    }
  }

  await browser.setViewport(1440, 900);
  await browser.setTheme("light");
  await browser.open(`${BASE}/${chatHash}`, 0);
  await browser.waitFor(`document.querySelectorAll("[data-message]").length > 0`, 10_000);
  const before = await browser.evaluate(`document.querySelectorAll("[data-message]").length`);
  console.log(`等新消息（现在 ${before} 条）`);
  const arrived = await browser.waitFor(
    `document.querySelectorAll("[data-message]").length > ${before}`,
    180_000,
    500,
  );
  if (arrived) {
    writeFileSync(join(OUT, "chat-live-1440-light.png"), await browser.screenshot());
    shots += 1;
    console.log("新消息不刷新页面就出现了");
  } else {
    problems.push("3 分钟内没等到新消息");
  }
} finally {
  await browser.close();
}

console.log(`截图 ${shots} 张，目录 ${OUT}`);
for (const problem of problems) console.log(`问题：${problem}`);
if (problems.length > 0) process.exitCode = 1;
