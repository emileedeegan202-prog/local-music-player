import {
  appendUniqueTracksFromFiles,
  createPlayerState,
  filterTracks,
  formatDuration,
  sortTracks,
} from "./player-state.js";
import {
  clearStoredTracks,
  deleteStoredTrack,
  getStorageSummary,
  loadPreferences,
  loadStoredTracks,
  savePreferences,
  saveStoredTracks,
} from "./track-storage.js";

const audio = document.querySelector("#audio");
const fileInput = document.querySelector("#file-input");
const searchInput = document.querySelector("#search-input");
const sortSelect = document.querySelector("#sort-select");
const selectAll = document.querySelector("#select-all");
const deleteSelectedButton = document.querySelector("#delete-selected-button");
const clearLibraryButton = document.querySelector("#clear-library-button");
const storageSummary = document.querySelector("#storage-summary");
const trackList = document.querySelector("#track-list");
const emptyState = document.querySelector("#empty-state");
const notice = document.querySelector("#notice");
const importDebug = document.querySelector("#import-debug");
const trackCount = document.querySelector("#track-count");
const currentTitle = document.querySelector("#current-title");
const currentMeta = document.querySelector("#current-meta");
const currentTime = document.querySelector("#current-time");
const duration = document.querySelector("#duration");
const progress = document.querySelector("#progress");
const playButton = document.querySelector("#play-button");
const previousButton = document.querySelector("#previous-button");
const nextButton = document.querySelector("#next-button");
const playMode = document.querySelector("#play-mode");
const volume = document.querySelector("#volume");
const miniCurrentTitle = document.querySelector("#mini-current-title");
const miniCurrentMeta = document.querySelector("#mini-current-meta");
const miniCurrentTime = document.querySelector("#mini-current-time");
const miniDuration = document.querySelector("#mini-duration");
const miniProgress = document.querySelector("#mini-progress");
const miniPlayButton = document.querySelector("#mini-play-button");
const miniPreviousButton = document.querySelector("#mini-previous-button");
const miniNextButton = document.querySelector("#mini-next-button");
const openImmersiveButton = document.querySelector("#open-immersive-button");
const immersivePlayer = document.querySelector("#immersive-player");
const immersiveTitle = document.querySelector("#immersive-title");
const immersiveMeta = document.querySelector("#immersive-meta");
const exitImmersiveButton = document.querySelector("#exit-immersive-button");
const dropOverlay = document.querySelector("#drop-overlay");
const confirmModal = document.querySelector("#confirm-modal");
const confirmMessage = document.querySelector("#confirm-message");
const confirmOkButton = document.querySelector("#confirm-ok-button");
const confirmCancelButton = document.querySelector("#confirm-cancel-button");

const player = createPlayerState();
const objectUrls = new Set();
const selectedTrackIds = new Set();
let tracks = [];
let isSeeking = false;
let isImporting = false;
let pendingConfirmResolve = null;
let immersiveDismissed = false;
let lastFileSelectionKey = "";

const preferences = {
  volume: 0.8,
  playMode: "sequence",
  sortMode: "added",
  currentTrackId: "",
  currentTime: 0,
  ...loadPreferences(),
};

audio.volume = Number(preferences.volume);
volume.value = String(audio.volume);
playMode.value = preferences.playMode;
sortSelect.value = preferences.sortMode;

function showNotice(message, type = "info") {
  notice.textContent = message;
  notice.dataset.type = type;
  notice.hidden = false;
  window.clearTimeout(showNotice.timer);
  showNotice.timer = window.setTimeout(() => {
    notice.hidden = true;
  }, 4200);
}

function showImportDebug(message) {
  importDebug.textContent = message;
  importDebug.hidden = false;
}

function askConfirm(message) {
  confirmMessage.textContent = message;
  confirmModal.hidden = false;
  confirmOkButton.focus();

  return new Promise((resolve) => {
    pendingConfirmResolve = resolve;
  });
}

function resolveConfirm(value) {
  confirmModal.hidden = true;
  if (!pendingConfirmResolve) return;
  pendingConfirmResolve(value);
  pendingConfirmResolve = null;
}

function persistPreferences(extra = {}) {
  const currentTrack = player.getCurrentTrack();
  savePreferences({
    volume: audio.volume,
    playMode: playMode.value,
    sortMode: sortSelect.value,
    currentTrackId: currentTrack?.id ?? preferences.currentTrackId ?? "",
    currentTime: Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
    ...extra,
  });
}

function revokeTrackUrl(track) {
  if (!track?.url || !objectUrls.has(track.url)) return;
  URL.revokeObjectURL(track.url);
  objectUrls.delete(track.url);
}

function revokeAllObjectUrls() {
  objectUrls.forEach((url) => URL.revokeObjectURL(url));
  objectUrls.clear();
}

function getPlayableFiles(files) {
  return Array.from(files).filter((file) =>
    file.type.startsWith("audio/") || /\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(file.name),
  );
}

function getVisibleTracks() {
  return sortTracks(filterTracks(tracks, searchInput.value), sortSelect.value);
}

function updateStorageSummary() {
  getStorageSummary()
    .then((summary) => {
      storageSummary.textContent = `本地存储：${summary.label} / ${summary.count} 首`;
    })
    .catch(() => {
      storageSummary.textContent = `当前列表：${tracks.length} 首`;
    });
}

function syncCurrentTrackToAudio(shouldPlay = true, restoreTime = 0) {
  const track = player.getCurrentTrack();
  if (!track) {
    audio.removeAttribute("src");
    audio.load();
    render();
    return;
  }

  if (audio.src !== track.url) {
    audio.src = track.url;
    audio.load();
  }

  if (restoreTime > 0) {
    audio.addEventListener(
      "loadedmetadata",
      () => {
        audio.currentTime = Math.min(restoreTime, audio.duration || restoreTime);
      },
      { once: true },
    );
  }

  render();

  if (shouldPlay) {
    audio.play().catch(() => {
      player.setPlaying(false);
      showNotice("该文件格式暂不支持或文件不可播放，可以跳过继续听其他歌曲。", "error");
      render();
    });
  }
}

function renderTrackList() {
  const visibleTracks = getVisibleTracks();
  const currentTrack = player.getCurrentTrack();

  trackList.innerHTML = "";
  emptyState.hidden = tracks.length > 0;
  trackList.hidden = tracks.length === 0;
  trackCount.textContent = `${tracks.length} 首`;
  clearLibraryButton.disabled = tracks.length === 0;
  deleteSelectedButton.disabled = selectedTrackIds.size === 0;
  selectAll.checked = tracks.length > 0 && visibleTracks.every((track) => selectedTrackIds.has(track.id));
  selectAll.indeterminate =
    visibleTracks.some((track) => selectedTrackIds.has(track.id)) && !selectAll.checked;

  if (tracks.length > 0 && visibleTracks.length === 0) {
    const item = document.createElement("li");
    item.className = "no-result";
    item.textContent = "没有找到匹配的歌曲";
    trackList.append(item);
    return;
  }

  visibleTracks.forEach((track, visibleIndex) => {
    const item = document.createElement("li");
    const isCurrent = currentTrack?.id === track.id;
    item.className = `track-item${isCurrent ? " is-current" : ""}${track.unsupported ? " is-unsupported" : ""}`;
    item.dataset.trackId = track.id;

    const checkbox = document.createElement("input");
    checkbox.className = "track-select";
    checkbox.type = "checkbox";
    checkbox.checked = selectedTrackIds.has(track.id);
    checkbox.setAttribute("aria-label", `选择 ${track.title}`);

    const order = document.createElement("span");
    order.className = "track-order";
    order.textContent = String(visibleIndex + 1).padStart(2, "0");

    const info = document.createElement("button");
    info.className = "track-info";
    info.type = "button";
    info.disabled = track.unsupported;
    info.innerHTML = `
      <span class="track-title"></span>
      <span class="track-file"></span>
    `;
    info.querySelector(".track-title").textContent = track.title;
    info.querySelector(".track-file").textContent = track.unsupported
      ? "暂不支持的文件格式"
      : track.fileName;

    const time = document.createElement("span");
    time.className = "track-duration";
    time.textContent = track.duration ? formatDuration(track.duration) : "--:--";

    const deleteButton = document.createElement("button");
    deleteButton.className = "delete-button";
    deleteButton.type = "button";
    deleteButton.dataset.action = "delete-track";
    deleteButton.setAttribute("aria-label", `删除 ${track.title}`);
    deleteButton.textContent = "删除";

    item.append(checkbox, order, info, time, deleteButton);
    trackList.append(item);
  });
}

function renderPlayer() {
  const track = player.getCurrentTrack();
  const playing = player.isPlaying();
  const title = track?.title ?? "未选择歌曲";
  const meta = track
    ? `${track.fileName}${track.unsupported ? " · 暂不支持" : ""}`
    : "导入音乐后开始播放";

  document.body.classList.toggle("is-playing", playing);
  immersivePlayer.hidden = !playing || !track || immersiveDismissed;
  currentTitle.textContent = title;
  miniCurrentTitle.textContent = title;
  immersiveTitle.textContent = title;
  currentMeta.textContent = meta;
  miniCurrentMeta.textContent = meta;
  immersiveMeta.textContent = meta;
  playButton.textContent = playing ? "⏸" : "▶";
  miniPlayButton.textContent = playButton.textContent;
  playButton.disabled = !track || track.unsupported;
  miniPlayButton.disabled = playButton.disabled;
  previousButton.disabled = tracks.length === 0;
  nextButton.disabled = tracks.length === 0;
  miniPreviousButton.disabled = previousButton.disabled;
  miniNextButton.disabled = nextButton.disabled;
  openImmersiveButton.disabled = !track || track.unsupported;

  if (!track) {
    progress.value = "0";
    miniProgress.value = "0";
    currentTime.textContent = "0:00";
    miniCurrentTime.textContent = "0:00";
    duration.textContent = "0:00";
    miniDuration.textContent = "0:00";
  }
}

function render() {
  renderTrackList();
  renderPlayer();
}

async function appendTracks(files) {
  if (isImporting) {
    showNotice("上一批音乐还在导入，请稍等一下。");
    return;
  }

  const selectedFiles = Array.from(files ?? []);
  if (!selectedFiles.length) {
    return;
  }
  showImportDebug(`文件选择事件已触发，收到 ${selectedFiles.length} 个文件。`);

  const previewNames = selectedFiles
    .slice(0, 3)
    .map((file) => file.name)
    .join("、");
  showNotice(`已读取到 ${selectedFiles.length} 个文件：${previewNames}${selectedFiles.length > 3 ? "..." : ""}`);
  const playableFiles = getPlayableFiles(selectedFiles);
  showImportDebug(`收到 ${selectedFiles.length} 个文件，可导入 ${playableFiles.length} 首。`);
  if (!playableFiles.length) {
    showNotice("没有识别到可导入的音频文件，请选择 mp3、wav、ogg、m4a、flac 或 aac。", "error");
    return;
  }

  isImporting = true;
  fileInput.disabled = true;
  showNotice(`正在导入 ${playableFiles.length} 首音乐...`);

  let result = null;
  try {
    result = appendUniqueTracksFromFiles(tracks, playableFiles, (sourceFile) => {
      const url = URL.createObjectURL(sourceFile);
      objectUrls.add(url);
      return url;
    });
  } catch {
    showNotice("导入失败，请换一个音频文件再试。", "error");
    isImporting = false;
    fileInput.disabled = false;
    updateStorageSummary();
    return;
  }

  if (result.addedCount === 0) {
    showImportDebug(`收到 ${selectedFiles.length} 个文件，可导入 ${playableFiles.length} 首，新增 0 首，当前列表 ${tracks.length} 首。`);
    showNotice(`这些歌曲已经在列表中，已跳过 ${result.duplicateCount} 首重复歌曲。`, "error");
    isImporting = false;
    fileInput.disabled = false;
    updateStorageSummary();
    return;
  }

  tracks = result.tracks;
  player.setTracks(tracks);
  searchInput.value = "";
  render();
  syncCurrentTrackToAudio(false);
  showImportDebug(`收到 ${selectedFiles.length} 个文件，可导入 ${playableFiles.length} 首，新增 ${result.addedCount} 首，当前列表 ${tracks.length} 首。`);
  isImporting = false;
  fileInput.disabled = false;

  if (result.duplicateCount > 0 && result.addedCount > 0) {
    showNotice(`已导入 ${result.addedCount} 首，跳过 ${result.duplicateCount} 首重复歌曲。`);
  } else if (result.duplicateCount > 0) {
    showNotice(`这些歌曲已经在列表中，已跳过 ${result.duplicateCount} 首重复歌曲。`, "error");
  } else {
    showNotice(`已导入 ${result.addedCount} 首音乐，当前共 ${tracks.length} 首。`);
  }

  // 大体积音频写入浏览器本地库容易卡住导入；先保证歌曲立即进入当前列表。
  storageSummary.textContent = `正在保存：${tracks.length} 首`;
  saveStoredTracks(
    result.addedTracks.map((track, index) => ({
      track,
      file: result.addedFiles[index],
    })),
  )
    .then(updateStorageSummary)
    .catch(() => {
      showNotice("歌曲已加入当前列表，但本地记忆保存失败，刷新后可能需要重新导入。", "error");
      updateStorageSummary();
    });
}

async function deleteTracksByIds(trackIds, confirmMessageText) {
  const ids = Array.from(trackIds);
  if (!ids.length) return;
  if (!(await askConfirm(confirmMessageText))) return;

  const removingCurrent = ids.includes(player.getCurrentTrack()?.id);
  const removedTracks = player.removeTracks(ids).filter(Boolean);

  await Promise.allSettled(removedTracks.map((track) => deleteStoredTrack(track.storageKey)));
  removedTracks.forEach((track) => {
    revokeTrackUrl(track);
    selectedTrackIds.delete(track.id);
  });

  tracks = player.getTracks();
  if (removingCurrent) {
    audio.pause();
    audio.currentTime = 0;
    syncCurrentTrackToAudio(false);
  } else {
    render();
  }
  persistPreferences({ currentTrackId: player.getCurrentTrack()?.id ?? "", currentTime: 0 });
  updateStorageSummary();
  showNotice(`已删除 ${removedTracks.length} 首歌曲。`);
}

async function clearLibrary() {
  if (!tracks.length) return;
  const confirmed = await askConfirm("确定要清空当前播放列表吗？");
  if (!confirmed) return;

  await clearStoredTracks();
  revokeAllObjectUrls();
  tracks = [];
  selectedTrackIds.clear();
  player.setTracks([]);
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
  persistPreferences({ currentTrackId: "", currentTime: 0 });
  render();
  updateStorageSummary();
  showNotice("已清空曲库。");
}

function playSelectedTrack(trackId, restoreTime = 0) {
  const track = player.selectTrack(trackId);
  if (!track) return;
  if (track.unsupported) {
    showNotice("该文件格式暂不支持或文件不可播放，可以跳过继续听其他歌曲。", "error");
    return;
  }
  // 新播放或切歌时重新进入沉浸播放页；用户手动返回曲库后不反复弹出。
  immersiveDismissed = false;
  persistPreferences({ currentTrackId: track.id });
  syncCurrentTrackToAudio(true, restoreTime);
}

function playNextByMode() {
  const result = player.nextByMode(playMode.value);
  if (result === "ended" || result === "empty") {
    audio.pause();
    audio.currentTime = 0;
    render();
    persistPreferences({ currentTime: 0 });
    return;
  }
  immersiveDismissed = false;
  syncCurrentTrackToAudio(true);
}

function restoreSavedTracks() {
  loadStoredTracks((blob) => {
    const url = URL.createObjectURL(blob);
    objectUrls.add(url);
    return url;
  })
    .then((savedTracks) => {
      tracks = savedTracks;
      player.setTracks(tracks);
      if (preferences.currentTrackId && tracks.some((track) => track.id === preferences.currentTrackId)) {
        player.selectTrack(preferences.currentTrackId);
        player.setPlaying(false);
        syncCurrentTrackToAudio(false, Number(preferences.currentTime ?? 0));
      } else {
        render();
      }
      updateStorageSummary();
      if (tracks.length) showNotice(`已恢复 ${tracks.length} 首本地歌曲。`);
    })
    .catch(() => {
      updateStorageSummary();
      showNotice("读取本地记忆失败，可以重新导入音乐。", "error");
    });
}

function handleFileSelection(event) {
  const selectedFiles = Array.from(event.target.files ?? []);
  const selectionKey = selectedFiles.map((file) => `${file.name}:${file.size}:${file.lastModified}`).join("|");
  if (selectionKey && selectionKey === lastFileSelectionKey && isImporting) return;
  lastFileSelectionKey = selectionKey;
  fileInput.value = "";
  appendTracks(selectedFiles);
}

fileInput.addEventListener("change", handleFileSelection);

searchInput.addEventListener("input", renderTrackList);
sortSelect.addEventListener("change", () => {
  persistPreferences({ sortMode: sortSelect.value });
  renderTrackList();
});
selectAll.addEventListener("change", () => {
  getVisibleTracks().forEach((track) => {
    if (selectAll.checked) selectedTrackIds.add(track.id);
    else selectedTrackIds.delete(track.id);
  });
  renderTrackList();
});
deleteSelectedButton.addEventListener("click", () => {
  deleteTracksByIds(selectedTrackIds, `确定删除选中的 ${selectedTrackIds.size} 首歌曲吗？`);
});
clearLibraryButton.addEventListener("click", clearLibrary);

trackList.addEventListener("change", (event) => {
  const checkbox = event.target.closest(".track-select");
  if (!checkbox) return;
  const item = checkbox.closest(".track-item");
  if (checkbox.checked) selectedTrackIds.add(item.dataset.trackId);
  else selectedTrackIds.delete(item.dataset.trackId);
  renderTrackList();
});

trackList.addEventListener("click", (event) => {
  const deleteButton = event.target.closest('[data-action="delete-track"]');
  if (deleteButton) {
    const item = deleteButton.closest(".track-item");
    deleteTracksByIds([item.dataset.trackId], "确定删除这首歌曲吗？");
    return;
  }

  const button = event.target.closest(".track-info");
  if (!button) return;
  const item = button.closest(".track-item");
  playSelectedTrack(item.dataset.trackId);
});

function togglePlay() {
  const track = player.getCurrentTrack();
  if (!track || track.unsupported) return;

  if (audio.paused) {
    immersiveDismissed = false;
    player.setPlaying(true);
    syncCurrentTrackToAudio(true);
  } else {
    audio.pause();
    player.setPlaying(false);
    render();
  }
}

function playPrevious() {
  const track = player.previous();
  if (track?.unsupported) {
    showNotice("上一首文件暂不支持播放。", "error");
    render();
    return;
  }
  if (track) immersiveDismissed = false;
  syncCurrentTrackToAudio(Boolean(track));
}

function openImmersivePlayer() {
  const track = player.getCurrentTrack();
  if (!track || track.unsupported) return;
  // 用户从曲库主动点击封面时，重新打开沉浸播放页，不改变当前播放/暂停状态。
  immersiveDismissed = false;
  immersivePlayer.hidden = false;
}

playButton.addEventListener("click", togglePlay);
previousButton.addEventListener("click", playPrevious);
nextButton.addEventListener("click", playNextByMode);
miniPlayButton.addEventListener("click", togglePlay);
miniPreviousButton.addEventListener("click", playPrevious);
miniNextButton.addEventListener("click", playNextByMode);
openImmersiveButton.addEventListener("click", openImmersivePlayer);
exitImmersiveButton.addEventListener("click", () => {
  immersiveDismissed = true;
  immersivePlayer.hidden = true;
});
playMode.addEventListener("change", () => {
  persistPreferences({ playMode: playMode.value });
});

audio.addEventListener("play", () => {
  player.setPlaying(true);
  render();
});
audio.addEventListener("pause", () => {
  player.setPlaying(false);
  persistPreferences();
  render();
});
audio.addEventListener("loadedmetadata", () => {
  const track = player.getCurrentTrack();
  if (track) {
    track.duration = audio.duration;
  }
  duration.textContent = formatDuration(audio.duration);
  miniDuration.textContent = duration.textContent;
  renderTrackList();
});
audio.addEventListener("timeupdate", () => {
  if (isSeeking) return;
  const progressValue = audio.duration ? String((audio.currentTime / audio.duration) * 100) : "0";
  currentTime.textContent = formatDuration(audio.currentTime);
  miniCurrentTime.textContent = currentTime.textContent;
  duration.textContent = formatDuration(audio.duration);
  miniDuration.textContent = duration.textContent;
  progress.value = progressValue;
  miniProgress.value = progressValue;
  persistPreferences();
});
audio.addEventListener("ended", playNextByMode);
audio.addEventListener("error", () => {
  player.setPlaying(false);
  showNotice("该文件格式暂不支持或文件不可播放，可以跳过继续听其他歌曲。", "error");
  render();
});

function updateSeekingText(range) {
  const targetTime = audio.duration ? (Number(range.value) / 100) * audio.duration : 0;
  currentTime.textContent = formatDuration(targetTime);
  miniCurrentTime.textContent = currentTime.textContent;
}

function commitSeek(range) {
  if (audio.duration) {
    audio.currentTime = (Number(range.value) / 100) * audio.duration;
    persistPreferences({ currentTime: audio.currentTime });
  }
  isSeeking = false;
}

progress.addEventListener("input", () => {
  isSeeking = true;
  miniProgress.value = progress.value;
  updateSeekingText(progress);
});
progress.addEventListener("change", () => commitSeek(progress));
miniProgress.addEventListener("input", () => {
  isSeeking = true;
  progress.value = miniProgress.value;
  updateSeekingText(miniProgress);
});
miniProgress.addEventListener("change", () => commitSeek(miniProgress));
volume.addEventListener("input", () => {
  audio.volume = Number(volume.value);
  persistPreferences({ volume: audio.volume });
});

confirmOkButton.addEventListener("click", () => resolveConfirm(true));
confirmCancelButton.addEventListener("click", () => resolveConfirm(false));
confirmModal.addEventListener("click", (event) => {
  if (event.target === confirmModal) resolveConfirm(false);
});
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !confirmModal.hidden) resolveConfirm(false);
});
window.addEventListener("dragover", (event) => {
  event.preventDefault();
  dropOverlay.hidden = false;
});
window.addEventListener("dragleave", (event) => {
  if (event.relatedTarget) return;
  dropOverlay.hidden = true;
});
window.addEventListener("drop", (event) => {
  event.preventDefault();
  dropOverlay.hidden = true;
  showImportDebug(`拖拽导入事件已触发，收到 ${event.dataTransfer.files.length} 个文件。`);
  appendTracks(event.dataTransfer.files);
});

render();
updateStorageSummary();
restoreSavedTracks();
