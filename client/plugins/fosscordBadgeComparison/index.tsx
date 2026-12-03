import type { NavContextMenuPatchCallback } from "@api/ContextMenu";
import definePlugin from "@utils/types";
import type { RenderModalProps } from "@vencord/discord-types";
import { Menu, Modal, openModal, RelationshipStore, RestAPI, UserStore, useEffect, useState } from "@webpack/common";
import { FosscordAuthor } from "../fosscordCore/shared";
import managedStyle from "./style.css?managed";

type Badge = {
    badge_id: number | string;
    name: string;
    owned: boolean;
    hidden?: boolean;
    info_label?: string;
    current_tier?: string;
    simple_icon_raster_url?: string;
    tiers?: { key: string; name: string }[];
};

async function getBadges(id: string): Promise<Badge[]> {
    const response = await RestAPI.get({ url: `/users/${encodeURIComponent(id)}/badges` });
    return (response.body.badges as Badge[]).filter((badge) => badge.owned && !badge.hidden);
}

function BadgeCell({ badge }: { badge?: Badge }) {
    if (!badge)
        return (
            <td>
                <span className="fosscord-badge-comparison-muted">—</span>
            </td>
        );
    const tier = badge.tiers?.find((item) => item.key === badge.current_tier)?.name;
    return (
        <td>
            <span className="fosscord-badge-comparison-value">
                {badge.simple_icon_raster_url && <img src={badge.simple_icon_raster_url} alt="" />}
                <span>
                    {tier ?? "Unlocked"}
                    {badge.info_label && <small>{badge.info_label}</small>}
                </span>
            </span>
        </td>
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
                                <BadgeCell badge={yours.get(id)} />
                                <BadgeCell badge={theirs.get(id)} />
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
});
