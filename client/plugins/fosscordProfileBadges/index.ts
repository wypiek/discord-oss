import definePlugin from "@utils/types";
import { React } from "@webpack/common";
import type { SyntheticEvent } from "react";

import { FosscordAuthor } from "../fosscordCore/shared";
import { BadgeImage } from "./BadgeImage";
import managedStyle from "./style.css?managed";

const DIRECTORY_STAFF_BADGE_ID = 22;
const STAFF_BADGE_ID = "1";

export default definePlugin({
    name: "FosscordProfileBadges",
    description:
        "Lets the badge customization panel reorder and hide this instance's own profile badges, including the Staff and Features badges, and shows larger icons in the badge directory.",
    authors: [FosscordAuthor],
    required: true,
    managedStyle,
    directoryBadgeId: (id: string) => (id === STAFF_BADGE_ID || id.startsWith("staff-role-") ? DIRECTORY_STAFF_BADGE_ID : id),
    profileBadgeImageError:
        (badge: { simple_icon_url?: string }, icon: string) =>
        ({ currentTarget }: SyntheticEvent<HTMLImageElement>) => {
            const sources = [...new Set([icon, badge.simple_icon_url].filter((src): src is string => !!src))];
            const next = sources[sources.indexOf(currentTarget.getAttribute("src") ?? "") + 1];
            if (next) currentTarget.src = next;
        },
    renderDirectoryBadgeIcon: (badge: { simple_icon_url?: string; simple_icon_raster_url?: string }, className: string) =>
        React.createElement(BadgeImage, { sources: [badge.simple_icon_url, badge.simple_icon_raster_url], className }),
    patches: [
        {
            find: "premium_tenure_1_month_v2:1",
            replacement: {
                match: /(function \i\((\i)\)\{let (\i)=\i\[\2\];if\(null!=\3\)return \3;let (\i)=\i\.\$\[\2\.toUpperCase\(\)\];return"number"==typeof \4\?\4:)void 0\}/,
                replace: "$1$self.directoryBadgeId($2)}",
            },
        },
        {
            find: ".PREMIUM_TENURE])",
            replacement: [
                {
                    match: /(function \i\(\i\)\{)return \i===\i\.\i\.STAFF\}/,
                    replace: "$1return!1}",
                },
                {
                    match: /return new Set\(\i\?\[\i\.\i\.STAFF\]:\[\i\.\i\.STAFF,\i\.\i\.PREMIUM_TENURE\]\)/,
                    replace: "return new Set()",
                },
            ],
        },
        {
            find: /src:\i\.iconSrc\?\?\(0,\i\.\i\)\(\i\.icon\),/,
            all: true,
            replacement: {
                match: /src:(\i)\.iconSrc\?\?(\(0,\i\.\i\)\(\1\.icon\)),/,
                replace: "$&onError:$self.profileBadgeImageError($1,$2),",
            },
        },
        {
            find: '"view_your_badges_pressed"',
            replacement: {
                match: /null!=\i\.simple_icon_url&&\(0,\i\.jsx\)\("img",\{src:(\i)\.simple_icon_url,alt:"","aria-hidden":!0,draggable:!1,className:(\i\.\i)\}\)/,
                replace: "$self.renderDirectoryBadgeIcon($1,$2)",
            },
        },
    ],
});
