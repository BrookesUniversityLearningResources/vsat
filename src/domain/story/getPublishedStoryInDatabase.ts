import type { Logger } from "pino";
import type { GetDatabase } from "../../database/schema.js";
import type { Json } from "../../util/json/types.js";
import type { NonEmptyArray } from "../../util/nonEmptyArray.js";
import type { GetPublishedStory } from "../index.js";
import type { GetPresentationMode } from "../presentationMode.js";
import type { OnOff } from "../siteSettings.js";
import type {
  PublishedScene,
  PublishedStory,
  StoryMode,
} from "./publish/types.js";

/**
 * In presentation mode 2d every scene and the
 * story itself resolve to "2d", whatever is stored. Forcing it here, not in
 * the page, keeps the viewer's scene-to-scene hop (sceneView.ts) in step:
 * a scene still marked 360 would otherwise bounce the reader forever.
 */
function getPublishedStoryInDatabase(
  log: Logger,
  db: GetDatabase,
  getPresentationMode: GetPresentationMode = async () => "both",
  getAudio: () => Promise<OnOff> = async () => "on",
): GetPublishedStory {
  return async (storyId) => {
    log.debug({ storyId }, "Getting published story");

    const row = await db()
      .selectFrom("storyPublished")
      .innerJoin("authorToStory", "authorToStory.storyId", "storyPublished.id")
      .innerJoin("author", "authorToStory.authorId", "author.id")
      // mode is presentation, not content: read it live from the story row
      // so toggling it applies to the published view without a republish
      .innerJoin("story", "story.id", "storyPublished.id")
      .select([
        "storyPublished.id as storyId",
        "storyPublished.title as storyTitle",
        "storyPublished.content as storyContent",
        "storyPublished.imageUrl as storyImageUrl",
        "storyPublished.createdAt",
        "storyPublished.createdAt",
        "story.mode as storyMode",
        "author.id as authorId",
        "author.name as authorName",
      ])
      .where("authorToStory.storyId", "=", storyId)
      .executeTakeFirst();

    if (!row) {
      return null;
    }

    // like story.mode, a scene's pinned mode is read live, not snapshotted
    const sceneModes = await db()
      .selectFrom("scene")
      .select(["scene.id", "scene.mode"])
      .where("scene.storyId", "=", storyId)
      .execute();

    const story = mapPublishedStory(
      row,
      new Map(sceneModes.map((scene) => [scene.id, scene.mode])),
    );
    // 360-only hides choices, but preserves stored 2D content: flat photos
    // must not be forced onto a sky. Only 2d mode flattens at read time.
    const presented =
      (await getPresentationMode()) === "2d"
        ? flattenPublishedStory(story)
        : story;
    // Audio off is presentation too: the stored story keeps its audio.
    return (await getAudio()) === "off"
      ? silencePublishedStory(presented)
      : presented;
  };
}

export default getPublishedStoryInDatabase;

type PublishedStoryAndAuthorRow = {
  storyId: number;
  storyTitle: string;
  storyContent: Json;
  storyImageUrl: string | null;
  createdAt: Date;
  storyMode: StoryMode;
  authorId: number;
  authorName: string;
};

function mapPublishedStory(
  row: PublishedStoryAndAuthorRow,
  sceneModes: Map<number, StoryMode | null>,
): PublishedStory {
  const scenes = row.storyContent as NonEmptyArray<PublishedScene>;

  return {
    id: row.storyId,
    title: row.storyTitle,
    author: {
      id: row.authorId,
      name: row.authorName,
    },
    createdAt: row.createdAt,
    // each scene carries its resolved mode: its own pin, else the story's
    scenes: scenes.map((scene) => ({
      ...scene,
      mode: sceneModes.get(scene.id) ?? row.storyMode,
    })) as NonEmptyArray<PublishedScene>,
    imageUrl: row.storyImageUrl,
    mode: row.storyMode,
  };
}

/**
 * Drops scene audio and audio hotspots, so no viewer (A-Frame or flat) plays
 * or shows them. A page whose only content was audio keeps its blocks with
 * the source removed, because page content may not be empty.
 */
export function silencePublishedStory(story: PublishedStory): PublishedStory {
  return {
    ...story,
    scenes: story.scenes.map(({ audio: _audio, ...scene }) => ({
      ...scene,
      pages: Object.fromEntries(
        Object.entries(scene.pages).map(([link, page]) => {
          const kept = page.content.filter(
            (block) => block.kind !== "blockAudioHotspot",
          );
          return [
            link,
            {
              ...page,
              content: kept.length
                ? kept
                : page.content.map((block) =>
                    block.kind === "blockAudioHotspot"
                      ? { ...block, src: null }
                      : block,
                  ),
            },
          ];
        }),
      ) as PublishedScene["pages"],
    })) as NonEmptyArray<PublishedScene>,
  };
}

export function flattenPublishedStory(story: PublishedStory): PublishedStory {
  return {
    ...story,
    scenes: story.scenes.map((scene) => ({
      ...scene,
      mode: "2d",
    })) as NonEmptyArray<PublishedScene>,
    mode: "2d",
  };
}
