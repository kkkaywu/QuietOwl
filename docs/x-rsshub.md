# How QuietOwl reads X posts through a public RSSHub instance

[简体中文](x-rsshub.zh-CN.md) · [Follow an X account](../README.md#follow-a-public-x-account) · [App architecture](architecture.md)

**QuietOwl schedules each check. RSSHub turns recent X posts into a feed.** A public instance is a server that someone else runs. Many readers can request the same feed URL. You can subscribe in QuietOwl without following the account on X or configuring an official X API token.

A successful check means QuietOwl received a feed it could validate. Which posts appear depends on what X serves, how the instance is configured and what it has cached.

![Sequence diagram. QuietOwl requests a user feed from RSSHub. A cache hit skips the X read. On a miss, RSSHub tries the public timeline. QuietOwl checks the XML feed, verifies the author and records new or revised posts.](x-rsshub.svg)

## How a handle becomes a watch

The examples use the fictional handle `@Owl_Demo`. QuietOwl extracts `owl_demo` locally from the handle, a profile link or a post link. The request to RSSHub omits the share parameters and post ID. Pasting a `/with_replies` link also selects the ordinary user feed.

| Action | What QuietOwl does |
| --- | --- |
| Enter a handle or save only the profile | Process the handle locally. Saving the link alone starts no watch. |
| Choose **查找订阅源** | The local server sends `GET /twitter/user/owl_demo` to the instance shown in the app. The default is `https://rsshub.app`. |
| Confirm the selection | Save only the posts you picked. Selecting **持续跟踪** also creates a watch with the subject, interval and query `{"provider":"rsshub","target":"owl_demo"}`. |
| A check is due or you choose **立即检查** | The server reads the same route on the current instance. Scheduled checks continue with the browser closed while the QuietOwl server runs. |

RSSHub retains the route name `twitter`. One server setting selects the instance for all RSSHub watches. A change of instance also affects existing watches. If a check fails, QuietOwl does not try other instances or switch to the paid X reader.

QuietOwl polls for updates. Its worker looks for due watches at startup and every 30 seconds. A watch set to 60 minutes normally requests the feed about once an hour. **立即检查** starts a check early and schedules the next one relative to that check. The public instance controls cache expiry independently of this schedule.

## How RSSHub finds the posts

This description follows the [user timeline route](https://github.com/DIYgod/RSSHub/blob/8a827c677642229c4e55e056fe7c3f12ce90ad29/lib/routes/twitter/user.ts) at [RSSHub revision `8a827c67`](https://github.com/DIYgod/RSSHub/commit/8a827c677642229c4e55e056fe7c3f12ce90ad29). Public instances can run different versions.

1. **Check the cache.** An instance with [route caching](https://github.com/DIYgod/RSSHub/blob/8a827c677642229c4e55e056fe7c3f12ce90ad29/lib/middleware/cache.ts) enabled can reuse a previous result. Several requests for a route can return the same posts. The operator controls cache expiry.
2. **Read public content.** When RSSHub needs fresh data, the [logged-out reader](https://github.com/DIYgod/RSSHub/blob/8a827c677642229c4e55e056fe7c3f12ce90ad29/lib/routes/twitter/api/logged-out-api/api.ts) looks for timeline data embedded in the public profile page. If the page lacks a timeline, the reader can request the GraphQL data that X serves to guests. Some intermediate results have their own caches.
3. **Handle missing data.** If guest access fails or yields an empty list, [an instance with additional access](https://github.com/DIYgod/RSSHub/blob/8a827c677642229c4e55e056fe7c3f12ce90ad29/lib/routes/twitter/api/index.ts) can try its configured reader. The feed alone rarely tells you which path a particular instance took.
4. **Return a feed.** RSSHub maps the account to a channel and posts to entries. Its [output template](https://github.com/DIYgod/RSSHub/blob/8a827c677642229c4e55e056fe7c3f12ce90ad29/lib/middleware/template.tsx) renders RSS or another supported format. QuietOwl parses RSS or Atom XML without fetching each linked post.

Guest access usually covers a few recent original posts. The [guest reader](https://github.com/DIYgod/RSSHub/blob/8a827c677642229c4e55e056fe7c3f12ce90ad29/lib/routes/twitter/api/logged-out-api/guest.ts) describes roughly five. A pinned post can appear on some paths. QuietOwl examines at most the first 12 entries in the response. A larger local limit cannot recover posts the instance never returned. Replies can be absent even when you check frequently. A busy account can publish enough posts to push others out of view between checks.

## How a post enters the briefing

This simplified response contains one item. A feed can also include publication times, media and summaries.

```xml
<rss version="2.0">
	<channel>
		<title>Twitter @夜间观测</title>
		<link>https://x.com/owl_demo</link>
		<item>
			<title>夜间观测 105</title>
			<link>https://x.com/owl_demo/status/105</link>
			<description>新增一处观测点。</description>
		</item>
	</channel>
</rss>
```

| RSS field | How QuietOwl uses it |
| --- | --- |
| `channel/link` and `channel/title` | Verify the profile URL. Extract the preview display name `accountName` from a matching title format. |
| `item/link` | Build the canonical `url` and string identifier `key = "105"` independently of the instance's `guid`. |
| `item/title`, `content:encoded` and `description` | Keep the title. Use the post body when present and fall back to the summary. Show a short excerpt in the preview. |
| `item/pubDate` | Store as `published`. This example omits it, so its value is `null`. The server records its own reading time in `observedAt`. |

- **Check identity.** QuietOwl checks the channel profile URL and the author in each post link. It skips valid posts linked to other authors. A mismatched profile, no verifiable posts or duplicate post IDs cause a failed read. The display name is only a label. Recheck an account if its handle changes hands.
- **Find the post.** The link above supplies post ID `105`. Within a subject, the provider and post ID identify the event. Multiple goals can assess the same event separately. A copy from another provider can have its own record.
- **Compare content.** QuietOwl cleans the text and fingerprints the title, body and summary. A change under the same ID creates a revision and preserves the previous version. Identical content or a timestamp change alone creates no revision. A post leaving the visible window does not establish deletion.
- **Keep your initial selection.** A preview stays in server memory for up to 30 minutes. When you start a watch, QuietOwl keeps a hash of each skipped item's key and a content fingerprint. The watch continues to skip that item until the content changes.

## Why five posts can yield zero changes

In this hourly example the reader saves four of the first five posts and skips the oldest, `101`. A dash means the count does not apply or the read failed.

| Time | What happened | Read | Added or revised | Total saved posts |
| --- | --- | ---: | ---: | ---: |
| 09:00 | Preview and save `102` through `105` | 5 | — | 4 |
| 10:00 | The cache still holds the same five posts, including the one skipped | 5 | 0 | 4 |
| 11:00 | The author only posted reply `106`, absent from the guest timeline | 5 | 0 | 4 |
| 12:00 | New original post `107` appears and `101` leaves the window | 5 | 1 | 5 |
| 13:00 | The text of `105` changes from one observation point to two | 5 | 1 | 5 |
| 14:00 | The instance returns HTTP 503 | — | — | 5 |

The latest attempt is 14:00. The last automatic change is still 13:00. The post supplies its publication time. QuietOwl records when it observed the content. The channel's `lastBuildDate` records feed construction and cannot establish when the author posted.

**读取** counts validated posts before initial exclusions. **新增或修订** counts events that received a version for this subject during the check. A failed read preserves the previous successful cursor. Raw XML entry count, validated posts, changes and the number visible under your briefing filters can all differ.

Each check rereads the recent list. In the database, `qo_watch` holds the schedule and the last successful capture ID. `qo_capture` records results or errors. `qo_event` and `qo_revision` hold events and their versions. The capture ID stays local. RSSHub cannot use it to retrieve posts missed between checks.

## Access and cost

| Boundary | What each party can see or do |
| --- | --- |
| Public RSSHub instance | The operator sees the requested handle, request time and outgoing IP address. QuietOwl leaves your goals, private notes, X login and official API token out of the request. |
| Access to a private instance | `QUIETOWL_RSSHUB_ACCESS_KEY` authorizes requests to the instance. It grants no additional access to X. |
| RSSHub access to X | [Replies](https://github.com/DIYgod/RSSHub/blob/8a827c677642229c4e55e056fe7c3f12ce90ad29/lib/routes/twitter/namespace.ts) are off by default. Explicitly requesting them requires an instance with suitable access. QuietOwl requests only the default user timeline. Self-hosting alone does not turn replies on. |
| Direct X access from QuietOwl | The separate `provider: "x"` requires a server token and consent to paid reads. [X bills the official API by usage](https://docs.x.com/x-api/getting-started/pricing). |

A watch on a free public instance consumes none of your X API credits. An operator can limit requests, disable a route or charge for access. You pay the operating costs of your own deployment. **在 X 查看回复** opens X in a browser and imports no replies.

## Implementation

- [Handle and route](../packages/observation/src/x.ts), [instance configuration](../apps/server/src/rsshub-config.ts) and [requests to the configured instance](../connectors/public/src/rsshub.ts)
- [XML parsing and reader selection](../connectors/public/src/index.ts), [preview and confirmation](../packages/application/src/discovery.ts) and [embedded scheduling](../apps/server/src/main.ts)
- [Collection](../packages/application/src/collect.ts), [content fingerprints](../packages/knowledge/src/evidence.ts) and [watch statistics](../packages/knowledge/src/watches.ts)
- [Offline RSSHub tests](../tests/ts/rsshub.test.ts) and [watch UI tests](../tests/browser/rooms.spec.ts)
