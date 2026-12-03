import { enableStyle } from "@api/Styles";
import definePlugin from "@utils/types";
import { RestAPI, useEffect, useState } from "@webpack/common";
import { FosscordAuthor } from "../fosscordCore/shared";
import managedStyle from "./style.css?managed";

type Activity = { hours: number[]; days: number[]; created_at: string; default_view?: "chart" | "summary" };
type Invite = { code?: string; guild?: { id: string } };
const hourLabel = (hour: number) => `${String(hour).padStart(2, "0")}:00`;
const weekday = (day: number) => new Intl.DateTimeFormat(undefined, { weekday: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, 7 + day)));

function InviteActivity({ code }: { code: string }) {
    const [activity, setActivity] = useState<Activity | null>(null);
    useEffect(() => {
        let closed = false;
        enableStyle(managedStyle);
        setActivity(null);
        void RestAPI.get({ url: `/invites/${encodeURIComponent(code)}`, query: { with_activity: true } }).then(
            ({ body }) => {
                if (!closed) setActivity(body.activity ?? null);
            },
            () => undefined,
        );
        return () => {
            closed = true;
        };
    }, [code]);
    if (!activity) return <span className="fosscord-invite-card-anchor" hidden />;
    const maximum = Math.max(...activity.hours);
    const peakHour = activity.hours.indexOf(maximum);
    const peakDay = activity.days.indexOf(Math.max(...activity.days));
    const chart = (
        <>
            <div className="fosscord-invite-bars" aria-hidden="true">
                {activity.hours.map((count, hour) => (
                    <span key={hour} style={{ height: `${count ? Math.max(3, (count / maximum) * 100) : 0}%` }} title={`${hourLabel(hour)} · ${count} messages`} />
                ))}
            </div>
            <div className="fosscord-invite-axis" aria-hidden="true">
                <span>00:00</span>
                <span>06:00</span>
                <span>12:00</span>
                <span>18:00</span>
                <span>24:00</span>
            </div>
        </>
    );
    const summary = (
        <p>
            Peak hour {hourLabel(peakHour)} UTC. Busiest day {weekday(peakDay)}. Created {new Date(activity.created_at).toLocaleDateString()}.
        </p>
    );
    const startsWithSummary = activity.default_view === "summary";
    return (
        <section className="fosscord-invite-activity fosscord-invite-card-anchor" aria-label="Server activity in the past seven days">
            <strong>Server activity</strong>
            <small>Past seven days · UTC</small>
            {startsWithSummary ? summary : chart}
            <details>
                <summary>{startsWithSummary ? "Activity chart" : "Activity summary"}</summary>
                {startsWithSummary ? chart : summary}
            </details>
        </section>
    );
}

export default definePlugin({
    name: "FosscordInviteActivity",
    description: "Shows seven days of public text-channel activity on guild invite cards.",
    authors: [FosscordAuthor],
    managedStyle,
    required: true,
    render(invite: Invite | undefined) {
        return invite?.guild && invite.code ? <InviteActivity code={invite.code} /> : null;
    },
    patches: [
        {
            find: "showInviteSettings:",
            replacement: {
                match: /(online:(\i)\.approximate_presence_count,total:\2\.approximate_member_count,flat:\i\}\)\}\),)(?=\(0,\i\.jsx\)\(\i\.\i,\{guild:\i,roles:\2\.roles)/,
                replace: "$1$self.render($2),",
            },
        },
        {
            find: /guild:\i\.guild,onlineCount:\i\.approximate_presence_count/,
            all: true,
            replacement: {
                match: /\(0,(\i)\.jsx\)\((\i),\{guild:(\i)\.guild,onlineCount:\3\.approximate_presence_count\}\)/g,
                replace: "(0,$1.jsxs)($1.Fragment,{children:[$&,$self.render($3)]})",
            },
        },
    ],
});
