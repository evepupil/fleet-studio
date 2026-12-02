// 第四版会话三页的交互检查：逐项对照 apps/web/design/会话.md 末尾 S6 的检查表，用演示数据。
// 用法：构建完成后运行 node scripts/ui/probe-sessions.mjs
import { distUrl, launchBrowser } from "./cdp.mjs";
import { clickElement, clickMenuItem } from "./interactions.mjs";

const ROOT = process.cwd();
const browser = await launchBrowser(Number(process.env.CDP_PORT ?? 9343));
const results = [];
let navigation = 0;

// 演示数据里「检索改版」组所在项目的键（小写的项目目录，Windows 路径分隔符）
const WIKI_KEY = ["c:", "code", "wiki-forge"].join(String.fromCharCode(92));
const CHAT_HASH = `#/sessions/groups/${encodeURIComponent(WIKI_KEY)}/${encodeURIComponent("检索改版")}`;
/** 「检索改版」组的消息条数、门禁和开发之间的条数（见 apps/web/src/api/demo/sessions.ts） */
const GROUP_MESSAGES = 15;
const PAIR_MESSAGES = 6;

const q = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
const qa = (selector) => `document.querySelectorAll(${JSON.stringify(selector)})`;
const SCROLL = q("[data-chat-scroll]");
const AT_BOTTOM = `(() => { const el = ${SCROLL}; return !!el && el.scrollHeight - el.scrollTop - el.clientHeight < 80; })()`;

function printResult(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "通过" : "不通过"}：${name}${ok ? "" : `；原因：${detail}`}`);
}

async function waitFor(expression, description, timeoutMs = 8000) {
  if (!(await browser.waitFor(expression, timeoutMs))) {
    throw new Error(`等待超时：${description}`);
  }
}

async function open(hash, width = 1440, height = 900) {
  navigation += 1;
  await browser.setViewport(width, height);
  await browser.setTheme("light");
  await browser.open(distUrl(ROOT, `?demo=busy&probe=${navigation}`, hash), 0);
  await waitFor('!!document.querySelector("[data-workspace]")', "工作区出现");
}

async function check(name, run) {
  try {
    const failure = await run();
    printResult(name, failure === null || failure === undefined, failure);
  } catch (error) {
    printResult(name, false, error instanceof Error ? error.message : String(error));
  }
}

const count = (selector) => browser.evaluate(`${qa(selector)}.length`);

/** 群聊打开时滚在最底，先把要点的元素滚到可见处再点 */
async function reveal(expression) {
  await browser.evaluate(`(${expression}).scrollIntoView({ block: "center" })`);
}

try {
  await check("侧栏点「会话」到名册，当前项和在忙数对", async () => {
    await open("#/tasks");
    await clickElement(browser, q('[data-nav-item="sessions"]'));
    await waitFor(`${qa("[data-session-row]")}.length === 6`, "名册六行");
    const current = await browser.evaluate(
      `${q('[data-nav-item="sessions"]')}.getAttribute("aria-current")`,
    );
    const busy = await browser.evaluate(`${q("[data-nav-session-count]")}?.textContent.trim()`);
    if (current !== "page") return `aria-current 为 ${current}`;
    if (busy !== "1") return `在忙数为 ${busy}`;
    return null;
  });

  await check("名册点「群聊」进组，切组菜单换到另一个组", async () => {
    await open("#/sessions");
    await waitFor(`${qa("[data-session-row]")}.length === 6`, "名册六行");
    await clickElement(
      browser,
      `${q('[data-roster-group="检索改版"]')}.querySelector("[data-group-chat-link]")`,
    );
    await waitFor(`${qa("[data-message]")}.length === ${GROUP_MESSAGES}`, "检索改版的消息");
    const crumb = await browser.evaluate(`${q("[data-group-switch]")}.textContent.trim()`);
    if (crumb !== "检索改版") return `面包屑为 ${crumb}`;
    await clickElement(browser, q("[data-group-switch]"));
    await clickMenuItem(browser, q('[data-group-option="官网"]'));
    await waitFor(
      `location.hash.includes(${JSON.stringify(encodeURIComponent("官网"))}) && ${qa("[data-message]")}.length === 3`,
      "换到官网组",
    );
    return null;
  });

  await check("「只看」选两个成员只剩两条之间的，写进地址，清除恢复", async () => {
    await open(CHAT_HASH);
    await waitFor(`${qa("[data-message]")}.length === ${GROUP_MESSAGES}`, "全部消息");
    await clickElement(browser, q("[data-pair-a]"));
    await clickMenuItem(browser, q('[data-pair-option="sq2w5"]'));
    await clickElement(browser, q("[data-pair-b]"));
    await clickMenuItem(browser, q('[data-pair-option="sk4m9"]'));
    await waitFor(
      `location.hash.includes("a=sq2w5") && location.hash.includes("b=sk4m9") && ${qa("[data-message]")}.length === ${PAIR_MESSAGES}`,
      "只看两条之间",
    );
    await clickElement(browser, q("[data-pair-clear]"));
    await waitFor(
      `!location.hash.includes("a=") && ${qa("[data-message]")}.length === ${GROUP_MESSAGES}`,
      "清除后恢复",
    );
    return null;
  });

  await check("长消息默认折叠，展开全部、收起", async () => {
    await open(CHAT_HASH);
    await waitFor(`${qa("[data-message-toggle]")}.length >= 2`, "有可折叠的消息");
    const state = () =>
      browser.evaluate(`(() => {
        const toggle = ${q("[data-message-toggle]")};
        const text = toggle.previousElementSibling;
        return toggle.getAttribute("aria-expanded") + "/" + text.classList.contains("line-clamp-8") + "/" + toggle.textContent.trim();
      })()`);
    await reveal(q("[data-message-toggle]"));
    const before = await state();
    await clickElement(browser, q("[data-message-toggle]"));
    const expanded = await state();
    await clickElement(browser, q("[data-message-toggle]"));
    const collapsed = await state();
    if (before !== "false/true/展开全部") return `折叠时为 ${before}`;
    if (expanded !== "true/false/收起") return `展开后为 ${expanded}`;
    if (collapsed !== "false/true/展开全部") return `收起后为 ${collapsed}`;
    return null;
  });

  await check("点消息里的名字进详情，工具里的记录有四种段，Esc 回群聊", async () => {
    await open(CHAT_HASH);
    await waitFor(`${qa("[data-message]")}.length === ${GROUP_MESSAGES}`, "全部消息");
    const devLink = `[...${qa("[data-message-party]")}].findLast((link) => link.getAttribute("href").endsWith("/sessions/sk4m9"))`;
    await reveal(devLink);
    await clickElement(browser, devLink);
    await waitFor(
      `location.hash === "#/sessions/sk4m9" && !!${q("[data-open-hint]")}`,
      "开发的详情",
    );
    await clickElement(browser, q('[data-seg="session-tab:transcript"]'));
    await waitFor(`${qa("[data-entry]")}.length === 7`, "工具里的记录");
    const kinds = await browser.evaluate(
      `[...new Set([...${qa("[data-entry]")}].map((entry) => entry.getAttribute("data-who")))].sort().join(",")`,
    );
    if (kinds !== "assistant,system,tool,user") return `段的种类为 ${kinds}`;
    await browser.pressKey("Escape");
    await waitFor(`location.hash.startsWith("#/sessions/groups/")`, "Esc 回到群聊");
    return null;
  });

  await check("在底部时新消息自动跟到底；滚上去再来，出「有新消息」，点了回到底", async () => {
    await open(CHAT_HASH, 1440, 600);
    await waitFor(`${qa("[data-message]")}.length === ${GROUP_MESSAGES}`, "全部消息");
    await waitFor(AT_BOTTOM, "打开时在底部");
    await browser.evaluate("window.__fleetDemoPushMessage()");
    await waitFor(`${qa("[data-message]")}.length === ${GROUP_MESSAGES + 1}`, "第一条新消息");
    await waitFor(AT_BOTTOM, "跟到底");
    const jumpAfterFirst = await count("[data-jump-latest]");
    await browser.evaluate(
      `(() => { const el = ${SCROLL}; el.scrollTop = 0; el.dispatchEvent(new Event("scroll")); })()`,
    );
    await browser.evaluate("window.__fleetDemoPushMessage()");
    await waitFor(`${qa("[data-message]")}.length === ${GROUP_MESSAGES + 2}`, "第二条新消息");
    await waitFor(`!!${q("[data-jump-latest]")}`, "出现「有新消息」");
    await clickElement(browser, q("[data-jump-latest]"));
    await waitFor(`${AT_BOTTOM} && !${q("[data-jump-latest]")}`, "回到底且按钮消失");
    if (jumpAfterFirst !== 0) return "在底部时也出了「有新消息」";
    return null;
  });
} finally {
  await browser.close();
}

const failed = results.filter((result) => !result.ok).length;
console.log(`会话页交互检查：${results.length - failed}/${results.length} 通过`);
if (failed > 0) process.exitCode = 1;
