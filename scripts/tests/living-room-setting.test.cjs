const assert = require("node:assert/strict");
const { test } = require("node:test");
const { ChannelFlags } = require("../../src/util/util/ChannelFlags.ts");
const { loadRoutes, response } = require("./helpers/route-harness.cjs");

const disabled = Number(ChannelFlags.FLAGS.LIVING_ROOM_DISABLED);
const room = { room_id: "2", background: 1, users: [], objects: {} };
const unknownChannel = new Error("Unknown channel");

const loadRoom = (flags) =>
    loadRoutes("src/api/routes/guilds/#guild_id/rooms/#room_id/index.ts", {
        "@spacebar/database": {
            Channel: { findOneBy: async () => ({ id: "2", guild_id: "1", type: 2, flags }) },
            Member: { exists: async () => true },
            VoiceState: { find: async () => [] },
        },
        "@spacebar/database/voice/GuildRooms": { GuildRooms: { snapshot: () => room } },
        "@spacebar/schemas": { ChannelType: { GUILD_VOICE: 2 } },
        "@spacebar/util": {
            ChannelFlags,
            DiscordApiErrors: { UNKNOWN_CHANNEL: unknownChannel },
            getPermission: async () => ({ hasThrow: () => undefined }),
        },
        "lambert-server": {},
    });

test("the voice room route respects the per-channel Living Room 2 setting", async () => {
    const request = { params: { guild_id: "1", room_id: "2" }, user_id: "3" };
    await assert.rejects(loadRoom(disabled)["GET /"](request, response()), unknownChannel);
    const result = response();
    await loadRoom(0)["GET /"](request, result);
    assert.deepEqual(result.body, room);
});
