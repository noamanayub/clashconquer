import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import test from "node:test";
import { CLIPS, CUES, SPOKEN } from "./sound.ts";
import { SHOTS } from "./story.ts";

test("every sound and every spoken line in the story has its file, and no file is unused", () => {
  const folder = new URL("../../../public/audio/story/", import.meta.url);
  const files = [...CLIPS, ...SPOKEN.map((name) => `${name}-w`)];
  for (const name of files) assert.ok(existsSync(new URL(`${name}.mp3`, folder)), name);
  assert.deepEqual(readdirSync(folder).filter((file) => !files.includes(file.replace(".mp3", ""))), []);
  for (const { id, beats } of SHOTS) for (const [, beat] of beats ?? []) assert.ok(beat in CUES || beat === "surf" || beat === "hush", `${id}: ${beat}`);
});
