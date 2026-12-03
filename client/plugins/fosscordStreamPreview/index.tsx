import type { ReactElement } from "react";
import definePlugin from "@utils/types";
import { findByCodeLazy } from "@webpack";
import { FosscordAuthor } from "../fosscordCore/shared";
import managedStyle from "./style.css?managed";

const usePreview = findByCodeLazy("shouldFetchPreview:", "getIsPreviewLoading") as (
    guildId: string,
    channelId: string,
    ownerId: string,
) => {
    previewUrl?: string;
};

function StreamThumbnail({ guildId, channelId, userId, badge }: { guildId: string; channelId: string; userId: string; badge: ReactElement }) {
    const { previewUrl } = usePreview(guildId, channelId, userId);
    return previewUrl ? <img className="fosscord-stream-thumbnail" src={previewUrl} alt="Live stream preview" /> : badge;
}

export default definePlugin({
    name: "FosscordStreamPreview",
    description: "Shows live stream thumbnails beside streamers in the voice channel sidebar.",
    authors: [FosscordAuthor],
    managedStyle,
    required: true,
    render(guildId: string | undefined, channelId: string | undefined, userId: string, badge: ReactElement) {
        return guildId && channelId ? <StreamThumbnail key={badge.key} guildId={guildId} channelId={channelId} userId={userId} badge={badge} /> : badge;
    },
    patches: [
        {
            find: /guildId:\i,channelId:\i,user:\i,disconnected:\i,isHovered:\i,soundboardMuted:/,
            all: true,
            replacement: {
                match: /(guildId:(\i),channelId:(\i),user:(\i),disconnected:\i,isHovered:\i,soundboardMuted:\i\}=\i;.{1,4500}?\.push\()(\(0,\i\.jsx\)\(\i\.Ay,\{size:\i\.Ay\.Sizes\.SMALL\},"stream"\))(?=\))/,
                replace: "$1$self.render($2,$3,$4.id,$5)",
            },
        },
    ],
});
