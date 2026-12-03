import { ChatBarButton, type ChatBarButtonFactory } from "@api/ChatButtons";
import type { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { insertTextIntoChatInputBox } from "@utils/discord";
import definePlugin from "@utils/types";
import type { RenderModalProps } from "@vencord/discord-types";
import { Menu, MessageActions, Modal, openModal, Parser, React, UserStore, useState } from "@webpack/common";
import { FosscordAuthor } from "../fosscordCore/shared";
import managedStyle from "./style.css?managed";

const formats = ["F", "f", "D", "S", "s", "d", "T", "t", "R"] as const;
type Format = (typeof formats)[number];

function localDateTime(date: Date) {
    const pad = (value: number) => String(value).padStart(2, "0");
    return [
        `${String(date.getFullYear()).padStart(4, "0")}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
        `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`,
    ];
}

function TimestampEditor({ modal, timestamp, initialFormat, apply }: { modal: RenderModalProps; timestamp?: number; initialFormat: Format; apply: (token: string) => void }) {
    const initial = new Date(timestamp === undefined ? Date.now() : timestamp * 1000);
    const [date, setDate] = useState(localDateTime(initial)[0]);
    const [time, setTime] = useState(localDateTime(initial)[1]);
    const [format, setFormat] = useState(initialFormat);
    const formatId = React.useId();
    const next = new Date(`${date}T${time}`);
    const valid = Number.isFinite(+next) && localDateTime(next)[0] === date && localDateTime(next)[1].startsWith(time);
    const seconds = date === localDateTime(initial)[0] && time === localDateTime(initial)[1] ? Math.floor(+initial / 1000) : Math.floor(+next / 1000);
    const token = (style: Format) => `<t:${seconds}:${style}>`;
    const timezone = valid ? new Intl.DateTimeFormat(undefined, { timeZoneName: "longOffset" }).formatToParts(next).find((part) => part.type === "timeZoneName")?.value : undefined;
    return (
        <Modal
            {...modal}
            title={timestamp === undefined ? "Insert timestamp" : "Edit timestamp"}
            actions={[
                { text: "Cancel", variant: "secondary", onClick: modal.onClose },
                {
                    text: timestamp === undefined ? "Insert" : "Apply to edit",
                    variant: "primary",
                    disabled: !valid,
                    onClick: () => {
                        if (valid) {
                            apply(token(format));
                            modal.onClose();
                        }
                    },
                },
            ]}
        >
            <div className="fosscord-timestamp-fields">
                <label>
                    Date
                    <input type="date" value={date} onChange={(event) => setDate(event.currentTarget.value)} required />
                </label>
                <label>
                    Time
                    <input type="time" step={1} value={time} onChange={(event) => setTime(event.currentTarget.value)} required />
                </label>
            </div>
            <p className="fosscord-timestamp-zone">{timezone && `${timezone} · `}Everyone sees the timestamp in their own time zone.</p>
            <fieldset className="fosscord-timestamp-formats">
                <legend>Display format</legend>
                {formats.map((style) => (
                    <label key={style}>
                        <input name={formatId} type="radio" checked={format === style} onChange={() => setFormat(style)} />
                        {valid ? Parser.parse(token(style)) : style}
                    </label>
                ))}
            </fieldset>
        </Modal>
    );
}

function TimestampIcon() {
    return (
        <span aria-hidden="true" className="fosscord-timestamp-icon">
            ◷
        </span>
    );
}

const TimestampButton: ChatBarButtonFactory = ({ isAnyChat }) =>
    isAnyChat ? (
        <ChatBarButton
            tooltip="Insert timestamp"
            onClick={() => openModal((modal) => <TimestampEditor modal={modal} initialFormat="f" apply={(token) => insertTextIntoChatInputBox(`${token} `)} />)}
            buttonProps={{ "aria-haspopup": "dialog" }}
        >
            <TimestampIcon />
        </ChatBarButton>
    ) : null;

const editTimestamps: NavContextMenuPatchCallback = (children, { message }) => {
    if (!message || message.author?.id !== UserStore.getCurrentUser()?.id || typeof message.content !== "string") return;
    const content: string = message.content;
    const matches = [...content.matchAll(/<t:(-?\d{1,13})(?::([FfDSsdTtR]))?>/g)].filter((match) => Number.isFinite(+new Date(Number(match[1]) * 1000)));
    if (!matches.length) return;
    const action = (match: RegExpMatchArray) => () =>
        openModal((modal) => (
            <TimestampEditor
                modal={modal}
                timestamp={Number(match[1])}
                initialFormat={(match[2] as Format | undefined) ?? "f"}
                apply={(token) =>
                    MessageActions.startEditMessage(message.channel_id, message.id, content.slice(0, match.index) + token + content.slice(match.index! + match[0].length))
                }
            />
        ));
    children.push(
        matches.length === 1 ? (
            <Menu.MenuItem id="fosscord-edit-timestamp" label="Edit timestamp" action={action(matches[0])} />
        ) : (
            <Menu.MenuItem id="fosscord-edit-timestamp" label="Edit timestamp">
                {matches.map((match, index) => (
                    <Menu.MenuItem
                        key={match.index}
                        id={`fosscord-edit-timestamp-${index}`}
                        label={
                            <span>
                                {index + 1}. {Parser.parse(match[0])}
                            </span>
                        }
                        action={action(match)}
                    />
                ))}
            </Menu.MenuItem>
        ),
    );
};

export default definePlugin({
    name: "FosscordTimestamps",
    description: "Inserts local-time timestamps and edits them in your messages.",
    authors: [FosscordAuthor],
    required: true,
    dependencies: ["ChatInputButtonAPI"],
    managedStyle,
    chatBarButton: { icon: TimestampIcon, render: TimestampButton },
    contextMenus: { message: editTimestamps },
});
