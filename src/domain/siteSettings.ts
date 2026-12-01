import { sql } from "kysely";
import type { GetDatabase } from "../database/schema.js";

export type PresentationMode = "both" | "360" | "2d";
export type GetPresentationMode = () => Promise<PresentationMode>;
export type SavePresentationMode = (
  mode: PresentationMode,
  by: string | null,
) => Promise<void>;

export function isPresentationMode(value: unknown): value is PresentationMode {
  return value === "both" || value === "360" || value === "2d";
}

export function resolvePresentationMode(
  stored: unknown,
  env: { presentation?: string; photospheres?: boolean },
): PresentationMode {
  if (isPresentationMode(stored)) return stored;
  if (isPresentationMode(env.presentation)) return env.presentation;
  return env.photospheres === false ? "2d" : "both";
}

export type InterpretiveLinks = "on" | "off";
// Audio off: published stories play no scene audio or audio hotspots, and
// the editor hides the audio controls. Stored audio is kept, so turning it
// back on restores everything. Remote control off: published stories do not
// join the remote lobby and /remote shows that it is turned off.
export type OnOff = "on" | "off";
export type SettingValues = {
  presentation_mode: PresentationMode;
  interpretive_links: InterpretiveLinks;
  audio: OnOff;
  remote_control: OnOff;
};
export type SettingKey = keyof SettingValues;
export const SETTING_KEYS: readonly SettingKey[] = [
  "presentation_mode",
  "interpretive_links",
  "audio",
  "remote_control",
];
export function isSettingKey(key: unknown): key is SettingKey {
  return SETTING_KEYS.includes(key as SettingKey);
}
export type Setting<K extends SettingKey> = {
  value: SettingValues[K];
  source: "stored" | "deployment";
  updatedBy: string | null;
  updatedAt: Date | null;
};
export type SettingDefaults = {
  presentation?: string;
  photospheres?: boolean;
  interpretiveLinks?: string;
};
export function isSettingValue<K extends SettingKey>(
  key: K,
  value: unknown,
): value is SettingValues[K] {
  if (key === "presentation_mode") return isPresentationMode(value);
  return isSettingKey(key) && (value === "on" || value === "off");
}
export function resolveInterpretiveLinks(
  stored: unknown,
  env?: string,
): InterpretiveLinks {
  if (stored === "on" || stored === "off") return stored;
  return env === "off" ? "off" : "on";
}

export default function siteSettingsInDatabase(
  db: GetDatabase,
  env: SettingDefaults,
) {
  // No in-process cache: the Express API and the Astro pages are separate
  // bundles, so each would hold its own cache and a save through the API
  // could not invalidate the pages' copy (seen on vsat-dev 2026-11-15: the
  // settings page showed the old value for 30 s after Save). One indexed
  // read per page is cheap.
  async function getSetting<K extends SettingKey>(key: K): Promise<Setting<K>> {
    const row = await db()
      .selectFrom("siteSetting")
      .select(["value", "updatedBy", "updatedAt"])
      .where("key", "=", key)
      .executeTakeFirst();
    const stored = row && isSettingValue(key, row.value);
    const setting = {
      value: stored
        ? row.value
        : key === "presentation_mode"
          ? resolvePresentationMode(undefined, env)
          : key === "interpretive_links"
            ? resolveInterpretiveLinks(undefined, env.interpretiveLinks)
            : "on",
      source: stored ? "stored" : "deployment",
      updatedBy: stored ? row.updatedBy : null,
      updatedAt: stored ? row.updatedAt : null,
    } as Setting<K>;
    return setting;
  }
  async function saveSetting<K extends SettingKey>(
    key: K,
    value: SettingValues[K],
    by: string | null,
  ): Promise<void> {
    if (!isSettingValue(key, value)) throw new Error("Invalid site setting");
    await db()
      .insertInto("siteSetting")
      .values({ key, value, updatedBy: by })
      .onConflict((oc) =>
        oc
          .column("key")
          .doUpdateSet({ value, updatedBy: by, updatedAt: sql<Date>`now()` }),
      )
      .execute();
  }
  return {
    getSetting,
    saveSetting,
    getPresentationMode: async () =>
      (await getSetting("presentation_mode")).value,
    savePresentationMode: (mode: PresentationMode, by: string | null) =>
      saveSetting("presentation_mode", mode, by),
    getInterpretiveLinks: async () =>
      (await getSetting("interpretive_links")).value,
    getAudio: async () => (await getSetting("audio")).value,
    getRemoteControl: async () => (await getSetting("remote_control")).value,
  };
}
export type SiteSettings = ReturnType<typeof siteSettingsInDatabase>;
