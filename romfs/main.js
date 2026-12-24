// src/main.ts
var APP_DIR = "sdmc:/switch/recomp-ver";
var SD_CATALOG = `${APP_DIR}/games.json`;
var ROMFS_CATALOG = "romfs:/games.json";
var CACHE_PATH = `${APP_DIR}/cache.json`;
var CHECK_COOLDOWN_MS = 1e3 * 60 * 30;
function readJsonFile(path) {
  try {
    const raw = Switch.readFileSync(path);
    if (!raw) return null;
    return JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return null;
  }
}
function loadCatalog() {
  return readJsonFile(SD_CATALOG) ?? readJsonFile(ROMFS_CATALOG) ?? [];
}
function loadCache() {
  return readJsonFile(CACHE_PATH) ?? {};
}
function saveCache(cache) {
  try {
    Switch.mkdirSync(APP_DIR);
    const encoded = new TextEncoder().encode(JSON.stringify(cache, null, 2));
    Switch.writeFileSync(CACHE_PATH, encoded);
  } catch (err) {
    console.log(`[WARN] Could not save cache: ${String(err)}`);
  }
}
function extractOwnerRepo(input) {
  const cleaned = input.trim().replace(/\/+$/, "");
  const match = cleaned.match(/github\.com\/([^/]+\/[^/]+)/i);
  if (match) return match[1].replace(/\.git$/i, "");
  return cleaned;
}
function normalizeVersion(v) {
  return v.trim().replace(/^v/i, "");
}
async function readNroVersionFast(nroPath) {
  try {
    const file = Switch.file(nroPath);
    const decoder = new TextDecoder();
    const headerBuf = await file.slice(0, 32).arrayBuffer();
    if (headerBuf.byteLength < 32) return null;
    if (decoder.decode(new Uint8Array(headerBuf, 16, 4)) !== "NRO0") return null;
    const assetOffset = new DataView(headerBuf).getUint32(24, true);
    const asetBuf = await file.slice(assetOffset, assetOffset + 56).arrayBuffer();
    if (asetBuf.byteLength < 56) return null;
    if (decoder.decode(new Uint8Array(asetBuf, 0, 4)) !== "ASET") return null;
    const asetView = new DataView(asetBuf);
    const nacpRelOffset = Number(asetView.getBigUint64(24, true));
    const nacpSize = Number(asetView.getBigUint64(32, true));
    if (nacpSize < 12400) return null;
    const versionPos = assetOffset + nacpRelOffset + 12384;
    const versionBuf = await file.slice(versionPos, versionPos + 16).arrayBuffer();
    if (versionBuf.byteLength === 0) return null;
    const version = decoder.decode(versionBuf).replace(/\0.*$/, "").trim();
    return version || null;
  } catch {
    return null;
  }
}
async function getLocalVersionCached(id, nroPath, cache) {
  let stat;
  try {
    stat = Switch.statSync(nroPath);
  } catch {
    stat = null;
  }
  if (!stat) {
    return { installed: false, version: null };
  }
  const size = Number(stat.size);
  const mtime = Number(stat.mtime ?? 0);
  const existing = cache[id];
  if (existing && existing.size === size && existing.mtime === mtime) {
    return { installed: true, version: existing.localVersion };
  }
  const localVersion = await readNroVersionFast(nroPath);
  cache[id] = {
    ...existing,
    size,
    mtime,
    localVersion
  };
  return { installed: true, version: localVersion };
}
async function getLatestTagCached(id, repoUrl, cache, force = false) {
  const entry = cache[id];
  const now = Date.now();
  const lastChecked = entry?.lastChecked;
  if (!force && entry?.latestTag && typeof lastChecked === "number" && now - lastChecked < CHECK_COOLDOWN_MS) {
    return entry.latestTag;
  }
  const slug = extractOwnerRepo(repoUrl);
  const headers = {
    "User-Agent": "recomp-ver/0.1.0-alpha",
    Accept: "application/vnd.github+json"
  };
  if (entry?.etag) {
    headers["If-None-Match"] = entry.etag;
  }
  let res = await fetch(`https://api.github.com/repos/${slug}/releases/latest`, { headers });
  if (res.status === 304 && entry?.latestTag) {
    cache[id] = { ...entry, lastChecked: now };
    return entry.latestTag;
  }
  if (res.status === 404) {
    res = await fetch(`https://api.github.com/repos/${slug}/releases?per_page=1`, { headers });
    if (res.ok) {
      const list = await res.json();
      if (list.length > 0) {
        const tag = list[0].tag_name;
        cache[id] = {
          ...entry,
          latestTag: tag,
          etag: res.headers.get("ETag") ?? void 0,
          lastChecked: now
        };
        return tag;
      }
    }
  }
  if (res.status === 403 || res.status === 429) {
    const left = res.headers.get("x-ratelimit-remaining") && "0";
    throw new Error(`Rate limited (remaining ${left})`);
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const release = await res.json();
  cache[id] = {
    ...entry,
    latestTag: release.tag_name,
    etag: res.headers.get("etag") ?? void 0,
    lastChecked: now
  };
  return release.tag_name;
}
async function main() {
  console.log("recomp-ver (test build)\n");
  const catalog = loadCatalog();
  const cache = loadCache();
  if (catalog.length === 0) {
    console.log("No entries found in games.json");
    return;
  }
  for (const game of catalog) {
    const { installed, version: localVersion } = await getLocalVersionCached(game.id, game.nroPath, cache);
    if (!installed) {
      console.log(`[NOT INSTALLED] ${game.name}`);
      continue;
    }
    try {
      const latest = await getLatestTagCached(game.id, game.repoUrl, cache);
      if (!localVersion) {
        console.log(`[INSTALLED] ${game.name} - latest: ${latest} (no NACP version found)`);
      } else if (normalizeVersion(localVersion) !== normalizeVersion(latest)) {
        console.log(`[UPDATE] ${game.name}: ${localVersion} -> ${latest}`);
      } else {
        console.log(`[UP TO DATE ${game.name} (${localVersion})`);
      }
    } catch (err) {
      console.log(`[ERROR] ${game.name}: ${String(err)}`);
    }
  }
  saveCache(cache);
  console.log("\nDone. Press HOME to exit");
}
main().catch((err) => {
  console.error("Fatal error:", err);
});
//# sourceMappingURL=main.js.map
