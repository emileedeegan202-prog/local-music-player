import assert from "node:assert/strict";
import test from "node:test";

import {
  appendUniqueTracksFromFiles,
  createPlayerState,
  createTrackFromFile,
  filterTracks,
  formatDuration,
  appendTracksFromFiles,
  getNextTrackIndex,
  mergeUniqueTracks,
  sortTracks,
} from "../src/player-state.js";

test("从本地文件创建歌曲对象时保留名称、类型和临时播放地址", () => {
  const urlFactory = (file) => `blob://music/${file.name}`;
  const file = { name: "Evening Song.mp3", type: "audio/mpeg", size: 1024 };

  const track = createTrackFromFile(file, 3, urlFactory);

  assert.equal(track.id, "track-3");
  assert.equal(track.storageKey, "evening song.mp3::1024");
  assert.equal(track.title, "Evening Song");
  assert.equal(track.fileName, "Evening Song.mp3");
  assert.equal(track.type, "audio/mpeg");
  assert.equal(track.url, "blob://music/Evening Song.mp3");
  assert.equal(track.duration, 0);
});

test("搜索歌曲时只过滤展示列表，不改变原始歌曲数组", () => {
  const tracks = [
    { title: "Blue Night", fileName: "Blue Night.mp3" },
    { title: "Morning Light", fileName: "Morning Light.wav" },
  ];

  const result = filterTracks(tracks, " night ");

  assert.deepEqual(result, [tracks[0]]);
  assert.equal(tracks.length, 2);
});

test("播放器状态支持选择歌曲、下一首、上一首和列表末尾回到第一首", () => {
  const player = createPlayerState([
    { id: "a", title: "A" },
    { id: "b", title: "B" },
  ]);

  assert.equal(player.getCurrentTrack().id, "a");

  player.selectTrack("b");
  assert.equal(player.getCurrentTrack().id, "b");

  const nextResult = player.next();
  assert.equal(nextResult.id, "a");
  assert.equal(player.getCurrentTrack().id, "a");
  assert.equal(player.isPlaying(), true);

  player.previous();
  assert.equal(player.getCurrentTrack().id, "a");
});

test("追加歌曲后保留当前播放歌曲和播放状态", () => {
  const player = createPlayerState([
    { id: "a", title: "A" },
    { id: "b", title: "B" },
  ]);

  player.selectTrack("b");
  player.setPlaying(true);
  player.setTracks([
    { id: "a", title: "A" },
    { id: "b", title: "B" },
    { id: "c", title: "C" },
  ]);

  assert.equal(player.getCurrentTrack().id, "b");
  assert.equal(player.isPlaying(), true);
});

test("时间格式化为播放器常用的分秒显示", () => {
  assert.equal(formatDuration(0), "0:00");
  assert.equal(formatDuration(65), "1:05");
  assert.equal(formatDuration(Number.NaN), "0:00");
});

test("再次导入音乐时会追加到现有播放列表而不是覆盖", () => {
  const existing = [
    { id: "track-0", title: "Old A", fileName: "Old A.mp3", url: "blob://old-a" },
    { id: "track-1", title: "Old B", fileName: "Old B.mp3", url: "blob://old-b" },
  ];
  const files = [{ name: "New Song.mp3", type: "audio/mpeg", size: 2048 }];

  const merged = appendTracksFromFiles(existing, files, (file) => `blob://music/${file.name}`);

  assert.equal(merged.length, 3);
  assert.deepEqual(
    merged.map((track) => track.title),
    ["Old A", "Old B", "New Song"],
  );
  assert.equal(merged[2].id, "track-2");
  assert.equal(existing.length, 2);
});

test("再次导入重复音乐时会跳过重复文件并返回重复数量", () => {
  const existing = [
    { id: "track-0", title: "Old A", fileName: "Old A.mp3", size: 100, url: "blob://old-a" },
  ];
  const files = [
    { name: "Old A.mp3", type: "audio/mpeg", size: 100 },
    { name: "Fresh Song.mp3", type: "audio/mpeg", size: 200 },
  ];

  const result = appendUniqueTracksFromFiles(existing, files, (file) => `blob://music/${file.name}`);

  assert.equal(result.tracks.length, 2);
  assert.equal(result.addedCount, 1);
  assert.equal(result.duplicateCount, 1);
  assert.equal(result.addedFiles.length, 1);
  assert.equal(result.addedTracks.length, 1);
  assert.equal(result.tracks[1].title, "Fresh Song");
});

test("恢复本地歌曲时不会覆盖用户刚导入的当前列表", () => {
  const currentTracks = [
    { id: "track-0", title: "Fresh Song", fileName: "Fresh Song.mp3", size: 200, url: "blob://fresh" },
  ];
  const restoredTracks = [
    { id: "track-0", title: "Old Song", fileName: "Old Song.mp3", size: 100, url: "blob://old" },
    { id: "track-1", title: "Fresh Song", fileName: "Fresh Song.mp3", size: 200, url: "blob://fresh-restored" },
  ];

  const result = mergeUniqueTracks(currentTracks, restoredTracks);

  assert.deepEqual(
    result.tracks.map((track) => track.title),
    ["Fresh Song", "Old Song"],
  );
  assert.deepEqual(
    result.tracks.map((track) => track.id),
    ["track-0", "track-1"],
  );
  assert.deepEqual(result.addedTracks.map((track) => track.title), ["Old Song"]);
  assert.deepEqual(result.skippedTracks.map((track) => track.title), ["Fresh Song"]);
});

test("删除歌曲时会更新队列并在删除当前歌曲后停止播放", () => {
  const player = createPlayerState([
    { id: "a", title: "A" },
    { id: "b", title: "B" },
    { id: "c", title: "C" },
  ]);

  player.selectTrack("b");
  player.setPlaying(true);

  const removed = player.removeTrack("b");

  assert.equal(removed.id, "b");
  assert.deepEqual(
    player.getTracks().map((track) => track.id),
    ["a", "c"],
  );
  assert.equal(player.getCurrentTrack().id, "c");
  assert.equal(player.isPlaying(), false);
});

test("播放模式决定歌曲结束后的下一首", () => {
  assert.equal(getNextTrackIndex(1, 3, "sequence"), 2);
  assert.equal(getNextTrackIndex(2, 3, "sequence"), 0);
  assert.equal(getNextTrackIndex(2, 3, "repeat-all"), 0);
  assert.equal(getNextTrackIndex(1, 3, "repeat-one"), 1);
});

test("歌曲排序支持按名称、导入时间和时长排序", () => {
  const tracks = [
    { title: "Bravo", fileName: "b.mp3", duration: 20, savedAt: 2 },
    { title: "Alpha", fileName: "a.mp3", duration: 40, savedAt: 1 },
  ];

  assert.deepEqual(sortTracks(tracks, "name").map((track) => track.title), ["Alpha", "Bravo"]);
  assert.deepEqual(sortTracks(tracks, "duration").map((track) => track.title), ["Bravo", "Alpha"]);
  assert.deepEqual(sortTracks(tracks, "added").map((track) => track.title), ["Alpha", "Bravo"]);
  assert.deepEqual(tracks.map((track) => track.title), ["Bravo", "Alpha"]);
});
