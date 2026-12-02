// 看板验收用的最小调试协议客户端：启动无头 Edge（Windows）或 Chrome（mac），打开构建产物，截图、执行脚本。
// 浏览器路径也可以用环境变量 FLEET_BROWSER 指定。
// 不起任何服务器：构建产物用相对路径引用资源，配合 --allow-file-access-from-files 直接用 file:// 打开。
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const EDGE_CANDIDATES = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
];

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 构建产物首页的 file:// 地址，可带查询参数和锚点 */
export function distUrl(root, search = "", hash = "") {
  const index = join(root, "apps", "web", "dist", "index.html");
  if (!existsSync(index)) {
    throw new Error(`${index} 不存在，先运行 pnpm --filter @fleet/web build`);
  }
  return `${pathToFileURL(index).href}${search}${hash}`;
}

async function fetchJson(url, attempts = 40) {
  for (let i = 0; i < attempts; i++) {
    try {
      const response = await fetch(url);
      if (response.ok) return await response.json();
    } catch {
      // 浏览器还没起来，继续等
    }
    await sleep(250);
  }
  throw new Error(`连不上调试端口：${url}`);
}

/** 启动一个无头 Edge 并连上它的第一个页面 */
export async function launchBrowser(port) {
  const edge = process.env.FLEET_BROWSER ?? EDGE_CANDIDATES.find((path) => existsSync(path));
  if (!edge) throw new Error("找不到浏览器（Edge 或 Chrome），可用 FLEET_BROWSER 指定");
  const profile = mkdtempSync(join(tmpdir(), "fleet-ui-cdp-"));
  const child = spawn(
    edge,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--hide-scrollbars",
      "--allow-file-access-from-files",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  const targets = await fetchJson(`http://127.0.0.1:${port}/json/list`);
  const page = targets.find((target) => target.type === "page");
  if (!page) throw new Error("没有找到页面目标");
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let nextId = 1;
  const pending = new Map();
  const pageErrors = [];
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(String(event.data));
    if (message.id !== undefined && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
      return;
    }
    if (message.method === "Runtime.exceptionThrown") {
      const details = message.params.exceptionDetails;
      pageErrors.push(
        `运行时异常：${details.exception?.description ?? details.text ?? "未知异常"}`,
      );
    } else if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
      const text = message.params.args
        .map((arg) => arg.value ?? arg.description ?? arg.type)
        .join(" ");
      pageErrors.push(`console.error：${text}`);
    }
  });
  const rpc = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  await rpc("Page.enable");
  await rpc("Runtime.enable");
  // 无头页面默认没有获得焦点，脚本里调用 focus() 只改 activeElement、不触发聚焦事件，
  // 键盘聚焦类的交互（例如聚焦格子弹出提示卡）会因此测不出来。打开焦点模拟后行为与真实窗口一致。
  await rpc("Emulation.setFocusEmulationEnabled", { enabled: true });

  return {
    rpc,
    async setViewport(width, height) {
      await rpc("Emulation.setDeviceMetricsOverride", {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      });
    },
    async setTheme(theme, reducedMotion = "no-preference") {
      // 本机系统设置会让浏览器报告「减少动效」，截图时默认显式模拟不减少，才能看到常规画法
      await rpc("Emulation.setEmulatedMedia", {
        features: [
          { name: "prefers-color-scheme", value: theme },
          { name: "prefers-reduced-motion", value: reducedMotion },
        ],
      });
    },
    async open(url, waitMs = 1200) {
      await rpc("Page.navigate", { url });
      await sleep(waitMs);
    },
    async reload() {
      await rpc("Page.reload");
    },
    async pressKey(key) {
      const keyData = {
        Enter: { code: "Enter", windowsVirtualKeyCode: 13 },
        Escape: { code: "Escape", windowsVirtualKeyCode: 27 },
        ArrowDown: { code: "ArrowDown", windowsVirtualKeyCode: 40 },
        ArrowUp: { code: "ArrowUp", windowsVirtualKeyCode: 38 },
        ArrowLeft: { code: "ArrowLeft", windowsVirtualKeyCode: 37 },
        ArrowRight: { code: "ArrowRight", windowsVirtualKeyCode: 39 },
      };
      const parts = key.split("+");
      const baseKey = parts.at(-1);
      let modifiers = 0;
      for (const modifier of parts.slice(0, -1)) {
        if (modifier === "Control" || modifier === "Ctrl") modifiers |= 2;
        else if (modifier === "Alt") modifiers |= 1;
        else if (modifier === "Shift") modifiers |= 8;
        else if (modifier === "Meta" || modifier === "Command") modifiers |= 4;
        else throw new Error(`不支持的修饰键：${modifier}`);
      }
      const data =
        keyData[baseKey] ??
        (/^[a-z]$/i.test(baseKey ?? "")
          ? {
              code: `Key${baseKey.toUpperCase()}`,
              windowsVirtualKeyCode: baseKey.toUpperCase().charCodeAt(0),
            }
          : null);
      if (!data) throw new Error(`不支持的按键：${key}`);
      const keyValue = /^[a-z]$/i.test(baseKey) ? baseKey.toLowerCase() : baseKey;
      await rpc("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: keyValue,
        ...data,
        ...(modifiers ? { modifiers } : {}),
        ...(baseKey === "Enter" ? { text: "\r", unmodifiedText: "\r" } : {}),
      });
      await rpc("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: keyValue,
        ...data,
        ...(modifiers ? { modifiers } : {}),
      });
    },
    async typeText(text) {
      for (const character of text) {
        await rpc("Input.insertText", { text: character });
      }
    },
    clearPageErrors() {
      pageErrors.length = 0;
    },
    takePageErrors() {
      return pageErrors.splice(0);
    },
    async waitFor(expression, timeoutMs = 3000, intervalMs = 50) {
      const deadline = Date.now() + timeoutMs;
      do {
        try {
          if (await this.evaluate(expression)) return true;
        } catch {
          // Navigation can briefly leave Runtime without an execution context.
        }
        const remaining = deadline - Date.now();
        if (remaining <= 0) return false;
        await sleep(Math.min(intervalMs, remaining));
      } while (Date.now() <= deadline);
      return false;
    },
    async evaluate(expression) {
      const result = await rpc("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (result.exceptionDetails) {
        throw new Error(
          result.exceptionDetails.exception?.description ?? result.exceptionDetails.text,
        );
      }
      return result.result.value;
    },
    async screenshot() {
      const shot = await rpc("Page.captureScreenshot", { format: "png" });
      return Buffer.from(shot.data, "base64");
    },
    async close() {
      socket.close();
      const exited = new Promise((resolve) => {
        if (child.exitCode !== null || child.signalCode !== null) resolve();
        else child.once("exit", resolve);
      });
      // Edge 会拉起一串子进程（渲染、GPU、崩溃收集），只结束主进程会把它们留成孤儿，
      // 一直占着临时档案（2026-09-24 实测残留 9 个进程、446MB 档案挂了 5 个小时）。
      // 主进程句柄还在手里，进程号不会被复用，按进程树整棵结束是安全的。
      if (process.platform === "win32") {
        spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
      } else {
        child.kill("SIGKILL");
      }
      await Promise.race([exited, sleep(5000)]);
      try {
        rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
      } catch (error) {
        console.warn(`临时浏览器档案没删掉，请手动清理：${profile}（${error.message}）`);
      }
    },
  };
}
