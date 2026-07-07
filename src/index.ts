#!/usr/bin/env node
import { chromium } from "playwright";
import { execSync } from "child_process";
import os from "os";
import fs from "fs";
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
      // Check on macOS
      execSync('mdfind "kMDItemCFBundleIdentifier == com.microsoft.edgemac"', {
        stdio: "ignore",
      });
      return true;
    } else if (platform === "linux") {
      // Check on Linux
      execSync("which microsoft-edge", { stdio: "ignore" });
      return true;
    }
  } catch (error) {
    return false;
  }

  return false;
}

const CHANNELS = ["msedge", "chrome"];
const TARGET_URL = "https://www.youtube.com/";

async function run() {
  const keyword = process.argv[2] || "lofi chill";

  console.log(`Searching: ${keyword}`);
  const isEdgeAvailable = checkEdgeInstalled();
  console.log(`Edge available: ${isEdgeAvailable}`);

  const browser = await chromium.launch({
    headless: false,
    args: [
      "--window-position=-10000,0",
      "--disable-blink-features=AutomationControlled", //
      // "--mute-audio", // Tắt tiếng từ tầng trình duyệt nếu cần
    ],
    channel: isEdgeAvailable ? CHANNELS[0] : CHANNELS[1],
  });

  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(TARGET_URL);

  // Search
  await page.fill('input[name="search_query"]', keyword);
  await page.keyboard.press("Enter");

  // click first video
  await page.waitForSelector("ytd-video-renderer");
  await page.click("ytd-video-renderer a#thumbnail");

  console.log("🎵 Playing...");

  await page.evaluate(() => {
    const interval = setInterval(() => {
      // Search for ad video element
      const adVideo = document.querySelector(
        ".ad-showing video",
      ) as HTMLVideoElement;
      // const skipBtn = document.querySelector('button[class*="skip-ad"]');

      if (adVideo) {
        // Mute video
        adVideo.muted = true;
        // Option 1: Seek to the end of the video
        if (isFinite(adVideo.duration)) {
          adVideo.currentTime = adVideo.duration;
        } else {
          adVideo.currentTime = 9999;
        }
        // Option 2: Force the running speed
        adVideo.playbackRate = 16;

        console.log("Đang 'đẩy' quảng cáo đi...");
      }
    }, 500);

    // Dọn dẹp khi chuyển trang
    window.addEventListener("beforeunload", () => clearInterval(interval));
  });
}

run();
