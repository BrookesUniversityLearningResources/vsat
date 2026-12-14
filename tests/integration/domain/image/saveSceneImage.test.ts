import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import sharp from "sharp";

import createAuthorInDatabase from "@domain/author/createAuthorInDatabase.js";
import saveSceneImage from "@domain/image/saveSceneImage.js";
import type { PresentationMode } from "@domain/presentationMode.js";
import saveStoryInDatabase from "@domain/story/saveStoryInDatabase.js";
import {
  type IntegrationTestEnvironment,
  getEnvironment,
} from "tests/integration/getEnvironment";
import createPostgreSqlContainer from "tests/integration/support/container";

// A 16:9 camera photo: not a 2:1 equirectangular panorama.
const flatPhoto = () =>
  sharp({
    create: { width: 1600, height: 900, channels: 3, background: "#888" },
  })
    .jpeg()
    .toBuffer();

describe("saveSceneImage", () => {
  let environment: IntegrationTestEnvironment;
  let authorId: number;
  let n = 0;

  before(async () => {
    const container = await createPostgreSqlContainer().start();
    environment = await getEnvironment(container.getConnectionUri());
    const author = await createAuthorInDatabase(
      environment.log,
      environment.getDB,
    )({ name: "Eric", email: "eric@example.test" });
    authorId = author.id;
  });

  async function uploadFlatPhoto(mode: PresentationMode) {
    const { log, getDB } = environment;
    const story = await saveStoryInDatabase(
      log,
      getDB,
    )({
      title: `story in ${mode} mode`,
      author: { id: authorId },
      mode: "360",
      scenes: [{ title: "Intro", content: "", isOpeningScene: true }],
    } as never);
    const sceneId = story.scenes[0]!.id;

    await saveSceneImage(
      log,
      getDB,
      async () => ({ url: `u${++n}`, thumbnailUrl: `t${n}` }),
      async (image) =>
        getDB()
          .insertInto("image")
          .values(image)
          .returningAll()
          .executeTakeFirstOrThrow(),
      async () => mode,
    )({ storyId: story.id, sceneId, data: await flatPhoto() });

    const row = await getDB()
      .selectFrom("scene")
      .select("mode")
      .where("id", "=", sceneId)
      .executeTakeFirstOrThrow();
    return row.mode;
  }

  test("360-only site: a flat photo does not pin the scene to 2D", async () => {
    assert.equal(await uploadFlatPhoto("360"), null);
  });

  test("site offering both modes: a flat photo still pins the scene to 2D", async () => {
    assert.equal(await uploadFlatPhoto("both"), "2d");
  });
});
