import { showToast } from "@webpack/common";
import definePlugin from "@utils/types";
import type { KeyboardEvent, PointerEvent } from "react";
import { FosscordAuthor } from "../fosscordCore/shared";
import managedStyle from "./style.css?managed";

type Emoji = { id?: string; name?: string; surrogates?: string };
type FavoriteSettings = { updateAsync(field: string, update: (value: { emojis: string[] }) => false | undefined, delay: number): Promise<void> };
let favorites: FavoriteSettings | undefined;
let updateDelay = 0;
let getEmojiKey = (emoji: Emoji): string | null => emoji.id ?? emoji.name ?? null;

function move(source: string, target: string | number) {
    if (!favorites) return;
    void favorites
        .updateAsync(
            "favoriteEmojis",
            (draft) => {
                const from = draft.emojis.indexOf(source);
                const to = typeof target === "number" ? from + target : draft.emojis.indexOf(target);
                if (from < 0 || to < 0 || to >= draft.emojis.length || from === to) return false;
                draft.emojis.splice(from, 1);
                draft.emojis.splice(to, 0, source);
            },
            updateDelay,
        )
        .catch(() => showToast({ text: "Could not save your favorite emoji order.", variant: "critical" }));
}

function beginReorder(event: PointerEvent, key: string) {
    if (!event.isPrimary || event.button !== 0 || event.pointerType === "touch") return;
    const source = event.currentTarget;
    const { pointerId, clientX, clientY } = event;
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    let active = false;
    let target: Element | null = null;

    function update(pointer: globalThis.PointerEvent) {
        if (pointer.pointerId !== pointerId) return;
        if (!active && Math.hypot(pointer.clientX - clientX, pointer.clientY - clientY) < 6) return;
        active = true;
        pointer.preventDefault();
        source.setAttribute("data-fosscord-emoji-drag", "");
        const hovered = document.elementFromPoint(pointer.clientX, pointer.clientY)?.closest("[data-fosscord-favorite]");
        const next = hovered && hovered !== source && source.closest("[role=grid]") === hovered.closest("[role=grid]") ? hovered : null;
        if (next === target) return;
        target?.removeAttribute("data-fosscord-emoji-drop");
        target = next;
        target?.setAttribute("data-fosscord-emoji-drop", "");
    }

    function end(pointer?: globalThis.PointerEvent) {
        if (pointer && pointer.pointerId !== pointerId) return;
        controller.abort();
        source.removeAttribute("data-fosscord-emoji-drag");
        target?.removeAttribute("data-fosscord-emoji-drop");
        if (!active || pointer?.type !== "pointerup") return;
        const dropKey = target?.getAttribute("data-fosscord-favorite");
        if (dropKey) move(key, dropKey);
        const preventClick = (click: MouseEvent) => {
            click.preventDefault();
            click.stopImmediatePropagation();
        };
        document.addEventListener("click", preventClick, { capture: true, once: true });
        setTimeout(() => document.removeEventListener("click", preventClick, true), 0);
    }

    document.addEventListener("pointermove", update, options);
    document.addEventListener("pointerup", end, options);
    document.addEventListener("pointercancel", end, options);
    document.addEventListener("dragstart", (drag) => drag.preventDefault(), options);
    window.addEventListener("blur", () => end(), { signal: controller.signal });
}

export default definePlugin({
    name: "FosscordFavoriteEmoji",
    description: "Reorders favorite emoji with drag and drop or Alt + Left and Alt + Right.",
    authors: [FosscordAuthor],
    required: true,
    managedStyle,
    useSettings(settings: FavoriteSettings, delay: number, emojiKey: typeof getEmojiKey) {
        favorites = settings;
        updateDelay = delay;
        getEmojiKey = emojiKey;
        return {};
    },
    itemProps(emoji: Emoji, inFavorites: boolean) {
        const key = inFavorites && getEmojiKey(emoji);
        if (!key) return {};
        return {
            "data-fosscord-favorite": key,
            onPointerDownCapture(event: PointerEvent) {
                beginReorder(event, key);
            },
            onKeyDownCapture(event: KeyboardEvent) {
                if (!event.altKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
                event.preventDefault();
                event.stopPropagation();
                const next = event.key === "ArrowLeft" ? -1 : 1;
                move(key, getComputedStyle(event.currentTarget).direction === "rtl" ? -next : next);
            },
        };
    },
    patches: [
        {
            find: 'updateAsync("favoriteEmojis"',
            all: true,
            replacement: {
                match: /(?=Sw:function\(\i\)\{let \i=(\i)\(\i\);null!=\i&&(\i\.\i)\.updateAsync\("favoriteEmojis",.{1,190}?,(\i\.\i\.INFREQUENT_USER_ACTION)\)\})/,
                replace: "...$self.useSettings($2,$3,$1),",
            },
        },
        {
            find: "emojiItemKey:",
            all: true,
            replacement: [
                {
                    match: /(emojiItemKey:\i,isInspected:\i,.{1,660}?inNitroLockedSection:\i)(?=\},\i\)\}\}\}function \i\(\i\)\{return.{1,300}?\}if\((\i)!==\i\.\i\.TOP_GUILD_EMOJI\))/,
                    replace: '$1,fosscordFavorites:$2==="FAVORITES"',
                },
                {
                    match: /(\.createElement\)\("li",\{)(?=\.\.\.\i,key:\i,ref:)/,
                    replace: "$1...$self.itemProps(arguments[0].descriptor.emoji,arguments[0].fosscordFavorites),",
                },
            ],
        },
    ],
});
