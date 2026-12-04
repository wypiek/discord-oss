import definePlugin from "@utils/types";
import { findByCodeLazy } from "@webpack";
import { ChannelStore, React, UserStore, useStateFromStores } from "@webpack/common";
import { FosscordAuthor } from "../fosscordCore/shared";
import { LIVING_ROOM_DISABLED, RoomChannel, RoomSetting } from "./RoomSetting";
import { RoomTools } from "./RoomTools";
import { bindOutput, unbindOutput } from "./spatialAudio";
import managedStyle from "./style.css?managed";

const useAvatarDecoration = findByCodeLazy("isAvatarDecorationAnimating:", "onlyAnimateOnHoverOrFocus") as (options: {
    user: ReturnType<typeof UserStore.getUser>;
    guildId?: string;
    size: number;
}) => { avatarDecorationSrc?: string | null };

function isEnabled(channelId?: string) {
    if (!channelId) return true;
    const channel = ChannelStore.getChannel(channelId);
    return channel?.type === 2 && (channel.flags & LIVING_ROOM_DISABLED) === 0;
}

export default definePlugin({
    name: "FosscordGuildRooms",
    description: "Adds spatial audio, private letters and shared interactions to Guild Rooms.",
    authors: [FosscordAuthor],
    required: true,
    managedStyle,
    bindOutput,
    unbindOutput,
    isEnabled,
    useEnabled(channelId?: string) {
        return useStateFromStores([ChannelStore], () => isEnabled(channelId), [channelId]);
    },
    roomConfig(config: { enabled: boolean }, enabled: boolean) {
        return enabled ? config : { ...config, enabled: false };
    },
    renderSetting(channel: RoomChannel, canManage: boolean, onChange: (flags: number) => void) {
        return React.createElement(RoomSetting, { channel, canManage, onChange });
    },
    render(channelId: string) {
        return React.createElement(RoomTools, { channelId, key: channelId });
    },
    useRoomAvatarDecoration(user: ReturnType<typeof UserStore.getUser>, guildId: string | undefined, size: number) {
        return useAvatarDecoration({ user, guildId, size: size * 1.2 }).avatarDecorationSrc;
    },
    patches: [
        {
            find: '"2026-06_guild_rooms"',
            replacement: [
                {
                    match: /defaultConfig:\{enabled:!1,interactionsEnabled:!1,multipleRoomsEnabled:!1,posturesEnabled:!1\}/,
                    replace: "defaultConfig:{enabled:!0,interactionsEnabled:!1,multipleRoomsEnabled:!1,posturesEnabled:!1}",
                },
                {
                    match: /return (\i\.(?:getCurrentConfig|useExperiment)\((\i),\{autoTrackExposure:!0,\.\.\.\i,disable:.{0,180}?\}\))(?=\},(?:mf:function|vJ:))/g,
                    replace: (_match, call, options) =>
                        `return $self.roomConfig(${call},$self.${call.includes(".useExperiment(") ? "useEnabled" : "isEnabled"}(${options}.channelId))`,
                },
            ],
        },
        {
            find: /guildId:\i\.guild_id,location:"(?:ChannelCall|CenterControlTray|ChannelCallHeaderToolbar)"\}/,
            all: true,
            replacement: {
                match: /(guildId:(\i)\.guild_id,)(location:"(?:ChannelCall|CenterControlTray|ChannelCallHeaderToolbar)"\})/g,
                replace: "$1channelId:$2.id,$3",
            },
        },
        {
            find: 'location:"ChannelCallHeader"',
            replacement: {
                match: /(getSelectedParticipant\((\i)\.id\),\[\2.id\]\),\{enabled:\i\}=\(0,\i\.mf\)\(\{guildId:\i\?\.id,)(location:"ChannelCallHeader")/,
                replace: "$1channelId:$2.id,$3",
            },
        },
        {
            find: /hasVideo\(\i\.id\)\),\{enabled:\i\}=\(0,\i\.mf\)\(\{guildId:\i\.id,location:"VoiceChannel"/,
            replacement: {
                match: /(hasVideo\((\i)\.id\)\),\{enabled:\i\}=\(0,\i\.mf\)\(\{guildId:\i\.id,)(location:"VoiceChannel")/,
                replace: "$1channelId:$2.id,$3",
            },
        },
        {
            find: 'location:"useGridViewItem"',
            replacement: {
                match: /(getSelectedParticipant\((\i)\),\[\2\]\),\{enabled:\i\}=\(0,\i\.mf\)\(\{guildId:\i,)(location:"useGridViewItem")/,
                replace: "$1channelId:$2,$3",
            },
        },
        {
            find: 'location:"PictureInPictureEmbeddedActivity"',
            replacement: {
                match: /((\i)=\i\?\.id,\i=\i\?\.getGuildId\(\),\{enabled:\i\}=\(0,\i\.mf\)\(\{guildId:\i\?\?void 0,)(location:"PictureInPictureEmbeddedActivity")/,
                replace: "$1channelId:$2,$3",
            },
        },
        {
            find: 'location:"maybeSetGuildRoomVideoOverlay"',
            replacement: {
                match: /(function \i\(\i,\i,(\i)\)\{\(0,\i\.W8\)\(\{guildId:\i,)(location:"maybeSetGuildRoomVideoOverlay")/,
                replace: "$1channelId:$2,$3",
            },
        },
        {
            find: "this.isExperimentEnabled(",
            replacement: [
                {
                    match: /(isExperimentEnabled\(\i,\i)\)\{(return\(0,\i\.W8\))/,
                    replace: "$1,channelId){if(!$self.isEnabled(channelId))return false;$2",
                },
                {
                    match: /(\.isExperimentEnabled\(\i,"(?:VOICE_STATE_UPDATE|CONNECTION_RESUMED)")(\)&&\(0,\i\.\i\)\(\i,(\i)(?=[,)]))/g,
                    replace: "$1,$3$2",
                },
            ],
        },
        {
            find: "this.renderVoiceBitrate(",
            replacement: [
                {
                    match: /(handleChangeBitrate=(\i)=>\{let \i=1e3\*Math.round\(\2\/1e3\);[^{}]{0,80}\(0,(\i)\.(\i)\)\(\{bitrate:\i\}\)\};)/,
                    replace: "$1handleChangeLivingRoom=flags=>{(0,$3.$4)({flags})};",
                },
                {
                    match: /(this\.renderRegionOverride\((\i)\),)(?=!\2\.isGuildVoice)/,
                    replace: "$1$self.renderSetting($2,this.props.canManageChannels,this.handleChangeLivingRoom),",
                },
            ],
        },
        {
            find: "seatedCount:",
            replacement: {
                match: /(\.getRoomUsers\((\i)\).{1,1200}?role:"region","aria-label":\i\(\),children:\[)/,
                replace: "$1$self.render($2),",
            },
        },
        {
            find: /avatarDecoration:\i,avatarClassName:\i\?\.avatarClassName,renderIcon:/,
            group: true,
            replacement: [
                {
                    match: /;(?=if\(null==(\i)\|\|null==(\i)\)return null;let [^;]{1,250}?Math\.ceil\(1\.2\*(\i)\))/,
                    replace: ";let roomAvatarDecoration=$self.useRoomAvatarDecoration($1,$2,$3);",
                },
                {
                    match: /avatarDecoration:(\i),(?=avatarClassName:)/g,
                    replace: "avatarDecoration:roomAvatarDecoration??$1,",
                },
            ],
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
