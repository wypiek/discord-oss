import definePlugin from "@utils/types";
import { findByCodeLazy } from "@webpack";
import { ChannelStore, ContextMenuApi, Menu } from "@webpack/common";
import { FosscordAuthor } from "../fosscordCore/shared";
import managedStyle from "./style.css?managed";

type Action = {
    id: number;
    style: number;
    label: string;
    description?: string;
    emoji?: { id?: string; name?: string; animated?: boolean };
    custom_id?: string;
    url?: string;
    disabled?: boolean;
};
type Overflow = { type: 25; id: number; groups: { label?: string; components: Action[] }[]; disabled?: boolean };
type Message = { id: string; channel_id: string; flags: number; author: { id: string }; application_id?: string; application?: { id: string } };
const execute = findByCodeLazy("canQueueInteraction", "component_type:");

function ActionLabel({ action }: { action: Action }) {
    const emoji = action.emoji;
    return (
        <span className="fosscord-overflow-label">
            {emoji?.id ? (
                <img alt={emoji.name ?? ""} src={`/emojis/${encodeURIComponent(emoji.id)}.${emoji.animated ? "gif" : "png"}?size=32`} />
            ) : emoji?.name ? (
                <span aria-hidden="true">{emoji.name}</span>
            ) : null}
            <span>
                {action.label}
                {action.description && <small>{action.description}</small>}
            </span>
            {action.style === 3 && <span aria-hidden="true">↗</span>}
        </span>
    );
}

function activate(action: Action, message?: Message) {
    if (action.style === 3) {
        const url = URL.canParse(action.url ?? "") ? new URL(action.url!) : null;
        if (url && ["https:", "http:"].includes(url.protocol)) window.open(url.href, "_blank", "noopener,noreferrer");
        return;
    }
    if (!message || !action.custom_id) return;
    void execute({
        componentType: 26,
        messageId: message.id,
        messageFlags: message.flags,
        customId: action.custom_id,
        componentId: action.id,
        applicationId: message.application_id ?? message.application?.id ?? message.author.id,
        channelId: message.channel_id,
        guildId: ChannelStore.getChannel(message.channel_id)?.guild_id,
    });
}

function OverflowMenu({ overflow, message }: { overflow: Overflow; message?: Message }) {
    return (
        <button
            type="button"
            className="fosscord-overflow-trigger"
            aria-label="Message actions"
            aria-haspopup="menu"
            disabled={overflow.disabled}
            onClick={(event) => {
                event.stopPropagation();
                ContextMenuApi.openContextMenu(event, () => (
                    <Menu.Menu navId="fosscord-overflow-actions" aria-label="Message actions" onClose={ContextMenuApi.closeContextMenu}>
                        {overflow.groups.map((group, index) => (
                            <Menu.MenuGroup key={index} label={group.label}>
                                {group.components.map((action) => (
                                    <Menu.MenuItem
                                        key={action.id}
                                        id={String(action.id)}
                                        label={<ActionLabel action={action} />}
                                        color={action.style === 2 ? "danger" : undefined}
                                        disabled={action.disabled || (!message && action.style !== 3)}
                                        action={() => activate(action, message)}
                                    />
                                ))}
                            </Menu.MenuGroup>
                        ))}
                    </Menu.Menu>
                ));
            }}
        >
            <span aria-hidden="true">···</span>
        </button>
    );
}

export default definePlugin({
    name: "FosscordOverflowMenu",
    description: "Renders grouped action menus in message sections.",
    authors: [FosscordAuthor],
    required: true,
    managedStyle,
    render(overflow: Overflow, message?: Message) {
        return <OverflowMenu overflow={overflow} message={message} />;
    },
    patches: [
        {
            find: /case \i\.I5\.SECTION:\{let \i=\i\.components\.map/,
            all: true,
            replacement: {
                match: /(\.map\(\(\i,\i\)=>\(function \i\((\i),\i\)\{)(?=if\(!function\(\i\)\{switch\(\i\)\{case \i\.I5\.ACTION_ROW:)/,
                replace: "$1if($2.type===25)return $2;",
            },
        },
        {
            find: /\.I5\.SECTION:return\(0,\i\.jsx\)\(\i,\{\.\.\.\i,renderComponents:/,
            all: true,
            replacement: {
                match: /(children:function\((\i)\)\{switch\(\2\.type\)\{)(case \i\.I5\.BUTTON:return.+?case \i\.I5\.THUMBNAIL:return.+?\}\}\(\i\)\}\)\]\}\),null!=(\i)\?)/,
                replace: "$1case 25:return $self.render($2,$4);$3",
            },
        },
    ],
});
