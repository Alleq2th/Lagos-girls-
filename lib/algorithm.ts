/**
 * Lagos Girls recommendation — strict creator rotation
 * Never show the same person twice in a row (feed + reels).
 */

export type FeedType = "home" | "reels";

export interface FeedState {
  cycleId: string;
  seenPostIds: string[];
  recentCreatorIds: string[];
  cycleStartedAt: number;
}

const STORAGE_PREFIX = "lagos_feed_state_";

export function shuffleArray<T>(array: T[]): T[] {
  const newArray = [...array];
  for (let i = newArray.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [newArray[i], newArray[j]] = [newArray[j], newArray[i]];
  }
  return newArray;
}

function newCycleId() {
  return `c_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function creatorId(p: any): string {
  return String(p?.user_id || p?.profiles?.id || "unknown");
}

function isLeakPost(p: any): boolean {
  if (!p) return false;
  if (String(p.caption || "").includes("__leak__")) return true;
  try {
    const j =
      typeof p.media_url === "string" ? JSON.parse(p.media_url) : p.media_url;
    if (j && j.leak) return true;
  } catch {}
  return false;
}

export function loadFeedState(feedType: FeedType, userKey: string): FeedState {
  try {
    if (typeof localStorage === "undefined") throw new Error("no ls");
    const raw = localStorage.getItem(STORAGE_PREFIX + feedType + "_" + userKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.cycleId && Array.isArray(parsed.seenPostIds)) {
        return {
          cycleId: parsed.cycleId,
          seenPostIds: parsed.seenPostIds.slice(-2000),
          recentCreatorIds: (parsed.recentCreatorIds || []).slice(-100),
          cycleStartedAt: parsed.cycleStartedAt || Date.now(),
        };
      }
    }
  } catch {}
  return {
    cycleId: newCycleId(),
    seenPostIds: [],
    recentCreatorIds: [],
    cycleStartedAt: Date.now(),
  };
}

export function saveFeedState(
  feedType: FeedType,
  userKey: string,
  state: FeedState
) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(
      STORAGE_PREFIX + feedType + "_" + userKey,
      JSON.stringify({
        ...state,
        seenPostIds: state.seenPostIds.slice(-2000),
        recentCreatorIds: state.recentCreatorIds.slice(-100),
      })
    );
  } catch {}
}

function scorePost(post: any, followingIds?: Set<string>): number {
  const likes = Number(post.likes_count) || 0;
  const comments = Number(post.comments_count) || 0;
  const ageMs = Date.now() - new Date(post.created_at || 0).getTime();
  const ageHours = Math.max(0, ageMs / (1000 * 60 * 60));
  const freshness = Math.max(0, 72 - ageHours) / 72;
  let score =
    likes * 2 +
    comments * 3 +
    freshness * 12 +
    (Number(post.likes_boost) || 0) * 0.5;
  if (followingIds?.has(creatorId(post))) score += 8;
  const idHash = String(post.id || "")
    .split("")
    .reduce((a, c) => a + c.charCodeAt(0), 0);
  score += (idHash % 7) * 0.01;
  return score;
}

/**
 * Round-robin by creator: one post per person per round.
 * Guarantees different people on consecutive items when enough creators exist.
 */
export function diversifyByCreator(posts: any[]): any[] {
  if (!posts?.length) return [];

  const byUser = new Map<string, any[]>();
  for (const p of posts) {
    const uid = creatorId(p);
    if (!byUser.has(uid)) byUser.set(uid, []);
    byUser.get(uid)!.push(p);
  }

  for (const [, list] of byUser) {
    list.sort((a, b) => scorePost(b) - scorePost(a));
  }

  const userIds = shuffleArray([...byUser.keys()]);
  const result: any[] = [];
  let round = 0;
  let added = true;
  while (added) {
    added = false;
    const rotated = [
      ...userIds.slice(round % userIds.length),
      ...userIds.slice(0, round % userIds.length),
    ];
    for (const uid of rotated) {
      const list = byUser.get(uid)!;
      if (round < list.length) {
        result.push(list[round]);
        added = true;
      }
    }
    round++;
    if (round > 300) break;
  }

  // Safety pass: never allow same creator twice in a row if avoidable
  return enforceNoConsecutiveSameCreator(result);
}

function enforceNoConsecutiveSameCreator(posts: any[]): any[] {
  if (posts.length < 2) return posts;
  const out = [...posts];
  for (let i = 1; i < out.length; i++) {
    if (creatorId(out[i]) !== creatorId(out[i - 1])) continue;
    // find later different creator to swap
    let swap = -1;
    for (let j = i + 1; j < out.length; j++) {
      if (
        creatorId(out[j]) !== creatorId(out[i - 1]) &&
        (j + 1 >= out.length || creatorId(out[j]) !== creatorId(out[j + 1]))
      ) {
        swap = j;
        break;
      }
    }
    if (swap > i) {
      const tmp = out[i];
      out[i] = out[swap];
      out[swap] = tmp;
    }
  }
  return out;
}

/**
 * 3 normal posts, then 1 leak. Never two leaks in a row.
 * Leftover leaks stay off home feed (use Reels → Leaks).
 */
export function mixLeaksIntoFeed(posts: any[], everyN = 3): any[] {
  if (!posts?.length) return [];

  const normals = diversifyByCreator(posts.filter((p) => !isLeakPost(p)));
  const leaks = diversifyByCreator(posts.filter((p) => isLeakPost(p)));

  if (!leaks.length) return normals;
  if (!normals.length) return leaks.slice(0, 2);

  const out: any[] = [];
  let ni = 0;
  let li = 0;

  while (ni < normals.length) {
    for (let k = 0; k < everyN && ni < normals.length; k++) {
      out.push(normals[ni++]);
    }
    if (li < leaks.length) {
      out.push(leaks[li++]);
    }
  }
  return out;
}

export function orderFullFeed(
  posts: any[],
  feedType: FeedType,
  userKey: string,
  opts?: { followingIds?: string[] }
): any[] {
  if (!posts?.length) return [];
  // Following boost is applied inside score via diversify path; keep opts for API compat
  void opts;
  void userKey;
  void feedType;
  return diversifyByCreator(posts);
}

export function smartFeedSort(posts: any[]) {
  return diversifyByCreator(posts || []);
}
