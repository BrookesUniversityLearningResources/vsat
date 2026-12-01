import assert from "node:assert/strict";
import { describe, test } from "node:test";

import shouldAttachSceneAudio from "@components/story/published/aframe/shouldAttachSceneAudio.js";
import { silencePublishedStory } from "@domain/story/getPublishedStoryInDatabase.js";
import type {
  PublishedScene,
  PublishedStory,
} from "@domain/story/publish/types.js";

const text = { kind: "blockPlaintext", text: "Hello" };
const hotspot = (src: string | null) => ({
  kind: "blockAudioHotspot",
  text: "Listen",
  src,
  x: 10,
  y: 20,
});

const story = {
  id: 1,
  title: "Loud",
  author: { id: 1, name: "Author" },
  createdAt: new Date(0),
  imageUrl: null,
  mode: "360",
  scenes: [
    {
      id: 10,
      title: "Scene",
      audio: { url: "https://example.test/bed.mp3" },
      pages: {
        p1: { link: "p1", number: 1, content: [text, hotspot("a.mp3")] },
        p2: { link: "p2", number: 2, content: [hotspot("b.mp3")] },
      },
    },
  ],
} as unknown as PublishedStory;

const content = (s: PublishedScene, link: string) =>
  (s.pages as Record<string, { content: { kind: string; src?: unknown }[] }>)[
    link
  ]?.content;

describe("silencePublishedStory (audio setting off)", () => {
  test("removes scene audio, so the viewer attaches no audio bed", () => {
    const [scene] = silencePublishedStory(story).scenes;
    assert.equal("audio" in scene, false);
    assert.equal(shouldAttachSceneAudio(scene), false);
  });

  test("removes audio hotspots; an audio-only page keeps its block with no source", () => {
    const [scene] = silencePublishedStory(story).scenes;
    assert.deepEqual(
      content(scene, "p1")?.map((b) => b.kind),
      ["blockPlaintext"],
    );
    assert.deepEqual(
      content(scene, "p2")?.map((b) => [b.kind, b.src]),
      [["blockAudioHotspot", null]],
    );
  });

  test("leaves the stored story untouched", () => {
    silencePublishedStory(story);
    const [scene] = story.scenes;
    assert.ok(scene.audio);
    assert.equal(content(scene, "p1")?.length, 2);
  });
});
