import assert from "node:assert/strict";
import test from "node:test";

import {
  createStoredTrackRecord,
  formatStorageSize,
  restoreTrackFromRecord,
} from "../src/track-storage.js";

test("创建本地存储记录时保留恢复播放需要的文件和元数据", () => {
  const file = { name: "Saved Song.mp3", type: "audio/mpeg", size: 4096 };
  const track = {
    id: "track-0",
    storageKey: "saved song.mp3::4096",
    title: "Saved Song",
    fileName: "Saved Song.mp3",
    type: "audio/mpeg",
    size: 4096,
    extension: "mp3",
    unsupported: false,
    duration: 123,
  };

  const record = createStoredTrackRecord(track, file);

  assert.equal(record.storageKey, "saved song.mp3::4096");
  assert.equal(record.title, "Saved Song");
  assert.equal(record.blob, file);
});

test("从本地存储记录恢复歌曲时会重新生成可播放地址", () => {
  const record = {
    storageKey: "saved song.mp3::4096",
    title: "Saved Song",
    fileName: "Saved Song.mp3",
    type: "audio/mpeg",
    size: 4096,
    extension: "mp3",
    unsupported: false,
    duration: 123,
    blob: { name: "Saved Song.mp3" },
  };

  const track = restoreTrackFromRecord(record, 2, (blob) => `blob://restored/${blob.name}`);

  assert.equal(track.id, "track-2");
  assert.equal(track.storageKey, "saved song.mp3::4096");
  assert.equal(track.url, "blob://restored/Saved Song.mp3");
  assert.equal(track.duration, 123);
});

test("存储容量会格式化为易读文本", () => {
  assert.equal(formatStorageSize(0), "0 B");
  assert.equal(formatStorageSize(1536), "1.5 KB");
  assert.equal(formatStorageSize(1048576), "1 MB");
});
