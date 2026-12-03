import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import zlib from "node:zlib";
import { ASSETS_FOLDER, Config } from "@spacebar/util";
import { CustomGame } from "@spacebar/database";

export interface DetectableGame {
    id: string;
    name: string;
    aliases?: string[];
    executables?: unknown[];
    icon_hash?: string | null;
    cover_image_hash?: string | null;
    themes?: string[];
    third_party_skus?: unknown[];
    overlay?: boolean;
    overlay_warn?: boolean;
    overlay_compatibility_hook?: boolean;
    overlay_methods?: number;
    hook?: boolean;
    content_classification?: unknown;
    [key: string]: unknown;
}

const SOURCE = "https://discord.com/api/v10/games/detectable";
const CACHE_FILE = path.join(ASSETS_FOLDER, "detectable.json");
const TTL = 6 * 3_600_000;
const SUGGESTED = ["Minecraft", "Fortnite", "League of Legends", "VALORANT", "Roblox", "Counter-Strike 2", "Genshin Impact", "Overwatch 2", "Apex Legends", "Grand Theft Auto V"];

type GameIndex = { games: DetectableGame[]; byId: Map<string, DetectableGame>; expires: number };

export type ExecutablePlatform = "darwin" | "win32" | "linux";
export type ExecutableList = { etag: string; body: Buffer; gzip: Buffer };

const EXECUTABLE_OSES: Record<ExecutablePlatform, string[]> = { darwin: ["darwin"], win32: ["win32"], linux: ["linux", "win32"] };
const PLATFORM_IDS: Record<string, number> = { win32: 0, linux: 6, darwin: 7 };
const executableLists = new WeakMap<GameIndex, Map<ExecutablePlatform, ExecutableList>>();
type MinimalDetectable = Pick<DetectableGame, "id" | "name" | "aliases" | "executables" | "third_party_skus">;
type DetectableCatalog = "games" | "non-games";
const minimalCatalogs = new Map<DetectableCatalog, { expires: number; request: Promise<MinimalDetectable[]> }>();
const DISTRIBUTOR_PLATFORMS: Record<string, string> = {
    steam: "desktop",
    epic: "desktop",
    battlenet: "desktop",
    uplay: "desktop",
    google_play: "mobile",
    app_store: "mobile",
    apple: "mobile",
    xbox: "console",
    playstation: "console",
    nintendo: "console",
};

export function gamePlatformAvailability(game: DetectableGame): string[] {
    const platforms = new Set<string>();
    for (const executable of game.executables ?? []) {
        const os = (executable as { os?: string } | null)?.os;
        if (os && Object.hasOwn(PLATFORM_IDS, os)) platforms.add("desktop");
        if (os === "android" || os === "ios") platforms.add("mobile");
    }
    for (const sku of game.third_party_skus ?? []) {
        const distributor = (sku as { distributor?: string } | null)?.distributor;
        if (distributor && Object.hasOwn(DISTRIBUTOR_PLATFORMS, distributor)) platforms.add(DISTRIBUTOR_PLATFORMS[distributor]);
    }
    return ["desktop", "mobile", "console"].filter((platform) => platforms.has(platform));
}

function minimalDetectable(game: DetectableGame): MinimalDetectable {
    const { id, name, aliases, executables, third_party_skus } = game;
    return {
        id,
        name,
        ...(aliases?.length && { aliases }),
        ...(executables?.length && { executables }),
        ...(third_party_skus?.length && { third_party_skus }),
    };
}

function fetchMinimalCatalog(catalog: DetectableCatalog): Promise<MinimalDetectable[]> {
    if (!Config.get().externalRequests.discordGames) return Promise.resolve([]);
    const existing = minimalCatalogs.get(catalog);
    if (existing && existing.expires > Date.now()) return existing.request;
    const request = (async () => {
        const response = await fetch(`https://cdn.discordapp.com/detectables/${catalog}-v1.json`, { redirect: "error", signal: AbortSignal.timeout(15_000) });
        if (!response.ok) throw new Error(`Could not load ${catalog} detectables`);
        const games: unknown = await response.json();
        if (!Array.isArray(games) || !games.every((game) => game && typeof game.id === "string" && typeof game.name === "string"))
            throw new Error(`Invalid ${catalog} detectables`);
        return games.map(minimalDetectable);
    })().catch(() => {
        if (minimalCatalogs.get(catalog)?.request === request) minimalCatalogs.set(catalog, { expires: Date.now() + 60_000, request });
        return existing?.request ?? [];
    });
    minimalCatalogs.set(catalog, { expires: Date.now() + TTL, request });
    return request;
}

export async function minimalDetectables(catalog: DetectableCatalog): Promise<MinimalDetectable[]> {
    const remote = await fetchMinimalCatalog(catalog);
    if (catalog === "non-games") return remote;
    const local = remote.length ? (await CustomGame.find({ order: { name: "ASC" } })).map(customGameToDetectable) : (await DetectableGames.load()).games;
    const localIds = new Set(local.map((game) => game.id));
    return [...local.map(minimalDetectable), ...remote.filter((game) => !localIds.has(game.id))];
}

export function compactExecutables(games: DetectableGame[], platform: ExecutablePlatform) {
    const oses = EXECUTABLE_OSES[platform];
    return games.map((game) => {
        const executables = (Array.isArray(game.executables) ? game.executables : []).flatMap((executable) => {
            const entry = executable as { name?: unknown; os?: unknown; arguments?: unknown; is_launcher?: unknown };
            if (typeof entry?.name !== "string" || entry.is_launcher === true || (typeof entry.os === "string" && !oses.includes(entry.os))) return [];
            return [typeof entry.arguments === "string" && entry.arguments ? { name: entry.name, arguments: entry.arguments } : { name: entry.name }];
        });
        return {
            id: game.id,
            name: game.name,
            ...(game.aliases?.length && { aliases: game.aliases }),
            ...(executables.length && { executables }),
        };
    });
}

let loaded: GameIndex | undefined;
let pending: Promise<GameIndex> | undefined;
// games the admins added, kept until one of them changes; listed before discord's
let custom: DetectableGame[] | undefined;
let pendingCustom: Promise<DetectableGame[]> | undefined;
let customRevision = 0;
let merged: { remote: GameIndex; custom: DetectableGame[]; index: GameIndex } | undefined;

const index = (games: DetectableGame[], expires: number) => ({
    games,
    byId: new Map(games.map((x) => [x.id, x])),
    expires,
});

export const cleanGameAliases = (aliases: string[] | undefined) => [...new Set((aliases ?? []).map((alias) => alias.trim()).filter(Boolean))];

export const serializeCustomGame = (game: CustomGame) => ({
    id: game.id,
    name: game.name,
    aliases: game.aliases ?? [],
    icon_hash: game.icon_hash ?? null,
    cover_image_hash: game.cover_image_hash ?? null,
    created_at: game.created_at,
});

export const customGameToDetectable = (game: CustomGame): DetectableGame => ({
    id: game.id,
    name: game.name,
    aliases: game.aliases ?? [],
    executables: [],
    icon_hash: game.icon_hash ?? null,
    cover_image_hash: game.cover_image_hash ?? null,
    themes: [],
    third_party_skus: [],
    overlay: false,
    hook: false,
});

async function fetchList() {
    if (!Config.get().externalRequests.discordGames) return undefined;
    const res = await fetch(SOURCE, { signal: AbortSignal.timeout(20000), redirect: "error" }).catch(() => undefined);
    if (!res?.ok) return undefined;
    const text = await res.text();
    const games = JSON.parse(text) as DetectableGame[];
    if (!Array.isArray(games) || games.some((game) => typeof game.id !== "string" || typeof game.name !== "string")) return undefined;
    await fs.writeFile(CACHE_FILE, text).catch(() => undefined);
    return games;
}

export const DetectableGames = {
    async load(): Promise<GameIndex> {
        const remote = await this.loadRemote();
        if (!custom) {
            const revision = customRevision;
            const task = (pendingCustom ??= CustomGame.find({ order: { name: "ASC" } }).then((games) => games.map(customGameToDetectable)));
            let games: DetectableGame[];
            try {
                games = await task;
            } finally {
                if (pendingCustom === task) pendingCustom = undefined;
            }
            if (revision !== customRevision) return this.load();
            custom ??= games;
        }
        if (merged?.remote !== remote || merged.custom !== custom) merged = { remote, custom, index: index([...custom, ...remote.games], remote.expires) };
        return merged.index;
    },

    /** Call after adding, changing or removing a custom game. */
    invalidateCustom() {
        custom = undefined;
        pendingCustom = undefined;
        customRevision++;
    },

    async loadRemote() {
        if (loaded && loaded.expires > Date.now()) return loaded;
        pending ??= (async () => {
            const stat = await fs.stat(CACHE_FILE).catch(() => undefined);
            const fresh = stat && Date.now() - stat.mtimeMs < TTL;
            const local = stat
                ? await fs
                      .readFile(CACHE_FILE, "utf8")
                      .then((text) => JSON.parse(text) as DetectableGame[])
                      .catch(() => [])
                : [];
            const games =
                Array.isArray(local) && local.length && local.every((game) => game && typeof game.id === "string" && typeof game.name === "string")
                    ? local
                    : ((await fetchList().catch(() => undefined)) ?? []);
            if (!fresh && games === local && Config.get().externalRequests.discordGames) {
                void fetchList()
                    .then((updated) => {
                        if (updated) loaded = index(updated, Date.now() + TTL);
                    })
                    .catch(() => undefined);
            }
            loaded = index(games, Date.now() + (games.length ? TTL : 60_000));
            return loaded;
        })().finally(() => (pending = undefined));
        return pending;
    },

    async executables(platform: ExecutablePlatform): Promise<ExecutableList> {
        const loaded = await this.load();
        let lists = executableLists.get(loaded);
        if (!lists) executableLists.set(loaded, (lists = new Map()));
        let list = lists.get(platform);
        if (!list) {
            const body = Buffer.from(JSON.stringify(compactExecutables(loaded.games, platform)));
            list = { etag: `"${crypto.createHash("sha1").update(body).digest("base64url")}"`, body, gzip: zlib.gzipSync(body) };
            lists.set(platform, list);
        }
        return list;
    },

    async search(query: string, limit = 10) {
        const q = query.trim().toLowerCase();
        if (!q) return [];
        const { games } = await this.load();
        const scored: { game: DetectableGame; score: number }[] = [];
        for (const game of games) {
            const names = [game.name, ...(game.aliases ?? [])].map((x) => x.toLowerCase());
            const score = names.some((x) => x === q) ? 0 : names.some((x) => x.startsWith(q)) ? 1 : names.some((x) => x.includes(q)) ? 2 : -1;
            if (score >= 0) scored.push({ game, score });
        }
        return scored
            .sort((a, b) => a.score - b.score || a.game.name.length - b.game.name.length)
            .slice(0, limit)
            .map((x) => x.game);
    },

    async suggested() {
        const { games } = await this.load();
        return SUGGESTED.map((name) => games.find((x) => x.name === name)?.id).filter((x): x is string => !!x);
    },

    similar(id: string, games: DetectableGame[], limit = 6) {
        const game = games.find((x) => x.id === id);
        const themes = new Set(game?.themes ?? []);
        if (themes.size < 2) return [];
        const scored: { id: string; score: number }[] = [];
        for (const other of games) {
            if (other.id === id || !other.icon_hash || !other.themes?.length) continue;
            const shared = other.themes.filter((theme) => themes.has(theme)).length;
            if (shared >= 2) scored.push({ id: other.id, score: shared / (themes.size + other.themes.length - shared) });
        }
        return scored
            .sort((a, b) => b.score - a.score)
            .slice(0, limit)
            .map((x) => x.id);
    },

    toGame(game: DetectableGame) {
        const cdn = (Config.get().cdn.endpointPublic ?? "").replace(/\/$/, "");
        const image = (hash: string | null | undefined) => (hash ? { type: "url", value: `${cdn}/app-icons/${game.id}/${hash}.png?size=1024` } : undefined);
        const platforms = [...new Set((game.executables ?? []).map((executable) => PLATFORM_IDS[(executable as { os?: string })?.os ?? ""]).filter((x) => x !== undefined))];
        return {
            id: game.id,
            name: game.name,
            description: "",
            aliases: game.aliases ?? [],
            executables: game.executables ?? [],
            overlay: game.overlay ?? false,
            overlay_warn: game.overlay_warn ?? false,
            overlay_compatibility_hook: game.overlay_compatibility_hook ?? false,
            overlay_methods: game.overlay_methods ?? 0,
            hook: game.hook ?? true,
            third_party_skus: [],
            themes: game.themes ?? [],
            genres: [],
            platforms,
            platform_availability: gamePlatformAvailability(game),
            websites: [],
            companies: [],
            linked_applications: [],
            media: {
                icon: image(game.icon_hash),
                cover: image(game.cover_image_hash),
            },
            game_flags: 0,
            content_classification: game.content_classification,
        };
    },
};
