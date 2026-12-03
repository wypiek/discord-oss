import { useState } from "@webpack/common";

type Props = {
    sources: (string | null | undefined)[];
    className?: string;
};

export function BadgeImage({ sources, className }: Props) {
    const [failed, setFailed] = useState<string[]>([]);
    const src = sources.find((url): url is string => !!url && !failed.includes(url));
    if (!src) return null;

    return <img key={src} src={src} className={className} alt="" aria-hidden="true" draggable={false} onError={() => setFailed((urls) => [...urls, src])} />;
}
