const SUPPORTED_AUDIO_EXTENSIONS = new Set(["mp3", "wav", "ogg", "m4a", "flac", "aac"]);

function normalizeText(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

function stripExtension(name) {
  return String(name ?? "").replace(/\.[^.]+$/, "");
}

function createFileKey(fileLike) {
  return `${normalizeText(fileLike?.fileName ?? fileLike?.name)}::${Number(fileLike?.size ?? 0)}`;
}

function reindexTracks(tracks) {
  return tracks.map((track, index) => ({
    ...track,
    id: `track-${index}`,
  }));
}

export function createTrackFromFile(file, index, urlFactory = URL.createObjectURL) {
  const fileName = String(file?.name ?? `track-${index + 1}`);
  const extension = fileName.split(".").pop()?.toLowerCase() ?? "";
  const baseTitle = stripExtension(fileName).trim() || fileName;
  const unsupported = extension && !SUPPORTED_AUDIO_EXTENSIONS.has(extension);

  return {
    id: `track-${index}`,
    storageKey: createFileKey(file),
    title: baseTitle,
    fileName,
    type: String(file?.type ?? ""),
    size: Number(file?.size ?? 0),
    extension,
    unsupported,
    url: urlFactory(file),
    duration: 0,
  };
}

export function appendTracksFromFiles(existingTracks, files, urlFactory = URL.createObjectURL) {
  const startIndex = existingTracks.length;
  const newTracks = Array.from(files).map((file, index) =>
    createTrackFromFile(file, startIndex + index, urlFactory),
  );
  return [...existingTracks, ...newTracks];
}

export function appendUniqueTracksFromFiles(existingTracks, files, urlFactory = URL.createObjectURL) {
  const seenKeys = new Set(existingTracks.map(createFileKey));
  const uniqueFiles = [];
  let duplicateCount = 0;

  Array.from(files).forEach((file) => {
    const fileKey = createFileKey(file);
    if (seenKeys.has(fileKey)) {
      duplicateCount += 1;
      return;
    }
    seenKeys.add(fileKey);
    uniqueFiles.push(file);
  });

  const tracks = appendTracksFromFiles(existingTracks, uniqueFiles, urlFactory);

  return {
    tracks,
    addedCount: uniqueFiles.length,
    duplicateCount,
    addedFiles: uniqueFiles,
    addedTracks: tracks.slice(existingTracks.length),
  };
}

export function mergeUniqueTracks(primaryTracks, incomingTracks) {
  const seenKeys = new Set(primaryTracks.map(createFileKey));
  const addedTracks = [];
  const skippedTracks = [];

  incomingTracks.forEach((track) => {
    const trackKey = createFileKey(track);
    if (seenKeys.has(trackKey)) {
      skippedTracks.push(track);
      return;
    }
    seenKeys.add(trackKey);
    addedTracks.push(track);
  });

  return {
    tracks: reindexTracks([...primaryTracks, ...addedTracks]),
    addedTracks,
    skippedTracks,
  };
}

export function filterTracks(tracks, query) {
  const keyword = normalizeText(query);
  if (!keyword) return [...tracks];
  return tracks.filter((track) => {
    // 按标题、文件名和文件类型做宽松匹配，减少用户记忆成本。
    const haystack = normalizeText([track.title, track.fileName, track.type].join(" "));
    return haystack.includes(keyword);
  });
}

export function sortTracks(tracks, sortMode) {
  const sortedTracks = [...tracks];
  if (sortMode === "name") {
    return sortedTracks.sort((left, right) =>
      normalizeText(left.title || left.fileName).localeCompare(normalizeText(right.title || right.fileName)),
    );
  }
  if (sortMode === "duration") {
    return sortedTracks.sort((left, right) => Number(left.duration ?? 0) - Number(right.duration ?? 0));
  }
  return sortedTracks.sort((left, right) => Number(left.savedAt ?? 0) - Number(right.savedAt ?? 0));
}

export function getNextTrackIndex(currentIndex, trackCount, playMode) {
  if (trackCount <= 0 || currentIndex < 0) return -1;
  if (playMode === "repeat-one") return currentIndex;
  if (playMode === "shuffle") {
    if (trackCount === 1) return currentIndex;
    let nextIndex = Math.floor(Math.random() * trackCount);
    while (nextIndex === currentIndex) {
      nextIndex = Math.floor(Math.random() * trackCount);
    }
    return nextIndex;
  }
  if (currentIndex < trackCount - 1) return currentIndex + 1;
  return 0;
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return "0:00";
  }
  const totalSeconds = Math.floor(seconds);
  const minutes = Math.floor(totalSeconds / 60);
  const remainder = totalSeconds % 60;
  return `${minutes}:${String(remainder).padStart(2, "0")}`;
}

export function createPlayerState(initialTracks = []) {
  let tracks = [...initialTracks];
  let currentIndex = tracks.length ? 0 : -1;
  let playing = false;

  function getCurrentTrack() {
    return currentIndex >= 0 ? tracks[currentIndex] : null;
  }

  function selectTrack(trackId) {
    const index = tracks.findIndex((track) => track.id === trackId);
    if (index === -1) return null;
    currentIndex = index;
    playing = true;
    return tracks[currentIndex];
  }

  function next() {
    return nextByMode("sequence");
  }

  function nextByMode(playMode) {
    const nextIndex = getNextTrackIndex(currentIndex, tracks.length, playMode);
    if (nextIndex === -1) {
      playing = false;
      return tracks.length ? "ended" : "empty";
    }
    currentIndex = nextIndex;
    playing = true;
    return tracks[currentIndex];
  }

  function previous() {
    if (!tracks.length) {
      currentIndex = -1;
      playing = false;
      return null;
    }
    if (currentIndex > 0) {
      currentIndex -= 1;
    } else {
      currentIndex = 0;
    }
    playing = true;
    return tracks[currentIndex];
  }

  function removeTrack(trackId) {
    const index = tracks.findIndex((track) => track.id === trackId);
    if (index === -1) return null;

    const removedTrack = tracks[index];
    const removingCurrentTrack = index === currentIndex;
    tracks = tracks.filter((track) => track.id !== trackId);

    if (!tracks.length) {
      currentIndex = -1;
      playing = false;
      return removedTrack;
    }

    if (removingCurrentTrack) {
      currentIndex = Math.min(index, tracks.length - 1);
      playing = false;
      return removedTrack;
    }

    if (index < currentIndex) {
      currentIndex -= 1;
    }

    return removedTrack;
  }

  function removeTracks(trackIds) {
    const ids = new Set(trackIds);
    return tracks.filter((track) => ids.has(track.id)).map((track) => removeTrack(track.id));
  }

  return {
    getTracks: () => [...tracks],
    setTracks(nextTracks) {
      // 设置完整队列时只负责同步播放器状态，追加逻辑由导入入口统一处理。
      const currentTrack = getCurrentTrack();
      const wasPlaying = playing;
      tracks = [...nextTracks];
      const preservedIndex = currentTrack
        ? tracks.findIndex((track) => track.id === currentTrack.id)
        : -1;
      currentIndex = preservedIndex >= 0 ? preservedIndex : tracks.length ? 0 : -1;
      playing = preservedIndex >= 0 ? wasPlaying : false;
    },
    getCurrentTrack,
    selectTrack,
    next,
    nextByMode,
    previous,
    removeTrack,
    removeTracks,
    isPlaying: () => playing,
    setPlaying(value) {
      playing = Boolean(value);
    },
  };
}
