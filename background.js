chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "check-name",
      title: "Find in Witness Report",
      contexts: ["selection"],
    });

    chrome.contextMenus.create({
      id: "check-photo",
      title: "Photo Search in Witness Report",
      contexts: ["image"],
    });

    chrome.contextMenus.create({
      id: "check-photo-crop",
      title: "Photo Search in Witness Report (Select Area)",
      contexts: ["image"],
    });
  });
});

function normalizePersian(text) {
  if (!text) return "";

  let s = String(text);

  // remove unwanted symbols
  s = s.replace(/[#_()]/g, " ");

  // remove zero-width and invisible chars (ZWNJ, ZWJ, BOM, etc.)
  s = s.replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, " ");

  // Arabic to Persian letter normalization
  s = s
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/إ|أ|ٱ/g, "ا")
    .replace(/،/g, "")
    .replace(/,/g, "");

  // Remove diacritics and tatweel
  s = s.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, "");

  // Convert Arabic-Indic digits to Persian
  s = s.replace(/[٠-٩]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"["٠١٢٣٤٥٦٧٨٩".indexOf(d)]);

  // Convert Latin digits to Persian
  s = s.replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[d.charCodeAt(0) - 48]);

  // Normalize whitespace
  s = s.replace(/\s+/g, " ").trim();

  return s;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";

  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }

  return btoa(binary);
}

function stripDataUrlPrefix(base64OrDataUrl) {
  const raw = String(base64OrDataUrl || "").trim();
  if (!raw) return "";
  if (!raw.startsWith("data:")) return raw;

  const commaIndex = raw.indexOf(",");
  if (commaIndex < 0) return "";
  return raw.slice(commaIndex + 1).trim();
}

function extractPhotoSearchItems(responseJson) {
  if (Array.isArray(responseJson)) {
    return responseJson;
  }

  if (!responseJson || typeof responseJson !== "object") {
    return [];
  }

  const candidateKeys = ["items", "matches", "results", "data", "result"];
  for (const key of candidateKeys) {
    if (Array.isArray(responseJson[key])) {
      return responseJson[key];
    }
  }

  return [];
}

function slugifyNameForPeoplePath(name) {
  const source = String(name || "").trim();
  if (!source) return "unknown";

  return source
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "unknown";
}

function buildWitnessPeopleLink(item) {
  const obj = item || {};
  const uuid = String(obj.uuid || obj.personUuid || obj.personUUID || obj.id || "").trim();
  if (!uuid) return "";

  const nameForSlug =
    obj.fullNameEn ||
    obj.fullName ||
    obj.name ||
    obj.personName ||
    "unknown";

  const slug = slugifyNameForPeoplePath(nameForSlug);
  return `https://witness.report/people/${encodeURIComponent(uuid)}/${encodeURIComponent(slug)}`;
}

async function fetchImageAsBase64(srcUrl) {
  const imageRes = await fetch(srcUrl);
  if (!imageRes.ok) {
    throw new Error(`Failed to fetch image (HTTP ${imageRes.status})`);
  }

  const buffer = await imageRes.arrayBuffer();
  return arrayBufferToBase64(buffer);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function normalizeCropRatios(crop) {
  const x = Number(crop && crop.x);
  const y = Number(crop && crop.y);
  const w = Number(crop && crop.w);
  const h = Number(crop && crop.h);

  if (![x, y, w, h].every(Number.isFinite)) {
    throw new Error("Invalid crop selection values.");
  }

  const nx = clamp(x, 0, 1);
  const ny = clamp(y, 0, 1);
  const nw = clamp(w, 0, 1 - nx);
  const nh = clamp(h, 0, 1 - ny);

  if (nw <= 0 || nh <= 0) {
    throw new Error("Selected area is empty.");
  }

  return { x: nx, y: ny, w: nw, h: nh };
}

async function cropImageByRatiosToBase64(srcUrl, crop) {
  const ratios = normalizeCropRatios(crop);

  const imageRes = await fetch(srcUrl);
  if (!imageRes.ok) {
    throw new Error(`Failed to fetch image for cropping (HTTP ${imageRes.status})`);
  }

  const imageBlob = await imageRes.blob();
  const bitmap = await createImageBitmap(imageBlob);

  try {
    const width = bitmap.width;
    const height = bitmap.height;

    const sx = clamp(Math.floor(ratios.x * width), 0, Math.max(0, width - 1));
    const sy = clamp(Math.floor(ratios.y * height), 0, Math.max(0, height - 1));
    const sw = Math.max(1, Math.floor(ratios.w * width));
    const sh = Math.max(1, Math.floor(ratios.h * height));
    const maxSw = width - sx;
    const maxSh = height - sy;
    const finalSw = Math.max(1, Math.min(sw, maxSw));
    const finalSh = Math.max(1, Math.min(sh, maxSh));

    const canvas = new OffscreenCanvas(finalSw, finalSh);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Failed to initialize image canvas.");
    }

    ctx.drawImage(bitmap, sx, sy, finalSw, finalSh, 0, 0, finalSw, finalSh);
    const outBlob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.92 });
    const outBuffer = await outBlob.arrayBuffer();
    return arrayBufferToBase64(outBuffer);
  } finally {
    if (bitmap && typeof bitmap.close === "function") {
      bitmap.close();
    }
  }
}

function buildCroppedFilename() {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  return `witness/crop-${timestamp}.jpg`;
}

function downloadDataUrl(url, filename) {
  return new Promise((resolve, reject) => {
    chrome.downloads.download(
      {
        url,
        filename,
        saveAs: true,
      },
      (downloadId) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(downloadId);
      }
    );
  });
}

async function runPhotoSearchWithImageBase64(tabId, imageBase64, imageSrcForPopup) {
  let apiKey = await getApiKeyFromStorage();
  if (!apiKey) {
    apiKey = await promptForApiKey(tabId);
    if (!apiKey) {
      await showAlert(tabId, "API key is required.");
      return;
    }
    await setApiKeyToStorage(apiKey);
  }

  const payload = {
    imageBase64,
    maxResults: 10,
  };

  let res = await fetch("https://witness.report/api/photoSearch.php", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": apiKey,
    },
    body: JSON.stringify(payload),
  });

  let raw = await res.text();
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Response not JSON. HTTP ${res.status}\n${raw.slice(0, 500)}`);
  }

  // Auto-retry once if API key is invalid
  if (parsed && parsed.error && String(parsed.error).toLowerCase().includes("invalid api key")) {
    await setApiKeyToStorage("");
    await showAlert(tabId, "Invalid API key. Please enter a new one.");

    const newApiKey = await promptForApiKey(tabId);
    if (!newApiKey) {
      await showAlert(tabId, "API key is required.");
      return;
    }

    await setApiKeyToStorage(newApiKey);

    res = await fetch("https://witness.report/api/photoSearch.php", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": newApiKey,
      },
      body: JSON.stringify(payload),
    });

    raw = await res.text();
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error(`Response not JSON. HTTP ${res.status}\n${raw.slice(0, 500)}`);
    }
  }

  if (!res.ok && (!parsed || !parsed.error)) {
    throw new Error(`HTTP ${res.status}\n${raw.slice(0, 500)}`);
  }

  if (parsed && parsed.error) {
    throw new Error(`Server error: ${String(parsed.error)}`);
  }

  const popupHtml = buildPhotoSearchPopupHtml(imageSrcForPopup || "", parsed);
  await showPopup(tabId, popupHtml);
}

function buildPhotoSearchPopupHtml(imageSrc, responseJson) {
  const list = extractPhotoSearchItems(responseJson);
  const isList = list.length > 0;
  const isDataImage = String(imageSrc || "").startsWith("data:");
  const sourceLabel = isDataImage ? "Embedded image (data URL hidden)" : String(imageSrc || "");

  let html = `
    <html>
      <head>
        <meta charset="utf-8" />
        <title>Witness Photo Search</title>
      </head>
      <body style="font-family:sans-serif; padding:14px; line-height:1.45;">
        <h2 style="margin:0 0 10px 0;">Witness Photo Search</h2>
        <div style="margin-bottom:6px; color:#444;">Searched image:</div>
        <div style="margin-bottom:8px;">
          <img src="${escapeHtml(imageSrc)}" alt="Searched image" style="max-width:100%; max-height:220px; object-fit:contain; border:1px solid #ddd; border-radius:4px; background:#fafafa;" />
        </div>
        <div style="margin-bottom:14px; word-break:break-all; font-size:12px; color:#666;">${escapeHtml(sourceLabel)}</div>
  `;

  if (isList) {
    html += `
      <div style="margin-bottom:10px;">
        <div style="font-size:16px; font-weight:700;">✅ FOUND ${list.length} MATCH${list.length > 1 ? "ES" : ""}</div>
      </div>
      <hr />
    `;

    list.forEach((item, index) => {
      const obj = item || {};
      const persianNameRaw = obj.fullName || obj.nameFa || obj.fullNameFa || obj.personNameFa || "";
      const englishNameRaw = obj.fullNameEn || obj.fullNameEN || obj.nameEn || obj.personNameEn || obj.name || obj.personName || "";
      const persianName = escapeHtml(persianNameRaw || "Unknown");
      const englishName = escapeHtml(englishNameRaw || "Unknown");
      const score = escapeHtml(obj.similarityScore || obj.score || obj.vectorScore || obj.faceScore || obj.hashDistance || "-");
      const age = String(obj.age ?? "").trim();
      const city = String(obj.city ?? "").trim();
      const detentionStatus = String(obj.detentionStatus ?? "").trim();
      const witnessPeopleLink = buildWitnessPeopleLink(obj);
      const link = String(witnessPeopleLink || obj.link || obj.url || "").trim();
      // API v2.2 returns `imageUrl` for match photos; keep older keys as fallback.
      const thumbnail = String(
        obj.imageUrl || obj.thumbnail || obj.image || obj.photo || obj.matchImageUrl || obj.avatar || ""
      ).trim();

      html += `<div style="margin:10px 0; display:flex; gap:12px;">`;
      if (thumbnail) {
        html += `<div style="flex-shrink:0;"><img src="${escapeHtml(thumbnail)}" alt="Result" style="width:80px; height:80px; object-fit:cover; border:1px solid #ddd; border-radius:4px;" /></div>`;
      }

      html += `<div style="flex:1;"><div style="font-weight:700;">${index + 1}. ${persianName}</div><div style="color:#444;">${englishName}</div><div>Score: ${score}</div>`;
      if (age && age !== "0") html += `<div>Age: ${escapeHtml(age)}</div>`;
      if (city) html += `<div>City: ${escapeHtml(city)}</div>`;
      if (detentionStatus) html += `<div>Detention status: ${escapeHtml(detentionStatus)}</div>`;
      if (link) {
        html += `<div><a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">link</a></div>`;
      }
      html += `</div></div><hr />`;
    });
  } else {
    html += `
      <div style="font-size:16px; font-weight:700;">❌ NOT FOUND</div>
      <div style="margin-top:6px; color:#444;">No photo matches were returned.</div>
      <hr />
    `;
  }

  html += `
      </body>
    </html>
  `;

  return html;
}

function getApiKeyFromStorage() {
  return new Promise((resolve) => {
    chrome.storage.local.get(["apikey"], (result) => {
      resolve((result && result.apikey) ? String(result.apikey) : "");
    });
  });
}

function setApiKeyToStorage(key) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ apikey: key }, () => resolve());
  });
}

// Prompt MUST be run in the page context (not in the service worker)
async function promptForApiKey(tabId) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      const v = window.prompt("Enter API key for Witness Report:");
      return v ? String(v).trim() : "";
    },
  });

  // executeScript returns [{ result: ... }]
  return (results && results[0] && results[0].result) ? results[0].result : "";
}

async function showAlert(tabId, msg) {
  await chrome.scripting.executeScript({
    target: { tabId },
    func: (m) => alert(m),
    args: [msg],
  });
}

async function showPopup(tabId, pageHtml) {
  await chrome.scripting.executeScript({
    target: { tabId },
    func: (html) => {
      const w = window.open("", "_blank", "width=520,height=640");
      if (!w) {
        alert("Popup blocked. Allow popups for this site.");
        return;
      }
      w.document.open();
      w.document.write(html);
      w.document.close();

      // Auto-close after 2 minutes (120000 milliseconds)
      setTimeout(() => {
        w.close();
      }, 120000);
    },
    args: [pageHtml],
  });
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const tabId = tab && tab.id;
  if (!tabId) return;

  if (info.menuItemId === "check-photo-crop") {
    const srcUrl = String(info.srcUrl || "").trim();
    if (!srcUrl) {
      await showAlert(tabId, "No image URL found.");
      return;
    }

    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ["content.js"],
      });

      await chrome.tabs.sendMessage(tabId, {
        action: "start-photo-crop",
        srcUrl,
      });
    } catch (e) {
      await showAlert(tabId, `Unable to start crop mode:\n${String(e.message || e)}`);
    }

    return;
  }

  if (info.menuItemId === "check-photo") {
    const srcUrl = String(info.srcUrl || "").trim();
    if (!srcUrl) {
      await showAlert(tabId, "No image URL found.");
      return;
    }

    try {
      let imageBase64;
      if (srcUrl.startsWith("data:")) {
        imageBase64 = stripDataUrlPrefix(srcUrl);
      } else {
        imageBase64 = await fetchImageAsBase64(srcUrl);
      }
      await runPhotoSearchWithImageBase64(tabId, imageBase64, srcUrl);
    } catch (e) {
      await showAlert(tabId, `Error in photo search:\n${String(e.message || e)}`);
    }

    return;
  }

  if (info.menuItemId !== "check-name") return;

  const name = normalizePersian((info.selectionText || "").trim());
  if (!name) return;

  try {
    // Get API key, ask on first run if empty
    let apiKey = await getApiKeyFromStorage();
    if (!apiKey) {
      apiKey = await promptForApiKey(tabId);
      if (!apiKey) {
        await showAlert(tabId, "API key is required.");
        return;
      }
      await setApiKeyToStorage(apiKey);
    }

    const form = new FormData();
    form.append("name", name);
    form.append("apikey", apiKey);

    const res = await fetch("https://witness.report/api/api.php", {
      method: "POST",
      body: form,
    });

    const raw = await res.text();

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error(`Response not JSON. HTTP ${res.status}\n${raw.slice(0, 500)}`);
    }

    // Check for invalid API key BEFORE checking res.ok
    if (parsed && parsed.error) {
      const err = String(parsed.error);
      if (err.toLowerCase().includes("invalid api key")) {
        await setApiKeyToStorage("");
        await showAlert(tabId, "Invalid API key. Please enter a new one.");
        
        // Prompt for new API key
        const newApiKey = await promptForApiKey(tabId);
        if (!newApiKey) {
          await showAlert(tabId, "API key is required.");
          return;
        }
        await setApiKeyToStorage(newApiKey);
        
        // Retry the request with new API key
        const retryForm = new FormData();
        retryForm.append("name", name);
        retryForm.append("apikey", newApiKey);
        
        const retryRes = await fetch("https://witness.report/api/api.php", {
          method: "POST",
          body: retryForm,
        });
        
        const retryRaw = await retryRes.text();
        try {
          parsed = JSON.parse(retryRaw);
        } catch {
          throw new Error(`Response not JSON. HTTP ${retryRes.status}\n${retryRaw.slice(0, 500)}`);
        }
        
        // Check for invalid key again in retry response
        if (parsed && parsed.error && String(parsed.error).toLowerCase().includes("invalid api key")) {
          await setApiKeyToStorage("");
          throw new Error(`Server error: Invalid API key`);
        }
        
        if (!retryRes.ok && (!parsed || !parsed.error)) {
          throw new Error(`HTTP ${retryRes.status}\n${retryRaw.slice(0, 500)}`);
        }
        
        if (parsed && parsed.error) {
          throw new Error(`Server error: ${String(parsed.error)}`);
        }
      } else {
        throw new Error(`Server error: ${err}`);
      }
    }

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}\n${raw.slice(0, 500)}`);
    }

    const existVal = parsed.exist ?? parsed.exists;
    const exists =
      existVal === "1" ||
      existVal === 1 ||
      existVal === true ||
      String(existVal).toLowerCase() === "true";

    // Build popup HTML with clickable links
    let html = `
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Witness Report Search</title>
        </head>
        <body style="font-family:sans-serif; padding:14px; line-height:1.45;">
          <h2 style="margin:0 0 10px 0;">Witness Report Search</h2>
    `;

    if (exists && parsed.matches && parsed.matches.length > 0) {
      const count = parsed.count || parsed.matches.length;

      html += `
        <div style="margin-bottom:10px;">
          <div style="font-size:16px; font-weight:700;">
            ✅ FOUND ${count} MATCH${count > 1 ? "ES" : ""}
          </div>
          <div style="margin-top:6px; color:#444;">
            Search: <b>${escapeHtml(name)}</b>
          </div>
        </div>
        <hr />
      `;

      parsed.matches.forEach((match, index) => {
        const fullName = escapeHtml(match.fullName);
        const isDeleted = escapeHtml(match.isDeleted);
        const updated = escapeHtml(match.updated);
        const city = escapeHtml(match.city ?? "");
        const link = String(match.link ?? "").trim();
        const thumbnail = String(match.thumbnail ?? "").trim();
        const detentionStatus = escapeHtml(match.detentionStatus ?? "");
        const age = escapeHtml(match.age ?? "");

        html += `
          <div style="margin:10px 0; display:flex; gap:12px;">
        `;

        if (thumbnail) {
          html += `
            <div style="flex-shrink:0;">
              <img src="${escapeHtml(thumbnail)}" alt="Photo" style="width:80px; height:80px; object-fit:cover; border-radius:4px; border:1px solid #ddd;" />
            </div>
          `;
        }

        html += `
            <div style="flex:1;">
              <div style="font-weight:700;">${index + 1}. ${fullName}</div>
              <div style="color:${isDeleted === '1' ? 'red' : 'green'}; font-weight:600;">
          ${isDeleted === '1' ? 'Deleted' : 'Active'} ${detentionStatus ? `[${detentionStatus}]` : ''}
              </div>
              <div>Updated: ${updated}</div>
              ${city ? `<div>City: ${city}</div>` : ''}
              ${age && age !== '0' ? `<div>Age: ${age}</div>` : ''}
              
        `;
        if (link) {
          const linkForCopy = link.replace(/'/g, "\\'").replace(/\\/g, "\\\\");
          html += `<div>
            <a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">link</a>
          </div>`;
        }

        html += `
            </div>
          </div>
          <hr />
        `;
      });
    } else {
      const nameForCopy = name.replace(/'/g, "\\'").replace(/\\/g, "\\\\");
      const googleSearchUrl = `https://www.google.com/search?q=${encodeURIComponent(name)}`;
      html += `
        <div style="font-size:16px; font-weight:700;">❌ NOT FOUND</div>
        <div style="margin-top:6px;">Name: <b>${escapeHtml(name)}</b></div>
        <div style="margin-top:12px;">
          <a href="${escapeHtml(googleSearchUrl)}" target="_blank" rel="noopener noreferrer" style="padding:8px 16px; border:1px solid #4285f4; border-radius:4px; background:#4285f4; color:white; text-decoration:none; display:inline-block; font-size:14px;">🔍 Search on Google</a>
        </div>
      `;
    }

    html += `

        </body>
      </html>
    `;

    await showPopup(tabId, html);
  } catch (e) {
    await showAlert(tabId, `Error checking name:\n${String(e.message || e)}`);
  }
});

chrome.runtime.onMessage.addListener((message, sender) => {
  const action = message && message.action;
  if (!message || (action !== "photo-crop-selection" && action !== "photo-crop-save")) {
    return;
  }

  const tabId = sender && sender.tab && sender.tab.id;
  if (!tabId) {
    return;
  }

  (async () => {
    try {
      const srcUrl = String(message.srcUrl || "").trim();
      if (!srcUrl) {
        throw new Error("No image source was provided for crop action.");
      }

      const imageBase64 = await cropImageByRatiosToBase64(srcUrl, message.crop);
      if (action === "photo-crop-selection") {
        const previewUrl = `data:image/jpeg;base64,${imageBase64}`;
        await runPhotoSearchWithImageBase64(tabId, imageBase64, previewUrl);
      } else {
        const dataUrl = `data:image/jpeg;base64,${imageBase64}`;
        const filename = buildCroppedFilename();
        await downloadDataUrl(dataUrl, filename);
      }
    } catch (e) {
      const label = action === "photo-crop-save" ? "save" : "search";
      await showAlert(tabId, `Error in cropped photo ${label}:\n${String(e.message || e)}`);
    }
  })();

  return true;
});
