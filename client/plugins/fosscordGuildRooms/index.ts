import definePlugin from "@utils/types";
import { React } from "@webpack/common";
import { FosscordAuthor } from "../fosscordCore/shared";
import { RoomTools } from "./RoomTools";
import { bindOutput, unbindOutput } from "./spatialAudio";
import managedStyle from "./style.css?managed";

export default definePlugin({
    name: "FosscordGuildRooms",
    description: "Adds spatial audio, private letters and shared interactions to Guild Rooms.",
    authors: [FosscordAuthor],
    required: true,
    managedStyle,
    bindOutput,
    unbindOutput,
    render(channelId: string) {
        return React.createElement(RoomTools, { channelId, key: channelId });
    },
    patches: [
        {
            find: '"2026-06_guild_rooms"',
            replacement: {
                match: /defaultConfig:\{enabled:!1,interactionsEnabled:!1,multipleRoomsEnabled:!1,posturesEnabled:!1\}/,
                replace: "defaultConfig:{enabled:!0,interactionsEnabled:!1,multipleRoomsEnabled:!1,posturesEnabled:!1}",
            },
        },
        {
            find: "seatedCount:",
            replacement: {
                match: /(\.getRoomUsers\((\i)\).{1,1200}?role:"region","aria-label":\i\(\),children:\[)/,
                replace: "$1$self.render($2),",
            },
        },
        {
            find: "BaseWebRTCConnection.createOutput: ignoring track being torn down",
            replacement: [
                {
                    match: /(this.context===(\i\.\i\.DEFAULT)\?100:18.{1,2600}?this.outputs\[\i\]=(\i)\),\3\.addTrack\(\i\))/,
                    replace: "$1,$self.bindOutput($3,this.context===$2)",
                },
                {
                    match: /(destroy\(\)\{)(?=this.audioElement\?\.pause\(\),null!=this.videoStreamId)/,
                    replace: "$1$self.unbindOutput(this);",
                },
            ],
        },
    ],
});
