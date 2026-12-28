(function () {
  const html = document.documentElement;
  const audio = document.getElementById("audio-player");
  const playerHeading = document.getElementById("player-heading");
  const chapterList = document.getElementById("chapter-list");
  const btnPlay = document.getElementById("btn-play");
  const btnBack = document.getElementById("btn-back");
  const btnFwd = document.getElementById("btn-fwd");
  const btnDl = document.getElementById("btn-player-download");
  const speedSelect = document.getElementById("speed-select");
  const statusEl = document.getElementById("player-status");
  const tabStatusEl = document.getElementById("tab-status");
  const themeBtn = document.getElementById("theme-toggle");
  const copyRssBtn = document.getElementById("copy-rss");

  let catalogEpisodes = [];

  function announce(msg) { if (statusEl) statusEl.textContent = msg; }
  function announceTab(msg) { if (tabStatusEl) tabStatusEl.textContent = msg; }
  function fmtTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
  }

  // Accessible Series Tabs (Reiter 1 & Reiter 2)
  const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
  function activateTab(tab) {
    tabs.forEach((t) => {
      const active = t === tab;
      t.setAttribute("aria-selected", String(active));
      const panel = document.getElementById(t.getAttribute("aria-controls"));
      if (panel) panel.hidden = !active;
    });
    announceTab("Gewechselt zu " + tab.textContent.trim());
    try { localStorage.setItem("lauju_active_tab", tab.id); } catch (_) {}
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => activateTab(tab));
    tab.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight") { const n = tabs[(i + 1) % tabs.length]; n.focus(); activateTab(n); }
      if (e.key === "ArrowLeft") { const p = tabs[(i - 1 + tabs.length) % tabs.length]; p.focus(); activateTab(p); }
    });
  });
  try {
    const savedTab = localStorage.getItem("lauju_active_tab");
    if (savedTab) { const t = document.getElementById(savedTab); if (t) activateTab(t); }
  } catch (_) {}

  document.querySelectorAll("[data-set-font]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const size = btn.getAttribute("data-set-font");
      html.setAttribute("data-font", size);
      document.querySelectorAll("[data-set-font]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      try { localStorage.setItem("astraea_font", size); } catch (_) {}
    });
  });

  if (themeBtn) {
    themeBtn.addEventListener("click", () => {
      const next = html.getAttribute("data-theme") === "dark" ? "light" : "dark";
      html.setAttribute("data-theme", next);
      themeBtn.setAttribute("aria-pressed", String(next === "light"));
      themeBtn.textContent = next === "light" ? "Weltraum-Dunkel" : "Heller Kontrast";
      try { localStorage.setItem("astraea_theme", next); } catch (_) {}
    });
  }

  try {
    const sf = localStorage.getItem("astraea_font");
    if (sf) { const b = document.querySelector(`[data-set-font="${sf}"]`); if (b) b.click(); }
    if (localStorage.getItem("astraea_theme") === "light" && themeBtn) themeBtn.click();
  } catch (_) {}

  function bindChapterButtons() {
    document.querySelectorAll(".chapter-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sec = parseFloat(btn.getAttribute("data-time") || "0");
        const title = btn.getAttribute("data-title") || "";
        if (audio) {
          audio.currentTime = sec;
          audio.play().catch(() => {});
          announce("Springe zu " + title + " (" + fmtTime(sec) + ")");
        }
      });
    });
  }

  function renderChapters(ep) {
    if (!chapterList || !ep) return;
    chapterList.innerHTML = "";
    (ep.chapters || []).forEach((ch) => {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chapter-btn";
      b.setAttribute("data-time", String(ch.start_sec || 0));
      b.setAttribute("data-title", ch.title || "");
      const s1 = document.createElement("span");
      s1.textContent = ch.title || "";
      const s2 = document.createElement("span");
      s2.className = "chapter-time";
      s2.textContent = fmtTime(ch.start_sec || 0);
      b.appendChild(s1);
      b.appendChild(s2);
      li.appendChild(b);
      chapterList.appendChild(li);
    });
    bindChapterButtons();
  }

  const OFFLINE_CACHE = "lauju-web-offline-v1";
  let currentEpIdx = 0;
  let activeBlobUrl = null;
  let offlineUrls = new Set();
  const btnRestart = document.getElementById("btn-restart");
  const btnPlayerOffline = document.getElementById("btn-player-offline");
  let isSelectingEp = false;

  function syncWebPlayButtons() {
    const isPlaying = !!(audio && !audio.paused && !audio.ended && audio.src);
    const activeEp = catalogEpisodes[currentEpIdx];
    const activeSeries = activeEp ? (activeEp.series_id || "sternenarche") : "";
    if (btnPlay) {
      btnPlay.textContent = isPlaying ? "Pause" : "Abspielen";
      btnPlay.setAttribute("aria-pressed", String(isPlaying));
    }
    document.querySelectorAll(".btn-select-ep").forEach((b) => {
      const idx = parseInt(b.getAttribute("data-ep-index") || "-1", 10);
      if (idx === currentEpIdx && isPlaying) {
        b.textContent = "Pause";
        b.setAttribute("aria-pressed", "true");
      } else if (idx === currentEpIdx && audio && audio.src && !audio.ended && audio.currentTime > 0) {
        b.textContent = "Fortsetzen";
        b.setAttribute("aria-pressed", "false");
      } else {
        b.textContent = "Abspielen";
        b.setAttribute("aria-pressed", "false");
      }
    });
    document.querySelectorAll(".btn-play-season").forEach((b) => {
      const s = b.getAttribute("data-series") || "sternenarche";
      if (isPlaying && s === activeSeries) {
        b.textContent = "Ganze Staffel pausieren";
        b.setAttribute("aria-pressed", "true");
      } else {
        b.textContent = "Ganze Staffel abspielen (fortsetzen)";
        b.setAttribute("aria-pressed", "false");
      }
    });
  }

  function getSavedPos(epId) {
    if (!epId) return 0;
    try { const v = parseFloat(localStorage.getItem("lw_pos_" + epId) || "0"); return (!isNaN(v) && v > 0) ? v : 0; } catch (_) { return 0; }
  }
  function savePos(ep, force) {
    if (!ep || !audio || !ep.id) return;
    const cur = Math.floor(audio.currentTime || 0);
    if (cur < 2 && getSavedPos(ep.id) > 5) return;
    try {
      localStorage.setItem("lw_pos_" + ep.id, String(cur));
      localStorage.setItem("lw_last_" + (ep.series_id || "sternenarche"), ep.id);
    } catch (_) {}
  }

  async function refreshOffline() {
    offlineUrls = new Set();
    if ("caches" in window) {
      try {
        const cache = await caches.open(OFFLINE_CACHE);
        (await cache.keys()).forEach((r) => offlineUrls.add(r.url));
      } catch (_) {}
    }
    document.querySelectorAll(".btn-offline-ep").forEach((b) => {
      const ep = catalogEpisodes[parseInt(b.getAttribute("data-ep-index") || "0", 10)];
      if (ep) b.textContent = offlineUrls.has(ep.audio_url) ? "Offline gespeichert (Löschen)" : "Offline speichern";
    });
    const curEp = catalogEpisodes[currentEpIdx];
    if (btnPlayerOffline && curEp) btnPlayerOffline.textContent = offlineUrls.has(curEp.audio_url) ? "Offline gespeichert (Löschen)" : "Offline speichern";
  }

  async function toggleOffline(ep) {
    if (!ep || !ep.audio_url || !("caches" in window)) { announce("Offline-Speicher wird von diesem Browser nicht unterstützt."); return; }
    try {
      const cache = await caches.open(OFFLINE_CACHE);
      if (offlineUrls.has(ep.audio_url)) {
        await cache.delete(ep.audio_url);
        await refreshOffline();
        announce("Aus Offline-Speicher entfernt: " + ep.title);
      } else {
        announce("Speichere offline: " + ep.title + " …");
        const resp = await fetch(ep.audio_url);
        if (!resp.ok) throw new Error("HTTP " + resp.status);
        await cache.put(ep.audio_url, resp.clone());
        await refreshOffline();
        announce("Offline gespeichert: " + ep.title);
      }
    } catch (_) { announce("Offline-Speichern fehlgeschlagen – bitte Internet prüfen."); }
  }

  async function selectEpisode(idx, autoplay) {
    const ep = catalogEpisodes[idx];
    if (!ep || !audio || isSelectingEp) return;
    if (idx === currentEpIdx && audio.getAttribute("data-loaded-id") === ep.id && audio.src) {
      if (autoplay) {
        if (audio.paused) audio.play().catch(() => {});
        else audio.pause();
      }
      syncWebPlayButtons();
      return;
    }
    isSelectingEp = true;
    try {
    currentEpIdx = idx;
    if (playerHeading) playerHeading.textContent = "Hörspiel-Player – " + ep.title;
    const pc = document.getElementById("player-cover");
    if (pc) pc.src = ep.cover_rel || ep.cover_url || "img/cover-ep1.jpg";
    if (activeBlobUrl) { try { URL.revokeObjectURL(activeBlobUrl); } catch (_) {} activeBlobUrl = null; }
    let srcToPlay = ep.audio_url || ep.audio_rel;
    if ("caches" in window) {
      try {
        const cache = await caches.open(OFFLINE_CACHE);
        const match = await cache.match(ep.audio_url);
        if (match) { activeBlobUrl = URL.createObjectURL(await match.blob()); srcToPlay = activeBlobUrl; }
      } catch (_) {}
    }
    const savedPos = getSavedPos(ep.id);
    const resumeNeeded = savedPos > 5 && (!ep.duration_sec || savedPos < ep.duration_sec - 15);
    audio.setAttribute("data-loaded-id", ep.id || "");
    audio.src = srcToPlay;
    audio.load();
    if (resumeNeeded) {
      audio.addEventListener("loadedmetadata", () => { try { audio.currentTime = savedPos; } catch (_) {} }, { once: true });
    }
    renderChapters(ep);
    refreshOffline();
    document.getElementById("player")?.scrollIntoView({ behavior: "smooth", block: "start" });
    if (autoplay) audio.play().catch(() => {});
    updateWebMediaSession(ep);
    syncWebPlayButtons();
    announce(resumeNeeded ? ("Setze fort bei " + fmtTime(savedPos) + " Min.: " + ep.title) : ("Geladen: " + ep.title));
    } finally {
      isSelectingEp = false;
    }
  }

  function updateWebMediaSession(ep) {
    if (!("mediaSession" in navigator) || !ep) return;
    try {
      const coverAbs = new URL(ep.cover_rel || ep.cover_url || "img/cover-ep1.jpg", window.location.href).href;
      navigator.mediaSession.metadata = new MediaMetadata({
        title: ep.title || "Laujus Hörspiele",
        artist: "Lauju",
        album: ep.series || "Laujus Hörspiele",
        artwork: [
          { src: coverAbs, sizes: "512x512", type: "image/jpeg" },
          { src: coverAbs, sizes: "1376x768", type: "image/jpeg" }
        ]
      });
      navigator.mediaSession.setActionHandler("play", () => { if (audio) audio.play().catch(() => {}); });
      navigator.mediaSession.setActionHandler("pause", () => { if (audio) audio.pause(); });
      navigator.mediaSession.setActionHandler("stop", () => { if (audio) audio.pause(); });
      navigator.mediaSession.setActionHandler("seekbackward", (d) => {
        if (audio) audio.currentTime = Math.max(0, audio.currentTime - (d?.seekOffset || 15));
      });
      navigator.mediaSession.setActionHandler("seekforward", (d) => {
        if (audio) audio.currentTime = Math.min(audio.duration || audio.currentTime + 15, audio.currentTime + (d?.seekOffset || 15));
      });
      navigator.mediaSession.setActionHandler("seekto", (d) => {
        if (audio && typeof d?.seekTime === "number") audio.currentTime = d.seekTime;
      });
      navigator.mediaSession.setActionHandler("previoustrack", () => {
        if (currentEpIdx > 0) selectEpisode(currentEpIdx - 1, true);
      });
      navigator.mediaSession.setActionHandler("nexttrack", () => {
        if (currentEpIdx < catalogEpisodes.length - 1) selectEpisode(currentEpIdx + 1, true);
      });
    } catch (_) {}
  }

  function updateWebPositionState() {
    if (!("mediaSession" in navigator) || !audio || !audio.duration || !isFinite(audio.duration)) return;
    try {
      navigator.mediaSession.setPositionState({
        duration: audio.duration,
        playbackRate: audio.playbackRate || 1.0,
        position: Math.min(audio.duration, Math.max(0, audio.currentTime || 0))
      });
    } catch (_) {}
  }

  fetch("episodes.json?t=" + Date.now()).then((r) => r.json()).then((d) => {
    catalogEpisodes = d.episodes || [];
    if (catalogEpisodes.length > 0) renderChapters(catalogEpisodes[0]);
    refreshOffline();
  }).catch(() => {});

  document.querySelectorAll(".btn-select-ep").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = parseInt(btn.getAttribute("data-ep-index") || "0", 10);
      selectEpisode(idx, true);
    });
  });
  document.querySelectorAll(".btn-offline-ep").forEach((btn) => {
    btn.addEventListener("click", () => {
      const ep = catalogEpisodes[parseInt(btn.getAttribute("data-ep-index") || "0", 10)];
      if (ep) toggleOffline(ep);
    });
  });
  if (btnPlayerOffline) btnPlayerOffline.addEventListener("click", () => { if (catalogEpisodes[currentEpIdx]) toggleOffline(catalogEpisodes[currentEpIdx]); });
  document.querySelectorAll(".btn-play-season").forEach((btn) => {
    btn.addEventListener("click", () => {
      const series = btn.getAttribute("data-series") || "sternenarche";
      const curEp = catalogEpisodes[currentEpIdx];
      if (audio && !audio.paused && !audio.ended && curEp && (curEp.series_id || "sternenarche") === series) {
        audio.pause();
        syncWebPlayButtons();
        return;
      }
      const indices = [];
      catalogEpisodes.forEach((e, i) => { if ((e.series_id || "sternenarche") === series) indices.push(i); });
      if (!indices.length) return;
      let target = indices[0];
      try {
        const lastId = localStorage.getItem("lw_last_" + series) || "";
        const found = indices.find((i) => catalogEpisodes[i].id === lastId && getSavedPos(lastId) > 5);
        if (found !== undefined) { target = found; }
        else {
          for (let k = indices.length - 1; k >= 0; k--) {
            if (getSavedPos(catalogEpisodes[indices[k]].id) > 5) { target = indices[k]; break; }
          }
        }
      } catch (_) {}
      selectEpisode(target, true);
    });
  });

  if (audio && btnPlay) {
    let reconnectRetries = 0;
    btnPlay.addEventListener("click", () => { audio.paused ? audio.play().catch(() => {}) : audio.pause(); });
    audio.addEventListener("play", () => {
      syncWebPlayButtons();
      updateWebMediaSession(catalogEpisodes[currentEpIdx]);
      if ("mediaSession" in navigator) { try { navigator.mediaSession.playbackState = "playing"; } catch (_) {} }
      announce("Wiedergabe gestartet bei " + fmtTime(audio.currentTime));
    });
    audio.addEventListener("playing", () => {
      reconnectRetries = 0;
      syncWebPlayButtons();
      if ("mediaSession" in navigator) { try { navigator.mediaSession.playbackState = "playing"; } catch (_) {} }
      updateWebPositionState();
    });
    audio.addEventListener("pause", () => {
      syncWebPlayButtons();
      if ("mediaSession" in navigator) { try { navigator.mediaSession.playbackState = "paused"; } catch (_) {} }
      savePos(catalogEpisodes[currentEpIdx], true);
      announce("Pausiert bei " + fmtTime(audio.currentTime));
    });
    audio.addEventListener("loadedmetadata", () => updateWebPositionState());
    audio.addEventListener("timeupdate", () => { savePos(catalogEpisodes[currentEpIdx], false); updateWebPositionState(); });
    audio.addEventListener("ended", () => {
      const cur = catalogEpisodes[currentEpIdx];
      if (cur && cur.id) { try { localStorage.removeItem("lw_pos_" + cur.id); } catch (_) {} }
      const next = catalogEpisodes[currentEpIdx + 1];
      if (next && cur && next.series_id === cur.series_id) {
        selectEpisode(currentEpIdx + 1, true);
      } else {
        announce("Alle Folgen dieser Reihe abgespielt.");
      }
    });
    audio.addEventListener("error", () => {
      const ep = catalogEpisodes[currentEpIdx];
      if (!ep || reconnectRetries >= 5) return;
      const resumeAt = Math.max(audio.currentTime || 0, getSavedPos(ep.id));
      reconnectRetries++;
      announce("Verbindung kurz unterbrochen – verbinde bei " + fmtTime(resumeAt) + " Min. neu…");
      const baseSrc = (ep.audio_url || ep.audio_rel).split("?")[0];
      setTimeout(() => {
        audio.src = baseSrc + "?r=" + Date.now();
        audio.load();
        audio.addEventListener("loadedmetadata", () => { try { audio.currentTime = resumeAt; } catch (_) {} audio.play().catch(() => {}); }, { once: true });
      }, 900);
    });
  }
  if (audio && btnRestart) {
    btnRestart.addEventListener("click", () => {
      const cur = catalogEpisodes[currentEpIdx];
      if (cur && cur.id) { try { localStorage.removeItem("lw_pos_" + cur.id); } catch (_) {} }
      audio.currentTime = 0;
      audio.play().catch(() => {});
      announce("An den Anfang gesprungen (00:00).");
    });
  }
  if (audio && btnBack) btnBack.addEventListener("click", () => { audio.currentTime = Math.max(0, audio.currentTime - 15); announce("15 Sekunden zurück: " + fmtTime(audio.currentTime)); });
  if (audio && btnFwd) btnFwd.addEventListener("click", () => { audio.currentTime = Math.min(audio.duration || audio.currentTime + 15, audio.currentTime + 15); announce("15 Sekunden vor: " + fmtTime(audio.currentTime)); });
  if (audio && speedSelect) speedSelect.addEventListener("change", () => { audio.playbackRate = parseFloat(speedSelect.value) || 1.0; announce("Geschwindigkeit: " + speedSelect.value + "x"); });

  // Accessible Volume Control (Slider + -10% / +10% / Mute + localStorage)
  const volSlider = document.getElementById("volume-slider");
  const volVal = document.getElementById("volume-val");
  const btnVolDown = document.getElementById("btn-vol-down");
  const btnVolUp = document.getElementById("btn-vol-up");
  const btnMute = document.getElementById("btn-mute");
  function applyVolume(pct, quiet) {
    const p = Math.max(0, Math.min(100, Math.round(pct)));
    if (audio) { audio.volume = p / 100; if (p > 0) audio.muted = false; }
    if (volSlider) volSlider.value = String(p);
    if (volVal) volVal.textContent = p + " %";
    if (btnMute) { btnMute.setAttribute("aria-pressed", String(p === 0 || (audio && audio.muted))); btnMute.textContent = (p === 0 || (audio && audio.muted)) ? "Ton an" : "Stumm"; }
    try { localStorage.setItem("lauju_volume", String(p)); } catch (_) {}
    if (!quiet) announce("Lautstärke: " + p + " Prozent");
  }
  try { const sv = localStorage.getItem("lauju_volume"); if (sv !== null) applyVolume(parseInt(sv, 10), true); } catch (_) {}
  if (volSlider) volSlider.addEventListener("input", () => applyVolume(parseInt(volSlider.value, 10), false));
  if (btnVolDown) btnVolDown.addEventListener("click", () => applyVolume((volSlider ? parseInt(volSlider.value, 10) : 100) - 10, false));
  if (btnVolUp) btnVolUp.addEventListener("click", () => applyVolume((volSlider ? parseInt(volSlider.value, 10) : 100) + 10, false));
  if (btnMute && audio) {
    btnMute.addEventListener("click", () => {
      audio.muted = !audio.muted;
      btnMute.setAttribute("aria-pressed", String(audio.muted));
      btnMute.textContent = audio.muted ? "Ton an" : "Stumm";
      announce(audio.muted ? "Ton stummgeschaltet." : "Ton wieder an (" + Math.round(audio.volume * 100) + " Prozent).");
    });
  }

  // Accessible Season Filter (Staffel 1 / Staffel 2 / Alle) per Series
  document.querySelectorAll(".season-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const series = btn.getAttribute("data-series") || "sternenarche";
      const season = btn.getAttribute("data-season") || "all";
      document.querySelectorAll('.season-btn[data-series="' + series + '"]').forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      const grid = document.getElementById("grid-" + series);
      if (!grid) return;
      let shown = 0;
      grid.querySelectorAll(".episode-select-card").forEach((card) => {
        const match = (season === "all" || card.getAttribute("data-season") === season);
        card.hidden = !match;
        if (match) shown++;
      });
      announceTab(season === "all" ? ("Alle Staffeln angezeigt (" + shown + " Folgen).") : ("Staffel " + season + " ausgewählt (" + shown + " Folgen)."));
    });
  });

  if (copyRssBtn) {
    copyRssBtn.addEventListener("click", async () => {
      const url = document.getElementById("rss-url")?.textContent?.trim() || "";
      try {
        await navigator.clipboard.writeText(url);
        copyRssBtn.textContent = "Kopiert!";
        announce("Podcast-RSS-Link kopiert.");
        setTimeout(() => { copyRssBtn.textContent = "RSS-Link kopieren"; }, 2500);
      } catch (_) {}
    });
  }

  // Sleep Timer + Keyboard Shortcuts on Website
  const sleepSel = document.getElementById("sleep-timer-select");
  const sleepStat = document.getElementById("sleep-timer-status");
  let webSleepEnd = 0, webSleepInt = null, webFadeVol = null;
  if (sleepSel) {
    sleepSel.addEventListener("change", () => {
      if (webSleepInt) { clearInterval(webSleepInt); webSleepInt = null; }
      if (webFadeVol !== null && audio) { audio.volume = webFadeVol; webFadeVol = null; }
      const mins = parseInt(sleepSel.value, 10) || 0;
      if (!mins) { if (sleepStat) sleepStat.textContent = ""; announce("Einschlaf-Timer aus."); return; }
      webSleepEnd = Date.now() + mins * 60000;
      if (sleepStat) sleepStat.textContent = "Noch " + mins + " Min.";
      announce("Einschlaf-Timer: " + mins + " Minuten.");
      webSleepInt = setInterval(() => {
        const rem = webSleepEnd - Date.now();
        if (rem <= 0) {
          if (audio) audio.pause();
          clearInterval(webSleepInt); webSleepInt = null;
          if (webFadeVol !== null && audio) { audio.volume = webFadeVol; webFadeVol = null; }
          if (sleepSel) sleepSel.value = "0";
          if (sleepStat) sleepStat.textContent = "";
          announce("Einschlaf-Timer abgelaufen – pausiert.");
          return;
        }
        if (rem <= 10000 && audio && !audio.paused) {
          if (webFadeVol === null) webFadeVol = audio.volume;
          audio.volume = Math.max(0.02, webFadeVol * (rem / 10000));
        }
        if (sleepStat) sleepStat.textContent = "Noch " + fmtTime(Math.ceil(rem / 1000)) + " Min.";
      }, 1000);
    });
  }
  document.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : "";
    if (tag === "input" || tag === "textarea" || tag === "select" || tag === "button" || tag === "a") return;
    if (!audio || !audio.src) return;
    if (e.code === "Space") { e.preventDefault(); audio.paused ? audio.play().catch(() => {}) : audio.pause(); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); audio.currentTime = Math.max(0, audio.currentTime - 15); }
    else if (e.key === "ArrowRight") { e.preventDefault(); audio.currentTime = Math.min(audio.duration || audio.currentTime + 15, audio.currentTime + 15); }
    else if (e.key === "ArrowUp") { e.preventDefault(); applyVolume((volSlider ? parseInt(volSlider.value, 10) : 100) + 5, false); }
    else if (e.key === "ArrowDown") { e.preventDefault(); applyVolume((volSlider ? parseInt(volSlider.value, 10) : 100) - 5, false); }
    else if (e.key === "m" || e.key === "M") { if (btnMute) btnMute.click(); }
  });

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
