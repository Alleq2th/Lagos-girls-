"use client";

import { useState, useEffect, useRef } from "react";
import { supabase } from "../lib/supabase";
import { smartFeedSort, shuffleArray, orderFullFeed, mixLeaksIntoFeed, diversifyByCreator } from "../lib/algorithm";
import {
  getPersonality,
  getPersonalityTraits,
  generateReply,
  generateOpener,
  delayFeel,
} from "../lib/chatbot";
import type { Profile, Post, PrivateMedia } from "../types";


const GIFT_CATALOG = [
  { id: "rose", name: "Rose", emoji: "🌹", price: 500 },
  { id: "kiss", name: "Kiss", emoji: "💋", price: 1500 },
  { id: "fire", name: "Fire", emoji: "🔥", price: 3000 },
  { id: "diamond", name: "Diamond", emoji: "💎", price: 10000 },
  { id: "crown", name: "Crown", emoji: "👑", price: 25000 },
  { id: "car", name: "Sports Car", emoji: "🏎️", price: 100000 },
  { id: "yacht", name: "Yacht", emoji: "🛥️", price: 500000 },
  { id: "island", name: "Private Island", emoji: "🏝️", price: 1000000 },
];

/** OPay — all payments go here (display name only) */
const OPAY_ACCOUNT = "9010693322";
const OPAY_BANK = "OPay";
const OPAY_DISPLAY_NAME = "Lagos Girls Admin";
const OPAY_ACCOUNT_NAME = "Bassey Emem Edet";

/** Trust Wallet receive addresses — send ONLY the matching network */
const CRYPTO_WALLETS = [
  {
    id: "trc20",
    coin: "USDT",
    network: "TRC20 (Tron)",
    address: "TQgcBFQzTPxjVywgVdbfdnDicouWbPi8Zj",
    warn: "USDT on Tron only. Not ERC20 / BEP20.",
  },
  {
    id: "bep20",
    coin: "USDT / BNB",
    network: "BEP20 (BNB Smart Chain)",
    address: "0x5E2060422E5F3b74FBd118270A6974Cd27524da6",
    warn: "BSC network only. Not Ethereum mainnet.",
  },
  {
    id: "erc20",
    coin: "USDT / ETH",
    network: "ERC20 (Ethereum)",
    address: "0x5E2060422E5F3b74FBd118270A6974Cd27524da6",
    warn: "Ethereum mainnet only. High gas fees.",
  },
  {
    id: "sol",
    coin: "SOL / USDT",
    network: "Solana",
    address: "GMnGeWnGvNB9beMm2t3R6cs5x4A7W9P53udtAUbsVzu",
    warn: "Solana network only.",
  },
  {
    id: "btc",
    coin: "BTC",
    network: "Bitcoin",
    address: "bc1qymzfr85z4tf9srnjmpweu4fkdm2hd98w2t8rfw",
    warn: "Bitcoin only. Not USDT or other coins.",
  },
] as const;

const CRYPTO_DISCLAIMER =
  "Send only the listed coin on the listed network to that exact address. Wrong network or wrong coin = funds lost forever. Lagos Girls is not responsible for user transfer mistakes.";

const DEFAULT_PAYMENT_TEXT = `Pay to: Lagos Girls Admin

Option 1 — OPay
Account: 9010693322
Name: Bassey Emem Edet

Option 2 — Crypto (match coin + network exactly)
TRC20 USDT: TQgcBFQzTPxjVywgVdbfdnDicouWbPi8Zj
BEP20: 0x5E2060422E5F3b74FBd118270A6974Cd27524da6
ERC20: 0x5E2060422E5F3b74FBd118270A6974Cd27524da6
Solana: GMnGeWnGvNB9beMm2t3R6cs5x4A7W9P53udtAUbsVzu
Bitcoin: bc1qymzfr85z4tf9srnjmpweu4fkdm2hd98w2t8rfw
Wrong network = lost funds. Not our responsibility.

Transfer the amount shown, then upload screenshot.`;

function isCallService(title: string) {
  return /video call|voice call|face call/i.test(title || "");
}

function isVideoCall(title: string) {
  return /video call|face call/i.test(title || "");
}

function parsePostMedia(post: any): {
  teaser: string;
  full: string | null;
  isLeak: boolean;
  teasers: string[];
  fulls: string[];
  teaserTypes: string[];
  fullTypes: string[];
} {
  const raw = post?.media_url || "";
  const cap = String(post?.caption || "");
  const captionLeak = cap.includes("__leak__");
  try {
    const j = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (j && (j.leak || captionLeak) && (j.teaser || j.full || j.teasers)) {
      const teasers = (j.teasers && j.teasers.length ? j.teasers : [j.teaser]).filter(Boolean);
      const fulls = (j.fulls && j.fulls.length ? j.fulls : [j.full]).filter(Boolean);
      return {
        teaser: teasers[0] || j.teaser || "",
        full: fulls[0] || j.full || null,
        isLeak: true,
        teasers,
        fulls,
        teaserTypes: j.teaserTypes || teasers.map(() => "video"),
        fullTypes: j.fullTypes || fulls.map(() => "video"),
      };
    }
  } catch {}
  return {
    teaser: typeof raw === "string" ? raw : "",
    full: null,
    isLeak: captionLeak,
    teasers: typeof raw === "string" && raw ? [raw] : [],
    fulls: [],
    teaserTypes: ["video"],
    fullTypes: [],
  };
}

/** Register service worker so notifications can pop on the phone */
function registerLagosSW(): Promise<ServiceWorkerRegistration | null> {
  return new Promise((resolve) => {
    try {
      if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
        resolve(null);
        return;
      }
      navigator.serviceWorker
        .register("/sw.js")
        .then((reg) => resolve(reg))
        .catch(() => resolve(null));
    } catch {
      resolve(null);
    }
  });
}

async function requestAppNotifications() {
  try {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    await registerLagosSW();
    let perm = Notification.permission;
    if (perm === "default") {
      perm = await Notification.requestPermission();
    }
    if (perm === "granted") {
      notifyPhone(
        "Lagos Girls",
        "Phone alerts on. You will get pop-ups for unlocks & payments."
      );
      try {
        localStorage.setItem("lg_notif_on", "1");
      } catch {}
    }
  } catch {}
}

function notifyPhone(title: string, body: string, url = "/") {
  try {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    if (Notification.permission !== "granted") return;

    // Prefer service worker notification (better on mobile)
    if (navigator.serviceWorker?.controller) {
      navigator.serviceWorker.controller.postMessage({
        type: "NOTIFY",
        title,
        body,
        url,
      });
      return;
    }

    if (navigator.serviceWorker) {
      navigator.serviceWorker.ready.then((reg) => {
        const opts: any = {
          body,
          icon: "/icon-192.png",
          data: { url },
          tag: "lagos-girls",
        };
        reg.showNotification(title, opts);
      }).catch(() => {
        new Notification(title, { body, icon: "/icon-192.png" });
      });
      return;
    }

    new Notification(title, { body, icon: "/icon-192.png" });
  } catch {}
}


function generateFreakyUsername() {
  const a = [
    "spicy", "naughty", "soft", "wild", "sweet", "hot", "pretty", "thick",
    "baby", "sugar", "pink", "lagos", "viibe", "freaky", "smooth", "rich",
  ];
  const b = [
    "girl", "babe", "queen", "doll", "honey", "lips", "curves", "night",
    "body", "angel", "wave", "kiss", "fire", "vibes", "mami", "fine",
  ];
  const x = a[Math.floor(Math.random() * a.length)];
  const y = b[Math.floor(Math.random() * b.length)];
  const n = Math.floor(10 + Math.random() * 89);
  return `${x}${y}${n}`.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 18);
}

function feedUserKey(session: any) {
  return session?.user?.id || "anon";
}

function orderPostsFor(posts: any[], feedType: "home" | "reels", session: any, followingIds: string[]) {
  const ordered = orderFullFeed(posts, feedType, feedUserKey(session), {
    followingIds: followingIds || [],
  });
  if (feedType === "home") return mixLeaksIntoFeed(ordered, 3);
  // Reels: strict one creator at a time
  return diversifyByCreator(ordered);
}

function isLeakPost(post: any) {
  if (!post) return false;
  if (String(post.caption || "").includes("__leak__")) return true;
  try {
    const j = typeof post.media_url === "string" ? JSON.parse(post.media_url) : post.media_url;
    if (j && j.leak) return true;
  } catch {}
  return false;
}

function leakCaption(cap: string) {
  return String(cap || "")
    .replace(/__leak__/g, "")
    .replace(/__anon__/g, "")
    .replace(/^\n+/, "")
    .trim();
}



const DEFAULT_EVENTS = [
  {
    id: "evt-vip",
    title: "VIP Private 1-on-1",
    teaser: "You + one creator. Door locked. Clothes optional.",
    price: 75000,
    seats_left: 4,
    seats_total: 10,
    emoji: "🔥",
    bg: "/pay-bg-4.jpg",
  },
  {
    id: "evt-orgy",
    title: "Exclusive Orgy Night",
    teaser: "2 girls to 1 guy. Soft lights. No phones. Selected seats only.",
    price: 55000,
    seats_left: 8,
    seats_total: 18,
    emoji: "💋",
    bg: "/auth-bg-1.jpg",
  },
  {
    id: "evt-camera",
    title: "No-Camera Private Party",
    teaser: "Phones in a box at the door. Nude welcome.",
    price: 65000,
    seats_left: 5,
    seats_total: 14,
    emoji: "🔒",
    bg: "/pay-bg-1.jpg",
  },
  {
    id: "evt-oil",
    title: "Oil & Skin Night",
    teaser: "Warm oil, full body, slow hands. One creator on you.",
    price: 45000,
    seats_left: 6,
    seats_total: 12,
    emoji: "✨",
    bg: "/auth-bg-2.jpg",
  },
  {
    id: "evt-duo",
    title: "Two Girls, One Room",
    teaser: "Two creators. One bed. They already know the plan.",
    price: 95000,
    seats_left: 3,
    seats_total: 8,
    emoji: "💕",
    bg: "/pay-bg-2.jpg",
  },
  {
    id: "evt-midnight",
    title: "Midnight After-Party",
    teaser: "After 12am. Lingerie optional. No names exchanged.",
    price: 35000,
    seats_left: 10,
    seats_total: 20,
    emoji: "🌙",
    bg: "/auth-bg-4.jpg",
  },
  {
    id: "evt-quick25",
    title: "Quick Private Session",
    teaser: "Entry tier. Short private time with a creator. Fast booking.",
    price: 25000,
    seats_left: 12,
    seats_total: 25,
    emoji: "⚡",
    bg: "/pay-bg-3.jpg",
  },
  {
    id: "evt-club30",
    title: "Lagos Night Club Table",
    teaser: "Table energy with creators. Drinks vibe. Flirt and connect.",
    price: 30000,
    seats_left: 15,
    seats_total: 30,
    emoji: "🥂",
    bg: "/auth-bg-3.jpg",
  },
  {
    id: "evt-suite35",
    title: "Hotel Suite Hour",
    teaser: "One hour suite window. One creator. Adults only.",
    price: 35000,
    seats_left: 9,
    seats_total: 18,
    emoji: "🏨",
    bg: "/pay-bg-1.jpg",
  },
  {
    id: "evt-whale",
    title: "Black Card Night",
    teaser: "Ultra exclusive. Private villa energy. Multiple creators. Serious spenders only.",
    price: 5000000,
    seats_left: 2,
    seats_total: 4,
    emoji: "💎",
    bg: "/auth-bg-1.jpg",
  },
];

export default function Home() {
  const [session, setSession] = useState<any>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [view, setView] = useState<
    | "age"
    | "auth"
    | "feed"
    | "reels"
    | "search"
    | "profile"
    | "create"
    | "user"
    | "edit"
    | "terms"
    | "saved"
    | "messages"
    | "chat"
  >("age");
  const [posts, setPosts] = useState<any[]>([]);
  const [leaksPosts, setLeaksPosts] = useState<any[]>([]);
  const [feedPage, setFeedPage] = useState(0);
  const [feedHasMore, setFeedHasMore] = useState(true);
  const [feedLoadingMore, setFeedLoadingMore] = useState(false);
  const FEED_PAGE_SIZE = 15;
  const [stories, setStories] = useState<any[]>([]);
  const [appEvents, setAppEvents] = useState(DEFAULT_EVENTS);
  const [eventSlide, setEventSlide] = useState(0);
  const [selectedEvent, setSelectedEvent] = useState<any>(null);
  const [selectedUser, setSelectedUser] = useState<Profile | null>(null);
  const [userPosts, setUserPosts] = useState<Post[]>([]);
  const [userPrivate, setUserPrivate] = useState<PrivateMedia[]>([]);
  const [myPosts, setMyPosts] = useState<any[]>([]);
  const [savedPosts, setSavedPosts] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [feedLoading, setFeedLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [commentText, setCommentText] = useState<{ [key: string]: string }>({});
  const [showComments, setShowComments] = useState<{ [key: string]: boolean }>({});
  const [comments, setComments] = useState<{ [key: string]: any[] }>({});
  const [activeStory, setActiveStory] = useState<any>(null);
  const [storyComment, setStoryComment] = useState("");

  // Messaging
  const [conversations, setConversations] = useState<any[]>([]);
  const [currentChat, setCurrentChat] = useState<any>(null);
  const [chatMessages, setChatMessages] = useState<any[]>([]);
  const [chatHasMore, setChatHasMore] = useState(false);
  const [chatLoadingOlder, setChatLoadingOlder] = useState(false);
  const CHAT_PAGE_SIZE = 40;
  const [newMessage, setNewMessage] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [searchResults, setSearchResults] = useState<Profile[]>([]);
  const [viewingPost, setViewingPost] = useState<any | null>(null);
  const [callModal, setCallModal] = useState<null | "voice" | "video">(null);
  const [pendingChatMessage, setPendingChatMessage] = useState<string | null>(null);
  const lastTapRef = useRef<{ id: string; t: number } | null>(null);
  const [reelTab, setReelTab] = useState<"girls" | "leaks">("girls");
  const [reelPaused, setReelPaused] = useState<Record<string, boolean>>({});
  const [paySheet, setPaySheet] = useState<null | {
    title: string;
    amount?: number;
    note?: string;
    kind?: "premium" | "service" | "private" | "gift";
    girlName?: string;
    girlAvatar?: string;
    mediaId?: string;
  }>(null);
  const [payProof, setPayProof] = useState<File | null>(null);
  const [payProofPreview, setPayProofPreview] = useState("");
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [callUI, setCallUI] = useState<null | {
    type: "video" | "voice";
    name: string;
    avatar?: string;
  }>(null);
  const [referralCode, setReferralCode] = useState("");
  const [unlockTarget, setUnlockTarget] = useState<any | null>(null);
  const [unlockedIds, setUnlockedIds] = useState<string[]>([]);
  const [readMap, setReadMap] = useState<Record<string, string>>({});
  const [followingIds, setFollowingIds] = useState<string[]>([]);
  const [chatServices, setChatServices] = useState<{ name: string; price: number; desc?: string }[]>([]);
  const [showChatBook, setShowChatBook] = useState(false);
  const [paymentInstructions, setPaymentInstructions] = useState(DEFAULT_PAYMENT_TEXT);
  const [seenStoryUsers, setSeenStoryUsers] = useState<string[]>([]);
  const [premiumWall, setPremiumWall] = useState(false);
  const [followerCount, setFollowerCount] = useState(0);
  const [followingCountProfile, setFollowingCountProfile] = useState(0);

  const PAYMENT_KEY = "lagos_payment_instructions";
  const UNLOCKS_KEY = "lagos_pending_unlocks";
  const READ_KEY = "lagos_chat_read";
  const UNLOCKED_KEY = "lagos_unlocked_media";
  const FOLLOW_KEY = "lagos_following";
  const SEEN_STORIES_KEY = "lagos_seen_stories";

  function isFollowing(userId: string) {
    return followingIds.includes(userId);
  }

  async function loadFollowing(userId: string) {
    try {
      const { data, error } = await supabase
        .from("follows")
        .select("following_id")
        .eq("follower_id", userId);
      if (error) {
        // Table missing or RLS — fall back to local cache
        try {
          setFollowingIds(JSON.parse(localStorage.getItem(FOLLOW_KEY) || "[]"));
        } catch {
          setFollowingIds([]);
        }
        return;
      }
      const ids = (data || []).map((r: any) => r.following_id);
      setFollowingIds(ids);
      try {
        localStorage.setItem(FOLLOW_KEY, JSON.stringify(ids));
      } catch {}
    } catch {
      try {
        setFollowingIds(JSON.parse(localStorage.getItem(FOLLOW_KEY) || "[]"));
      } catch {
        setFollowingIds([]);
      }
    }
  }

  async function toggleFollow(userId: string) {
    if (!session) {
      setMessage("Log in to follow");
      return;
    }
    if (userId === session.user.id) return;

    const was = followingIds.includes(userId);
    // Optimistic UI
    const next = was
      ? followingIds.filter((id) => id !== userId)
      : [...followingIds, userId];
    setFollowingIds(next);
    try {
      localStorage.setItem(FOLLOW_KEY, JSON.stringify(next));
    } catch {}

    if (was) {
      const { error } = await supabase
        .from("follows")
        .delete()
        .eq("follower_id", session.user.id)
        .eq("following_id", userId);
      if (error) {
        setFollowingIds(followingIds);
        setMessage("Follow failed — run the follows SQL in Supabase");
      }
    } else {
      const { error } = await supabase.from("follows").insert({
        follower_id: session.user.id,
        following_id: userId,
      });
      if (error) {
        setFollowingIds(followingIds);
        setMessage("Follow failed — run the follows SQL in Supabase");
      }
    }
  }

  /** Soft presence for FOMO — girls feel online often */
  function presenceLabel(user: { id: string; role?: string }) {
    if (!user?.id) return "";
    const hour = new Date().getHours();
    let h = 0;
    for (let i = 0; i < user.id.length; i++) h = (h + user.id.charCodeAt(i) * (i + 1 + hour)) % 100;
    if (user.role === "GIRL") {
      if (h < 55) return "Active now";
      if (h < 80) return "Active today";
      return "Active recently";
    }
    if (h < 25) return "Active now";
    return "Active recently";
  }

  function parseServices(raw: any): { name: string; price: number; desc?: string }[] {
    try {
      const list = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (!Array.isArray(list)) return [];
      return list
        .map((s: any) => ({
          name: String(s.name || "").trim(),
          price: Number(s.price) || 0,
          desc: s.desc ? String(s.desc) : undefined,
        }))
        .filter((s) => s.name);
    } catch {
      return [];
    }
  }

  function isMoneyIntent(text: string) {
    const t = (text || "").toLowerCase();
    return [
      "pay", "book", "price", "how much", "meet", "video call", "voice call",
      "custom", "private", "transfer", "opay", "monie", "service", "services",
      "join", "session", "naira", "₦", "horny", "come over", "see you",
    ].some((k) => t.includes(k));
  }

  function defaultChatServices(): { name: string; price: number }[] {
    return [
      { name: "Video Call", price: 20000 },
      { name: "Private Chat", price: 5000 },
      { name: "Custom Video", price: 15000 },
    ];
  }

  function loadChatMemory(convId: string): string[] {
    try {
      return JSON.parse(localStorage.getItem("lagos_mem_" + convId) || "[]");
    } catch {
      return [];
    }
  }

  function saveChatMemory(convId: string, userText: string) {
    if (!convId || !userText) return;
    const t = userText.toLowerCase();
    const facts: string[] = [];
    if (t.includes("video") || t.includes("dance")) facts.push("liked her videos / dancing");
    if (t.includes("meet")) facts.push("asked about meeting");
    if (t.includes("video call")) facts.push("interested in video call");
    if (t.includes("private")) facts.push("interested in private chat");
    if (t.includes("custom")) facts.push("interested in custom content");
    if (!facts.length) return;
    try {
      const prev = loadChatMemory(convId);
      const next = [...facts, ...prev].filter((v, i, a) => a.indexOf(v) === i).slice(0, 8);
      localStorage.setItem("lagos_mem_" + convId, JSON.stringify(next));
    } catch {}
  }

  function getPaymentInstructions() {
    return paymentInstructions;
  }

  async function loadPaymentInstructions() {
    try {
      const { data } = await supabase
        .from("app_settings")
        .select("value")
        .eq("key", "payment_instructions")
        .maybeSingle();
      if (data?.value) {
        setPaymentInstructions(data.value);
        try {
          localStorage.setItem(PAYMENT_KEY, data.value);
        } catch {}
        return;
      }
    } catch {}
    try {
      const local = localStorage.getItem(PAYMENT_KEY);
      if (local) setPaymentInstructions(local);
    } catch {}
  }

  async function loadMyUnlocks(userId: string) {
    try {
      const { data } = await supabase
        .from("media_unlocks")
        .select("media_id")
        .eq("user_id", userId);
      if (data) {
        const ids = data.map((r: any) => r.media_id);
        setUnlockedIds(ids);
        try {
          localStorage.setItem(UNLOCKED_KEY, JSON.stringify(ids));
        } catch {}
        return;
      }
    } catch {}
    try {
      setUnlockedIds(JSON.parse(localStorage.getItem(UNLOCKED_KEY) || "[]"));
    } catch {}
  }

  async function loadFollowCounts(userId: string) {
    try {
      const [followers, following, prof] = await Promise.all([
        supabase
          .from("follows")
          .select("*", { count: "exact", head: true })
          .eq("following_id", userId),
        supabase
          .from("follows")
          .select("*", { count: "exact", head: true })
          .eq("follower_id", userId),
        supabase
          .from("profiles")
          .select("followers_count")
          .eq("id", userId)
          .maybeSingle(),
      ]);
      const real = followers.count || 0;
      const boosted = Number((prof.data as any)?.followers_count) || 0;
      // Admin-set followers_count wins when higher than real follows
      setFollowerCount(Math.max(real, boosted));
      setFollowingCountProfile(following.count || 0);
    } catch {
      setFollowerCount(0);
      setFollowingCountProfile(followingIds.length);
    }
  }

  function requirePremium(action?: string) {
    if (profile?.is_premium) return true;
    setPremiumWall(true);
    if (action) setMessage(action);
    return false;
  }

  function openPaySheet(
    title: string,
    amount?: number,
    note?: string,
    extra?: {
      kind?: "premium" | "service" | "private" | "gift";
      girlName?: string;
      girlAvatar?: string;
      mediaId?: string;
    }
  ) {
    setPayProof(null);
    setPayProofPreview("");
    setPaySheet({
      title,
      amount,
      note,
      kind: extra?.kind || "premium",
      girlName: extra?.girlName,
      girlAvatar: extra?.girlAvatar,
      mediaId: extra?.mediaId,
    });
  }

  async function uploadPayProof(file: File): Promise<string | null> {
    try {
      const ext = file.name.split(".").pop() || "jpg";
      const path = `payment-proofs/${session?.user?.id || "anon"}-${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from("media").upload(path, file, {
        upsert: true,
        contentType: file.type || "image/jpeg",
      });
      if (error) {
        // fallback public bucket name
        const { error: e2 } = await supabase.storage.from("posts").upload(path, file, {
          upsert: true,
          contentType: file.type || "image/jpeg",
        });
        if (e2) {
          console.warn("proof upload", error.message, e2.message);
          return null;
        }
        const { data } = supabase.storage.from("posts").getPublicUrl(path);
        return data.publicUrl;
      }
      const { data } = supabase.storage.from("media").getPublicUrl(path);
      return data.publicUrl;
    } catch (e) {
      console.warn(e);
      return null;
    }
  }

  async function submitPaidRequest(label: string, note?: string, mediaId?: string) {
    setPaySubmitting(true);
    let proofUrl = "";
    if (payProof) {
      proofUrl = (await uploadPayProof(payProof)) || "";
    }
    const fullNote = [
      note || "",
      proofUrl ? `screenshot:${proofUrl}` : "screenshot:none",
      paySheet?.girlName ? `for:${paySheet.girlName}` : "",
      paySheet?.kind ? `kind:${paySheet.kind}` : "",
    ]
      .filter(Boolean)
      .join(" | ");

    // Local queue for admin browser fallback
    try {
      const list = JSON.parse(localStorage.getItem(UNLOCKS_KEY) || "[]");
      list.unshift({
        id: Date.now().toString(),
        label,
        note: fullNote,
        at: new Date().toISOString(),
        user: profile?.username || session?.user?.id,
        media_id: mediaId || paySheet?.mediaId,
        conversation_id: currentChat?.id || null,
        screenshot: proofUrl,
      });
      localStorage.setItem(UNLOCKS_KEY, JSON.stringify(list.slice(0, 100)));
    } catch {}

    // DB request so admin sees it from any device
    if (session?.user?.id) {
      try {
        await supabase.from("unlock_requests").insert({
          user_id: session.user.id,
          media_id: mediaId || paySheet?.mediaId || null,
          label,
          note: fullNote,
          status: "pending",
        } as any);
      } catch {}
    }

    // Instant girl confirmation in chat (feels paid / value)
    if (currentChat?.id && session?.user?.id) {
      const girlId = currentChat.girl_id;
      if (girlId && girlId !== session.user.id) {
        const confirmations = [
          `got it baby 💕 checking your payment for ${label} — i’ll confirm once it shows`,
          `okayy i see you paid for ${label} — give me a moment to verify then we continue`,
          `received your payment note for ${label} 💗 admin is verifying, stay here`,
        ];
        const content = confirmations[Math.floor(Math.random() * confirmations.length)];
        try {
          await supabase.from("messages").insert({
            conversation_id: currentChat.id,
            sender_id: girlId,
            content,
          });
          await supabase
            .from("conversations")
            .update({ updated_at: new Date().toISOString() })
            .eq("id", currentChat.id);
          loadChatMessages(currentChat.id);
        } catch {}
      }
    }

    setMessage("Payment marked — wait for confirmation. Admin unlocks after verify.");
    notifyPhone(
      "Payment submitted",
      `${label} — screenshot sent. Waiting for admin to confirm.`,
      "/"
    );
    setPaySheet(null);
    setUnlockTarget(null);
    setShowChatBook(false);
    setPayProof(null);
    setPayProofPreview("");
    setPaySubmitting(false);
  }

  
  useEffect(() => {
    if (view !== "feed" || !feedHasMore) return;
    const el = feedSentinelRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) loadMorePosts();
      },
      { rootMargin: "240px" }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [view, feedHasMore, feedPage, posts.length]);

  useEffect(() => {
    registerLagosSW();
  }, []);

  useEffect(() => {
    if (view === "reels") {
      loadLeaks();
    }
  }, [view, reelTab]);

  // Reels: only the visible video plays; pause others (IG-style)
  useEffect(() => {
    if (view !== "reels") return;
    const root = document.querySelector(".reels-container");
    if (!root) return;

    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((en) => {
          const v = en.target as HTMLVideoElement;
          if (en.isIntersecting && en.intersectionRatio >= 0.55) {
            const play = v.play();
            if (play) play.catch(() => {});
          } else {
            try {
              v.pause();
            } catch {}
          }
        });
      },
      { root, threshold: [0.55, 0.75] }
    );

    const observeAll = () => {
      root.querySelectorAll("video[data-reel-video]").forEach((v) => io.observe(v));
    };
    observeAll();
    const mo = new MutationObserver(observeAll);
    mo.observe(root, { childList: true, subtree: true });

    return () => {
      io.disconnect();
      mo.disconnect();
    };
  }, [view, reelTab, posts.length]);

  useEffect(() => {
    if (!callUI) return;
    const tmr = setTimeout(() => {
      setCallUI(null);
      setMessage("No answer — she didn't pick up. Try again later.");
    }, 14000);
    return () => clearTimeout(tmr);
  }, [callUI]);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const ref = params.get("ref") || params.get("r") || "";
      if (ref) {
        localStorage.setItem("lagos_ref", ref.toLowerCase().replace(/[^a-z0-9_]/g, ""));
        setReferralCode(ref.toLowerCase().replace(/[^a-z0-9_]/g, ""));
      } else {
        const saved = localStorage.getItem("lagos_ref") || "";
        if (saved) setReferralCode(saved);
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (!appEvents.length) return;
    const tmr = setInterval(() => {
      setEventSlide((i) => (i + 1) % appEvents.length);
    }, 4000);
    return () => clearInterval(tmr);
  }, [appEvents.length]);

  function markStorySeen(userId: string) {
    if (!userId) return;
    setSeenStoryUsers((prev) => {
      if (prev.includes(userId)) return prev;
      const next = [...prev, userId];
      try {
        localStorage.setItem(SEEN_STORIES_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }

  function markChatRead(convId: string) {
    const next = { ...readMap, [convId]: new Date().toISOString() };
    setReadMap(next);
    try {
      localStorage.setItem(READ_KEY, JSON.stringify(next));
    } catch {}
  }

  function isUnread(conv: any) {
    if (!conv?.updated_at) return false;
    const last = readMap[conv.id];
    if (!last) return true;
    return new Date(conv.updated_at).getTime() > new Date(last).getTime();
  }

  // Auth
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [giftSheet, setGiftSheet] = useState<{
    userId: string;
    context?: string;
    displayName?: string;
    avatarUrl?: string;
  } | null>(null);
  const [username, setUsername] = useState("");
  const [role, setRole] = useState<"GUY" | "GIRL">("GUY");
  const [agreed, setAgreed] = useState(false);
  const [agreedNaughty, setAgreedNaughty] = useState(false);
  const [showNaughtyInfo, setShowNaughtyInfo] = useState(false);

  // Profile
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [location, setLocation] = useState("");
  const [avatarFile, setAvatarFile] = useState<File | null>(null);

  // Create
  const [caption, setCaption] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [isPrivate, setIsPrivate] = useState(false);
  const [isStory, setIsStory] = useState(false);
  const [isAnonymousVideo, setIsAnonymousVideo] = useState(false);
  const [carouselPage, setCarouselPage] = useState<Record<string, number>>({});
  const [price, setPrice] = useState(2000);
  const [title, setTitle] = useState("");

  // Own services editor (for GIRL accounts)
  const [myServices, setMyServices] = useState<{ name: string; price: number; desc?: string }[]>([]);
  const [newServiceName, setNewServiceName] = useState("");
  const [newServicePrice, setNewServicePrice] = useState(5000);
  const [newServiceDesc, setNewServiceDesc] = useState("");
  const [savingServices, setSavingServices] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);
  const avatarRef = useRef<HTMLInputElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const feedSentinelRef = useRef<HTMLDivElement>(null);
  const feedLoadedRef = useRef(false);
  const bootViewSetRef = useRef(false);
  const swipeStartX = useRef(0);

  useEffect(() => {
    let mounted = true;

    loadPaymentInstructions();

    supabase.auth.getSession().then(({ data: { session: s } }) => {
      if (!mounted) return;
      setSession(s);
      if (s) {
        ensureProfile(s.user);
        loadFollowing(s.user.id);
        loadMyUnlocks(s.user.id);
        if (!bootViewSetRef.current) {
          setView("feed");
          bootViewSetRef.current = true;
        }
      } else if (!bootViewSetRef.current) {
        setView("auth");
        bootViewSetRef.current = true;
      }
      setAuthLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, s) => {
      if (!mounted) return;
      // Token refresh / initial session must not flash auth or jump tabs
      if (event === "TOKEN_REFRESHED" || event === "INITIAL_SESSION") {
        setSession(s);
        return;
      }
      setSession(s);
      if (s && event === "SIGNED_IN") {
        ensureProfile(s.user);
        loadFollowing(s.user.id);
        loadMyUnlocks(s.user.id);
        setView("feed");
        bootViewSetRef.current = true;
      } else if (!s || event === "SIGNED_OUT") {
        setProfile(null);
        setFollowingIds([]);
        setPosts([]);
        feedLoadedRef.current = false;
        setView("auth");
        bootViewSetRef.current = true;
      }
      setAuthLoading(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    try {
      setReadMap(JSON.parse(localStorage.getItem(READ_KEY) || "{}"));
      setUnlockedIds(JSON.parse(localStorage.getItem(UNLOCKED_KEY) || "[]"));
      setFollowingIds(JSON.parse(localStorage.getItem(FOLLOW_KEY) || "[]"));
      setSeenStoryUsers(JSON.parse(localStorage.getItem(SEEN_STORIES_KEY) || "[]"));
    } catch {}
  }, []);

  // Load data per tab — do NOT wipe feed when leaving and returning
  useEffect(() => {
    if (view === "feed") {
      if (!feedLoadedRef.current) {
        loadPosts().then(() => {
          feedLoadedRef.current = true;
        });
        loadStories();
      }
    }
    if (view === "saved" && session) loadSavedPosts();
    if (view === "profile" && session) {
      // Only refresh profile data; keep form if already editing same user
      ensureProfile(session.user);
      loadMyPosts();
    }
    if (view === "messages" && session) loadConversations();
    if (view === "reels" && !feedLoadedRef.current) {
      loadPosts().then(() => {
        feedLoadedRef.current = true;
      });
    }
  }, [view]);

  // Scroll chat only when new messages arrive (not on every parent re-render)
  useEffect(() => {
    if (view === "chat") {
      const t = setTimeout(() => {
        chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
      }, 40);
      return () => clearTimeout(t);
    }
  }, [chatMessages.length, view]);

  // Toast auto-hide (no need to tap X)
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(""), 2800);
    return () => clearTimeout(t);
  }, [message]);

  async function ensureProfile(user: any) {
    if (!user?.id) return null;
    try {
      const { data } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .maybeSingle();

      if (data) {
        setProfile(data);
        // Avoid form jump on tab return — only seed form when empty or different user
        setDisplayName((prev) =>
          prev && profile?.id === data.id ? prev : data.display_name || ""
        );
        setBio((prev) => (prev && profile?.id === data.id ? prev : data.bio || ""));
        setLocation((prev) =>
          prev && profile?.id === data.id ? prev : data.location || ""
        );
        try {
          const raw = (data as any).services;
          const parsed = raw ? (typeof raw === "string" ? JSON.parse(raw) : raw) : [];
          setMyServices((prev) =>
            prev.length && profile?.id === data.id ? prev : parsed
          );
        } catch {
          setMyServices([]);
        }
        return data;
      }

      // Profile missing for this auth id
      let baseName = (
        user.user_metadata?.username ||
        user.email?.split("@")[0] ||
        "user"
      )
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "")
        .slice(0, 20);
      if (!baseName) baseName = "user";

      // If username already belongs to ANOTHER profile id → this session is orphaned
      const { data: byName } = await supabase
        .from("profiles")
        .select("*")
        .eq("username", baseName)
        .maybeSingle();

      // Username taken by a different profile id → pick a free username (never hard-logout)
      let username = baseName;
      if (byName && byName.id !== user.id) {
        const suffix = String(user.id).replace(/-/g, "").slice(0, 6);
        username = `${baseName}${suffix}`.slice(0, 24);
        // ensure unique
        for (let i = 0; i < 5; i++) {
          const tryName = i === 0 ? username : `${baseName}${suffix}${i}`.slice(0, 24);
          const { data: clash } = await supabase
            .from("profiles")
            .select("id")
            .eq("username", tryName)
            .maybeSingle();
          if (!clash) {
            username = tryName;
            break;
          }
        }
      } else if (byName?.id === user.id) {
        setProfile(byName);
        return byName;
      }

      // Create profile for this auth user (repairs orphan sessions)
      const role = user.user_metadata?.role || "GUY";
      const defaultServices =
        role === "GIRL"
          ? JSON.stringify([
              { name: "Video Call", price: 15000, desc: "15 minutes" },
              { name: "Custom Video", price: 25000, desc: "Personalized" },
              { name: "Private Chat", price: 5000, desc: "1 hour" },
              { name: "Voice Call", price: 10000, desc: "Live voice" },
              { name: "Video Call Extended", price: 20000, desc: "30 minutes" },
            ])
          : undefined;
      const newProfile: any = {
        id: user.id,
        username,
        display_name: user.user_metadata?.username || username,
        role,
        is_premium: false,
      };
      if (defaultServices) newProfile.services = defaultServices;

      const { data: created, error: insertError } = await supabase
        .from("profiles")
        .upsert(newProfile, { onConflict: "id" })
        .select()
        .maybeSingle();

      if (created) {
        setProfile(created);
        setDisplayName(created.display_name || "");
        setBio(created.bio || "");
        setLocation(created.location || "");
        setMyServices([]);
        return created;
      }

      if (insertError) {
        // Last resort: unique username suffix so likes work for this auth user
        const alt = (baseName + Date.now().toString().slice(-4)).slice(0, 20);
        const { data: created2 } = await supabase
          .from("profiles")
          .upsert(
            { ...newProfile, username: alt, display_name: alt },
            { onConflict: "id" }
          )
          .select()
          .maybeSingle();
        if (created2) {
          setProfile(created2);
          setMessage(
            `Profile created as @${alt} (old @${baseName} is another account). Use Admin → Delete broken accounts.`
          );
          return created2;
        }
        setMessage("Profile setup failed: " + insertError.message);
      }
      return null;
    } catch (e) {
      console.error("ensureProfile exception:", e);
      const fallback = {
        id: user.id,
        username: user.user_metadata?.username || "user",
        display_name: user.user_metadata?.username || "User",
        bio: null,
        avatar_url: null,
        role: "GUY" as const,
        location: null,
        is_premium: false,
      };
      setProfile(fallback as any);
      return null;
    }
  }

  async function loadStories() {
    const { data } = await supabase
      .from("stories")
      .select(`*, profiles (id, username, display_name, avatar_url)`)
      .gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
      .order("created_at", { ascending: false });
    if (data) setStories(shuffleArray(data));
  }

  async function enrichPosts(data: any[]) {
    if (!data.length) return [];
    const ids = data.map((p: any) => p.id);
    const [likesRes, myLikesRes, mySavesRes] = await Promise.all([
      supabase.from("likes").select("post_id").in("post_id", ids),
      session?.user?.id
        ? supabase
            .from("likes")
            .select("post_id")
            .in("post_id", ids)
            .eq("user_id", session.user.id)
        : Promise.resolve({ data: [] as any[] }),
      session?.user?.id
        ? supabase
            .from("saves")
            .select("post_id")
            .in("post_id", ids)
            .eq("user_id", session.user.id)
        : Promise.resolve({ data: [] as any[] }),
    ]);
    const countMap: Record<string, number> = {};
    (likesRes.data || []).forEach((r: any) => {
      countMap[r.post_id] = (countMap[r.post_id] || 0) + 1;
    });
    const myLikeSet = new Set((myLikesRes.data || []).map((r: any) => r.post_id));
    const mySaveSet = new Set((mySavesRes.data || []).map((r: any) => r.post_id));
    return data.map((post: any) => {
      const real = countMap[post.id] || 0;
      const boost = Number(post.likes_boost) || 0;
      return {
        ...post,
        likes_count: real + boost,
        liked_by_me: myLikeSet.has(post.id),
        saved_by_me: mySaveSet.has(post.id),
        comments_count:
          (Number(post.comments_count) || 0) + (Number(post.comments_boost) || 0),
      };
    });
  }

  async function loadPosts(reset = true) {
    if (reset) {
      setFeedLoading(true);
      setFeedPage(0);
    } else {
      setFeedLoadingMore(true);
    }
    try {
      const page = reset ? 0 : feedPage + 1;
      const from = page * FEED_PAGE_SIZE;
      const to = from + FEED_PAGE_SIZE - 1;
      // Use * so missing optional columns never break the whole feed
      const { data, error } = await supabase
        .from("posts")
        .select(
          `*, profiles (id, username, display_name, avatar_url, role, location, services)`
        )
        .order("created_at", { ascending: false })
        .range(from, to);

      if (error) {
        console.error("loadPosts", error);
        setMessage("Feed error: " + error.message);
        if (reset) setPosts([]);
        return;
      }

      const batch = data || [];
      setFeedHasMore(batch.length >= FEED_PAGE_SIZE);
      setFeedPage(page);

      if (batch.length > 0) {
        const postsWithStats = await enrichPosts(batch);
        if (reset) {
          setPosts(orderPostsFor(postsWithStats, "home", session, followingIds));
        } else {
          setPosts((prev) => {
            const seen = new Set(prev.map((p) => p.id));
            const merged = [...prev];
            for (const p of postsWithStats) {
              if (!seen.has(p.id)) merged.push(p);
            }
            // Always re-mix so load-more cannot create leak stacks
            return mixLeaksIntoFeed(merged, 3);
          });
        }
      } else if (reset) {
        setPosts([]);
      }
    } catch (e: any) {
      console.error(e);
      setMessage("Feed failed to load");
    } finally {
      setFeedLoading(false);
      setFeedLoadingMore(false);
    }
  }

  async function loadMorePosts() {
    if (!feedHasMore || feedLoadingMore || feedLoading) return;
    await loadPosts(false);
  }

  /** Dedicated leak fetch — not limited to first feed page */
  async function loadLeaks() {
    try {
      // Primary: caption tag
      let { data, error } = await supabase
        .from("posts")
        .select(
          `*, profiles (id, username, display_name, avatar_url, role, location, services)`
        )
        .ilike("caption", "%__leak__%")
        .order("created_at", { ascending: false })
        .limit(80);
      if (error) {
        console.error("loadLeaks caption", error);
        // Fallback: recent posts, filter client-side (JSON leak flag)
        const r2 = await supabase
          .from("posts")
          .select(
            `*, profiles (id, username, display_name, avatar_url, role, location, services)`
          )
          .order("created_at", { ascending: false })
          .limit(120);
        data = (r2.data || []).filter((p: any) => {
          if (String(p.caption || "").includes("__leak__")) return true;
          try {
            const j =
              typeof p.media_url === "string"
                ? JSON.parse(p.media_url)
                : p.media_url;
            return !!(j && j.leak);
          } catch {
            return false;
          }
        });
      }
      if (!data?.length) {
        setLeaksPosts([]);
        return;
      }
      const enriched = await enrichPosts(data);
      setLeaksPosts(diversifyByCreator(enriched));
      // Light mix into home feed only (3 normal : 1 leak)
      setPosts((prev) => {
        const byId = new Map(prev.map((p) => [p.id, p]));
        for (const p of enriched) byId.set(p.id, p);
        return mixLeaksIntoFeed(Array.from(byId.values()), 3);
      });
    } catch (e) {
      console.error(e);
    }
  }


  async function loadMyPosts() {
    if (!session) return;
    const { data } = await supabase
      .from("posts")
      .select("*")
      .eq("user_id", session.user.id)
      .order("created_at", { ascending: false })
      .limit(60);
    setMyPosts((data || []).filter((p: any) => !isLeakPost(p)));
  }

  async function loadComments(postId: string) {
    const { data } = await supabase
      .from("comments")
      .select(`id, body, created_at, user_id, profiles (username, display_name, avatar_url)`)
      .eq("post_id", postId)
      .order("created_at", { ascending: true })
      .limit(40);
    setComments((prev) => ({ ...prev, [postId]: data || [] }));
  }

  async function loadSavedPosts() {
    if (!session) return;
    const { data } = await supabase
      .from("saves")
      .select(`post_id, posts (*, profiles (username, display_name, avatar_url))`)
      .eq("user_id", session.user.id)
      .order("created_at", { ascending: false });
    if (data) setSavedPosts(data.map((s: any) => s.posts));
  }

  async function loadConversations() {
    if (!session || !profile) return;
    const { data } = await supabase
      .from("conversations")
      .select(`*, guy:profiles!guy_id(username, display_name, avatar_url), girl:profiles!girl_id(username, display_name, avatar_url)`)
      .or(`guy_id.eq.${session.user.id},girl_id.eq.${session.user.id}`)
      .order("updated_at", { ascending: false });
    setConversations(data || []);
  }

  async function searchUsers(q: string) {
    setUserSearch(q);
    if (!q.trim() || q.trim().length < 1) {
      setSearchResults([]);
      return;
    }
    const term = q.trim().toLowerCase();
    const { data } = await supabase
      .from("profiles")
      .select("*")
      .or(`username.ilike.%${term}%,display_name.ilike.%${term}%`)
      .limit(12);
    setSearchResults((data || []).filter((p: Profile) => p.id !== session?.user?.id));
  }

  async function openUserProfile(userId: string) {
    const { data: userData } = await supabase.from("profiles").select("*").eq("id", userId).single();
    if (!userData) return;
    setSelectedUser(userData);
    loadFollowCounts(userId);

    const { data: postsData } = await supabase.from("posts").select("*").eq("user_id", userId).order("created_at", { ascending: false });
    const { data: privateData } = await supabase.from("private_media").select("*").eq("user_id", userId).order("created_at", { ascending: false });

    // Leaks are anonymous — never show on a girl/guy profile grid
    setUserPosts((postsData || []).filter((p: any) => !isLeakPost(p)));
    setUserPrivate(privateData || []);
    setView("user");
  }

  async function toggleLike(postId: string) {
    if (!session) return;
    const post = posts.find((p) => p.id === postId);
    if (!post) return;

    // Make sure profile exists in DB (FK requires it)
    const prof = await ensureProfile(session.user);
    if (!prof) {
      setMessage("Like failed: your profile is missing. Try logging out and back in.");
      return;
    }

    const wasLiked = post.liked_by_me;
    // Optimistic UI
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? {
              ...p,
              liked_by_me: !wasLiked,
              likes_count: wasLiked ? Math.max(0, (p.likes_count || 0) - 1) : (p.likes_count || 0) + 1,
            }
          : p
      )
    );

    try {
      if (wasLiked) {
        const { error } = await supabase
          .from("likes")
          .delete()
          .eq("post_id", postId)
          .eq("user_id", session.user.id);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from("likes")
          .insert({ post_id: postId, user_id: session.user.id });
        if (error) throw error;
      }
    } catch (e: any) {
      // Revert optimistic update on failure
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? {
                ...p,
                liked_by_me: wasLiked,
                likes_count: wasLiked ? (p.likes_count || 0) + 1 : Math.max(0, (p.likes_count || 0) - 1),
              }
            : p
        )
      );
      setMessage("Like failed: " + (e?.message || "permission error"));
      console.error("Like failed:", e);
    }
  }

  async function toggleSave(postId: string) {
    if (!session) return;
    const post = posts.find((p) => p.id === postId);
    if (!post) return;

    const wasSaved = post.saved_by_me;
    setPosts((prev) =>
      prev.map((p) => (p.id === postId ? { ...p, saved_by_me: !wasSaved } : p))
    );

    try {
      if (wasSaved) {
        await supabase.from("saves").delete().eq("post_id", postId).eq("user_id", session.user.id);
      } else {
        await supabase.from("saves").insert({ post_id: postId, user_id: session.user.id });
      }
    } catch (e) {
      setPosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, saved_by_me: wasSaved } : p))
      );
      console.error("Save failed:", e);
    }
  }

  async function postComment(postId: string) {
    if (!session || !commentText[postId]?.trim()) return;
    const text = commentText[postId].trim();

    const prof = await ensureProfile(session.user);
    if (!prof) {
      setMessage("Comment failed: your profile is missing. Try logging out and back in.");
      return;
    }

    setCommentText({ ...commentText, [postId]: "" });
    const { error } = await supabase.from("comments").insert({
      post_id: postId,
      user_id: session.user.id,
      content: text,
    });
    if (error) {
      console.error("Comment failed:", error);
      setCommentText({ ...commentText, [postId]: text });
      setMessage("Comment failed: " + error.message);
      return;
    }
    loadComments(postId);
  }

  async function openComments(postId: string) {
    setShowComments({ ...showComments, [postId]: !showComments[postId] });
    if (!comments[postId]) loadComments(postId);
  }

  async function deleteMyPost(postId: string) {
    if (!confirm("Delete this post?")) return;
    await supabase.from("posts").delete().eq("id", postId);
    loadMyPosts();
    setMessage("Post deleted");
  }

  // ========== PREMIUM ==========
  async function becomePremium() {
    if (!session || !profile) return;
    if (profile.is_premium) return setMessage("You are already Premium");
    openPaySheet(
      "Lagos Girls Premium",
      5000,
      "Pay exactly ₦5,000, then upload your payment screenshot.",
      { kind: "premium" }
    );
  }

  // ========== MESSAGING ==========
  async function startChat(girlId: string, firstMessage?: string) {
    if (!session || !profile) return;

    if (!profile.is_premium) {
      setPremiumWall(true);
      return;
    }

    let { data: existing } = await supabase
      .from("conversations")
      .select("*")
      .eq("guy_id", session.user.id)
      .eq("girl_id", girlId)
      .maybeSingle();

    if (!existing) {
      const { data: newConv, error } = await supabase
        .from("conversations")
        .insert({
          guy_id: session.user.id,
          girl_id: girlId,
        })
        .select()
        .single();

      if (error) {
        setMessage(error.message);
        return;
      }
      existing = newConv;
    }

    setCurrentChat(existing);
    await loadChatMessages(existing.id);
    setView("chat");

    // Auto-send booking / call request so path to money is one tap
    if (firstMessage && existing) {
      setTimeout(() => {
        sendMessageText(firstMessage, existing!);
      }, 300);
    }
  }

  
  async function sendGift(
    girlId: string,
    gift: { id: string; name: string; emoji: string; price: number },
    context?: string,
    prefill?: { displayName?: string; avatarUrl?: string }
  ) {
    if (!session || !profile) return;
    let girlName = prefill?.displayName || context || "";
    let girlAvatar = prefill?.avatarUrl || "";
    if (!girlAvatar || !girlName) {
      try {
        const { data: g } = await supabase
          .from("profiles")
          .select("username, display_name, avatar_url")
          .eq("id", girlId)
          .maybeSingle();
        girlName = g?.display_name || g?.username || girlName || "";
        girlAvatar = g?.avatar_url || girlAvatar || "";
      } catch {}
    }
    openPaySheet(
      gift.emoji + " " + gift.name,
      gift.price,
      "Send screenshot of ₦" + gift.price.toLocaleString() + " for this gift",
      { kind: "gift", girlName, girlAvatar }
    );
    try {
      if (profile.is_premium) {
        const text =
          "I want to send you a " +
          gift.emoji +
          " " +
          gift.name +
          " (₦" +
          gift.price.toLocaleString() +
          "). How do I pay?";
        await startChat(girlId, text);
      }
    } catch {}
    setGiftSheet(null);
    setMessage(gift.emoji + " " + gift.name + " — complete payment to send");
  }

async function requestService(
    girlId: string,
    service: { name: string; price: number; desc?: string }
  ) {
    if (!session || !profile) return;
    if (!profile.is_premium) {
      setPremiumWall(true);
      return;
    }
    const text = `I want to book ${service.name} — ₦${Number(service.price).toLocaleString()}${
      service.desc ? ` (${service.desc})` : ""
    }. How do I pay?`;
    await startChat(girlId, text);
    // load girl display for pay sheet
    let girlName = "";
    let girlAvatar = "";
    try {
      const { data: g } = await supabase
        .from("profiles")
        .select("username, display_name, avatar_url")
        .eq("id", girlId)
        .maybeSingle();
      girlName = g?.display_name || g?.username || "";
      girlAvatar = g?.avatar_url || "";
    } catch {}
    openPaySheet(
      service.name,
      Number(service.price),
      `Send screenshot of ₦${Number(service.price).toLocaleString()} payment for ${service.name}`,
      { kind: "service", girlName, girlAvatar }
    );
  }

  async function loadChatMessages(conversationId: string) {
    // Latest page only (scale)
    const { data, error } = await supabase
      .from("messages")
      .select(`id, content, sender_id, created_at, conversation_id`)
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: false })
      .limit(CHAT_PAGE_SIZE);
    if (error) {
      console.error(error);
      setChatMessages([]);
      return;
    }
    const batch = (data || []).reverse();
    setChatHasMore((data || []).length >= CHAT_PAGE_SIZE);
    setChatMessages(batch);
  }

  async function loadOlderChatMessages() {
    if (!currentChat?.id || chatLoadingOlder || !chatHasMore || !chatMessages.length)
      return;
    setChatLoadingOlder(true);
    try {
      const oldest = chatMessages[0]?.created_at;
      const { data } = await supabase
        .from("messages")
        .select(`id, content, sender_id, created_at, conversation_id`)
        .eq("conversation_id", currentChat.id)
        .lt("created_at", oldest)
        .order("created_at", { ascending: false })
        .limit(CHAT_PAGE_SIZE);
      const older = (data || []).reverse();
      setChatHasMore((data || []).length >= CHAT_PAGE_SIZE);
      if (older.length) {
        setChatMessages((prev) => [...older, ...prev]);
      }
    } finally {
      setChatLoadingOlder(false);
    }
  }

  async function sendMessageText(text: string, chat: any) {
    if (!text.trim() || !chat || !session) return;
    const body = text.trim();

    await supabase.from("messages").insert({
      conversation_id: chat.id,
      sender_id: session.user.id,
      content: body,
    });

    await supabase
      .from("conversations")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", chat.id);

    await loadChatMessages(chat.id);

    const girlId = chat.girl_id;
    const convId = chat.id;
    if (girlId && girlId !== session.user.id) {
      const personality = getPersonality(girlId);
      const traits = getPersonalityTraits(girlId);
      const history = (chatMessages || [])
        .slice(-14)
        .map((m: any) => ({
          role: (m.sender_id === session.user.id ? "user" : "girl") as "user" | "girl",
          text: m.content || "",
        }));
      history.push({ role: "user", text: body });

      const girlName = chat.girl?.display_name || chat.girl?.username || undefined;

      // Services for this girl only (names/prices) — NEVER dump admin bank accounts in chat
      let servicesList = parseServices(chat.girl?.services);
      if (!servicesList.length) servicesList = defaultChatServices();
      setChatServices(servicesList);
      const money = isMoneyIntent(body);
      const flirty =
        /sexy|body|meet|come|night|bed|call|video|book|service|how much|price|naira|pay/i.test(
          body
        );
      if (money || flirty) setShowChatBook(true);
      // Soft upsell every few messages
      if ((history.filter((h) => h.role === "user").length + 1) % 3 === 0) {
        setShowChatBook(true);
      }
      saveChatMemory(convId, body);
      const memory = loadChatMemory(convId);

      setTimeout(async () => {
        let reply = "";
        try {
          const res = await fetch("/api/chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              message: body,
              history,
              girlName,
              girlId: chat.girl_id || chat.girl?.id,
              traits,
              services: servicesList,
              memory,
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (res.ok && data?.reply) {
            reply = String(data.reply).trim();
          } else if (data?.error) {
            console.warn("chat api:", data.error);
          }
        } catch (e) {
          console.warn("chat api failed", e);
        }

        // Offline fallback only if Groq failed — never paste OPay/Moniepoint into chat
        if (!reply) {
          reply = generateReply(body, personality, history, girlName);
        }

        // Strip any leaked account dumps if model still outputs them
        reply = reply
          .replace(/Pay to:[\s\S]{0,400}/gi, "")
          .replace(/OPay\s*:\s*\d+/gi, "")
          .replace(/Moniepoint\s*:\s*\d+/gi, "")
          .replace(/USDT TRC20[^\n]*/gi, "")
          .trim();

        if (!reply) {
          reply = generateReply(body, personality, history, girlName);
        }

        // Money / service push (no bank details in chat)
        if (money || flirty) {
          const top = servicesList[0];
          if (top && !/book|service|₦|naira|pay/i.test(reply)) {
            reply =
              reply +
              "\n\nmy " +
              top.name +
              " is ₦" +
              Number(top.price).toLocaleString() +
              " if you want 💕 tap Book below";
          }
          setShowChatBook(true);
        }

        await supabase.from("messages").insert({
          conversation_id: convId,
          sender_id: girlId,
          content: reply,
        });
        await supabase
          .from("conversations")
          .update({ updated_at: new Date().toISOString() })
          .eq("id", convId);
        loadChatMessages(convId);
      }, delayFeel());
    }
  }

  async function sendMessage() {
    if (!newMessage.trim() || !currentChat || !session) return;
    const text = newMessage.trim();
    setNewMessage("");
    await sendMessageText(text, currentChat);
  }

  function handleDoubleTapLike(postId: string) {
    const now = Date.now();
    const last = lastTapRef.current;
    if (last && last.id === postId && now - last.t < 300) {
      toggleLike(postId);
      lastTapRef.current = null;
    } else {
      lastTapRef.current = { id: postId, t: now };
    }
  }

  // ========== AUTH ==========
  async function handleSignUp() {
    if (!agreed) return setMessage("You must confirm you are 18+");
    if (!agreedNaughty) return setMessage("Confirm you are here to have fun (naughty consent)");
    if (!password || !username) return setMessage("Username and password required");

    const finalEmail = email || `${username.toLowerCase().replace(/[^a-z0-9]/g, "")}${Date.now()}@gmail.com`;

    setLoading(true);
    setMessage("");

    const { data, error } = await supabase.auth.signUp({
      email: finalEmail,
      password,
      options: {
        data: { username: username.toLowerCase(), role },
      },
    });

    if (error) {
      setMessage(error.message);
      setLoading(false);
      return;
    }

    if (data.user) {
      let referrer_id: string | null = null;
      let account_source = "organic";
      try {
        const ref =
          referralCode ||
          (typeof window !== "undefined"
            ? localStorage.getItem("lagos_ref") || ""
            : "");
        if (ref) {
          const { data: refProf } = await supabase
            .from("profiles")
            .select("id, username")
            .eq("username", ref.toLowerCase())
            .maybeSingle();
          if (refProf?.id) {
            referrer_id = refProf.id;
            account_source = "referral";
          }
        }
      } catch {}
      await supabase.from("profiles").insert({
        id: data.user.id,
        username: username.toLowerCase(),
        display_name: username,
        role,
        referrer_id,
        account_source,
      } as any);
      // Deep link to referrer profile after signup
      try {
        const ref =
          referralCode || localStorage.getItem("lagos_ref") || "";
        if (ref) {
          const { data: refProf } = await supabase
            .from("profiles")
            .select("id")
            .eq("username", ref.toLowerCase())
            .maybeSingle();
          if (refProf?.id) {
            setTimeout(() => openUserProfile(refProf.id), 500);
          }
        }
      } catch {}
      setMessage("Account created!");
    }
    setLoading(false);
  }

  async function handleLogin() {
    setLoading(true);
    setMessage("");
    const clean = username.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!clean || !password) {
      setMessage("Enter username and password");
      setLoading(false);
      return;
    }

    if (password === "lagos2025") {
      setMessage("Invalid login credentials");
      setLoading(false);
      return;
    }

    const trySignIn = async (pass: string) => {
      const candidates = [
        email?.trim(),
        `${clean}@lagosgirls.app`,
        `${clean}@gmail.com`,
      ].filter(Boolean) as string[];
      for (const tryEmail of candidates) {
        const { error } = await supabase.auth.signInWithPassword({
          email: tryEmail,
          password: pass,
        });
        if (!error) return true;
      }
      return false;
    };

    // 1) Normal login
    if (await trySignIn(password)) {
      setLoading(false);
      return;
    }

    // 2) Fake account: auto-repair then login (needs SERVICE_ROLE on Vercel)
    const isFakePass =
      password === "FakePass123!" ||
      password === "fakepass123!" ||
      password === "FakePass123";

    if (isFakePass) {
      setMessage("Fixing fake account login…");
      try {
        const { data: prof } = await supabase
          .from("profiles")
          .select("id, username")
          .eq("username", clean)
          .maybeSingle();

        const res = await fetch("/api/admin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "fix-login",
            username: clean,
            userId: prof?.id,
            adminSecret: "lagos2025",
          }),
        });
        const data = await res.json().catch(() => ({}));

        if (!res.ok) {
          setMessage(
            data?.need_service_role
              ? "Add SUPABASE_SERVICE_ROLE_KEY in Vercel env, redeploy, try again."
              : data?.error ||
                  "Could not fix login. Check Vercel SERVICE_ROLE key."
          );
          setLoading(false);
          return;
        }

        // After fix, password is always FakePass123!
        if (await trySignIn("FakePass123!")) {
          setLoading(false);
          return;
        }
        setMessage(
          "Login failed. Please try again."
        );
      } catch (e: any) {
        setMessage(e?.message || "Login fix request failed");
      }
      setLoading(false);
      return;
    }

    setMessage(
      "Invalid login credentials"
    );
    setLoading(false);
  }

  async function handleLogout() {
    try {
      await supabase.auth.signOut();
    } catch {
      /* ignore */
    }
    setSession(null);
    setProfile(null);
    setPosts([]);
    setFollowingIds([]);
    feedLoadedRef.current = false;
    bootViewSetRef.current = true;
    setView("auth");
    setMessage("");
  }
    // ========== PROFILE UPDATE ==========
  async function updateProfile() {
    if (!session) return;
    setLoading(true);
    setMessage("");

    let avatar_url = profile?.avatar_url || null;

    if (avatarFile) {
      const ext = avatarFile.name.split(".").pop();
      const fileName = `avatar-${session.user.id}-${Date.now()}.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from("avatars")
        .upload(fileName, avatarFile, { upsert: true });
      if (uploadError) {
        setMessage(uploadError.message);
        setLoading(false);
        return;
      }
      const { data } = supabase.storage.from("avatars").getPublicUrl(fileName);
      avatar_url = data.publicUrl;
    }

    const { data: updated, error } = await supabase
      .from("profiles")
      .update({
        display_name: displayName,
        bio,
        location,
        avatar_url,
      })
      .eq("id", session.user.id)
      .select()
      .maybeSingle();

    if (error) {
      setMessage(error.message);
    } else {
      // Immediately update local state so avatar shows right away
      if (updated) {
        setProfile(updated);
      } else {
        setProfile((prev) =>
          prev
            ? { ...prev, display_name: displayName, bio, location, avatar_url }
            : prev
        );
      }
      setMessage("Profile updated!");
      setAvatarFile(null);
      setView("profile");
    }
    setLoading(false);
  }

  // ========== FILE HANDLING ==========
  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(e.target.files || []);
    if (selected.length > 10) return setMessage("Maximum 10 files");
    setFiles(selected);
    setPreviews(selected.map((file) => URL.createObjectURL(file)));
  }

  async function saveMyServices(list: { name: string; price: number; desc?: string }[]) {
    if (!session) return;
    setSavingServices(true);
    const { data, error } = await supabase
      .from("profiles")
      .update({ services: JSON.stringify(list) })
      .eq("id", session.user.id)
      .select()
      .maybeSingle();
    if (error) {
      setMessage("Services save failed: " + error.message);
    } else {
      setMyServices(list);
      if (data) setProfile(data);
      setMessage("Services saved");
      setTimeout(() => setMessage(""), 2000);
    }
    setSavingServices(false);
  }

  function addMyService() {
    if (!newServiceName.trim() || !newServicePrice) return;
    const next = [
      ...myServices,
      {
        name: newServiceName.trim(),
        price: Number(newServicePrice),
        desc: newServiceDesc.trim() || undefined,
      },
    ];
    setNewServiceName("");
    setNewServicePrice(5000);
    setNewServiceDesc("");
    saveMyServices(next);
  }

  function removeMyService(index: number) {
    const next = myServices.filter((_, i) => i !== index);
    saveMyServices(next);
  }

  async function uploadFile(file: File) {
    const ext = file.name.split(".").pop();
    const fileName = `${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
    const { error } = await supabase.storage.from("media").upload(fileName, file);
    if (error) throw error;
    const { data } = supabase.storage.from("media").getPublicUrl(fileName);
    return data.publicUrl;
  }

  function parsePrivateItems(mediaUrl: string, mediaType?: string): { url: string; type: "image" | "video" }[] {
    if (!mediaUrl) return [];
    const trimmed = mediaUrl.trim();
    if (trimmed.startsWith("[")) {
      try {
        const arr = JSON.parse(trimmed);
        if (Array.isArray(arr)) {
          return arr
            .map((x: any) => ({
              url: String(x.url || x.media_url || ""),
              type: (x.type || x.media_type || "image") as "image" | "video",
            }))
            .filter((x) => x.url);
        }
      } catch {}
    }
    return [
      {
        url: mediaUrl,
        type: mediaType === "video" ? "video" : "image",
      },
    ];
  }

  async function handleCreatePost() {
    if (!session || files.length === 0) return setMessage("Select at least one file");

    setLoading(true);
    setMessage("");

    try {
      if (isPrivate && !isStory) {
        // Private: single OR bundle (multiple files → one price)
        const items: { url: string; type: "image" | "video" }[] = [];
        for (const file of files) {
          const mediaType = file.type.startsWith("video") ? "video" : "image";
          const mediaUrl = await uploadFile(file);
          items.push({ url: mediaUrl, type: mediaType });
        }
        const isBundle = items.length > 1;
        // media_type stays image/video for DB compatibility; bundle = JSON in media_url
        await supabase.from("private_media").insert({
          user_id: session.user.id,
          title:
            title ||
            (isBundle
              ? `Bundle · ${items.length} items`
              : "Private Content"),
          media_url: isBundle ? JSON.stringify(items) : items[0].url,
          media_type: items[0].type,
          price,
        });
        setMessage(
          isBundle
            ? `Bundle of ${items.length} uploaded for ₦${Number(price).toLocaleString()}!`
            : "Private content uploaded!"
        );
      } else if (isStory) {
        for (const file of files) {
          const mediaType = file.type.startsWith("video") ? "video" : "image";
          const mediaUrl = await uploadFile(file);
          await supabase.from("stories").insert({
            user_id: session.user.id,
            media_url: mediaUrl,
            media_type: mediaType,
          });
        }
        setMessage("Added to Story!");
      } else {
        // Public post: 1 file = single · 2+ files = one carousel post
        const items: { url: string; type: "image" | "video" }[] = [];
        for (const file of files) {
          const mediaType = file.type.startsWith("video") ? "video" : "image";
          const mediaUrl = await uploadFile(file);
          items.push({ url: mediaUrl, type: mediaType });
        }
        let cap = caption || null;
        if (isAnonymousVideo && items.every((i) => i.type === "video")) {
          cap = `__anon__\n${caption || ""}`.trim();
        }
        const isCarousel = items.length > 1;
        await supabase.from("posts").insert({
          user_id: session.user.id,
          caption: cap,
          media_url: isCarousel ? JSON.stringify(items) : items[0].url,
          media_type: items[0].type,
        });
        setMessage(
          isAnonymousVideo
            ? "Anonymous free video posted!"
            : isCarousel
            ? `Carousel posted · ${items.length} items`
            : "Posted!"
        );
      }

      setFiles([]);
      setPreviews([]);
      setCaption("");
      setTitle("");
      setIsPrivate(false);
      setIsStory(false);
      setIsAnonymousVideo(false);
      feedLoadedRef.current = false;
      if (fileRef.current) fileRef.current.value = "";
      setTimeout(() => {
        setView("feed");
        loadPosts().then(() => {
          feedLoadedRef.current = true;
        });
        loadStories();
      }, 700);
    } catch (err: any) {
      setMessage(err.message || "Upload failed");
    }
    setLoading(false);
  }

  // ========== UI - AGE GATE ==========
  if (view === "age") {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center p-6">
        <div className="max-w-md w-full text-center">
          <h1 className="text-4xl font-bold text-pink-500 mb-2">Lagos Girls</h1>
          <p className="text-gray-400 mb-8">Premium adult experience for 18+</p>
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 text-left text-sm text-gray-300 mb-6">
            This platform contains adult content. By entering you confirm you are at least 18 years old.
          </div>
          <button onClick={() => setView("auth")} className="w-full bg-pink-600 hover:bg-pink-700 text-white font-semibold py-4 rounded-xl text-lg">
            I am 18 or older — Enter
          </button>
          <button onClick={() => setView("terms")} className="mt-4 text-sm text-gray-500 underline">
            Terms & Privacy Policy
          </button>
        </div>
      </div>
    );
  }

  if (view === "terms") {
    return (
      <div className="min-h-screen bg-black p-5 pb-20">
        <div className="max-w-lg mx-auto">
          <button onClick={() => setView(session ? "profile" : "auth")} className="text-pink-500 mb-5 text-sm font-medium">← Back</button>
          <h1 className="text-2xl font-bold mb-1">Terms of Service</h1>
          <p className="text-xs text-gray-500 mb-6">Last updated: October 2026 • Lagos Girls Platform</p>

          <div className="text-[13px] text-gray-300 space-y-6 leading-relaxed">
            <section>
              <h2 className="font-bold text-white text-[14px] mb-1.5">1. Acceptance of Terms</h2>
              <p>By accessing, browsing, registering for, or using the Lagos Girls platform (the “Service”), you acknowledge that you have read, understood, and agree to be bound by these Terms of Service (“Terms”). If you do not agree to these Terms, you must not use the Service. These Terms constitute a legally binding agreement between you and the operators of Lagos Girls.</p>
            </section>

            <section>
              <h2 className="font-bold text-white text-[14px] mb-1.5">2. Age Requirement and Eligibility</h2>
              <p>You must be at least eighteen (18) years of age to access or use Lagos Girls. By creating an account or using the platform, you represent and warrant that you are 18 years of age or older and have the legal capacity to enter into this agreement. We reserve the right to request proof of age at any time and to terminate any account that violates this requirement without notice or refund.</p>
            </section>

            <section>
              <h2 className="font-bold text-white text-[14px] mb-1.5">3. Description of the Service</h2>
              <p>Lagos Girls is an adult-oriented digital entertainment platform that allows users to view content, interact with profiles, unlock private media, purchase digital services, and engage in messaging. The Service is intended solely for adult entertainment, fantasy, and digital content consumption.</p>
            </section>

            <section>
              <h2 className="font-bold text-white text-[14px] mb-1.5">4. Nature of Content and Likenesses</h2>
              <p>All profiles, photographs, videos, stories, usernames, display names, biographies, and other materials on the platform are provided for entertainment purposes. Users acknowledge that content may include real or stylized likenesses of individuals. By using the Service you expressly agree that:</p>
              <ul className="list-disc pl-5 mt-2 space-y-1.5">
                <li>You are purchasing access to digital content, private media, and fantasy interactions only.</li>
                <li>The platform does not operate as an escort agency, dating agency, or physical meeting service.</li>
                <li>Any reference to “services” (including but not limited to video calls, private chats, custom content, parties, or similar offerings) refers to digital or entertainment offerings unless independently arranged outside the platform in a manner permitted by applicable law.</li>
                <li>The operators of Lagos Girls do not control, verify, or guarantee the real-world identity, location, availability, or conduct of any person whose likeness appears on the Service.</li>
              </ul>
            </section>

            <section>
              <h2 className="font-bold text-white text-[14px] mb-1.5">5. No Guarantee of Real-World Interaction</h2>
              <p>Lagos Girls does not arrange, facilitate, promote, or guarantee any in-person meetings, physical encounters, or real-world sexual services. Any expectation of physical contact or offline meetings is solely the responsibility of the users involved and is outside the scope of the Service. The platform and its operators shall have no liability arising from any offline interaction between users.</p>
            </section>

            <section>
              <h2 className="font-bold text-white text-[14px] mb-1.5">6. Account Registration</h2>
              <p>To access certain features you must create an account. You agree to provide accurate information and to keep your login credentials confidential. You are solely responsible for all activity that occurs under your account. We reserve the right to refuse registration or to terminate accounts at our sole discretion.</p>
            </section>

            <section>
              <h2 className="font-bold text-white text-[14px] mb-1.5">7. Payments, Fees, and Refund Policy</h2>
              <p>Certain features of the Service require payment, including but not limited to Premium membership, unlocking private content, and purchasing listed services. All prices are displayed in Nigerian Naira (₦) unless otherwise stated.</p>
              <p className="mt-2">ALL PAYMENTS ARE FINAL AND NON-REFUNDABLE. Once a digital product is unlocked, a service is marked as delivered, or Premium access is activated, no refund will be provided except where mandatory under applicable consumer protection law. Initiating a chargeback or payment dispute without first contacting support may result in immediate and permanent account termination.</p>
            </section>

            <section>
              <h2 className="font-bold text-white text-[14px] mb-1.5">8. Premium Membership</h2>
              <p>Premium membership grants access to additional features such as messaging. Premium status is personal to your account and may not be transferred. We reserve the right to modify Premium benefits or pricing with reasonable notice.</p>
            </section>

            <section>
              <h2 className="font-bold text-white text-[14px] mb-1.5">9. User Conduct and Prohibited Activities</h2>
              <p>You agree that you will not:</p>
              <ul className="list-disc pl-5 mt-2 space-y-1.5">
                <li>Upload, request, or share any content involving anyone under the age of 18.</li>
                <li>Engage in harassment, threats, blackmail, stalking, or non-consensual sharing of private information.</li>
                <li>Use the Service for any illegal purpose under Nigerian law or the laws of your jurisdiction.</li>
                <li>Attempt to reverse-engineer, scrape, crawl, or extract data from the platform.</li>
                <li>Impersonate any person or entity or misrepresent your affiliation.</li>
                <li>Interfere with or disrupt the integrity or performance of the Service.</li>
                <li>Circumvent any paywall, access control, or payment system.</li>
              </ul>
            </section>

            <section>
              <h2 className="font-bold text-white text-[14px] mb-1.5">10. Content Ownership and License</h2>
              <p>By uploading any content to Lagos Girls, you grant the platform a non-exclusive, worldwide, royalty-free, transferable license to use, display, reproduce, distribute, and promote such content in connection with the Service and its marketing. You represent that you own or have the necessary rights to the content you upload.</p>
            </section>

            <section>
              <h2 className="font-bold text-white text-[14px] mb-1.5">11. Intellectual Property</h2>
              <p>The Lagos Girls name, logo, design, and all related materials are the property of the platform operators. You may not use them without prior written permission.</p>
            </section>

            <section>
              <h2 className="font-bold text-white text-[14px] mb-1.5">12. Third-Party Services</h2>
              <p>The Service may integrate with third-party payment processors, hosting providers, and other services. Your use of those services is subject to their respective terms. We are not responsible for the actions or policies of third parties.</p>
            </section>

            <section>
              <h2 className="font-bold text-white text-[14px] mb-1.5">13. Disclaimer of Warranties</h2>
              <p>THE SERVICE IS PROVIDED ON AN “AS IS” AND “AS AVAILABLE” BASIS WITHOUT WARRANTIES OF ANY KIND, WHETHER EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, TITLE, AND NON-INFRINGEMENT. WE DO NOT WARRANT THAT THE SERVICE WILL BE UNINTERRUPTED, ERROR-FREE, SECURE, OR FREE OF VIRUSES.</p>
            </section>

            <section>
              <h2 className="font-bold text-white text-[14px] mb-1.5">14. Limitation of Liability</h2>
              <p>TO THE MAXIMUM EXTENT PERMITTED BY APPLICABLE LAW, IN NO EVENT SHALL LAGOS GIRLS, ITS OPERATORS, AFFILIATES, OFFICERS, DIRECTORS, EMPLOYEES, OR AGENTS BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, EXEMPLARY, OR PUNITIVE DAMAGES, OR ANY LOSS OF PROFITS, REVENUE, DATA, OR GOODWILL, ARISING OUT OF OR RELATED TO YOUR USE OF THE SERVICE, WHETHER BASED ON WARRANTY, CONTRACT, TORT (INCLUDING NEGLIGENCE), OR ANY OTHER LEGAL THEORY, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGES.</p>
              <p className="mt-2">OUR TOTAL AGGREGATE LIABILITY FOR ANY CLAIMS ARISING OUT OF OR RELATED TO THESE TERMS OR THE SERVICE SHALL NOT EXCEED THE AMOUNT YOU PAID TO US IN THE TWELVE (12) MONTHS PRECEDING THE CLAIM, OR ONE THOUSAND NAIRA (₦1,000), WHICHEVER IS GREATER.</p>
            </section>

            <section>
              <h2 className="font-bold text-white text-[14px] mb-1.5">15. Indemnification</h2>
              <p>You agree to indemnify, defend, and hold harmless Lagos Girls and its operators from and against any claims, liabilities, damages, losses, and expenses (including reasonable legal fees) arising out of or related to your use of the Service, your content, your violation of these Terms, or your violation of any rights of another person.</p>
            </section>

            <section>
              <h2 className="font-bold text-white text-[14px] mb-1.5">16. Account Suspension and Termination</h2>
              <p>We may suspend or terminate your access to the Service at any time, with or without cause or notice, including for violation of these Terms, suspected fraud, chargebacks, or any conduct we deem harmful to the platform or other users. Upon termination, your right to use the Service ceases immediately. Provisions that by their nature should survive termination shall survive.</p>
            </section>

            <section>
              <h2 className="font-bold text-white text-[14px] mb-1.5">17. Privacy</h2>
              <p>We collect information necessary to operate the Service, including account details, profile information, and usage data. We do not sell personal information to third parties for their marketing purposes. Payment data is processed by third-party payment providers under their own privacy policies.</p>
            </section>

            <section>
              <h2 className="font-bold text-white text-[14px] mb-1.5">18. Modifications to the Service and Terms</h2>
              <p>We reserve the right to modify, suspend, or discontinue the Service (or any part of it) at any time. We may also update these Terms from time to time. Continued use of the Service after changes are posted constitutes acceptance of the revised Terms.</p>
            </section>

            <section>
              <h2 className="font-bold text-white text-[14px] mb-1.5">19. Governing Law and Dispute Resolution</h2>
              <p>These Terms shall be governed by and construed in accordance with the laws of the Federal Republic of Nigeria, without regard to conflict of law principles. Any dispute arising out of or relating to these Terms or the Service shall be subject to the exclusive jurisdiction of the courts located in Nigeria.</p>
            </section>

            <section>
              <h2 className="font-bold text-white text-[14px] mb-1.5">20. Severability</h2>
              <p>If any provision of these Terms is held to be invalid or unenforceable, the remaining provisions shall continue in full force and effect.</p>
            </section>

            <section>
              <h2 className="font-bold text-white text-[14px] mb-1.5">21. Entire Agreement</h2>
              <p>These Terms constitute the entire agreement between you and Lagos Girls regarding the Service and supersede all prior agreements and understandings.</p>
            </section>

            <section>
              <h2 className="font-bold text-white text-[14px] mb-1.5">22. Contact</h2>
              <p>For questions about these Terms, you may contact the platform through the available support channels within the application.</p>
            </section>

            <section className="pt-3 border-t border-zinc-800">
              <p className="text-gray-400 font-medium">By creating an account, checking the agreement box, logging in, or continuing to use Lagos Girls, you acknowledge that you have had the opportunity to read these Terms of Service in full and that you agree to be legally bound by them.</p>
            </section>
          </div>
        </div>
      </div>
    );
  }

  // ========== AUTH LOADING ==========
  if (authLoading) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <div className="w-10 h-10 border-2 border-pink-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  // ========== AUTH SCREEN (only when truly logged out) ==========
  if (!session || view === "auth") {
    return (
      <div className="min-h-screen relative flex items-center justify-center p-6 overflow-hidden">
        {/* 2x2 collage — +60% brightness */}
        <div
          className="absolute inset-0 grid grid-cols-2 grid-rows-2"
          style={{ filter: "brightness(1.6) contrast(1.05) saturate(1.1)" }}
        >
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="bg-cover bg-center"
              style={{ backgroundImage: `url('/auth-bg-${n}.jpg')` }}
            />
          ))}
        </div>
        {/* Lighter dim so bright collage still shows */}
        <div className="absolute inset-0 bg-black/28" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-black/30 to-black/55" />
        <div className="absolute inset-0 bg-pink-950/10 pointer-events-none" />
        <div className="max-w-md w-full relative z-10">
          <h1 className="text-3xl font-bold text-pink-500 text-center mb-2 drop-shadow-lg">Lagos Girls</h1>
          <p className="text-center text-[13px] text-pink-200/80 mb-6">Lagos · naughty · private</p>
          <div className="bg-black/70 backdrop-blur-md border border-zinc-700/80 rounded-2xl p-6 space-y-4 shadow-2xl shadow-pink-900/20">
            <div className="relative">
              <input
                type="text"
                placeholder="Username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-4 py-3 pr-14"
              />
              <button
                type="button"
                title="Generate username"
                onClick={() => setUsername(generateFreakyUsername())}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-lg bg-zinc-700 hover:bg-pink-600 text-lg flex items-center justify-center"
              >
                🎲
              </button>
            </div>
            <p className="text-[11px] text-gray-500 -mt-2">Tap the dice for a random username</p>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-4 py-3 pr-12"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400 hover:text-white"
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
            <input
              type="email"
              placeholder="Email (optional)"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-4 py-3 text-sm opacity-80"
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as any)}
              className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-4 py-3"
            >
              <option value="GUY">I am a Guy</option>
              <option value="GIRL">I am a Girl</option>
            </select>

            <label className="flex items-start gap-3 text-sm text-gray-300">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1 accent-pink-500" />
              <span>
                I confirm I am 18+ and agree to the{" "}
                <button
                  type="button"
                  onClick={(e) => { e.preventDefault(); setView("terms"); }}
                  className="text-pink-500 underline font-medium"
                >
                  Terms of Service
                </button>
              </span>
            </label>

            <label className="flex items-start gap-3 text-sm text-gray-300">
              <input
                type="checkbox"
                checked={agreedNaughty}
                onChange={(e) => setAgreedNaughty(e.target.checked)}
                className="mt-1 accent-pink-500"
              />
              <span>
                I confirm I am naughty &amp; here to have fun. The girls here are freaks — and so am I.{" "}
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    setShowNaughtyInfo(true);
                  }}
                  className="text-pink-500 underline font-medium"
                >
                  Read more
                </button>
              </span>
            </label>

            {showNaughtyInfo && (
              <div className="fixed inset-0 z-[80] bg-black/85 flex items-end sm:items-center justify-center p-4">
                <div className="w-full max-w-md bg-zinc-900 border border-zinc-700 rounded-2xl p-5 max-h-[70vh] overflow-y-auto">
                  <h3 className="text-lg font-bold text-pink-400 mb-2">Naughty &amp; freaks</h3>
                  <p className="text-[13px] text-gray-300 leading-relaxed mb-3">
                    Lagos Girls is for adults who want flirty, explicit, and private fun.
                    By checking this box you confirm you are here for adult entertainment,
                    you understand the content is sexual in nature, and you want that experience.
                  </p>
                  <p className="text-[13px] text-gray-400 leading-relaxed mb-4">
                    You are not forced to buy anything. You can browse, then pay only if you choose
                    Premium, unlocks, gifts, or services. Have fun responsibly.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setAgreedNaughty(true);
                      setShowNaughtyInfo(false);
                    }}
                    className="w-full bg-pink-600 py-3 rounded-xl font-semibold text-sm"
                  >
                    I understand — I&apos;m here to have fun
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowNaughtyInfo(false)}
                    className="w-full mt-2 text-gray-400 text-sm py-2"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}

            {message && <p className="text-center text-sm text-pink-400">{message}</p>}

            <button onClick={handleSignUp} disabled={loading} className="w-full bg-pink-600 hover:bg-pink-700 disabled:opacity-50 text-white font-semibold py-3.5 rounded-xl">
              {loading ? "Creating..." : "Create Account"}
            </button>
            <button onClick={handleLogin} disabled={loading} className="w-full bg-zinc-800 hover:bg-zinc-700 text-white font-semibold py-3.5 rounded-xl">
              Login
            </button>
          </div>
        </div>
      </div>
    );
  }
    const showBottomNav = !["age", "auth", "terms", "chat"].includes(view);
  const showTopBar = !["age", "auth", "terms", "chat", "reels"].includes(view);

  // ========== MAIN APP ==========
  return (
    <div className="min-h-screen bg-black pb-20">
      {/* TOP BAR — Instagram style */}
      {showTopBar && (
        <header className="sticky top-0 z-50 bg-black/95 backdrop-blur-md border-b border-zinc-900">
          <div className="max-w-lg mx-auto px-4 h-[52px] grid grid-cols-3 items-center">
            <div />
            <h1 className="text-[20px] font-semibold tracking-tight text-white text-center">
              Lagos Girls
            </h1>
            <div className="flex items-center justify-end">
              <button
                onClick={() => setView("messages")}
                className={`${view === "messages" ? "text-pink-500" : "text-white"}`}
                aria-label="Messages"
              >
                <svg width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Global toast — auto dismiss */}
      {message && (
        <div className="toast-smooth fixed top-16 left-1/2 -translate-x-1/2 z-[60] w-[min(92%,28rem)] px-4 py-3 bg-zinc-900 border border-pink-500/50 rounded-xl text-[13px] text-pink-300 text-center shadow-xl pointer-events-none">
          {message}
        </div>
      )}

      <main className="max-w-lg mx-auto">
        {/* ========== FEED ========== */}
        {view === "feed" && (
          <div>
            {/* Events strip — FOMO, auto-swipe */}
            <div className="px-3 py-3 border-b border-zinc-900/80">
              <div className="flex items-center justify-between mb-2">
                <p className="text-[12px] font-semibold text-pink-400 tracking-wide uppercase">
                  Exclusive events
                </p>
                <p className="text-[10px] text-gray-500">Swipe · limited seats</p>
              </div>
              <div
                className="flex gap-3 overflow-x-auto snap-x snap-mandatory scrollbar-hide pb-1"
                style={{ scrollSnapType: "x mandatory" }}
                ref={(el) => {
                  if (!el || !appEvents.length) return;
                  const w = el.clientWidth;
                  el.scrollTo({ left: eventSlide * (w * 0.85 + 12), behavior: "smooth" });
                }}
              >
                {appEvents.map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => setSelectedEvent(ev)}
                    className="snap-start shrink-0 w-[85%] text-left rounded-2xl border border-pink-500/50 overflow-hidden active:scale-[0.98] transition relative min-h-[148px]"
                  >
                    {ev.bg && (
                      <div
                        className="absolute inset-0 bg-cover bg-center"
                        style={{ backgroundImage: `url(${ev.bg})` }}
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-r from-black/92 via-black/80 to-black/55" />
                    <div className="relative p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-[20px] mb-1">{ev.emoji}</p>
                          <h3 className="text-[16px] font-bold text-white leading-tight">
                            {ev.title}
                          </h3>
                          <p className="text-[12px] text-gray-200/90 mt-1 leading-snug">
                            {ev.teaser}
                          </p>
                        </div>
                        <span className="text-[10px] font-bold bg-pink-600 text-white px-2 py-1 rounded-full shrink-0 shadow">
                          {ev.seats_left} left
                        </span>
                      </div>
                      <div className="flex items-center justify-between mt-3">
                        <p className="text-pink-400 font-bold text-[15px]">
                          ₦{Number(ev.price).toLocaleString()}
                        </p>
                        <span className="text-[11px] text-gray-300">
                          {ev.seats_total} seats total
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 bg-black/50 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-pink-500 rounded-full"
                          style={{
                            width: `${Math.max(
                              8,
                              Math.round(
                                ((ev.seats_total - ev.seats_left) /
                                  Math.max(ev.seats_total, 1)) *
                                  100
                              )
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  </button>
                ))}
              </div>
              <div className="flex justify-center gap-1.5 mt-2">
                {appEvents.map((ev, i) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => setEventSlide(i)}
                    className={`h-1.5 rounded-full transition-all ${
                      i === eventSlide ? "w-4 bg-pink-500" : "w-1.5 bg-zinc-600"
                    }`}
                  />
                ))}
              </div>
            </div>

            {/* Active Story Viewer - more controlled size */}
            {activeStory && (
              <div className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center p-3">
                <div className="relative w-full max-w-md max-h-[85vh] bg-black rounded-2xl overflow-hidden flex flex-col shadow-2xl border border-zinc-800">
                  {/* Progress */}
                  <div className="absolute top-0 left-0 right-0 h-0.5 bg-zinc-800 z-20">
                    <div className="h-full bg-white/90 w-3/4" />
                  </div>

                  {/* Header */}
                  <div className="flex items-center justify-between px-3.5 py-3 relative z-10 bg-gradient-to-b from-black/80 to-transparent">
                    <div className="flex items-center gap-2.5" onClick={() => { setActiveStory(null); openUserProfile(activeStory.user_id); }}>
                      <div className="w-8 h-8 rounded-full bg-zinc-800 overflow-hidden ring-2 ring-pink-500/60">
                        {activeStory.profiles?.avatar_url ? (
                          <img src={activeStory.profiles.avatar_url} className="w-full h-full object-cover" alt=""  loading="lazy" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-xs font-bold">
                            {activeStory.profiles?.username?.[0]?.toUpperCase()}
                          </div>
                        )}
                      </div>
                      <div>
                        <span className="font-semibold text-[13px]">{activeStory.profiles?.username}</span>
                        <p className="text-[10px] text-gray-400">
                          {new Date(activeStory.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => setActiveStory(null)}
                      className="w-8 h-8 flex items-center justify-center text-xl text-white/90 rounded-full bg-black/40"
                    >
                      ×
                    </button>
                  </div>

                  {/* Media - constrained */}
                  <div className="flex-1 flex items-center justify-center bg-zinc-950 min-h-[280px] max-h-[55vh]">
                    {activeStory.media_type === "video" ? (
                      <video
                        src={activeStory.media_url}
                        controls
                        autoPlay
                        playsInline
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <img
                        src={activeStory.media_url}
                        className="max-h-full max-w-full object-contain"
                        alt=""
                       loading="lazy" />
                    )}
                  </div>

                  {/* Reply bar */}
                  <div className="p-3 flex gap-2.5 items-center border-t border-zinc-900 bg-black">
                    <input
                      type="text"
                      placeholder="Reply to story..."
                      value={storyComment}
                      onChange={(e) => setStoryComment(e.target.value)}
                      className="flex-1 bg-zinc-900 border border-zinc-800 rounded-full px-4 py-2 text-[13px] placeholder:text-gray-500 focus:outline-none focus:border-pink-500/40"
                    />
                    <button
                      onClick={() => {
                        if (storyComment.trim()) {
                          setMessage("Reply sent (coming soon)");
                          setStoryComment("");
                          setTimeout(() => setMessage(""), 2000);
                        }
                      }}
                      className="text-pink-500 font-semibold text-[13px] px-2"
                    >
                      Send
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Loading Skeleton */}
            {feedLoading && posts.length === 0 && (
              <div className="space-y-6 pt-2">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="animate-pulse">
                    <div className="flex items-center gap-3 px-4 py-3">
                      <div className="w-10 h-10 rounded-full bg-zinc-800" />
                      <div className="flex-1 space-y-1.5">
                        <div className="h-3 w-28 bg-zinc-800 rounded" />
                        <div className="h-2.5 w-16 bg-zinc-800/70 rounded" />
                      </div>
                    </div>
                    <div className="w-full aspect-[4/5] bg-zinc-900" />
                    <div className="px-4 pt-3 space-y-2">
                      <div className="h-4 w-24 bg-zinc-800 rounded" />
                      <div className="h-3 w-3/4 bg-zinc-800/60 rounded" />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Posts */}
            {!feedLoading && posts.length === 0 ? (
              <div className="text-center py-24 px-6">
                <p className="text-gray-500 text-lg mb-1">No posts yet</p>
                <p className="text-gray-600 text-sm">Be the first to share something</p>
              </div>
            ) : (
              posts.map((post) => {
                const leakMedia = parsePostMedia(post);
                const isLeak = leakMedia.isLeak || String(post.caption || "").includes("__leak__");
                const isAnon =
                  isLeak ||
                  String(post.caption || "").includes("__anon__");
                const displayCaption = isLeak
                  ? leakCaption(post.caption || "")
                  : isAnon
                    ? String(post.caption || "")
                        .replace(/__anon__/g, "")
                        .replace(/__leak__/g, "")
                        .trim()
                    : post.caption;
                const leakUnlocked =
                  !isLeak ||
                  unlockedIds.includes(post.id) ||
                  unlockedIds.includes(String(post.id));
                return (
                <article key={post.id} className="border-b border-zinc-900 pb-3">
                  {/* Header */}
                  <div className="flex items-center justify-between px-3 py-2">
                    {isLeak ? (
                      <div className="flex items-center gap-2.5">
                        <div className="w-[38px] h-[38px] rounded-full bg-pink-600/20 flex items-center justify-center text-sm ring-1 ring-pink-500">
                          🔥
                        </div>
                        <div>
                          <p className="font-bold text-[13.5px] leading-tight text-pink-400">LEAK</p>
                          <p className="text-[11px] text-gray-400 leading-tight">
                            {leakUnlocked ? "Full content unlocked" : "Preview · pay for full"}
                          </p>
                        </div>
                      </div>
                    ) : isAnon ? (
                      <div className="flex items-center gap-2.5">
                        <div className="w-[38px] h-[38px] rounded-full bg-zinc-800 flex items-center justify-center text-sm ring-1 ring-zinc-700">
                          ▶
                        </div>
                        <div>
                          <p className="font-semibold text-[13.5px] leading-tight">Free video</p>
                          <p className="text-[11px] text-gray-500 leading-tight">Watch only</p>
                        </div>
                      </div>
                    ) : (
                    <div
                      className="flex items-center gap-2.5 cursor-pointer active:opacity-70"
                      onClick={() => openUserProfile(post.user_id)}
                    >
                      <div className="w-[38px] h-[38px] rounded-full bg-zinc-800 overflow-hidden flex items-center justify-center text-sm font-bold ring-1 ring-zinc-700">
                        {post.profiles?.avatar_url ? (
                          <img src={post.profiles.avatar_url} className="w-full h-full object-cover" alt=""  loading="lazy" />
                        ) : (
                          post.profiles?.username?.[0]?.toUpperCase()
                        )}
                      </div>
                      <div>
                        <p className="font-semibold text-[13.5px] leading-tight">
                          {post.profiles?.display_name || post.profiles?.username}
                        </p>
                        <p className="text-[11px] text-gray-500 leading-tight">@{post.profiles?.username}</p>
                      </div>
                    </div>
                    )}
                    {!isAnon && !isLeak && (
                    <button
                      onClick={() => openUserProfile(post.user_id)}
                      className="text-[12px] text-pink-500 font-semibold px-2 py-1"
                    >
                      View
                    </button>
                    )}
                    {isLeak && (
                      <span className="text-[11px] font-bold text-pink-400 bg-pink-500/15 px-2 py-1 rounded-full">
                        LEAK
                      </span>
                    )}
                  </div>

                  {/* Media — leaks use teaser JSON; others carousel */}
                  {(() => {
                    const mediaItems = isLeak
                      ? (leakUnlocked && leakMedia.fulls?.length
                          ? leakMedia.fulls
                          : leakMedia.teasers?.length
                            ? leakMedia.teasers
                            : [leakMedia.teaser]
                        )
                          .filter(Boolean)
                          .map((url: string, i: number) => {
                            const types =
                              leakUnlocked && leakMedia.fullTypes?.length
                                ? leakMedia.fullTypes
                                : leakMedia.teaserTypes || [];
                            const typ = types[i] || (post.media_type === "image" ? "image" : "video");
                            return { url, type: typ };
                          })
                      : parsePrivateItems(post.media_url, post.media_type);
                    const page = carouselPage[post.id] || 0;
                    const multi = mediaItems.length > 1;
                    return (
                      <div
                        className="relative bg-zinc-950 select-none"
                        onClick={() => handleDoubleTapLike(post.id)}
                      >
                        <div
                          className="flex w-full overflow-x-auto snap-x snap-mandatory scrollbar-hide"
                          style={{
                            WebkitOverflowScrolling: "touch",
                            scrollBehavior: "smooth",
                            scrollSnapType: "x mandatory",
                            scrollSnapStop: "always",
                          }}
                          onScroll={(e) => {
                            if (!multi) return;
                            const el = e.currentTarget;
                            const w = el.clientWidth || 1;
                            const i = Math.round(el.scrollLeft / w);
                            if (i !== page) {
                              setCarouselPage((p) => ({ ...p, [post.id]: i }));
                            }
                          }}
                        >
                          {mediaItems.map((item: any, i: number) => (
                            <div
                              key={i}
                              className="w-full min-w-full flex-shrink-0 snap-center snap-always flex items-center justify-center min-h-[280px] max-h-[75vh] bg-zinc-950"
                            >
                              {item?.type === "video" ||
                              /\.(mp4|webm|mov)(\?|$)/i.test(String(item?.url || "")) ? (
                                <video
                                  src={item.url}
                                  controls
                                  playsInline
                                  preload={i === 0 ? "metadata" : "none"}
                                  className="w-full max-h-[75vh] object-contain"
                                  onClick={(e) => e.stopPropagation()}
                                />
                              ) : (
                                <img
                                  src={item?.url || ""}
                                  className="w-full max-h-[75vh] object-contain"
                                  alt=""
                                  loading={i === 0 ? "eager" : "lazy"}
                                  decoding="async"
                                  draggable={false}
                                />
                              )}
                            </div>
                          ))}
                        </div>
                        {multi && (
                          <>
                            <div className="absolute top-3 right-3 bg-black/55 text-white text-[11px] font-medium px-2 py-0.5 rounded-full pointer-events-none z-10">
                              {page + 1}/{mediaItems.length}
                            </div>
                            <div className="absolute bottom-3 left-0 right-0 flex justify-center gap-1.5 pointer-events-none z-10">
                              {mediaItems.map((_: any, i: number) => (
                                <span
                                  key={i}
                                  className={`h-1.5 rounded-full transition-all duration-200 ${
                                    i === page
                                      ? "w-5 bg-pink-500"
                                      : "w-1.5 bg-white"
                                  }`}
                                />
                              ))}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })()}

                  {/* Actions — Instagram style icons */}
                  <div className="flex items-center justify-between px-3 pt-3 pb-1">
                    <div className="flex items-center gap-4">
                      <button
                        onClick={() => toggleLike(post.id)}
                        className="active:scale-90 transition-transform"
                        aria-label="Like"
                      >
                        {post.liked_by_me ? (
                          <svg width="26" height="26" viewBox="0 0 24 24" fill="#ed4956">
                            <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                          </svg>
                        ) : (
                          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                          </svg>
                        )}
                      </button>
                      <button
                        onClick={() => openComments(post.id)}
                        className="active:scale-90 transition-transform"
                        aria-label="Comment"
                      >
                        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                        </svg>
                      </button>
                    </div>
                    <button
                      onClick={() => toggleSave(post.id)}
                      className="active:scale-90 transition-transform"
                      aria-label="Save"
                    >
                      {post.saved_by_me ? (
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
                          <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                        </svg>
                      ) : (
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                        </svg>
                      )}
                    </button>
                  </div>

                  {/* Likes count */}
                  {(post.likes_count || 0) > 0 && (
                    <p className="px-3.5 text-[13px] font-semibold">{post.likes_count} like{(post.likes_count || 0) === 1 ? "" : "s"}</p>
                  )}

                  {/* LEAK buy CTA — clear on main feed */}
                  {isLeak && !leakUnlocked && (
                    <div className="px-3.5 mt-2 mb-1">
                      <button
                        type="button"
                        onClick={() =>
                          openPaySheet(
                            "Full leak content",
                            Number(post.price) || 3000,
                            "Pay for full leak, upload screenshot"
                          )
                        }
                        className="w-full py-3.5 rounded-xl bg-pink-600 text-white text-[15px] font-bold shadow-lg shadow-pink-900/40 active:scale-[0.98]"
                      >
                        Buy full content · ₦
                        {(Number(post.price) || 3000).toLocaleString()}
                      </button>
                      <p className="text-[11px] text-gray-500 text-center mt-1.5">
                        Preview above · full unlock after payment
                      </p>
                    </div>
                  )}
                  {isLeak && leakUnlocked && (
                    <p className="px-3.5 mt-2 text-[12px] text-green-400 font-semibold">
                      Full content unlocked
                    </p>
                  )}

                  {/* Caption */}
                  {displayCaption && (
                    <p className="px-3.5 mt-1 text-[13.5px] leading-snug">
                      {isLeak && (
                        <span className="font-bold text-pink-400 mr-1.5">LEAK</span>
                      )}
                      {!isAnon && !isLeak && (
                        <span className="font-semibold mr-1.5">{post.profiles?.username}</span>
                      )}
                      <span className="text-gray-100">{displayCaption}</span>
                    </p>
                  )}

                  <div className="px-3.5 pb-1">
                    {!isLeak &&
                      !isAnon &&
                      post.user_id !== session?.user?.id && (
                      <button
                        type="button"
                        onClick={() =>
                          setGiftSheet({
                            userId: post.user_id,
                            context:
                              post.profiles?.display_name ||
                              post.profiles?.username ||
                              "girl",
                            displayName:
                              post.profiles?.display_name ||
                              post.profiles?.username ||
                              "",
                            avatarUrl: post.profiles?.avatar_url || "",
                          })
                        }
                        className="text-[12px] text-pink-400 font-semibold"
                      >
                        🎁 Gift
                      </button>
                    )}
                  </div>

                  {/* Big View profile · Book if services */}
                  {post.user_id !== session?.user?.id &&
                    !String(post.caption || "").includes("__anon__") || String(post.caption || "").includes("__leak__") || parsePostMedia(post).isLeak && (
                    <div className="px-3.5 mt-2.5 mb-1 flex flex-col gap-2">
                      {(() => {
                        let hasSvc = false;
                        try {
                          const raw = (post.profiles as any)?.services;
                          const list =
                            typeof raw === "string" ? JSON.parse(raw) : raw;
                          hasSvc = Array.isArray(list) && list.length > 0;
                        } catch {}
                        return (
                          <>
                            <button
                              onClick={() => openUserProfile(post.user_id)}
                              className="w-full py-3 rounded-xl bg-pink-600 hover:bg-pink-500 active:scale-[0.98] text-white text-[15px] font-bold tracking-wide"
                            >
                              View profile
                            </button>
                            {hasSvc && (
                              <button
                                onClick={() => {
                                  if (!requirePremium("Become Premium to book services"))
                                    return;
                                  requestService(post.user_id, {
                                    name: "Video Call",
                                    price: 15000,
                                    desc: "From feed",
                                  });
                                }}
                                className="w-full py-2.5 rounded-xl bg-zinc-800 border border-pink-500/40 text-pink-400 text-[14px] font-semibold"
                              >
                                Book a service
                              </button>
                            )}
                          </>
                        );
                      })()}
                    </div>
                  )}

                  {/* View comments link */}
                  {!showComments[post.id] && (post.comments_count || 0) > 0 && (
                    <button
                      onClick={() => openComments(post.id)}
                      className="px-3.5 mt-1 text-[13px] text-gray-500"
                    >
                      View all {post.comments_count} comment{(post.comments_count || 0) === 1 ? "" : "s"}
                    </button>
                  )}

                  {/* Comments */}
                  {showComments[post.id] && (
                    <div className="px-3.5 mt-3 space-y-2.5 pb-1">
                      {(comments[post.id] || []).map((c: any) => (
                        <div key={c.id} className="text-[13px] leading-snug">
                          <span className="font-semibold mr-1.5">{c.profiles?.username}</span>
                          <span className="text-gray-200">{c.content}</span>
                        </div>
                      ))}
                      <div className="flex gap-2 mt-2 items-center">
                        <input
                          type="text"
                          placeholder="Add a comment..."
                          value={commentText[post.id] || ""}
                          onChange={(e) => setCommentText({ ...commentText, [post.id]: e.target.value })}
                          className="flex-1 bg-zinc-900/80 border border-zinc-800 rounded-full px-4 py-2 text-[13px] placeholder:text-gray-500 focus:outline-none focus:border-zinc-600"
                        />
                        <button
                          onClick={() => postComment(post.id)}
                          className="text-pink-500 text-[13px] font-semibold px-1 disabled:opacity-40"
                          disabled={!commentText[post.id]?.trim()}
                        >
                          Post
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
              })
            )}
          </div>
        )}

        {/* ========== CREATE ========== */}
        {view === "create" && profile?.role === "GIRL" && (
          <div className="p-4 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-[18px] font-bold">{isStory ? "Add to Story" : "Create Post"}</h2>
              {!isStory && (
                <button
                  onClick={() => { setIsStory(true); setIsPrivate(false); }}
                  className="text-[12px] text-pink-500 font-medium"
                >
                  Switch to Story
                </button>
              )}
              {isStory && (
                <button
                  onClick={() => setIsStory(false)}
                  className="text-[12px] text-pink-500 font-medium"
                >
                  Switch to Post
                </button>
              )}
            </div>

            {!isStory && (
              <div className="flex p-1 bg-zinc-900 rounded-xl">
                <button
                  onClick={() => { setIsPrivate(false); setIsStory(false); }}
                  className={`flex-1 py-2.5 rounded-lg text-[13px] font-medium transition ${!isPrivate ? "bg-pink-600 text-white" : "text-gray-400"}`}
                >
                  Public
                </button>
                <button
                  onClick={() => { setIsPrivate(true); setIsStory(false); }}
                  className={`flex-1 py-2.5 rounded-lg text-[13px] font-medium transition ${isPrivate ? "bg-pink-600 text-white" : "text-gray-400"}`}
                >
                  Private ₦
                </button>
              </div>
            )}

            {isPrivate && !isStory && (
              <div className="space-y-3">
                <input
                  type="text"
                  placeholder="Title (e.g. Dance pack, 3 videos)"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-3 text-[14px] placeholder:text-gray-500"
                />
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 text-[14px]">₦</span>
                  <input
                    type="number"
                    value={price}
                    onChange={(e) => setPrice(Number(e.target.value))}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl pl-8 pr-4 py-3 text-[14px]"
                  />
                </div>
                <p className="text-[12px] text-gray-500">
                  Select <span className="text-gray-300">one file</span> = single unlock. Select{" "}
                  <span className="text-gray-300">several photos/videos</span> = one{" "}
                  <span className="text-pink-400 font-medium">bundle</span> sold together for this
                  price.
                </p>
                {files.length > 1 && (
                  <p className="text-[12px] text-pink-400 font-medium">
                    Bundle mode: {files.length} items → ₦{Number(price).toLocaleString()}
                  </p>
                )}
              </div>
            )}

            {!isPrivate && !isStory && (
              <>
                <textarea
                  placeholder="Write a caption..."
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  rows={3}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-3 resize-none text-[14px] placeholder:text-gray-500"
                />
                <label className="flex items-start gap-3 text-[13px] text-gray-300 bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-3">
                  <input
                    type="checkbox"
                    checked={isAnonymousVideo}
                    onChange={(e) => setIsAnonymousVideo(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="font-medium text-white">Anonymous free video</span>
                    <span className="block text-gray-500 text-[12px] mt-0.5">
                      No username / profile on feed or reels — just the video for people to watch.
                      Use a video file.
                    </span>
                  </span>
                </label>
              </>
            )}

            {previews.length > 0 && (
              <div className="space-y-2">
                {!isPrivate && !isStory && files.length > 1 && (
                  <p className="text-[12px] text-pink-400 font-medium">
                    Carousel post · {files.length} items (swipe on feed)
                  </p>
                )}
                <div className="grid grid-cols-3 gap-2">
                  {previews.map((src, i) => {
                    const isVideo = files[i]?.type?.startsWith("video/");
                    return (
                      <div
                        key={i}
                        className="aspect-square rounded-xl overflow-hidden bg-zinc-900 border border-zinc-800 relative"
                      >
                        {isVideo ? (
                          <video src={src} className="w-full h-full object-cover" muted playsInline />
                        ) : (
                          <img src={src} className="w-full h-full object-cover" alt=""  loading="lazy" />
                        )}
                        {isVideo && (
                          <span className="absolute bottom-1 right-1 text-[10px] bg-black/70 px-1.5 py-0.5 rounded text-white">
                            VIDEO
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div
              onClick={() => fileRef.current?.click()}
              className="border border-dashed border-zinc-700 rounded-2xl py-10 text-center cursor-pointer active:bg-zinc-900/50 transition"
            >
              <p className="text-[28px] mb-2">📷</p>
              <p className="text-gray-400 text-[14px]">
                {files.length > 0 ? `${files.length} file${files.length > 1 ? "s" : ""} selected` : "Tap to select Photo / Video"}
              </p>
              <input ref={fileRef} type="file" accept="image/*,video/*" multiple className="hidden" onChange={handleFileSelect} />
            </div>

            {message && <p className="text-center text-[13px] text-pink-400">{message}</p>}

            <button
              onClick={handleCreatePost}
              disabled={loading || files.length === 0}
              className="w-full bg-pink-600 hover:bg-pink-500 disabled:opacity-40 text-white font-semibold py-3.5 rounded-xl text-[15px] transition"
            >
              {loading
                ? "Uploading..."
                : isStory
                ? "Share to Story"
                : isPrivate
                ? `Upload Private • ₦${price.toLocaleString()}`
                : "Share Post"}
            </button>
          </div>
        )}

        {/* ========== MESSAGES ========== */}
        {view === "messages" && (
          <div className="px-0 pt-2">
            <div className="px-4 flex items-center justify-between mb-3">
              <h2 className="text-[18px] font-bold">{profile?.username || "Messages"}</h2>
            </div>

            <div className="px-4 mb-3">
              <input
                type="text"
                placeholder="Search"
                value={userSearch}
                onChange={(e) => searchUsers(e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-2.5 text-[14px] placeholder:text-gray-500"
              />
              {searchResults.length > 0 && (
                <div className="mt-2 bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden">
                  {searchResults.map((u) => (
                    <div
                      key={u.id}
                      onClick={() => {
                        setUserSearch("");
                        setSearchResults([]);
                        if (profile?.is_premium) startChat(u.id);
                        else openUserProfile(u.id);
                      }}
                      className="flex items-center gap-3 p-3 border-b border-zinc-800 last:border-0 cursor-pointer active:bg-zinc-800"
                    >
                      <div className="w-11 h-11 rounded-full bg-zinc-800 overflow-hidden shrink-0">
                        {u.avatar_url ? (
                          <img src={u.avatar_url} className="w-full h-full object-cover" alt=""  loading="lazy" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center font-bold text-sm">
                            {(u.username || "?")[0].toUpperCase()}
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-[14px] truncate">{u.display_name || u.username}</p>
                        <p className="text-[12px] text-gray-500 truncate">@{u.username}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {!profile?.is_premium && (
              <div className="mx-4 bg-zinc-900/80 border border-pink-500/20 rounded-2xl p-5 mb-4 text-center">
                <p className="text-[15px] mb-1 font-medium">Premium only</p>
                <p className="text-[13px] text-gray-400 mb-3">Unlock messaging to chat with girls</p>
                <button
                  onClick={becomePremium}
                  className="bg-pink-600 hover:bg-pink-500 px-6 py-2.5 rounded-xl font-semibold text-[14px]"
                >
                  Become Premium — ₦5,000
                </button>
              </div>
            )}

            <p className="px-4 text-[13px] font-semibold text-gray-300 mb-1">Messages</p>

            {conversations.length === 0 ? (
              <div className="text-center py-16 px-4">
                <p className="text-gray-500 text-[15px]">No messages yet</p>
                <p className="text-gray-600 text-[13px] mt-1">Search or open a profile to start</p>
              </div>
            ) : (
              <div>
                {conversations.map((conv) => {
                  const other = conv.guy_id === session.user.id ? conv.girl : conv.guy;
                  return (
                    <div
                      key={conv.id}
                      onClick={() => {
                        setCurrentChat(conv);
                        loadChatMessages(conv.id);
                        markChatRead(conv.id);
                        const svc = parseServices(conv.girl?.services || other?.services);
                        setChatServices(svc.length ? svc : defaultChatServices());
                        setShowChatBook(false);
                        setView("chat");
                      }}
                      className="flex items-center gap-3 px-4 py-3 active:bg-zinc-900 cursor-pointer"
                    >
                      <div className="relative w-14 h-14 shrink-0">
                        <div className="w-14 h-14 rounded-full bg-zinc-800 overflow-hidden">
                          {other?.avatar_url ? (
                            <img src={other.avatar_url} className="w-full h-full object-cover" alt=""  loading="lazy" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center font-bold">
                              {other?.username?.[0]?.toUpperCase()}
                            </div>
                          )}
                        </div>
                        {presenceLabel(other || {}) === "Active now" && (
                          <span className="absolute bottom-0.5 right-0.5 w-3.5 h-3.5 rounded-full bg-green-500 border-2 border-black" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1 border-b border-zinc-900 pb-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-semibold text-[14px] truncate">
                            {other?.display_name || other?.username}
                          </p>
                          {isUnread(conv) && (
                            <span className="w-2.5 h-2.5 rounded-full bg-pink-500 shrink-0" />
                          )}
                        </div>
                        <p className="text-[12px] text-gray-500 truncate">
                          {presenceLabel(other || {}) || (isUnread(conv) ? "New activity" : "Tap to open")}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ========== CHAT ========== */}
        {view === "chat" && currentChat && (
          <div className="fixed inset-0 z-40 bg-black flex flex-col">
            <div className="px-4 py-3 border-b border-zinc-800 flex items-center gap-3 shrink-0">
              <button onClick={() => setView("messages")} className="text-pink-500 text-[15px]">←</button>
              <div className="flex-1 min-w-0">
                <p className="font-medium text-[15px] truncate">
                  {currentChat.girl?.display_name ||
                    currentChat.girl?.username ||
                    "Chat"}
                </p>
                <p className="text-[11px] text-green-400 truncate">
                  {presenceLabel(currentChat.girl || { id: currentChat.girl_id, role: "GIRL" })}
                </p>
              </div>
              <button
                onClick={() => setCallModal("voice")}
                className="text-white p-1"
                title="Voice call ₦10,000"
              >
                <svg width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />
                </svg>
              </button>
              <button
                onClick={() => setCallModal("video")}
                className="text-white p-1"
                title="Video call ₦20,000"
              >
                <svg width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path d="M23 7l-7 5 7 5V7z" />
                  <rect x="1" y="5" width="15" height="14" rx="2" />
                </svg>
              </button>
            </div>
            <div
              ref={chatScrollRef}
              className="flex-1 overflow-y-auto px-4 py-3 space-y-3"
              onScroll={(e) => {
                const el = e.currentTarget;
                if (el.scrollTop < 40) loadOlderChatMessages();
              }}
            >
              {chatLoadingOlder && (
                <p className="text-center text-[11px] text-gray-500">Loading earlier…</p>
              )}
              {chatHasMore && !chatLoadingOlder && chatMessages.length > 0 && (
                <button
                  type="button"
                  onClick={loadOlderChatMessages}
                  className="w-full text-[11px] text-pink-400 py-1"
                >
                  Load earlier messages
                </button>
              )}
              {chatMessages.length === 0 && (
                <p className="text-center text-gray-500 text-[13px] mt-10">
                  Say hi — she will reply after you text
                </p>
              )}
              {chatMessages.map((msg) => (
                <div key={msg.id} className={`flex ${msg.sender_id === session.user.id ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[80%] px-4 py-2.5 rounded-2xl text-[14px] leading-snug ${msg.sender_id === session.user.id ? "bg-pink-600" : "bg-zinc-800"}`}>
                    {msg.content}
                  </div>
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>

                        {currentChat?.girl_id && (
              <button
                type="button"
                onClick={() =>
                  setGiftSheet({
                    userId: currentChat.girl_id,
                    context:
                      currentChat.girl?.display_name ||
                      currentChat.girl?.username ||
                      "her",
                    displayName:
                      currentChat.girl?.display_name ||
                      currentChat.girl?.username ||
                      "",
                    avatarUrl: currentChat.girl?.avatar_url || "",
                  })
                }
                className="mx-4 mb-1 text-[12px] text-pink-400 font-semibold"
              >
                🎁 Send gift
              </button>
            )}

{/* In-chat Book strip — money path */}
            {(showChatBook || chatServices.length > 0) && (
              <div className="px-3 py-2 border-t border-zinc-800 bg-zinc-950 shrink-0">
                <div className="flex items-center justify-between mb-1.5">
                  <p className="text-[11px] text-gray-400 font-medium">Book a service</p>
                  <button
                    type="button"
                    onClick={() => setShowChatBook((v) => !v)}
                    className="text-[11px] text-pink-400"
                  >
                    {showChatBook ? "Hide" : "Show"}
                  </button>
                </div>
                {showChatBook && (
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {(chatServices.length ? chatServices : defaultChatServices()).slice(0, 5).map((s, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => {
                          if (!requirePremium("Become Premium to book")) return;
                          openPaySheet(
                            s.name,
                            s.price,
                            "Pay with the details below, then tap I've paid"
                          );
                        }}
                        className="shrink-0 bg-zinc-900 border border-pink-500/40 rounded-xl px-3 py-2 text-left min-w-[120px] active:bg-zinc-800"
                      >
                        <p className="text-[12px] font-semibold text-white truncate">{s.name}</p>
                        <p className="text-[12px] text-pink-400 font-bold">
                          ₦{Number(s.price).toLocaleString()}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
                {!showChatBook && (
                  <button
                    type="button"
                    onClick={() => setShowChatBook(true)}
                    className="w-full text-[12px] text-pink-400 py-1"
                  >
                    Show prices · Video · Private · Custom
                  </button>
                )}
              </div>
            )}

            <div className="px-3 py-3 border-t border-zinc-800 flex gap-2 shrink-0 bg-black pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <input
                type="text"
                placeholder="Type a message..."
                value={newMessage}
                onChange={(e) => setNewMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") sendMessage();
                }}
                className="flex-1 bg-zinc-900 border border-zinc-700 rounded-full px-4 py-3 text-[14px]"
              />
              <button onClick={sendMessage} className="bg-pink-600 px-5 py-3 rounded-full text-[14px] font-medium shrink-0">
                Send
              </button>
            </div>
          </div>
        )}

        {/* ========== PROFILE ========== */}
        {view === "profile" && !profile && (
          <div className="flex flex-col items-center justify-center py-24 px-6">
            <div className="w-10 h-10 border-2 border-pink-500 border-t-transparent rounded-full animate-spin mb-4" />
            <p className="text-gray-400 text-sm">Loading profile...</p>
            <button
              onClick={() => session && ensureProfile(session.user)}
              className="mt-4 text-pink-500 text-sm font-medium"
            >
              Retry
            </button>
          </div>
        )}

        {view === "profile" && profile && (
          <div className="pb-8">
            {/* Profile Header */}
            <div className="px-4 pt-5 pb-4">
              <div className="flex items-start gap-4">
                <div className="w-[86px] h-[86px] rounded-full bg-zinc-800 overflow-hidden flex items-center justify-center text-3xl font-bold ring-2 ring-zinc-700 shrink-0">
                  {profile.avatar_url ? (
                    <img src={profile.avatar_url} className="w-full h-full object-cover" alt=""  loading="lazy" />
                  ) : (
                    (profile.username || "?")[0].toUpperCase()
                  )}
                </div>
                <div className="flex-1 min-w-0 pt-1">
                  <h2 className="text-[20px] font-bold leading-tight truncate">
                    {profile.display_name || profile.username || "User"}
                  </h2>
                  <p className="text-[13px] text-gray-400 mt-0.5">@{profile.username || "user"}</p>
                  <div className="flex items-center gap-2 mt-1.5">
                    <span className="text-[11px] font-medium text-pink-500 bg-pink-500/10 px-2 py-0.5 rounded-full">
                      {profile.role || "GUY"}
                    </span>
                    {profile.is_premium && (
                      <span className="text-[11px] font-medium text-yellow-500 bg-yellow-500/10 px-2 py-0.5 rounded-full">
                        Premium
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {profile.bio && (
                <p className="text-[13.5px] text-gray-200 mt-4 leading-relaxed">{profile.bio}</p>
              )}
              {profile.location && (
                <p className="text-[12.5px] text-gray-500 mt-1.5 flex items-center gap-1">
                  <span>📍</span> {profile.location}
                </p>
              )}

              {/* Stats */}
              <div className="flex gap-6 mt-4 pt-1">
                <div>
                  <p className="text-[16px] font-bold">{myPosts.length}</p>
                  <p className="text-[11px] text-gray-500">Posts</p>
                </div>
                <div>
                  <p className="text-[16px] font-bold">{followingIds.length}</p>
                  <p className="text-[11px] text-gray-500">Following</p>
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="px-4 space-y-2.5">
              {!profile.is_premium && (
                <button
                  onClick={becomePremium}
                  className="w-full bg-gradient-to-r from-yellow-600 to-amber-600 hover:from-yellow-500 hover:to-amber-500 py-3 rounded-xl font-semibold text-[14px]"
                >
                  Become Premium — ₦5,000
                </button>
              )}
              {profile.role === "GIRL" && (
                <button
                  type="button"
                  onClick={() => {
                    const link = `${window.location.origin}/?ref=${profile.username}`;
                    try {
                      navigator.clipboard.writeText(link);
                      setMessage("Referral link copied — put it in your bio");
                    } catch {
                      setMessage(link);
                    }
                  }}
                  className="w-full bg-pink-600/20 border border-pink-500/40 py-3 rounded-xl text-[13px] font-semibold text-pink-400"
                >
                  Copy referral link
                </button>
              )}
              <div className="flex gap-2.5">
                <button
                  onClick={() => setView("edit")}
                  className="flex-1 bg-zinc-900 border border-zinc-800 py-2.5 rounded-xl text-[13px] font-medium"
                >
                  Edit Profile
                </button>
                <button
                  onClick={() => setView("saved")}
                  className="flex-1 bg-zinc-900 border border-zinc-800 py-2.5 rounded-xl text-[13px] font-medium"
                >
                  Saved
                </button>
              </div>
            </div>

            {/* Own Services — girls (and anyone) can manage from profile */}
            {(
              <div className="mt-6 border-t border-zinc-900">
                <div className="px-4 py-3 flex items-center justify-between">
                  <h3 className="font-semibold text-[14px]">My Services</h3>
                  {savingServices && <span className="text-[11px] text-gray-500">Saving...</span>}
                </div>

                <div className="px-4 space-y-2 pb-2">
                  {myServices.map((s, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between bg-zinc-900/80 border border-zinc-800 rounded-xl px-4 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-[14px]">{s.name}</p>
                        {s.desc && <p className="text-[12px] text-gray-500 mt-0.5">{s.desc}</p>}
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <p className="text-pink-400 font-bold text-[14px]">₦{Number(s.price).toLocaleString()}</p>
                        <button
                          onClick={() => removeMyService(i)}
                          className="text-red-400 text-[12px] font-medium"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}

                  {myServices.length === 0 && (
                    <p className="text-[13px] text-gray-500 py-2">
                      No services yet. Add Video Call, Custom Video, etc. below.
                    </p>
                  )}
                </div>

                {/* Add service form */}
                <div className="px-4 pb-4 space-y-2 border-t border-zinc-900/50 pt-3 mt-1">
                  <p className="text-[12px] text-gray-400 font-medium">Add a service</p>
                  <input
                    type="text"
                    placeholder="Service name (e.g. Video Call)"
                    value={newServiceName}
                    onChange={(e) => setNewServiceName(e.target.value)}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-2.5 text-[13px]"
                  />
                  <input
                    type="text"
                    placeholder="Description (optional)"
                    value={newServiceDesc}
                    onChange={(e) => setNewServiceDesc(e.target.value)}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-2.5 text-[13px]"
                  />
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 text-[13px]">₦</span>
                    <input
                      type="number"
                      placeholder="Price"
                      value={newServicePrice}
                      onChange={(e) => setNewServicePrice(Number(e.target.value))}
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-xl pl-8 pr-4 py-2.5 text-[13px]"
                    />
                  </div>
                  <button
                    onClick={addMyService}
                    disabled={!newServiceName.trim() || savingServices}
                    className="w-full bg-pink-600 hover:bg-pink-500 disabled:opacity-40 py-2.5 rounded-xl text-[13px] font-semibold"
                  >
                    Add Service
                  </button>
                </div>
              </div>
            )}

            {/* My Posts Grid */}
            <div className="mt-6 border-t border-zinc-900">
              <div className="px-4 py-3 flex items-center justify-between">
                <h3 className="font-semibold text-[14px]">My Posts</h3>
                <span className="text-[12px] text-gray-500">{myPosts.length} posts</span>
              </div>
              {myPosts.length === 0 ? (
                <div className="text-center py-16 px-6">
                  <p className="text-gray-500 text-[15px]">No posts yet</p>
                  <p className="text-gray-600 text-[13px] mt-1">Share your first post</p>
                  <button
                    onClick={() => setView("create")}
                    className="mt-4 text-pink-500 text-[13px] font-medium"
                  >
                    Create Post
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-[2px]">
                  {myPosts.filter((p) => !isLeakPost(p)).map((p) => {
                    const items = parsePrivateItems(p.media_url, p.media_type);
                    const thumb = items[0];
                    const multi = items.length > 1;
                    return (
                    <div
                      key={p.id}
                      className="relative aspect-square bg-zinc-900 overflow-hidden group cursor-pointer"
                      onClick={() =>
                        setViewingPost({
                          ...p,
                          _bundleItems: items,
                          profiles: profile,
                        })
                      }
                    >
                      {thumb?.type === "video" ? (
                        <video
                          src={thumb.url}
                          className="w-full h-full object-cover"
                          muted
                          playsInline
                          preload="metadata"
                        />
                      ) : (
                        <img
                          src={thumb?.url || p.media_url}
                          className="w-full h-full object-cover"
                          alt=""
                         loading="lazy" />
                      )}
                      {thumb?.type === "video" && (
                        <span className="absolute bottom-1 left-1 text-[10px] bg-black/70 px-1.5 py-0.5 rounded text-white">
                          ▶
                        </span>
                      )}
                      {multi && (
                        <span className="absolute top-1 left-1 text-[10px] bg-black/70 px-1.5 py-0.5 rounded text-white">
                          ▦ {items.length}
                        </span>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteMyPost(p.id);
                        }}
                        className="absolute top-1.5 right-1.5 bg-black/70 text-[11px] w-6 h-6 flex items-center justify-center rounded-full text-red-400 opacity-80"
                      >
                        ✕
                      </button>
                    </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="px-4 mt-8">
              <button
                onClick={handleLogout}
                className="w-full bg-zinc-900/80 border border-zinc-800 py-3 rounded-xl text-red-400 text-[14px] font-medium"
              >
                Logout
              </button>
            </div>
          </div>
        )}
        {/* ========== OTHER VIEWS (Edit, Saved, User Profile) ========== */}
        {view === "edit" && (
          <div className="p-4 space-y-4">
            <h2 className="text-xl font-bold">Edit Profile</h2>
            <div className="flex flex-col items-center gap-3">
              <div className="w-24 h-24 rounded-full bg-zinc-800 overflow-hidden flex items-center justify-center text-3xl">
                {avatarFile ? (
                  <img src={URL.createObjectURL(avatarFile)} className="w-full h-full object-cover" alt=""  loading="lazy" />
                ) : profile?.avatar_url ? (
                  <img src={profile.avatar_url} className="w-full h-full object-cover" alt=""  loading="lazy" />
                ) : (
                  profile?.username[0].toUpperCase()
                )}
              </div>
              <button onClick={() => avatarRef.current?.click()} className="text-pink-500 text-sm">Change Photo</button>
              <input ref={avatarRef} type="file" accept="image/*" className="hidden" onChange={(e) => setAvatarFile(e.target.files?.[0] || null)} />
            </div>
            <input type="text" placeholder="Display name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-4 py-3" />
            <textarea placeholder="Bio" value={bio} onChange={(e) => setBio(e.target.value)} rows={3} className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-4 py-3 resize-none" />
            <input type="text" placeholder="Location" value={location} onChange={(e) => setLocation(e.target.value)} className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-4 py-3" />
            {message && <p className="text-sm text-pink-400">{message}</p>}
            <button onClick={updateProfile} disabled={loading} className="w-full bg-pink-600 py-3.5 rounded-xl font-semibold">{loading ? "Saving..." : "Save"}</button>
            <button onClick={() => setView("profile")} className="w-full bg-zinc-900 py-3 rounded-xl">Cancel</button>
          </div>
        )}

        {view === "saved" && (
          <div className="p-4">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-xl font-bold">Saved</h2>
              <button onClick={() => setView("profile")} className="text-pink-500 text-sm">Back</button>
            </div>
            {savedPosts.length === 0 ? (
              <p className="text-center text-gray-500 py-16">No saved posts</p>
            ) : (
              <div className="grid grid-cols-3 gap-1">
                {savedPosts.map((p: any) => {
                  const items = parsePrivateItems(p.media_url, p.media_type);
                  const thumb = items[0];
                  return (
                  <div key={p.id} className="aspect-square bg-zinc-900 overflow-hidden">
                    {thumb?.type === "video" ? (
                      <video src={thumb.url} className="w-full h-full object-cover" muted playsInline />
                    ) : (
                      <img src={thumb?.url || ""} className="w-full h-full object-cover" alt=""  loading="lazy" />
                    )}
                  </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {view === "user" && selectedUser && (
          <div className="pb-10">
            <div className="px-4 pt-3">
              <button onClick={() => setView("feed")} className="text-[13px] text-gray-400 mb-4 font-medium">← Back</button>

              <div className="flex items-start gap-4">
                <div className="w-[86px] h-[86px] rounded-full bg-zinc-800 overflow-hidden flex items-center justify-center text-3xl font-bold ring-2 ring-zinc-700 shrink-0">
                  {selectedUser.avatar_url ? (
                    <img src={selectedUser.avatar_url} className="w-full h-full object-cover" alt=""  loading="lazy" />
                  ) : (
                    selectedUser.username[0].toUpperCase()
                  )}
                </div>
                <div className="flex-1 min-w-0 pt-1">
                  <h2 className="text-[20px] font-bold leading-tight truncate">
                    {selectedUser.display_name || selectedUser.username}
                  </h2>
                  <p className="text-[13px] text-gray-400 mt-0.5">@{selectedUser.username}</p>
                  <div className="flex flex-wrap items-center gap-2 mt-1.5">
                    <span className="inline-block text-[11px] font-medium text-pink-500 bg-pink-500/10 px-2 py-0.5 rounded-full">
                      {selectedUser.role}
                    </span>
                    <span className="text-[11px] text-green-400">
                      {presenceLabel(selectedUser)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Follower counts from follows table */}
              <div className="flex gap-6 mt-4">
                <div>
                  <p className="text-[16px] font-bold">{userPosts.length}</p>
                  <p className="text-[11px] text-gray-500">Posts</p>
                </div>
                <div>
                  <p className="text-[16px] font-bold">{followerCount}</p>
                  <p className="text-[11px] text-gray-500">Followers</p>
                </div>
                <div>
                  <p className="text-[16px] font-bold">{followingCountProfile}</p>
                  <p className="text-[11px] text-gray-500">Following</p>
                </div>
              </div>

              {selectedUser.bio && (
                <p className="text-[13.5px] text-gray-200 mt-4 leading-relaxed">{selectedUser.bio}</p>
              )}
              {selectedUser.location && (
                <p className="text-[12.5px] text-gray-500 mt-1.5">📍 {selectedUser.location}</p>
              )}

              {/* Follow + Message — investment then paywall */}
              {session && selectedUser.id !== session.user.id && (
                <div className="flex gap-2 mt-4">
                  <button
                    onClick={() => toggleFollow(selectedUser.id)}
                    className={`flex-1 py-3 rounded-xl font-semibold text-[14px] ${
                      isFollowing(selectedUser.id)
                        ? "bg-zinc-800 text-white border border-zinc-700"
                        : "bg-white text-black"
                    }`}
                  >
                    {isFollowing(selectedUser.id) ? "Following" : "Follow"}
                  </button>
                  <button
                    onClick={() => {
                      if (!requirePremium("Become Premium to message")) return;
                      startChat(selectedUser.id);
                    }}
                    className="flex-1 bg-pink-600 hover:bg-pink-500 py-3 rounded-xl font-semibold text-[14px]"
                  >
                    {profile?.is_premium ? "Message" : "Message ₦"}
                  </button>
                </div>
              )}
            </div>

            {/* Services */}
            {(() => {
              let services: { name: string; price: number; desc?: string }[] = [];
              try {
                const raw = (selectedUser as any).services;
                if (raw) {
                  services = typeof raw === "string" ? JSON.parse(raw) : raw;
                }
              } catch {}
              if (!services.length) return null;
              return (
                <div className="mt-6 border-t border-zinc-900">
                  <div className="px-4 py-3">
                    <h3 className="font-semibold text-[14px]">Services</h3>
                  </div>
                  <div className="px-4 space-y-2 pb-2">
                    {services.map((s, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between bg-zinc-900/80 border border-zinc-800 rounded-xl px-4 py-3"
                      >
                        <div>
                          <p className="font-medium text-[14px]">{s.name}</p>
                          {s.desc && <p className="text-[12px] text-gray-500 mt-0.5">{s.desc}</p>}
                        </div>
                        <div className="text-right">
                          <p className="text-pink-400 font-bold text-[14px]">₦{Number(s.price).toLocaleString()}</p>
                          <button
                            onClick={() => requestService(selectedUser.id, s)}
                            className="text-[11px] text-pink-500 font-medium mt-0.5"
                          >
                            Book now
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Public Posts */}
            <div className="mt-4 border-t border-zinc-900">
              <div className="px-4 py-3">
                <h3 className="font-semibold text-[14px]">Posts</h3>
              </div>
              {userPosts.length === 0 ? (
                <p className="text-center text-gray-500 text-[13px] py-10">No public posts</p>
              ) : (
                <div className="grid grid-cols-3 gap-[2px]">
                  {userPosts.map((p) => {
                    const items = parsePrivateItems(p.media_url, p.media_type);
                    const thumb = items[0];
                    const multi = items.length > 1;
                    return (
                    <div
                      key={p.id}
                      className="relative aspect-square bg-zinc-900 overflow-hidden cursor-pointer"
                      onClick={() =>
                        setViewingPost({
                          ...p,
                          _bundleItems: items,
                          profiles: selectedUser,
                        })
                      }
                    >
                      {thumb?.type === "video" ? (
                        <video src={thumb.url} className="w-full h-full object-cover" muted playsInline preload="metadata" />
                      ) : (
                        <img src={thumb?.url || p.media_url} className="w-full h-full object-cover" alt=""  loading="lazy" />
                      )}
                      {thumb?.type === "video" && (
                        <span className="absolute bottom-1 left-1 text-[10px] bg-black/70 px-1.5 py-0.5 rounded text-white">▶</span>
                      )}
                      {multi && (
                        <span className="absolute top-1 left-1 text-[10px] bg-black/70 px-1.5 py-0.5 rounded text-white">
                          ▦ {items.length}
                        </span>
                      )}
                    </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Private Content — pay to unlock */}
            {userPrivate.length > 0 && (
              <div className="mt-4 border-t border-zinc-900">
                <div className="px-4 py-3">
                  <h3 className="font-semibold text-[14px] text-pink-500">Private Content 🔒</h3>
                </div>
                <div className="px-4 grid grid-cols-2 gap-3 pb-4">
                  {userPrivate.map((m) => {
                    const open = unlockedIds.includes(m.id);
                    const items = parsePrivateItems(m.media_url, m.media_type);
                    const first = items[0];
                    const isBundle = items.length > 1 || m.media_type === "bundle";
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          if (open) {
                            setViewingPost({
                              ...m,
                              caption: m.title,
                              _bundleItems: items,
                            });
                          } else setUnlockTarget({ ...m, _bundleCount: items.length });
                        }}
                        className="relative rounded-xl overflow-hidden bg-zinc-900 text-left"
                      >
                        {first?.type === "video" ? (
                          <video
                            src={first.url}
                            className={`w-full aspect-[3/4] object-cover ${open ? "" : "blur-md scale-105"}`}
                            muted
                            playsInline
                          />
                        ) : (
                          <img
                            src={first?.url || m.media_url}
                            className={`w-full aspect-[3/4] object-cover ${open ? "" : "blur-md scale-105"}`}
                            alt=""
                           loading="lazy" />
                        )}
                        {isBundle && (
                          <span className="absolute top-2 left-2 text-[10px] bg-black/75 px-2 py-0.5 rounded-full text-white font-medium">
                            Bundle · {items.length}
                          </span>
                        )}
                        {!open && (
                          <div className="absolute inset-0 bg-black/55 flex flex-col items-center justify-center p-2">
                            <p className="font-medium text-[13px] mb-1 text-center">{m.title}</p>
                            <p className="text-pink-400 font-bold text-[14px]">
                              ₦{Number(m.price).toLocaleString()}
                            </p>
                            <span className="mt-2 text-[11px] bg-pink-600 px-3 py-1 rounded-full font-semibold">
                              Unlock{isBundle ? ` · ${items.length} items` : ""}
                            </span>
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      {/* Full post viewer — Instagram style (carousel + caption) */}
        {viewingPost && (
          <div className="fixed inset-0 z-50 bg-black flex flex-col">
            <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800 shrink-0">
              <button
                onClick={() => setViewingPost(null)}
                className="text-white text-[15px]"
              >
                Close
              </button>
              <span className="text-gray-300 text-[14px] font-medium">Post</span>
              <span className="w-12" />
            </div>
            <div className="flex-1 overflow-y-auto">
              {(() => {
                const items =
                  Array.isArray((viewingPost as any)._bundleItems) &&
                  (viewingPost as any)._bundleItems.length
                    ? (viewingPost as any)._bundleItems
                    : parsePrivateItems(
                        viewingPost.media_url,
                        viewingPost.media_type
                      );
                const vid = viewingPost.id || "view";
                const page = carouselPage[vid] || 0;
                const cur = items[page] || items[0];
                const multi = items.length > 1;
                const cap = String(viewingPost.caption || "").replace(
                  /^__anon__\n?/,
                  ""
                );
                const uname =
                  viewingPost.profiles?.username ||
                  profile?.username ||
                  "user";
                return (
                  <div className="max-w-lg mx-auto">
                    <div className="flex items-center gap-2.5 px-3 py-2.5">
                      <div className="w-9 h-9 rounded-full bg-zinc-800 overflow-hidden">
                        {(viewingPost.profiles?.avatar_url ||
                          profile?.avatar_url) && (
                          <img
                            src={
                              viewingPost.profiles?.avatar_url ||
                              profile?.avatar_url
                            }
                            className="w-full h-full object-cover"
                            alt=""
                           loading="lazy" />
                        )}
                      </div>
                      <p className="font-semibold text-[14px]">@{uname}</p>
                    </div>
                    <div className="relative bg-zinc-950">
                      <div
                        className="flex w-full overflow-x-auto snap-x snap-mandatory scrollbar-hide"
                        style={{
                          WebkitOverflowScrolling: "touch",
                          scrollBehavior: "smooth",
                        }}
                        onScroll={(e) => {
                          if (!multi) return;
                          const el = e.currentTarget;
                          const w = el.clientWidth || 1;
                          const i = Math.round(el.scrollLeft / w);
                          if (i !== page) {
                            setCarouselPage((p) => ({ ...p, [vid]: i }));
                          }
                        }}
                      >
                        {items.map((item: any, i: number) => (
                          <div
                            key={i}
                            className="w-full min-w-full flex-shrink-0 snap-center flex items-center justify-center min-h-[280px] max-h-[75vh] bg-zinc-950"
                          >
                            {item?.type === "video" ? (
                              <video
                                src={item.url}
                                className="w-full max-h-[75vh] object-contain"
                                controls
                                playsInline
                                autoPlay={i === page}
                              />
                            ) : (
                              <img
                                src={item?.url || viewingPost.media_url}
                                className="w-full max-h-[75vh] object-contain"
                                alt=""
                                loading={i === 0 ? "eager" : "lazy"}
                                decoding="async"
                                draggable={false}
                              />
                            )}
                          </div>
                        ))}
                      </div>
                      {multi && (
                        <>
                          <span className="absolute top-3 right-3 bg-black/55 text-white text-[11px] px-2 py-0.5 rounded-full pointer-events-none z-10">
                            {page + 1}/{items.length}
                          </span>
                          <div className="absolute bottom-3 left-0 right-0 flex justify-center gap-1.5 pointer-events-none z-10">
                            {items.map((_: any, i: number) => (
                              <span
                                key={i}
                                className={`h-1.5 rounded-full transition-all duration-200 ${
                                  i === page ? "w-4 bg-pink-500" : "w-1.5 bg-white/40"
                                }`}
                              />
                            ))}
                          </div>
                        </>
                      )}
                    </div>
                    {cap && (
                      <p className="px-3 py-3 text-[14px]">
                        <span className="font-semibold mr-1.5">{uname}</span>
                        {cap}
                      </p>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {/* ========== REELS — profile, view profile, like, save, book ========== */}
        
            {/* Infinite scroll sentinel */}
            {view === "feed" && posts.length > 0 && (
              <div className="px-4 py-6 text-center">
                <div ref={feedSentinelRef} className="h-2" />
                {feedHasMore ? (
                  <p className="text-[12px] text-gray-500">
                    {feedLoadingMore ? "Loading more…" : "Scroll for more"}
                  </p>
                ) : (
                  <p className="text-[12px] text-gray-500">You&apos;re all caught up</p>
                )}
              </div>
            )}

        {view === "reels" && (
          <div className="reels-container fixed inset-0 z-30">
            {/* Girls | Leaks tabs */}
            <div className="fixed top-0 left-0 right-0 z-50 pt-[env(safe-area-inset-top)] bg-gradient-to-b from-black/90 to-transparent">
              <div className="max-w-lg mx-auto flex items-center justify-center gap-6 py-3">
                <button
                  type="button"
                  onClick={() => setReelTab("girls")}
                  className={`text-[15px] font-semibold pb-1 border-b-2 ${
                    reelTab === "girls"
                      ? "text-white border-white"
                      : "text-gray-500 border-transparent"
                  }`}
                >
                  Girls
                </button>
                <button
                  type="button"
                  onClick={() => setReelTab("leaks")}
                  className={`text-[15px] font-semibold pb-1 border-b-2 ${
                    reelTab === "leaks"
                      ? "text-pink-400 border-pink-400"
                      : "text-gray-500 border-transparent"
                  }`}
                >
                  Leaks
                </button>
              </div>
            </div>
            {(() => {
              const reelPosts = orderPostsFor(
                reelTab === "leaks"
                  ? leaksPosts.length
                    ? leaksPosts
                    : posts.filter(
                        (p) =>
                          parsePostMedia(p).isLeak ||
                          String(p.caption || "").includes("__leak__")
                      )
                  : posts.filter((p) => {
                      const leak =
                        parsePostMedia(p).isLeak ||
                        String(p.caption || "").includes("__leak__");
                      return p.media_type === "video" && !leak;
                    }),
                "reels",
                session,
                followingIds
              );
              if (reelPosts.length === 0) {
                return (
                  <div className="h-full flex items-center justify-center text-gray-500 text-[14px] px-6 text-center">
                    {reelTab === "leaks"
                      ? "No leaks yet. Post leaks from Admin."
                      : "No girl videos yet."}
                  </div>
                );
              }
              return reelPosts.map((post) => {
                  const paused = !!reelPaused[post.id];
                  const media = parsePostMedia(post);
                  const isLeak = media.isLeak || String(post.caption || "").includes("__leak__");
                  const isAnon = isLeak || String(post.caption || "").includes("__anon__");
                  const unlocked =
                    !isLeak ||
                    unlockedIds.includes(post.id) ||
                    unlockedIds.includes(String(post.id));
                  const showUrls =
                    isLeak && unlocked && media.fulls?.length
                      ? media.fulls
                      : isLeak && unlocked && media.full
                        ? [media.full]
                        : media.teasers?.length
                          ? media.teasers
                          : [media.teaser];
                  const showTypes =
                    isLeak && unlocked && media.fullTypes?.length
                      ? media.fullTypes
                      : media.teaserTypes?.length
                        ? media.teaserTypes
                        : showUrls.map(() =>
                            post.media_type === "image" ? "image" : "video"
                          );
                  const captionText = leakCaption(post.caption || "");
                  return (
                    <div
                      key={post.id}
                      className="reel-item"
                    >
                      <div className="relative h-full w-full max-w-[min(100%,calc(100dvh*9/16))] mx-auto bg-black">
                        <div
                          className="absolute inset-0 flex overflow-x-auto snap-x snap-mandatory no-scrollbar"
                          style={{
                            WebkitOverflowScrolling: "touch",
                            scrollSnapType: "x mandatory",
                            scrollSnapStop: "always",
                          }}
                          onScroll={(e) => {
                            const el = e.currentTarget;
                            const w = el.clientWidth || 1;
                            const i = Math.round(el.scrollLeft / w);
                            setCarouselPage((prev) =>
                              prev[post.id] === i ? prev : { ...prev, [post.id]: i }
                            );
                          }}
                        >
                          {showUrls.map((src, idx) => (
                            <div
                              key={idx}
                              className="min-w-full h-full snap-center snap-always relative shrink-0"
                            >
                              {showTypes[idx] === "image" ||
                              (!showTypes[idx]?.includes("video") &&
                                /\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(src)) ? (
                                <img
                                  src={src}
                                  className="absolute inset-0 w-full h-full object-cover"
                                  alt=""
                                  loading="lazy"
                                />
                              ) : (
                                <video
                                  data-reel-video
                                  src={src}
                                  className="reel-video absolute inset-0 w-full h-full object-cover"
                                  loop
                                  playsInline
                                  muted
                                  preload="metadata"
                                  onClick={(e) => {
                                    const v = e.currentTarget;
                                    if (v.paused) v.play().catch(() => {});
                                    else v.pause();
                                    setReelPaused((prev) => ({
                                      ...prev,
                                      [post.id]: !v.paused,
                                    }));
                                  }}
                                />
                              )}
                            </div>
                          ))}
                        </div>
                        {showUrls.length > 1 && (
                          <div className="absolute top-14 left-0 right-0 flex justify-center gap-1 z-20 px-8">
                            {showUrls.map((_, i) => (
                              <span
                                key={i}
                                className={`h-0.5 flex-1 max-w-[48px] rounded transition-colors ${
                                  i === (carouselPage[post.id] || 0)
                                    ? "bg-pink-500"
                                    : "bg-white"
                                }`}
                              />
                            ))}
                          </div>
                        )}
                        {paused && (
                          <button
                            className="absolute inset-0 flex items-center justify-center z-10"
                            onClick={() =>
                              setReelPaused((prev) => ({ ...prev, [post.id]: false }))
                            }
                          >
                            <span className="w-16 h-16 rounded-full bg-black/50 flex items-center justify-center text-3xl">
                              ▶
                            </span>
                          </button>
                        )}

                        {/* Bottom-left: avatar + name + caption + view profile + book */}
                        <div className="absolute bottom-24 left-0 right-16 px-3 z-10">
                          {!isAnon && (
                            <div className="flex items-center gap-2 mb-2">
                              <button
                                type="button"
                                onClick={() => openUserProfile(post.user_id)}
                                className="w-10 h-10 rounded-full overflow-hidden bg-zinc-800 ring-2 ring-white/80 shrink-0"
                              >
                                {post.profiles?.avatar_url ? (
                                  <img
                                    src={post.profiles.avatar_url}
                                    className="w-full h-full object-cover"
                                    alt=""
                                   loading="lazy" />
                                ) : (
                                  <span className="w-full h-full flex items-center justify-center text-sm font-bold">
                                    {(post.profiles?.username || "?")[0]?.toUpperCase()}
                                  </span>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => openUserProfile(post.user_id)}
                                className="font-semibold text-[14px] text-white drop-shadow"
                              >
                                @{post.profiles?.username || "user"}
                              </button>
                            </div>
                          )}
                          {isAnon && !isLeak && (
                            <p className="text-[12px] text-gray-300 mb-1 font-medium">Free video</p>
                          )}
                          {isLeak && (
                            <p className="text-[11px] font-bold text-pink-400 mb-1 tracking-wide">
                              LEAK · preview
                            </p>
                          )}
                          {captionText && (
                            <p className="text-[13px] text-white/95 line-clamp-3 mb-2 drop-shadow">
                              {captionText}
                            </p>
                          )}
                          {isLeak && !unlocked && (
                            <button
                              type="button"
                              onClick={() => {
                                openPaySheet(
                                  `Full leak video`,
                                  Number(post.price) || 2000,
                                  "Pay for full leak video, upload screenshot",
                                  {
                                    kind: "private",
                                    girlName: "Leak",
                                    mediaId: post.id,
                                  }
                                );
                              }}
                              className="mt-1 w-full max-w-[240px] bg-pink-600 hover:bg-pink-500 py-3 rounded-xl font-bold text-[14px] shadow-lg"
                            >
                              Buy full content · ₦
                              {Number(post.price || 2000).toLocaleString()}
                            </button>
                          )}
                          {isLeak && unlocked && (
                            <p className="text-[12px] text-green-400 font-semibold mt-1">
                              Full content unlocked
                            </p>
                          )}
                          {!isAnon && post.user_id !== session?.user?.id && (
                            <div className="flex flex-col gap-2 pointer-events-auto w-full max-w-[220px]">
                              <button
                                type="button"
                                onClick={() => openUserProfile(post.user_id)}
                                className="w-full py-3 rounded-xl bg-pink-600 text-white text-[15px] font-bold shadow-lg shadow-pink-900/40"
                              >
                                View profile
                              </button>
                              {(() => {
                                let hasSvc = false;
                                try {
                                  const raw = (post.profiles as any)?.services;
                                  const list =
                                    typeof raw === "string" ? JSON.parse(raw) : raw;
                                  hasSvc = Array.isArray(list) && list.length > 0;
                                } catch {}
                                return hasSvc ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (!requirePremium("Become Premium to book services")) return;
                                      requestService(post.user_id, {
                                        name: "Video Call",
                                        price: 15000,
                                        desc: "From reels",
                                      });
                                    }}
                                    className="w-full py-2.5 rounded-xl bg-white/15 border border-white/40 text-white text-[13px] font-semibold"
                                  >
                                    Book
                                  </button>
                                ) : null;
                              })()}
                            </div>
                          )}
                        </div>

                        {/* Right rail: like, comment, save */}
                        <div className="absolute bottom-28 right-3 flex flex-col items-center gap-5 z-10">
                          {!isAnon && (
                            <button
                              type="button"
                              onClick={() => openUserProfile(post.user_id)}
                              className="w-12 h-12 rounded-full overflow-hidden bg-zinc-800 ring-2 ring-white mb-1"
                            >
                              {post.profiles?.avatar_url ? (
                                <img
                                  src={post.profiles.avatar_url}
                                  className="w-full h-full object-cover"
                                  alt=""
                                 loading="lazy" />
                              ) : (
                                <span className="w-full h-full flex items-center justify-center font-bold">
                                  {(post.profiles?.username || "?")[0]?.toUpperCase()}
                                </span>
                              )}
                            </button>
                          )}
                          <button
                            onClick={() => toggleLike(post.id)}
                            className="flex flex-col items-center gap-0.5"
                          >
                            {post.liked_by_me ? (
                              <svg width="28" height="28" viewBox="0 0 24 24" fill="#ed4956">
                                <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                              </svg>
                            ) : (
                              <svg
                                width="28"
                                height="28"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="white"
                                strokeWidth="2"
                              >
                                <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                              </svg>
                            )}
                            <span className="text-[11px] text-white">{post.likes_count || 0}</span>
                          </button>
                          <button
                            onClick={() => openComments(post.id)}
                            className="flex flex-col items-center gap-0.5"
                          >
                            <svg
                              width="28"
                              height="28"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="white"
                              strokeWidth="2"
                            >
                              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                            </svg>
                            <span className="text-[11px] text-white">
                              {post.comments_count || 0}
                            </span>
                          </button>
                          <button
                            onClick={() => toggleSave(post.id)}
                            className="flex flex-col items-center gap-0.5"
                          >
                            {post.saved_by_me ? (
                              <svg width="26" height="26" viewBox="0 0 24 24" fill="white">
                                <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                              </svg>
                            ) : (
                              <svg
                                width="26"
                                height="26"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="white"
                                strokeWidth="2"
                              >
                                <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                              </svg>
                            )}
                            <span className="text-[11px] text-white">Save</span>
                          </button>
                          {!isAnon && post.user_id !== session?.user?.id && (
                            <button
                              type="button"
                              onClick={() => {
                                if (!requirePremium("Become Premium to book services")) return;
                                requestService(post.user_id, {
                                  name: "Video Call",
                                  price: 15000,
                                  desc: "From reels",
                                });
                              }}
                              className="flex flex-col items-center gap-0.5"
                            >
                              <span className="w-9 h-9 rounded-full bg-pink-600 flex items-center justify-center text-[11px] font-bold">
                                ₦
                              </span>
                              <span className="text-[11px] text-white">Book</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                });
            })()}
          </div>
        )}

        {/* Call paywall modal — path to money */}
        {callModal && currentChat && (
          <div className="fixed inset-0 z-[70] bg-black/80 flex items-end sm:items-center justify-center p-4">
            <div className="w-full max-w-sm bg-zinc-900 border border-zinc-700 rounded-2xl p-5">
              <h3 className="text-[17px] font-semibold mb-1">
                {callModal === "voice" ? "Voice call" : "Video call"}
              </h3>
              <p className="text-[13px] text-gray-400 mb-2">
                {callModal === "voice"
                  ? "Live voice — ₦10,000 per session"
                  : "Live video — ₦20,000 per session"}
              </p>
              <p className="text-[12px] text-gray-500 mb-4">
                Tap below to request. She will reply with how to pay. Live calling unlocks after payment is confirmed.
              </p>
              <button
                onClick={async () => {
                  const kind = callModal === "voice" ? "Voice call" : "Video call";
                  const amount = callModal === "voice" ? 10000 : 20000;
                  const text = `I want to book a ${kind} — ₦${amount.toLocaleString()}. How do I pay?`;
                  setCallModal(null);
                  await sendMessageText(text, currentChat);
                  openPaySheet(kind, amount, "Request sent in chat");
                }}
                className="w-full bg-pink-600 py-3 rounded-xl font-semibold text-[14px] mb-2"
              >
                Request & pay — ₦{callModal === "voice" ? "10,000" : "20,000"}
              </button>
              <button
                onClick={() => setCallModal(null)}
                className="w-full bg-zinc-800 py-3 rounded-xl text-[14px] text-gray-300"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        
        {/* Event FOMO detail */}
        {selectedEvent && (
          <div className="fixed inset-0 z-[80] bg-black/90 flex items-end sm:items-center justify-center p-3">
            <div className="w-full max-w-sm bg-zinc-950 border border-pink-500/40 rounded-2xl overflow-hidden">
              {selectedEvent.bg && (
                <div
                  className="h-28 bg-cover bg-center relative"
                  style={{ backgroundImage: `url(${selectedEvent.bg})` }}
                >
                  <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 to-black/40" />
                </div>
              )}
              <div className="p-5">
                <p className="text-[28px] mb-1">{selectedEvent.emoji}</p>
                <h3 className="text-[20px] font-bold mb-1">{selectedEvent.title}</h3>
                <p className="text-[13px] text-gray-300 mb-3">{selectedEvent.teaser}</p>
                <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-3 mb-3">
                  <p className="text-[12px] text-gray-500">Entry</p>
                  <p className="text-pink-400 font-bold text-[24px]">
                    ₦{Number(selectedEvent.price).toLocaleString()}
                  </p>
                  <p className="text-[13px] text-orange-400 font-semibold mt-1">
                    Only {selectedEvent.seats_left} seats left
                  </p>
                </div>
                <p className="text-[12px] text-gray-500 mb-4">
                  No public location or date on the card. Details after payment is
                  confirmed.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    const ev = selectedEvent;
                    setSelectedEvent(null);
                    openPaySheet(
                      ev.title,
                      Number(ev.price),
                      "Event seat — pay exact amount, upload screenshot",
                      { kind: "service", girlName: "Event" }
                    );
                  }}
                  className="w-full bg-pink-600 py-3.5 rounded-xl font-bold text-[15px] mb-2"
                >
                  Claim a seat
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedEvent(null)}
                  className="w-full bg-zinc-800 py-3 rounded-xl text-[14px] text-gray-300"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

{/* Payment sheet — Flutterwave + screenshot */}
        {paySheet && (
          <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-3">
            {/* 2x2 collage — +70% brightness (payment dopamine) */}
            <div
              className="absolute inset-0 grid grid-cols-2 grid-rows-2"
              style={{ filter: "brightness(1.7) contrast(1.08) saturate(1.15)" }}
            >
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="bg-cover bg-center"
                  style={{ backgroundImage: `url('/pay-bg-${n}.jpg')` }}
                />
              ))}
            </div>
            <div className="absolute inset-0 bg-black/22" />
            <div className="absolute inset-0 bg-gradient-to-b from-black/15 via-black/35 to-black/60" />
            <div className="relative w-full max-w-sm bg-zinc-950/92 backdrop-blur-md border border-pink-900/40 rounded-2xl p-5 max-h-[92vh] overflow-y-auto shadow-2xl shadow-pink-900/30">
              {/* Who / what */}
              <div className="flex items-center gap-3 mb-4">
                {paySheet.girlAvatar ? (
                  <img
                    src={paySheet.girlAvatar}
                    className="w-16 h-16 rounded-full object-cover ring-2 ring-pink-500/60 shrink-0"
                    alt=""
                   loading="lazy" />
                ) : (
                  <div className="w-16 h-16 rounded-full bg-zinc-800 flex items-center justify-center text-2xl shrink-0">
                    {paySheet.kind === "gift"
                      ? "🎁"
                      : paySheet.kind === "premium"
                      ? "★"
                      : "💳"}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-[11px] text-gray-500 uppercase tracking-wide">
                    {paySheet.kind === "service"
                      ? "Service"
                      : paySheet.kind === "private"
                      ? "Private content"
                      : paySheet.kind === "gift"
                      ? "Gift"
                      : "Premium"}
                  </p>
                  {paySheet.girlName ? (
                    <>
                      <h3 className="text-[17px] font-bold truncate text-white">
                        {paySheet.girlName}
                      </h3>
                      <p className="text-[13px] text-pink-400 truncate">
                        {paySheet.title}
                      </p>
                    </>
                  ) : (
                    <h3 className="text-[16px] font-bold truncate">
                      {paySheet.title}
                    </h3>
                  )}
                </div>
              </div>

              {paySheet.amount != null && (
                <div className="bg-zinc-900 border border-pink-500/30 rounded-xl px-4 py-3 mb-4 text-center">
                  <p className="text-[12px] text-gray-400">Pay exactly</p>
                  <p className="text-pink-400 font-bold text-[28px] leading-tight">
                    ₦{Number(paySheet.amount).toLocaleString()}
                  </p>
                </div>
              )}

              <ol className="text-[13px] text-gray-300 space-y-2 mb-3 list-decimal list-inside">
                <li>
                  Pay via <span className="text-green-400 font-semibold">OPay</span> or{" "}
                  <span className="text-amber-400 font-semibold">USDT TRC20</span>
                </li>
                <li>
                  Pay exactly{" "}
                  <span className="text-white font-semibold">
                    ₦{Number(paySheet.amount || 0).toLocaleString()}
                  </span>
                </li>
                <li>Screenshot the successful transfer</li>
                <li>Upload screenshot and tap I have sent</li>
              </ol>

              <div className="space-y-3 mb-4">
                <div className="bg-zinc-900 border border-green-700/40 rounded-xl p-3">
                  <p className="text-[11px] text-gray-500 mb-1">Option 1 · OPay</p>
                  <p className="text-[15px] font-bold text-white">{OPAY_DISPLAY_NAME}</p>
                  <p className="text-[12px] text-gray-400 mt-0.5">{OPAY_ACCOUNT_NAME}</p>
                  <p className="text-[13px] text-gray-300 mt-1">
                    {OPAY_BANK} ·{" "}
                    <span className="font-mono text-green-400">{OPAY_ACCOUNT}</span>
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        navigator.clipboard.writeText(OPAY_ACCOUNT);
                        setMessage("OPay account copied");
                      } catch {}
                    }}
                    className="mt-2 text-[11px] text-pink-400 font-semibold"
                  >
                    Copy OPay account
                  </button>
                </div>
                <div className="bg-zinc-900 border border-amber-600/40 rounded-xl p-3">
                  <p className="text-[11px] text-gray-500 mb-1">Option 2 · Crypto</p>
                  <p className="text-[10px] text-red-400 leading-snug mb-2">
                    {CRYPTO_DISCLAIMER}
                  </p>
                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {CRYPTO_WALLETS.map((w) => (
                      <div
                        key={w.id}
                        className="border border-zinc-700 rounded-lg p-2"
                      >
                        <p className="text-[12px] font-bold text-amber-400">
                          {w.coin}{" "}
                          <span className="text-gray-400 font-normal">
                            · {w.network}
                          </span>
                        </p>
                        <p className="text-[10px] text-red-400/90 mt-0.5">{w.warn}</p>
                        <p className="text-[11px] font-mono text-gray-200 mt-1 break-all">
                          {w.address}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            try {
                              navigator.clipboard.writeText(w.address);
                              setMessage(`${w.coin} ${w.network} address copied`);
                            } catch {}
                          }}
                          className="mt-1 text-[10px] text-amber-400 font-semibold"
                        >
                          Copy this address only
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <p className="text-[12px] text-gray-400 mb-2 font-medium">
                Upload payment screenshot
              </p>
              <label className="block w-full border border-dashed border-zinc-600 rounded-xl p-4 text-center cursor-pointer mb-3 hover:border-pink-500/50">
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setPayProof(f);
                    setPayProofPreview(URL.createObjectURL(f));
                  }}
                />
                {payProofPreview ? (
                  <img
                    src={payProofPreview}
                    alt="Payment proof"
                    className="max-h-48 mx-auto rounded-lg object-contain"
                   loading="lazy" />
                ) : (
                  <span className="text-[13px] text-gray-400">
                    Tap to choose screenshot
                  </span>
                )}
              </label>
              {payProof && (
                <p className="text-[11px] text-green-400 text-center mb-2">
                  Screenshot ready — preview above
                </p>
              )}

              <button
                disabled={paySubmitting || !payProof}
                onClick={async () => {
                  if (!payProof) {
                    setMessage("Upload your payment screenshot first");
                    return;
                  }
                  const payTitle = paySheet.title;
                  const payGirl = paySheet.girlName || "";
                  const payAvatar = paySheet.girlAvatar || "";
                  await submitPaidRequest(
                    payTitle +
                      (paySheet.amount != null
                        ? ` ₦${Number(paySheet.amount).toLocaleString()}`
                        : ""),
                    paySheet.note,
                    paySheet.mediaId
                  );
                  setPaySubmitting(false);
                  setPaySheet(null);
                  setPayProof(null);
                  setPayProofPreview("");
                  if (isCallService(payTitle)) {
                    setCallUI({
                      type: isVideoCall(payTitle) ? "video" : "voice",
                      name: payGirl || payTitle,
                      avatar: payAvatar,
                    });
                    setMessage("Connecting call…");
                  } else {
                    setMessage("Sent. We will confirm your payment shortly.");
                  }
                }}
                className="w-full bg-pink-600 disabled:opacity-40 py-3.5 rounded-xl font-semibold text-[15px] mb-2"
              >
                {paySubmitting ? "Sending…" : "I have sent"}
              </button>
              <button
                onClick={() => {
                  setPaySheet(null);
                  setPayProof(null);
                  setPayProofPreview("");
                }}
                className="w-full bg-zinc-800 py-3 rounded-xl text-[14px] text-gray-300"
              >
                Close
              </button>
            </div>
          </div>
        )}

        {/* Private unlock sheet */}
        {unlockTarget && (
          <div className="fixed inset-0 z-[80] bg-black/85 flex items-end sm:items-center justify-center p-4">
            <div className="w-full max-w-sm bg-zinc-900 border border-zinc-700 rounded-2xl p-5 max-h-[85vh] overflow-y-auto">
              <h3 className="text-[17px] font-semibold mb-1">
                Unlock {unlockTarget.title || "private content"}
              </h3>
              {unlockTarget._bundleCount > 1 && (
                <p className="text-[12px] text-gray-400 mb-1">
                  Bundle · {unlockTarget._bundleCount} photos/videos
                </p>
              )}
              <p className="text-pink-400 font-bold text-[18px] mb-3">
                ₦{Number(unlockTarget.price).toLocaleString()}
              </p>
              <ol className="text-[13px] text-gray-300 space-y-1.5 mb-3 list-decimal list-inside">
                <li>Pay exactly ₦{Number(unlockTarget.price).toLocaleString()} via OPay</li>
                <li>Upload screenshot of successful payment</li>
                <li>Tap I have sent — unlock after admin confirms</li>
              </ol>
              <div className="bg-zinc-900 border border-green-700/40 rounded-xl p-3 mb-2 text-sm">
                <p className="text-[11px] text-gray-500">Option 1 · OPay</p>
                <p className="font-bold">{OPAY_DISPLAY_NAME}</p>
                <p className="text-[12px] text-gray-400">{OPAY_ACCOUNT_NAME}</p>
                <p className="text-gray-300">{OPAY_BANK} · {OPAY_ACCOUNT}</p>
                <p className="text-pink-400 font-semibold mt-1">
                  ₦{Number(unlockTarget.price).toLocaleString()}
                </p>
              </div>
              <div className="bg-zinc-900 border border-amber-600/40 rounded-xl p-3 mb-3 text-sm">
                <p className="text-[11px] text-gray-500 mb-1">Option 2 · Crypto</p>
                <p className="text-[10px] text-red-400 mb-2">{CRYPTO_DISCLAIMER}</p>
                {CRYPTO_WALLETS.map((w) => (
                  <div key={w.id} className="mb-2 last:mb-0">
                    <p className="text-[11px] font-semibold text-amber-400">
                      {w.coin} · {w.network}
                    </p>
                    <p className="font-mono text-[10px] text-gray-300 break-all">{w.address}</p>
                  </div>
                ))}
              </div>
              <label className="block w-full border border-dashed border-zinc-600 rounded-xl p-3 text-center cursor-pointer mb-3">
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setPayProof(f);
                    setPayProofPreview(URL.createObjectURL(f));
                  }}
                />
                {payProofPreview ? (
                  <img src={payProofPreview} className="max-h-40 mx-auto rounded-lg" alt=""  loading="lazy" />
                ) : (
                  <span className="text-[13px] text-gray-400">Upload payment screenshot</span>
                )}
              </label>
              <button
                disabled={!payProof || paySubmitting}
                onClick={async () => {
                  if (!payProof) return setMessage("Upload screenshot first");
                  setPaySheet({
                    title: `Private: ${unlockTarget.title}`,
                    amount: Number(unlockTarget.price),
                    kind: "private",
                    mediaId: unlockTarget.id,
                  });
                  await submitPaidRequest(
                    `Private: ${unlockTarget.title} ₦${Number(unlockTarget.price).toLocaleString()}`,
                    `media:${unlockTarget.id}`,
                    unlockTarget.id
                  );
                  setPaySubmitting(false);
                  setUnlockTarget(null);
                  setPayProof(null);
                  setPayProofPreview("");
                  setPaySheet(null);
                  setMessage("Sent. Unlock after payment is confirmed.");
                }}
                className="w-full bg-pink-600 disabled:opacity-40 py-3 rounded-xl font-semibold text-[14px] mb-2"
              >
                I have sent
              </button>
              <p className="text-[11px] text-gray-500 text-center mb-2">
                Content unlocks after admin confirms
              </p>
              <button
                onClick={() => setUnlockTarget(null)}
                className="w-full bg-zinc-800 py-3 rounded-xl text-[14px] text-gray-300"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Hard Premium wall */}
        {premiumWall && (
          <div className="fixed inset-0 z-[90] bg-black/90 flex items-end sm:items-center justify-center p-4">
            <div className="w-full max-w-sm bg-zinc-900 border border-pink-500/40 rounded-2xl p-6 text-center">
              <p className="text-[22px] mb-2">★</p>
              <h3 className="text-[18px] font-bold mb-2">Premium only</h3>
              <p className="text-[13px] text-gray-400 mb-1">
                Message girls, book services, and unlock the full experience.
              </p>
              <p className="text-pink-400 font-bold text-[20px] mb-5">₦5,000</p>
              <button
                onClick={() => {
                  setPremiumWall(false);
                  becomePremium();
                }}
                className="w-full bg-pink-600 py-3.5 rounded-xl font-semibold text-[15px] mb-2"
              >
                Become Premium
              </button>
              <button
                onClick={() => setPremiumWall(false)}
                className="w-full bg-zinc-800 py-3 rounded-xl text-[14px] text-gray-400"
              >
                Not now
              </button>
            </div>
          </div>
        )}

        {/* ========== SEARCH / EXPLORE ========== */}
        {view === "search" && (
          <div className="p-4">
            <input
              type="text"
              placeholder="Search girls, names..."
              value={userSearch}
              onChange={(e) => searchUsers(e.target.value)}
              className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-3 text-[14px] mb-4"
            />
            {searchResults.length > 0 ? (
              <div className="space-y-2 mb-6">
                {searchResults.map((u) => (
                  <div
                    key={u.id}
                    onClick={() => openUserProfile(u.id)}
                    className="flex items-center gap-3 p-2 rounded-xl active:bg-zinc-900 cursor-pointer"
                  >
                    <div className="w-12 h-12 rounded-full bg-zinc-800 overflow-hidden">
                      {u.avatar_url ? (
                        <img src={u.avatar_url} className="w-full h-full object-cover" alt=""  loading="lazy" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center font-bold">
                          {(u.username || "?")[0].toUpperCase()}
                        </div>
                      )}
                    </div>
                    <div>
                      <p className="font-medium text-[14px]">{u.display_name || u.username}</p>
                      <p className="text-[12px] text-gray-500">@{u.username}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-[2px]">
                {posts.map((p) => {
                  const items = parsePrivateItems(p.media_url, p.media_type);
                  const thumb = items[0];
                  const multi = items.length > 1;
                  return (
                  <div
                    key={p.id}
                    className="relative aspect-square bg-zinc-900 overflow-hidden cursor-pointer"
                    onClick={() =>
                      setViewingPost({ ...p, _bundleItems: items })
                    }
                  >
                    {thumb?.type === "video" ? (
                      <video src={thumb.url} className="w-full h-full object-cover" muted playsInline preload="metadata" />
                    ) : (
                      <img src={thumb?.url || ""} className="w-full h-full object-cover" alt=""  loading="lazy" />
                    )}
                    {multi && (
                      <span className="absolute top-1 right-1 text-[10px] bg-black/70 text-white px-1 rounded">⧉</span>
                    )}
                    {thumb?.type === "video" && (
                      <span className="absolute bottom-1 left-1 text-[10px] bg-black/70 text-white px-1 rounded">▶</span>
                    )}
                  </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>

      
        {/* Gift picker */}
        {giftSheet && (
          <div className="fixed inset-0 z-[80] bg-black/70 flex items-end sm:items-center justify-center">
            <div className="w-full max-w-lg bg-zinc-950 border border-zinc-800 rounded-t-3xl sm:rounded-2xl p-4 pb-8">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-bold text-[16px]">Send a gift</h3>
                <button
                  type="button"
                  onClick={() => setGiftSheet(null)}
                  className="text-gray-400 text-sm"
                >
                  Close
                </button>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {GIFT_CATALOG.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() =>
                      sendGift(giftSheet.userId, g, giftSheet.context, {
                        displayName: giftSheet.displayName,
                        avatarUrl: giftSheet.avatarUrl,
                      })
                    }
                    className="flex flex-col items-center gap-1 bg-zinc-900 border border-zinc-800 rounded-xl py-3 px-1 active:scale-95"
                  >
                    <span className="text-2xl">{g.emoji}</span>
                    <span className="text-[10px] text-gray-300 truncate w-full text-center">
                      {g.name}
                    </span>
                    <span className="text-[10px] text-pink-400 font-semibold">
                      ₦{g.price.toLocaleString()}
                    </span>
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-gray-500 text-center mt-3">
                Gift opens payment — complete transfer to send
              </p>
            </div>
          </div>
        )}


        {/* Fake call animation — until real girls online */}
        {callUI && (
          <div className="fixed inset-0 z-[100] bg-black flex flex-col items-center justify-center text-white">
            <div className="absolute inset-0 bg-gradient-to-b from-pink-950/40 to-black" />
            <div className="relative z-10 flex flex-col items-center px-6">
              {callUI.type === "video" && callUI.avatar ? (
                <img
                  src={callUI.avatar}
                  className="w-28 h-28 rounded-full object-cover ring-4 ring-pink-500/50 mb-4 animate-pulse"
                  alt=""
                 loading="lazy" />
              ) : (
                <div className="w-28 h-28 rounded-full bg-zinc-800 flex items-center justify-center text-4xl mb-4 ring-4 ring-pink-500/40 animate-pulse">
                  {callUI.type === "video" ? "📹" : "📞"}
                </div>
              )}
              <p className="text-[18px] font-semibold mb-1">{callUI.name}</p>
              <p className="text-[14px] text-pink-300 mb-2">
                {callUI.type === "video" ? "Video calling…" : "Calling…"}
              </p>
              <div className="flex gap-2 mb-8">
                <span className="w-2 h-2 rounded-full bg-pink-500 animate-bounce" />
                <span className="w-2 h-2 rounded-full bg-pink-500 animate-bounce [animation-delay:150ms]" />
                <span className="w-2 h-2 rounded-full bg-pink-500 animate-bounce [animation-delay:300ms]" />
              </div>
              <p className="text-[13px] text-gray-400 text-center mb-6 max-w-xs">
                Ringing… If she doesn&apos;t pick up, try again later or book another time.
              </p>
              <button
                type="button"
                onClick={() => {
                  setCallUI(null);
                  setMessage("No answer — she may be busy. Try again later.");
                }}
                className="w-16 h-16 rounded-full bg-red-600 flex items-center justify-center text-2xl shadow-lg"
              >
                📵
              </button>
              <p className="text-[12px] text-gray-500 mt-3">End call</p>
            </div>
          </div>
        )}

{/* BOTTOM NAV — Instagram style */}
      {showBottomNav && (
        <nav className="fixed bottom-0 left-0 right-0 z-50 bg-black border-t border-zinc-900 pb-[env(safe-area-inset-bottom)]">
          <div className="max-w-lg mx-auto flex items-center justify-around h-14">
            <button
              onClick={() => setView("feed")}
              className={`nav-item ${view === "feed" ? "text-white" : "text-gray-500"}`}
              aria-label="Home"
            >
              <svg width="26" height="26" fill={view === "feed" ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path d="M3 9.5L12 3l9 6.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1V9.5z" />
              </svg>
            </button>
            <button
              onClick={() => {
                setView("search");
                if (posts.length === 0) loadPosts();
              }}
              className={`nav-item ${view === "search" ? "text-white" : "text-gray-500"}`}
              aria-label="Search"
            >
              <svg width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <circle cx="11" cy="11" r="7" />
                <path d="M21 21l-4.3-4.3" />
              </svg>
            </button>
            {profile?.role === "GIRL" ? (
              <button
                onClick={() => setView("create")}
                className={`nav-item ${view === "create" ? "text-white" : "text-gray-500"}`}
                aria-label="Post"
              >
                <svg width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <rect x="3" y="3" width="18" height="18" rx="3" />
                  <path d="M12 8v8M8 12h8" />
                </svg>
              </button>
            ) : (
              <button
                onClick={() => setView("messages")}
                className={`nav-item ${
                  view === "messages" || view === "chat" ? "text-white" : "text-gray-500"
                }`}
                aria-label="Messages"
              >
                <svg width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z" />
                </svg>
              </button>
            )}
            <button
              onClick={() => {
                setView("reels");
                if (posts.length === 0) loadPosts();
              }}
              className={`nav-item ${view === "reels" ? "text-white" : "text-gray-500"}`}
              aria-label="Reels"
            >
              <svg width="26" height="26" fill={view === "reels" ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <rect x="3" y="3" width="18" height="18" rx="3" />
                <path d="M10 8l6 4-6 4V8z" />
              </svg>
            </button>
            <button
              onClick={() => {
                setView("profile");
                if (session) ensureProfile(session.user);
              }}
              className={view === "profile" || view === "saved" ? "text-white" : "text-gray-500"}
              aria-label="Profile"
            >
              <div
                className={`w-7 h-7 rounded-full overflow-hidden border-2 ${
                  view === "profile" ? "border-white" : "border-transparent"
                } bg-zinc-800`}
              >
                {profile?.avatar_url ? (
                  <img src={profile.avatar_url} className="w-full h-full object-cover" alt=""  loading="lazy" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-[10px]">
                    {(profile?.username || "?")[0].toUpperCase()}
                  </div>
                )}
              </div>
            </button>
          </div>
        </nav>
      )}
    </div>
  );
}