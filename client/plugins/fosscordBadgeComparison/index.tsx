import type { NavContextMenuPatchCallback } from "@api/ContextMenu";
import definePlugin from "@utils/types";
import type { RenderModalProps } from "@vencord/discord-types";
import { Menu, Modal, openModal, RelationshipStore, RestAPI, UserStore, useEffect, useState, useStateFromStores } from "@webpack/common";
import { FosscordAuthor } from "../fosscordCore/shared";
import { BadgeImage } from "../fosscordProfileBadges/BadgeImage";
import managedStyle from "./style.css?managed";

type Badge = {
    badge_id: number | string;
    name: string;
    owned: boolean;
    hidden?: boolean;
    info_label?: string;
    current_tier?: string;
    simple_icon_raster_url?: string;
    simple_icon_url?: string;
    tiers?: { key: string; name: string }[];
};

type BadgeDetails = {
    badge: Badge;
    viewerBadge?: Badge;
    isViewingOtherUser: boolean;
    displayedUserId?: string;
    targetUsername?: string;
};

async function getBadges(id: string): Promise<Badge[]> {
    const response = await RestAPI.get({ url: `/users/${encodeURIComponent(id)}/badges` });
    return (response.body.badges as Badge[]).filter((badge) => badge.owned && !badge.hidden);
}

function BadgeValue({ badge }: { badge?: Badge }) {
    if (!badge) return <span className="fosscord-badge-comparison-muted">Not unlocked</span>;
    const tier = badge.tiers?.find((item) => item.key === badge.current_tier)?.name;
    return (
        <span className="fosscord-badge-comparison-value">
            <BadgeImage sources={[badge.simple_icon_raster_url, badge.simple_icon_url]} />
            <span>
                {tier ?? "Unlocked"}
                {badge.info_label && <small>{badge.info_label}</small>}
            </span>
        </span>
    );
}

function BadgePair({ badge, viewerBadge, displayedUserId, targetUsername }: BadgeDetails) {
    const isFriend = useStateFromStores([RelationshipStore], () => !!displayedUserId && RelationshipStore.isFriend(displayedUserId), [displayedUserId]);
    if (!isFriend || !targetUsername || !badge.owned || badge.hidden) return null;

    return (
        <dl className="fosscord-badge-comparison-pair" aria-label="Badge comparison">
            <div>
                <dt>You</dt>
                <dd>
                    {viewerBadge?.hidden ? <span className="fosscord-badge-comparison-muted">Hidden</span> : <BadgeValue badge={viewerBadge?.owned ? viewerBadge : undefined} />}
                </dd>
            </div>
            <div>
                <dt>{targetUsername}</dt>
                <dd>
                    <BadgeValue badge={badge} />
                </dd>
            </div>
        </dl>
    );
}

function BadgeComparison({ modal, owner, friend, name }: { modal: RenderModalProps; owner: string; friend: string; name: string }) {
    const [lists, setLists] = useState<[Badge[], Badge[]] | null>(null);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        let closed = false;
        void Promise.all([getBadges(owner), getBadges(friend)]).then(
            (result) => {
                if (!closed) setLists(result);
            },
            () => {
                if (!closed) setFailed(true);
            },
        );
        return () => {
            closed = true;
        };
    }, [owner, friend]);
    const yours = new Map(lists?.[0].map((badge) => [String(badge.badge_id), badge]));
    const theirs = new Map(lists?.[1].map((badge) => [String(badge.badge_id), badge]));
    const ids = [...new Set([...theirs.keys(), ...yours.keys()])];
    return (
        <Modal {...modal} title="Compare badges" actions={[{ text: "Done", variant: "secondary", onClick: modal.onClose }]}>
            {failed ? (
                <p role="alert">Could not load badges.</p>
            ) : !lists ? (
                <p role="status">Loading badges…</p>
            ) : !ids.length ? (
                <p>No visible badges to compare.</p>
            ) : (
                <table className="fosscord-badge-comparison">
                    <thead>
                        <tr>
                            <th scope="col">Badge</th>
                            <th scope="col">You</th>
                            <th scope="col">{name}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {ids.map((id) => (
                            <tr key={id}>
                                <th scope="row">{(theirs.get(id) ?? yours.get(id))?.name}</th>
                                <td>
                                    <BadgeValue badge={yours.get(id)} />
                                </td>
                                <td>
                                    <BadgeValue badge={theirs.get(id)} />
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
        </Modal>
    );
}

const compareBadges: NavContextMenuPatchCallback = (children, { user }) => {
    const self = UserStore.getCurrentUser();
    if (!self || !user || user.id === self.id || !RelationshipStore.isFriend(user.id)) return;
    children.push(
        <Menu.MenuItem
            id="fosscord-compare-badges"
            label="Compare badges"
            action={() => openModal((modal) => <BadgeComparison modal={modal} owner={self.id} friend={user.id} name={user.globalName ?? user.username} />)}
        />,
    );
};

export default definePlugin({
    name: "FosscordBadgeComparison",
    description: "Compares the visible badges you and a friend have unlocked.",
    authors: [FosscordAuthor],
    required: true,
    managedStyle,
    contextMenus: { "user-profile-overflow-menu": compareBadges, "user-context": compareBadges },
    renderBadgePair: (details: BadgeDetails) => (details.isViewingOtherUser ? <BadgePair {...details} /> : null),
    patches: [
        {
            find: '"view_your_badges_pressed"',
            replacement: {
                match: /(function \i\((\i)\)\{let\{badge:\i,viewerBadge:\i,onClose:\i,isViewingOtherUser:\i,targetUsername:\i,displayedUserId:\i,[\s\S]{0,8000}?children:\[)(\i&&\(0,\i\.jsx\)\(\i\.\i,\{type:"info",message:\i\.intl\.format\(\i\.t\.\i,\{onGoToSettings:)/,
                replace: "$1$self.renderBadgePair($2),$3",
            },
        },
    ],
});
