#!/usr/bin/env node
import { chromium, Browser, Page } from "playwright";
import { execSync } from "child_process";
import os from "os";
import fs from "fs";
import readline from "readline";

// ------------------------------------------------------------------------------
// Check if Microsoft Edge is installed
function checkEdgeInstalled() {
  const platform = os.platform();
  try {
    if (platform === "win32") {
      const defaultPaths = [
        "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
        "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
        `${process.env.LOCALAPPDATA}\\Microsoft\\Edge\\Application\\msedge.exe`,
      ];
      for (const path of defaultPaths) {
        if (fs.existsSync(path)) return true;
      }
    } else if (platform === "darwin") {
      if (execSync('mdfind "kMDItemCFBundleIdentifier == com.microsoft.edgemac"', {
        stdio: "ignore",
      })) {
        return true;
      }
    } else if (platform === "linux") {
      if (execSync("which microsoft-edge", { stdio: "ignore" })) {
        return true;
      }
    }
  } catch (error) {
    return false;
  }

  return false;
}

const CHANNELS = ["msedge", "chrome"];
const TARGET_URL = "https://www.youtube.com/";

type HistoryEntry = { keyword: string; url: string; title: string };

let browser: Browser;
let page: Page;
let history: HistoryEntry[] = [];
let historyIndex = -1;
let isPlaying = true;
let isLooping = false;
let busy = false;
let searching = false;
let lastError: string | null = null;

async function injectAdSkip() {
  await page.evaluate(() => {
    const w = window as any;
    if (w.__adSkipInstalled) return;
    w.__adSkipInstalled = true;

    const interval = setInterval(() => {
      const adVideo = document.querySelector(
        ".ad-showing video",
      ) as HTMLVideoElement;

      if (adVideo) {
        adVideo.muted = true;
        adVideo.currentTime = isFinite(adVideo.duration)
          ? adVideo.duration
          : 9999;
        adVideo.playbackRate = 16;
      }
    }, 500);

    window.addEventListener("beforeunload", () => clearInterval(interval));
  });
}

async function applyLoopState() {
  await page.evaluate((loop) => {
    const v = document.querySelector("video") as HTMLVideoElement;
    if (v) v.loop = loop;
  }, isLooping);
}

async function toggleLoop() {
  isLooping = !isLooping;
  await applyLoopState();
}

async function getVideoTitle(): Promise<string> {
  try {
    return (await page.title()).replace(" - YouTube", "");
  } catch {
    return "Không rõ";
  }
}

async function searchAndPlay(keyword: string) {
  await page.goto(TARGET_URL);
  await page.fill('input[name="search_query"]', keyword);
  await page.keyboard.press("Enter");
  await page.waitForSelector("ytd-video-renderer");
  await page
    .locator("ytd-video-renderer a#thumbnail")
    .first()
    .click({ force: true, timeout: 30000 });
  await page.waitForURL("**/watch*");
  await injectAdSkip();
  await applyLoopState();
  isPlaying = true;

  const title = await getVideoTitle();
  history = history.slice(0, historyIndex + 1);
  history.push({ keyword, url: page.url(), title });
  historyIndex = history.length - 1;
}

async function goToUrl(url: string) {
  await page.goto(url);
  await page.waitForSelector("video");
  await injectAdSkip();
  await applyLoopState();
  isPlaying = true;
}

async function prev() {
  if (historyIndex <= 0) return;
  historyIndex--;
  await goToUrl(history[historyIndex].url);
}

async function next() {
  if (historyIndex < history.length - 1) {
    historyIndex++;
    await goToUrl(history[historyIndex].url);
    return;
  }

  // Không có lịch sử phía trước -> thử bấm nút "Next/Up next" của YouTube
  const nextBtn = await page.$(".ytp-next-button");
  if (!nextBtn) return;

  await nextBtn.click();
  await page.waitForURL("**/watch*");
  await injectAdSkip();
  await applyLoopState();
  isPlaying = true;

  const title = await getVideoTitle();
  const prevKeyword = history[historyIndex]?.keyword ?? "";
  history = history.slice(0, historyIndex + 1);
  history.push({ keyword: prevKeyword, url: page.url(), title });
  historyIndex = history.length - 1;
}

async function togglePlayPause() {
  await page.keyboard.press("k");
  isPlaying = !isPlaying;
}

async function stop() {
  await page.evaluate(() => {
    const v = document.querySelector("video") as HTMLVideoElement;
    if (v) {
      v.pause();
      v.currentTime = 0;
    }
  });
  isPlaying = false;
}

async function promptSearch() {
  searching = true;
  process.stdin.setRawMode?.(false);
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: false,
  });
  const keyword = await new Promise<string>((resolve) =>
    rl.question("\n🔍 Tìm kiếm: ", resolve),
  );
  rl.close();
  process.stdin.resume();
  process.stdin.setRawMode?.(true);
  readline.emitKeypressEvents(process.stdin);
  searching = false;

  if (keyword.trim()) await searchAndPlay(keyword.trim());
}

function button(label: string) {
  return `\x1b[7m ${label} \x1b[0m`;
}

function render() {
  console.clear();
  const current = history[historyIndex];
  const status = isPlaying ? "▶ Đang phát" : "⏸ Tạm dừng";
  const loopStatus = isLooping ? "Bật" : "Tắt";
  const title = (current?.title ?? "—").slice(0, 34).padEnd(34);

  console.log("┌──────────────────────────────────────────────────┐");
  console.log(
    `│ ${button("⏮ Prev")} ${button("⏯ Play/Pause")} ${button("⏭ Next")} ${button("⏹ Stop")} ${button("🔁 Loop")} ${button("🔍 Search")} │`,
  );
  console.log("├──────────────────────────────────────────────────┤");
  console.log(`│ Đang phát : ${title} │`);
  console.log(`│ Trạng thái: ${status.padEnd(34)} │`);
  console.log(`│ Lặp lại   : ${loopStatus.padEnd(34)} │`);
  console.log("└──────────────────────────────────────────────────┘");
  console.log(
    "[←/p] Prev  [space] Play/Pause  [→/n] Next  [s] Stop  [l] Loop  [/] Search  [q] Thoát",
  );
  if (lastError) {
    console.log(`\n⚠ Lỗi: ${lastError}`);
  }
}

async function withLock(fn: () => Promise<void>) {
  if (busy) return;
  busy = true;
  try {
    await fn();
    lastError = null;
  } catch (error) {
    isPlaying = false;
    lastError = error instanceof Error ? error.message : String(error);
  } finally {
    busy = false;
    render();
  }
}

async function shutdown() {
  console.log("\nĐang thoát...");
  await browser?.close();
  process.exit(0);
}

async function run() {
  const keyword = process.argv[2] || "bare minimum";
  const isEdgeAvailable = checkEdgeInstalled();

  browser = await chromium.launch({
    headless: false,
    args: [
      // "--window-position=-10000,0",
      "--disable-blink-features=AutomationControlled",
    ],
    channel: isEdgeAvailable ? CHANNELS[0] : CHANNELS[1],
  });

  const context = await browser.newContext();
  page = await context.newPage();

  await withLock(() => searchAndPlay(keyword));

  readline.emitKeypressEvents(process.stdin);
  process.stdin.setRawMode?.(true);
  process.stdin.resume();

  process.stdin.on("keypress", (str: string, key: readline.Key) => {
    if (!key) return;
    if (searching) return;
    if (key.ctrl && key.name === "c") return shutdown();

    switch (true) {
      case key.name === "left" || key.name === "p":
        return withLock(prev);
      case key.name === "right" || key.name === "n":
        return withLock(next);
      case key.name === "space":
        return withLock(togglePlayPause);
      case key.name === "s":
        return withLock(stop);
      case key.name === "l":
        return withLock(toggleLoop);
      case str === "/":
        return withLock(promptSearch);
      case key.name === "q":
        return shutdown();
    }
  });
}

run();
