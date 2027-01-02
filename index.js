import { extension_settings } from "../../../extensions.js";
import { saveSettingsDebounced, eventSource, event_types, chat, saveChatConditional } from "../../../../script.js";
import { getTokenCountAsync } from "../../../tokenizers.js";

const MODULE_NAME = "gemini_cost_calculator";
const EXT_VERSION = "3.8.0";
// 버전 업데이트 시 기존 사용자에게 1회 표시할 새 기능 안내 설정
// type: "minor" (마이너 업데이트) | "hotfix" (긴급 업데이트) | "major" (메이저 업데이트)
const WHATS_NEW_RELEASE = {
    type: "major",
    typeLabel: "메이저 업데이트",
    headline: "3단계 지출 분석 시작 · '이번 응답은 왜 비쌌을까?' 로컬 원인 분석 & 캐시 순절약 효과 요약을 추가했어요",
    footerNote: `Gemini Cost Calculator v${EXT_VERSION}에서 확인해보세요!`,
};
const WHATS_NEW_ITEMS = [
    {
        title: "이번 응답은 왜 비쌌을까? (100% 로컬 비용 상승 원인 분석)",
        desc: "같은 채팅방·같은 모델의 직전 유료 메인 중앙값보다 비용이 +35% 이상 높을 때, 캐시 미적중·장문 구간 진입·생각 토큰 급증·컨텍스트 증가 등 주요 변화 최대 2개를 [현재 채팅] 탭과 [전체 내역] 최근 로그 상세에 요약해요(별도 AI 호출 없음 · 리롤 분리).",
    },
    {
        title: "이번 달 캐시 순절약 효과 직관 요약 (읽기 할인 − 쓰기 추가비)",
        desc: "[캐싱 분석] 최상단 카드에서 이번 달 순절약액(원화·달러)·절감률·추가 대화 가능 턴을, [전체 내역] 인사이트에서 원화 순액과 추가 턴을 요약해 보여줘요(보수적 배율 미혼합 · 집계 시작일 명시).",
    },
    {
        title: "공식 홈페이지 66단계 튜토리얼 · 상단 바로가기 유지",
        desc: "GCC 창 상단의 '튜토리얼 확인하기'를 누르면 공식 홈페이지에서 9개 주제·66단계를 직접 따라 해볼 수 있어요.",
    },
];
const SETTINGS_HTML_URL = new URL("./settings.html", import.meta.url).href;
const GCC_TUTORIAL_URL = "https://kkangtong0814.github.io/Gemini-Cost-Calculator/#tutorial";
const STATS_STORAGE_KEY = "gemini_cost_daily_stats_v2";
const RECENT_LOGS_KEY = "gemini_cost_recent_logs_v2";
const ERROR_LOGS_KEY = "gemini_cost_error_logs_v1";
const WALLETS_STORAGE_KEY = "gemini_cost_wallets_v1";
const SYS_SNAP_STORAGE_KEY = "gemini_cost_sys_snap_v3";
const LAST_CONN_STORAGE_KEY = "gemini_cost_last_conn_v1";
const SEEN_VER_STORAGE_KEY = "gemini_cost_seen_ver_v1";

// 2026 최신 Gemini 및 타사 주요 모델별 단가 프리셋 (1M 토큰당 USD)
const PRESETS = {
    "gemini-4-carbon-std": {
        label: "Gemini 4 Carbon",
        shortLabel: "Carbon",
        group: "gemini",
        provider: "Gemini",
        platforms: "AIS / Vertex",
        platformNote: "Google AI Studio 및 Vertex AI 지원",
        tierThreshold: 200000,
        inBase: 4.00, cacheBase: 0.20, outBase: 20.00,
        inHigh: 4.00, cacheHigh: 0.20, outHigh: 20.00,
    },
    "gemini-4-argon": {
        label: "Gemini 4 Argon",
        shortLabel: "Argon",
        group: "gemini",
        provider: "Gemini",
        platforms: "Vertex",
        platformNote: "Vertex AI 지원 · AI Studio(AIS) Argon은 지원이 종료되어 Carbon으로 연결됩니다.",
        compareSubNote: "AI Studio(AIS) Argon은 지원이 종료되어 Carbon으로 연결됩니다.",
        tierThreshold: 200000,
        inBase: 4.00, cacheBase: 0.20, outBase: 20.00,
        inHigh: 4.00, cacheHigh: 0.20, outHigh: 20.00,
    },
    "gemini-4-hydrogen": {
        label: "Gemini 4 Hydrogen",
        shortLabel: "Hydrogen",
        group: "gemini",
        provider: "Gemini",
        platforms: "AIS / Vertex",
        tierThreshold: 200000,
        inBase: 1.50, cacheBase: 0.075, outBase: 7.50,
        inHigh: 1.50, cacheHigh: 0.075, outHigh: 7.50,
    },
    "gemini-helium": {
        label: "Gemini Helium",
        shortLabel: "Helium",
        group: "gemini",
        provider: "Gemini",
        platforms: "AIS / Vertex",
        tierThreshold: 200000,
        inBase: 1.50, cacheBase: 0.075, outBase: 7.50,
        inHigh: 1.50, cacheHigh: 0.075, outHigh: 7.50,
    },
    "gemini-4-neon": {
        label: "Gemini 4 Neon",
        shortLabel: "Neon",
        group: "gemini",
        provider: "Gemini",
        platforms: "AIS / Vertex",
        tierThreshold: 200000,
        inBase: 3.00, cacheBase: 0.15, outBase: 15.00,
        inHigh: 3.00, cacheHigh: 0.15, outHigh: 15.00,
    },
    "gemini-3.8-flash": {
        label: "Gemini 3.8 Flash",
        shortLabel: "3.8 Flash",
        group: "gemini",
        provider: "Gemini",
        platforms: "AIS / Vertex",
        tierThreshold: 200000,
        inBase: 1.50, cacheBase: 0.15, outBase: 7.50,
        inHigh: 1.50, cacheHigh: 0.15, outHigh: 7.50,
    },
    "gemini-3.5-flash-lite": {
        label: "Gemini 3.5 Flash-Lite",
        shortLabel: "3.5 Flash-Lite",
        group: "gemini",
        provider: "Gemini",
        platforms: "AIS / Vertex",
        tierThreshold: 200000,
        inBase: 0.30, cacheBase: 0.03, outBase: 2.50,
        inHigh: 0.30, cacheHigh: 0.03, outHigh: 2.50,
    },
    "gemini-3.1-pro": {
        label: "Gemini 3.1 Pro Preview (200k)",
        shortLabel: "3.1 Pro",
        group: "gemini",
        provider: "Gemini",
        platforms: "AIS / Vertex",
        tierThreshold: 200000,
        inBase: 2.00, cacheBase: 0.20, outBase: 12.00,
        inHigh: 4.00, cacheHigh: 0.40, outHigh: 18.00,
    },
    "gemini-3.1-flash-lite": {
        label: "Gemini 3.1 Flash-Lite",
        shortLabel: "3.1 Flash-Lite",
        group: "gemini",
        provider: "Gemini",
        platforms: "AIS / Vertex",
        tierThreshold: 200000,
        inBase: 0.25, cacheBase: 0.025, outBase: 1.50,
        inHigh: 0.25, cacheHigh: 0.025, outHigh: 1.50,
    },
    // 타사 최신 모델 12종 (기본 접힘 · 선택/감지 시 상단 자동 노출)
    "claude-opus-5.5": {
        label: "Claude Opus 5.6 / 5.5",
        shortLabel: "Opus 5.6",
        group: "other",
        provider: "Claude",
        tierThreshold: 1000000,
        inBase: 4.00, cacheBase: 0.20, outBase: 20.00,
        inHigh: 4.00, cacheHigh: 0.20, outHigh: 20.00,
    },
    "claude-sonnet-5.5": {
        label: "Claude Sonnet 5.6 / 5.5",
        shortLabel: "Sonnet 5.6",
        group: "other",
        provider: "Claude",
        tierThreshold: 1000000,
        inBase: 2.00, cacheBase: 0.10, outBase: 10.00,
        inHigh: 2.00, cacheHigh: 0.10, outHigh: 10.00,
    },
    "gpt-6.2-astra": {
        label: "GPT-6.3 / 6.2 Astra",
        shortLabel: "GPT-6.3 Astra",
        group: "other",
        provider: "GPT",
        tierThreshold: 272000,
        inBase: 8.00, cacheBase: 0.40, outBase: 40.00,
        inHigh: 16.00, cacheHigh: 0.80, outHigh: 60.00,
    },
    "gpt-6.2-sol": {
        label: "GPT-6.2 / 6.1 Sol",
        shortLabel: "GPT-6.2 Sol",
        group: "other",
        provider: "GPT",
        tierThreshold: 272000,
        inBase: 2.00, cacheBase: 0.10, outBase: 10.00,
        inHigh: 4.00, cacheHigh: 0.20, outHigh: 15.00,
    },
    "deepseek-v4-pro": {
        label: "DeepSeek-V4-Pro (피크)",
        shortLabel: "DS-V4-Pro",
        group: "other",
        provider: "DeepSeek",
        tierThreshold: 200000,
        inBase: 1.32, cacheBase: 0.044, outBase: 3.96,
        inHigh: 1.32, cacheHigh: 0.044, outHigh: 3.96,
    },
    "deepseek-v4.1-flash": {
        label: "DeepSeek-V4.1-Flash (피크)",
        shortLabel: "DS-V4.1-Flash",
        group: "other",
        provider: "DeepSeek",
        tierThreshold: 200000,
        inBase: 0.30, cacheBase: 0.006, outBase: 1.20,
        inHigh: 0.30, cacheHigh: 0.006, outHigh: 1.20,
    },
    "glm-5.4": {
        label: "GLM-5.4 / 5.3 / 5.2",
        shortLabel: "GLM-5.4",
        group: "other",
        provider: "GLM",
        tierThreshold: 200000,
        inBase: 1.40, cacheBase: 0.26, outBase: 4.40,
        inHigh: 1.40, cacheHigh: 0.26, outHigh: 4.40,
    },
    "glm-5.3-flash": {
        label: "GLM-5.3-Flash",
        shortLabel: "GLM-5.3-Flash",
        group: "other",
        provider: "GLM",
        tierThreshold: 200000,
        inBase: 0.15, cacheBase: 0.03, outBase: 0.50,
        inHigh: 0.15, cacheHigh: 0.03, outHigh: 0.50,
    },
    "mimo-v2.6-pro": {
        label: "MiMo-V2.6-Pro",
        shortLabel: "MiMo-V2.6-Pro",
        group: "other",
        provider: "MiMo",
        tierThreshold: 1000000,
        inBase: 0.435, cacheBase: 0.0036, outBase: 0.87,
        inHigh: 0.435, cacheHigh: 0.0036, outHigh: 0.87,
    },
    "mimo-v2.6-flash": {
        label: "MiMo-V2.6-Flash",
        shortLabel: "MiMo-V2.6-Flash",
        group: "other",
        provider: "MiMo",
        tierThreshold: 1000000,
        inBase: 0.14, cacheBase: 0.0028, outBase: 0.28,
        inHigh: 0.14, cacheHigh: 0.0028, outHigh: 0.28,
    },
    "gemma-ais": {
        label: "Gemma 4 / 3 (AI Studio · 로컬 무료)",
        shortLabel: "Gemma (무료)",
        group: "other",
        provider: "Gemma",
        tierThreshold: 200000,
        inBase: 0.00, cacheBase: 0.00, outBase: 0.00,
        inHigh: 0.00, cacheHigh: 0.00, outHigh: 0.00,
    },
    "gemma-paid": {
        label: "Gemma 4 31B (유료 · 클라우드 참고)",
        shortLabel: "Gemma (유료)",
        group: "other",
        provider: "Gemma",
        tierThreshold: 200000,
        inBase: 0.20, cacheBase: 0.05, outBase: 0.40,
        inHigh: 0.20, cacheHigh: 0.05, outHigh: 0.40,
    },
};

// [v3.5.7] UI 드롭다운·단가표(21종)에는 노출하지 않지만 보조 확장·특수 티어 호출 시 오집계를 막는 숨김 자동 매칭 단가
const HIDDEN_PRESETS = {
    "claude-haiku-5-5": {
        shortLabel: "Haiku 5.5",
        group: "other",
        provider: "Claude",
        tierThreshold: 100000,
        inBase: 0.10, cacheBase: 0.01, outBase: 0.50,
        inHigh: 0.50, cacheHigh: 0.05, outHigh: 2.50,
    },
    "claude-fable-5-2": {
        shortLabel: "Fable 5.2",
        group: "other",
        provider: "Claude",
        tierThreshold: 1000000,
        inBase: 8.00, cacheBase: 0.20, outBase: 40.00,
        inHigh: 8.00, cacheHigh: 0.20, outHigh: 40.00,
    },
    "gpt-6-luna": {
        shortLabel: "GPT-6 Luna",
        group: "other",
        provider: "GPT",
        tierThreshold: 272000,
        inBase: 0.10, cacheBase: 0.01, outBase: 0.50,
        inHigh: 0.20, cacheHigh: 0.02, outHigh: 0.75,
    },
    "gpt-6.1-terra": {
        shortLabel: "GPT-6.1 Terra",
        group: "other",
        provider: "GPT",
        tierThreshold: 272000,
        inBase: 1.00, cacheBase: 0.05, outBase: 5.00,
        inHigh: 2.00, cacheHigh: 0.10, outHigh: 7.50,
    },
    "glm-5.3-flashx": {
        shortLabel: "GLM-5.3-FlashX",
        group: "other",
        provider: "GLM",
        tierThreshold: 200000,
        inBase: 0.37, cacheBase: 0.075, outBase: 1.25,
        inHigh: 0.37, cacheHigh: 0.075, outHigh: 1.25,
    },
    "mimo-v2.6-pro-ultraspeed": {
        shortLabel: "MiMo-V2.6 Ultra",
        group: "other",
        provider: "MiMo",
        tierThreshold: 1000000,
        inBase: 4.35, cacheBase: 0.036, outBase: 8.70,
        inHigh: 4.35, cacheHigh: 0.036, outHigh: 8.70,
    },
    "gemini-2.5-flash": {
        shortLabel: "2.5 Flash",
        group: "gemini",
        provider: "Gemini",
        tierThreshold: 200000,
        inBase: 0.30, cacheBase: 0.03, outBase: 2.50,
        inHigh: 0.30, cacheHigh: 0.03, outHigh: 2.50,
    },
};

const DEFAULT_SETTINGS = {
    enabled: true,
    showBadges: true,
    menuLocation: "wand",
    theme: "auto",
    notifyCacheMiss: false,
    longChatToastThreshold: 80,
    vertexRegionalMarkup: false,
    serviceTierMode: "auto",
    proxyRateMultiplier: 1,
    conservativeMode: false,
    conservativeMarginPct: 5,
    interceptFetch: true,
    autoModelPricing: true,
    preset: "gemini-4-carbon-std",
    customName: "직접 입력",
    customPresets: [],
    tierThreshold: 200000,
    inBase: 4.00,
    cacheBase: 0.20,
    outBase: 20.00,
    inHigh: 4.00,
    cacheHigh: 0.20,
    outHigh: 20.00,
    autoCache: true,
    autoCacheRate: true,
    cacheRate: 0,
    autoBasePrompt: true,
    basePromptTokens: 2500,
    exchangeRate: 1400,
    jpyExchangeRate100: 900,
    displayMode: "both",
    walletAlertMode: "10",
    walletAlertCustomPct: 15,
    walletExpiryAlertDays: "7",
    tierAlertPct: "off",
    budgetCurrency: "KRW",
    dailyBudgetKrw: 0,
    monthlyBudgetKrw: 0,
    dailyBudgetUsd: 0,
    monthlyBudgetUsd: 0,
    dailyBudgetJpy: 0,
    monthlyBudgetJpy: 0,
    monthlyReportStyle: "recap",
    lastBackupAt: "",
    seenVersion: "",
};

const CATEGORY_LABELS = {
    main: "메인",
    ext: "확장",
    summary: "요약",
    translate: "번역",
    aux: "부가기능",
};

const WRAPPER_EXTENSION_FRAMES = [
    { ext: "gemini-cost-calculator" },
    { ext: "blue-lemonade", sub: "/src/addons/perf/" },
    { ext: "blue-lemonade", sub: "/src/chat-sync.js" },
    { ext: "blue-lemonade", sub: "/src/main-chat-rules.js" },
    { ext: "ST-QuickActions", sub: "vertex-profile-fix.js" },
    { ext: "ST-QuickActions", sub: "qr-input.js" },
    { ext: "ST-QuickActions", sub: "error-log.js" },
    { ext: "ST-QuickActions", sub: "save-guard.js" },
    { ext: "ST-QuickActions", sub: "display-tweaks.js" },
    { ext: "ST-QuickActions", sub: "empty-reply.js" },
    { ext: "ST-ddalkkak" },
    { ext: "PerformanceOptimizer" },
    { ext: "breeze" },
    { ext: "SillyTavern_ChatLobby" },
    { ext: "ST-Ko-Localizer" },
    { ext: "AutoPic" },
    { ext: "prompt-remote" },
    { ext: "perf-assist" },
    { ext: "request-log" },
    { ext: "ST-BaiBai-Tools" },
];

let lastPromptTokens = 0;
let lastPendingPromptMessages = null;
let lastSettingsReadyMessages = null;
let lastSettingsReadyAt = 0;
let lastRetryableMainFailure = null;
let stoppedMainFetchSeq = 0;
let lastPromptPrefixHash = "";
let lastPromptPrefixChatId = "";
let lastMainPromptAt = 0;
let lastMainGenStartedAt = 0;
let lastQrTriggerAt = 0;
let lastPromptTriggeredByQr = false;
const boundChatRoots = new WeakSet();
let pendingGenerationType = "normal";
let lastMainGenType = "normal";
let pendingRerollPrevCost = null;
let lastAttachedMainCost = null;
let lastQuietGenStartedAt = 0;
let lastStBackendRecordedAt = 0;
let lastStBackendFetchStartedAt = 0;
let lastStBackendRecord = null;
let pendingStBackendFetchPromise = null;
const promptMsgTagMap = new WeakMap();
let lastCapturedMainRecord = null;
let pendingMainFetchPromise = null;
let pendingMainFetchIsQr = false;
let chatGenerationSeq = 0;
let mainFetchSeq = 0;
let stBackendFetchSeq = 0;
let storageQuotaWarned = false;
let storageReadWarned = false;
let storageCorruptWarned = false;
let modalOpenSeq = 0;
const notifiedBudgetFlags = new Set();
const warnedUnknownModels = new Set();
let lastHttpErrorToastAt = 0;
let warnedArgonRouted = false;
const notifiedWalletFlags = new Set();
const tokenCountCache = new Map();
let cachedSecretsModule = null;
let cachedOpenAiModule = null;

function getSecretState() {
    return cachedSecretsModule?.secret_state ?? window.SillyTavern?.getContext?.()?.secret_state ?? null;
}

// SillyTavern 다중 API 키 관리(secret_state)에서 키 원문은 절대 읽지 않고 '키 이름(label)'만 안전하게 참조
import("../../../secrets.js")
    .then(mod => {
        if (mod) cachedSecretsModule = mod;
    })
    .catch(() => { /* 구버전 ST 호환: 미지원 시 무시 */ });

// SillyTavern 공식 promptManager.tokenHandler.getCounts() 참조 (프롬프트 항목별 보기와 100% 동일한 항목별 토큰)
import("../../../openai.js")
    .then(mod => {
        if (mod) cachedOpenAiModule = mod;
    })
    .catch(() => { /* 구버전 ST 호환: 미지원 시 폴백 사용 */ });

const TOKEN_COUNT_CACHE_LIMIT = 4000;

function getTokenCacheNamespace() {
    try {
        const ctx = window.SillyTavern?.getContext?.() || {};
        const cs = ctx.chatCompletionSettings || {};
        const api = String(ctx.mainApi || "");
        const src = String(cs.chat_completion_source || "");
        const model = String(getActiveStModelName() || cs.openai_model || cs.claude_model || cs.google_model || "");
        const tok = String(ctx.powerUserSettings?.tokenizer ?? "");
        const tokModel = typeof ctx.getTokenizerModel === "function" ? String(ctx.getTokenizerModel() || "") : "";
        return `${api}|${src}|${model}|${tok}|${tokModel}`;
    } catch {
        return "";
    }
}

async function getCachedTokenCount(text) {
    const str = String(text || "");
    if (!str) return 0;
    const ns = getTokenCacheNamespace();
    const cacheKey = `${ns}:${str.length}:${hashShortText(str)}:${str.slice(0, 32)}`;
    if (tokenCountCache.has(cacheKey)) {
        const cached = tokenCountCache.get(cacheKey);
        tokenCountCache.delete(cacheKey);
        tokenCountCache.set(cacheKey, cached);
        return cached;
    }
    const count = await getTokenCountAsync(str);
    if (tokenCountCache.size >= TOKEN_COUNT_CACHE_LIMIT) {
        const firstKey = tokenCountCache.keys().next().value;
        if (firstKey !== undefined) tokenCountCache.delete(firstKey);
    }
    tokenCountCache.set(cacheKey, count);
    return count;
}

function getEffectiveMaxContext() {
    try {
        const ctx = window.SillyTavern?.getContext?.() || {};
        const candidates = [
            Number(ctx.maxContext),
            Number(ctx.chatCompletionSettings?.openai_max_context),
        ].filter(n => Number.isFinite(n) && n >= 2048);
        if (candidates.length > 0) return candidates[0];
    } catch { /* ignore */ }
    return 0;
}

function getTodayKey() {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
}

function deleteRecentLogById(id, fallbackIdx = -1, opts = {}) {
    const prevLogsRead = readRawStorage(RECENT_LOGS_KEY);
    if (!prevLogsRead.ok) {
        handleStorageReadError("최근 로그", prevLogsRead.err);
        return false;
    }
    const parsedLogs = parseJsonStorageStrict(prevLogsRead.value, "array");
    if (!parsedLogs.ok) {
        preserveCorruptStorageRaw(RECENT_LOGS_KEY, prevLogsRead.value);
        handleStorageCorruptError("최근 로그", parsedLogs.err);
        return false;
    }
    const logs = parsedLogs.value;
    let idx = id ? logs.findIndex(l => l && l.id === id) : -1;
    if (idx < 0 && !id && fallbackIdx >= 0 && fallbackIdx < logs.length) {
        idx = fallbackIdx;
    }
    if (idx < 0 || idx >= logs.length) return false;
    return deleteRecentLogByIndex(idx, logs, opts);
}

function getTimeStr() {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

function loadDailyStats() {
    try {
        return JSON.parse(localStorage.getItem(STATS_STORAGE_KEY)) || {};
    } catch {
        return {};
    }
}

function readRawStorage(key) {
    try {
        return { ok: true, value: localStorage.getItem(key), err: null };
    } catch (err) {
        return { ok: false, value: null, err };
    }
}

function parseJsonStorageStrict(raw, kind) {
    if (raw === null || raw === undefined) {
        if (kind === "array") return { ok: true, value: [] };
        if (kind === "wallets") return { ok: true, value: { activeId: "", paused: false, items: [] } };
        return { ok: true, value: {} };
    }
    if (typeof raw !== "string" || raw.trim() === "") {
        return { ok: false, value: null, err: new Error("Empty or non-string storage value") };
    }
    try {
        const parsed = JSON.parse(raw);
        if (kind === "array") {
            if (!Array.isArray(parsed)) return { ok: false, value: null, err: new Error("Expected JSON array") };
            for (const item of parsed) {
                if (!item || typeof item !== "object" || Array.isArray(item)) {
                    return { ok: false, value: null, err: new Error("Corrupt log entry in array") };
                }
            }
            return { ok: true, value: parsed };
        }
        if (kind === "wallets") {
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !Array.isArray(parsed.items)) {
                return { ok: false, value: null, err: new Error("Expected wallets object with items array") };
            }
            for (const w of parsed.items) {
                if (
                    !w || typeof w !== "object" || Array.isArray(w)
                    || typeof w.id !== "string" || !w.id.trim()
                    || typeof w.balance !== "number" || !Number.isFinite(w.balance)
                ) {
                    return { ok: false, value: null, err: new Error("Corrupt wallet entry in items") };
                }
            }
            return {
                ok: true,
                value: {
                    activeId: typeof parsed.activeId === "string" ? parsed.activeId : "",
                    paused: Boolean(parsed.paused),
                    items: parsed.items,
                },
            };
        }
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            return { ok: false, value: null, err: new Error("Expected JSON object") };
        }
        for (const [, dayVal] of Object.entries(parsed)) {
            if (
                !dayVal || typeof dayVal !== "object" || Array.isArray(dayVal)
                || typeof dayVal.usd !== "number" || !Number.isFinite(dayVal.usd)
                || typeof dayVal.krw !== "number" || !Number.isFinite(dayVal.krw)
                || typeof dayVal.turns !== "number" || !Number.isFinite(dayVal.turns)
            ) {
                return { ok: false, value: null, err: new Error("Corrupt day entry in stats object") };
            }
            for (const bucketKey of ["byCategory", "byModel", "byCaller"]) {
                const bucket = dayVal[bucketKey];
                if (bucket === undefined) continue;
                if (!bucket || typeof bucket !== "object" || Array.isArray(bucket)) {
                    return { ok: false, value: null, err: new Error(`Corrupt ${bucketKey} bucket in stats`) };
                }
                for (const [, entry] of Object.entries(bucket)) {
                    if (
                        !entry || typeof entry !== "object" || Array.isArray(entry)
                        || typeof entry.usd !== "number" || !Number.isFinite(entry.usd)
                        || typeof entry.krw !== "number" || !Number.isFinite(entry.krw)
                        || typeof entry.calls !== "number" || !Number.isFinite(entry.calls)
                    ) {
                        return { ok: false, value: null, err: new Error(`Corrupt entry in ${bucketKey}`) };
                    }
                }
            }
        }
        return { ok: true, value: parsed };
    } catch (err) {
        return { ok: false, value: null, err };
    }
}

const lastQuarantinedByKey = new Map();

function preserveCorruptStorageRaw(key, raw) {
    if (typeof raw !== "string") return false;
    try {
        const baseBakKey = `${key}_corrupt_bak`;
        const existing = localStorage.getItem(baseBakKey);
        if (existing === raw) return true;
        const lastInfo = lastQuarantinedByKey.get(key);
        if (lastInfo && lastInfo.raw === raw && localStorage.getItem(lastInfo.key) === raw) {
            return true;
        }
        // 이미 다른 타임스탬프 격리 키에 동일한 원문이 보관되어 있으면 중복 저장 방지
        if (typeof localStorage.length === "number" && typeof localStorage.key === "function") {
            const prefix = `${baseBakKey}_`;
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (k && k.startsWith(prefix) && localStorage.getItem(k) === raw) {
                    lastQuarantinedByKey.set(key, { key: k, raw });
                    return true;
                }
            }
        }
        let targetKey = baseBakKey;
        if (existing !== null) {
            const stamp = Date.now();
            targetKey = `${baseBakKey}_${stamp}`;
            let seq = 1;
            while (localStorage.getItem(targetKey) !== null && localStorage.getItem(targetKey) !== raw && seq < 50) {
                targetKey = `${baseBakKey}_${stamp}_${seq++}`;
            }
            if (localStorage.getItem(targetKey) === raw) {
                lastQuarantinedByKey.set(key, { key: targetKey, raw });
                return true;
            }
        }
        localStorage.setItem(targetKey, raw);
        const ok = localStorage.getItem(targetKey) === raw;
        if (ok) lastQuarantinedByKey.set(key, { key: targetKey, raw });
        return ok;
    } catch {
        return false;
    }
}

function restoreRawStorage(key, readResult) {
    if (!readResult || !readResult.ok) return false;
    try {
        if (readResult.value === null || readResult.value === undefined) localStorage.removeItem(key);
        else localStorage.setItem(key, readResult.value);
        return true;
    } catch {
        return false;
    }
}

function handleStorageCorruptError(label, err) {
    try {
        recordErrorLog("GCOST-STORAGE", `${label} 손상 감지`, err);
    } catch { /* ignore */ }
    if (!storageCorruptWarned) {
        storageCorruptWarned = true;
        if (window.toastr) {
            toastr.warning(`저장된 ${label} 데이터가 손상되어 기존 기록 보호를 위해 저장을 건너뛰었습니다. 확장 설정에서 백업 복원을 확인해 주세요.`);
        }
    }
}

const SYNC_REV_STORAGE_KEY = "gemini_cost_sync_rev_v1";
const SYNC_IDB_NAME = "gemini_cost_calculator_sync_v1";
const SYNC_IDB_STORE = "state";
let cachedSyncIdbPromise = null;

function openSyncIdb() {
    if (typeof indexedDB === "undefined" || !indexedDB || typeof indexedDB.open !== "function") {
        return Promise.resolve(null);
    }
    if (cachedSyncIdbPromise) return cachedSyncIdbPromise;
    cachedSyncIdbPromise = new Promise((resolve) => {
        try {
            const req = indexedDB.open(SYNC_IDB_NAME, 1);
            req.onupgradeneeded = () => {
                try {
                    const db = req.result;
                    if (!db.objectStoreNames.contains(SYNC_IDB_STORE)) {
                        db.createObjectStore(SYNC_IDB_STORE, { keyPath: "id" });
                    }
                } catch { /* ignore */ }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => { cachedSyncIdbPromise = null; resolve(null); };
            req.onblocked = () => { cachedSyncIdbPromise = null; resolve(null); };
        } catch {
            cachedSyncIdbPromise = null;
            resolve(null);
        }
    });
    return cachedSyncIdbPromise;
}

async function idbReadSyncState() {
    const db = await openSyncIdb();
    if (!db) return null;
    return new Promise((resolve) => {
        try {
            const tx = db.transaction(SYNC_IDB_STORE, "readonly");
            const req = tx.objectStore(SYNC_IDB_STORE).get("core");
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => resolve(null);
        } catch {
            resolve(null);
        }
    });
}

async function idbWriteSyncState(record) {
    const db = await openSyncIdb();
    if (!db) return false;
    return new Promise((resolve) => {
        try {
            const tx = db.transaction(SYNC_IDB_STORE, "readwrite");
            tx.objectStore(SYNC_IDB_STORE).put(record);
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
            tx.onabort = () => resolve(false);
        } catch {
            resolve(false);
        }
    });
}

async function idbDeleteSyncState() {
    const db = await openSyncIdb();
    if (!db) return false;
    return new Promise((resolve) => {
        try {
            const tx = db.transaction(SYNC_IDB_STORE, "readwrite");
            tx.objectStore(SYNC_IDB_STORE).delete("core");
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
            tx.onabort = () => resolve(false);
        } catch {
            resolve(false);
        }
    });
}

function clearSyncIdbState() {
    try { localStorage.removeItem(SYNC_REV_STORAGE_KEY); } catch { /* ignore */ }
    if (typeof indexedDB !== "undefined" && indexedDB && typeof indexedDB.open === "function") {
        if (typeof navigator !== "undefined" && navigator?.locks && typeof navigator.locks.request === "function") {
            navigator.locks.request("gcost_storage_write_v1", () => idbDeleteSyncState()).catch(() => { idbDeleteSyncState(); });
        } else {
            idbDeleteSyncState();
        }
    }
}

function parseSyncRevToken(rev) {
    if (typeof rev !== "string" || !rev) return null;
    const idx = rev.lastIndexOf(":");
    if (idx <= 0) return null;
    const epoch = rev.slice(0, idx);
    const seq = Number(rev.slice(idx + 1));
    if (!epoch || !Number.isInteger(seq) || seq < 1) return null;
    return { epoch, seq };
}

function hashCoreSnap(snap) {
    if (!snap) return "";
    const s = snap.stats === null || snap.stats === undefined ? "\0" : `${snap.stats.length}:${hashShortText(snap.stats)}`;
    const w = snap.wallets === null || snap.wallets === undefined ? "\0" : `${snap.wallets.length}:${hashShortText(snap.wallets)}`;
    const l = snap.logs === null || snap.logs === undefined ? "\0" : `${snap.logs.length}:${hashShortText(snap.logs)}`;
    return `${s}|${w}|${l}`;
}

function readCoreLsSnapshot() {
    const s = readRawStorage(STATS_STORAGE_KEY);
    const w = readRawStorage(WALLETS_STORAGE_KEY);
    const l = readRawStorage(RECENT_LOGS_KEY);
    const r = readRawStorage(SYNC_REV_STORAGE_KEY);
    if (!s.ok || !w.ok || !l.ok) return null;
    return { stats: s.value, wallets: w.value, logs: l.value, rev: r.ok ? r.value : null };
}

function applyCoreLsSnapshot(snap, revToken) {
    try {
        if (snap.stats === null || snap.stats === undefined) localStorage.removeItem(STATS_STORAGE_KEY);
        else localStorage.setItem(STATS_STORAGE_KEY, snap.stats);
        if (snap.wallets === null || snap.wallets === undefined) localStorage.removeItem(WALLETS_STORAGE_KEY);
        else localStorage.setItem(WALLETS_STORAGE_KEY, snap.wallets);
        if (snap.logs === null || snap.logs === undefined) localStorage.removeItem(RECENT_LOGS_KEY);
        else localStorage.setItem(RECENT_LOGS_KEY, snap.logs);
        if (revToken) localStorage.setItem(SYNC_REV_STORAGE_KEY, revToken);
        return true;
    } catch {
        return false;
    }
}

async function withStorageWriteLock(fn) {
    if (typeof navigator !== "undefined" && navigator?.locks && typeof navigator.locks.request === "function") {
        let entered = false;
        try {
            return await navigator.locks.request("gcost_storage_write_v1", async () => {
                let prevIdb = null;
                let beforeSnap = null;
                const useIdbSync = typeof indexedDB !== "undefined" && indexedDB && typeof indexedDB.open === "function";
                if (useIdbSync) {
                    prevIdb = await idbReadSyncState();
                    beforeSnap = readCoreLsSnapshot();
                    if (prevIdb && prevIdb.curr && beforeSnap) {
                        const lsRevParsed = parseSyncRevToken(beforeSnap.rev);
                        const isSameEpochLag = Boolean(lsRevParsed && lsRevParsed.epoch === prevIdb.epoch && lsRevParsed.seq < prevIdb.seq);
                        const isFirstStepLag = Boolean(
                            beforeSnap.rev === null
                            && prevIdb.seq === 1
                            && prevIdb.baseRev === null
                            && prevIdb.baseHash
                            && hashCoreSnap(beforeSnap) === prevIdb.baseHash
                        );
                        const isAlreadyCurrent = (
                            beforeSnap.rev === prevIdb.rev
                            && beforeSnap.stats === prevIdb.curr.stats
                            && beforeSnap.wallets === prevIdb.curr.wallets
                            && beforeSnap.logs === prevIdb.curr.logs
                        );
                        if (isSameEpochLag || isFirstStepLag) {
                            if (applyCoreLsSnapshot(prevIdb.curr, prevIdb.rev)) {
                                beforeSnap = { ...prevIdb.curr, rev: prevIdb.rev };
                            }
                        } else if (!isAlreadyCurrent) {
                            // 외부 초기화·수동 변경 감지 시 새 에포크로 리셋
                            prevIdb = null;
                        }
                    }
                }
                entered = true;
                const res = await fn();
                if (useIdbSync && res !== false) {
                    const afterSnap = readCoreLsSnapshot();
                    if (afterSnap) {
                        const isContinuation = Boolean(prevIdb && prevIdb.epoch);
                        const epoch = isContinuation ? prevIdb.epoch : `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
                        const nextSeq = isContinuation ? ((Number(prevIdb.seq) || 0) + 1) : 1;
                        const nextRev = `${epoch}:${nextSeq}`;
                        try { localStorage.setItem(SYNC_REV_STORAGE_KEY, nextRev); } catch { /* ignore */ }
                        await idbWriteSyncState({
                            id: "core",
                            epoch,
                            seq: nextSeq,
                            rev: nextRev,
                            baseRev: isContinuation ? prevIdb.baseRev : (beforeSnap ? beforeSnap.rev : null),
                            baseHash: isContinuation ? prevIdb.baseHash : hashCoreSnap(beforeSnap),
                            curr: { stats: afterSnap.stats, wallets: afterSnap.wallets, logs: afterSnap.logs },
                        });
                    }
                }
                return res;
            });
        } catch (err) {
            // 콜백 내부에서 발생한 예외는 절대 재실행하지 않고 호출부로 그대로 전달
            if (entered) throw err;
        }
    }
    return fn();
}

function handleStorageReadError(label, err) {
    try {
        recordErrorLog("GCOST-STORAGE", `${label} 읽기`, err);
    } catch { /* ignore */ }
    if (!storageReadWarned) {
        storageReadWarned = true;
        if (window.toastr) {
            toastr.warning("브라우저 저장소(localStorage)에 일시적으로 접근하지 못해 기존 데이터 보호를 위해 이번 기록을 건너뛰었습니다.");
        }
    }
}

function handleStorageSaveError(label, err) {
    try {
        recordErrorLog("GCOST-STORAGE", `${label} 저장`, err);
    } catch { /* ignore */ }
    if (!storageQuotaWarned) {
        storageQuotaWarned = true;
        if (window.toastr) {
            toastr.warning("브라우저 저장 공간(localStorage)이 부족해 일부 비용 기록을 저장하지 못했습니다. 백업 후 오래된 로그를 정리해 주세요.");
        }
    }
}

function saveDailyStats(stats) {
    try {
        localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(stats));
        return true;
    } catch (err) {
        handleStorageSaveError("일별 통계", err);
        return false;
    }
}

function loadRecentLogs() {
    try {
        const parsed = JSON.parse(localStorage.getItem(RECENT_LOGS_KEY));
        return Array.isArray(parsed)
            ? parsed.filter(l => l && typeof l === "object" && !Array.isArray(l))
            : [];
    } catch {
        return [];
    }
}

function saveRecentLogs(logs) {
    try {
        localStorage.setItem(RECENT_LOGS_KEY, JSON.stringify(logs.slice(0, 100)));
        return true;
    } catch (err) {
        handleStorageSaveError("최근 로그", err);
        return false;
    }
}

function loadSysPromptSnapshot() {
    try {
        return JSON.parse(localStorage.getItem(SYS_SNAP_STORAGE_KEY)) || {};
    } catch {
        return {};
    }
}

function getCurrentPromptFingerprint() {
    try {
        const ctx = window.SillyTavern?.getContext?.() || {};
        const presetName = String(ctx.chatCompletionSettings?.preset_settings_openai || "");
        const oaiPrompts = Array.isArray(ctx.chatCompletionSettings?.prompts)
            ? ctx.chatCompletionSettings.prompts.map(p => (p ? `${p.identifier || ""}:${p.enabled === false ? "0" : "1"}:${hashShortText(p.content || "")}` : "")).filter(Boolean).join("|")
            : "";
        const promptOrder = Array.isArray(ctx.chatCompletionSettings?.prompt_order)
            ? ctx.chatCompletionSettings.prompt_order.map(po => Array.isArray(po?.order)
                ? po.order.map(o => `${o?.identifier || ""}:${o?.enabled === false ? "0" : "1"}`).join(",")
                : "").filter(Boolean).join(";")
            : "";
        const presetHash = (oaiPrompts || promptOrder) ? hashShortText(`${oaiPrompts}||${promptOrder}`) : "";
        const charId = String(ctx.characterId ?? "");
        const charObj = (ctx.characterId !== undefined && ctx.characters) ? ctx.characters[ctx.characterId] : null;
        const charHash = charObj
            ? hashShortText(`${charObj.description || ""}|${charObj.personality || ""}|${charObj.scenario || ""}|${charObj.mes_example || ""}|${charObj.data?.system_prompt || ""}|${charObj.data?.post_history_instructions || ""}`)
            : "0";
        const worlds = [];
        const charWorld = charObj?.data?.extensions?.world;
        if (typeof charWorld === "string" && charWorld.trim()) worlds.push(charWorld.trim());
        const chatWorld = ctx.chatMetadata?.world_info;
        if (typeof chatWorld === "string" && chatWorld.trim()) worlds.push(chatWorld.trim());
        const globalWorlds = $("#world_info").val();
        if (Array.isArray(globalWorlds)) {
            globalWorlds.forEach(w => { if (typeof w === "string" && w.trim()) worlds.push(w.trim()); });
        }
        const worldKey = [...new Set(worlds)].sort().join(",");
        const persona = String(ctx.powerUserSettings?.persona_description || $("#persona_description").val() || "").trim();
        return `${presetName}:${presetHash}|${charId}:${charHash}|${worldKey}|${hashShortText(persona)}`;
    } catch {
        return "";
    }
}

function saveSysPromptBreakdownSnapshot(chatId, groups) {
    if (!chatId || !groups) return;
    const total = (groups.preset || 0) + (groups.char || 0) + (groups.persona || 0) + (groups.lore || 0) + (groups.ext || 0);
    if (total <= 0) return;
    try {
        const all = loadSysPromptSnapshot();
        all[chatId] = {
            presetTokens: Math.round(groups.preset || 0),
            charTokens: Math.round(groups.char || 0),
            personaTokens: Math.round(groups.persona || 0),
            loreTokens: Math.round(groups.lore || 0),
            metaTokens: Math.round(groups.ext || 0),
            total: Math.round(total),
            fingerprint: getCurrentPromptFingerprint(),
            ts: Date.now(),
        };
        const keys = Object.keys(all);
        if (keys.length > 30) {
            keys.sort((a, b) => (all[b]?.ts || 0) - (all[a]?.ts || 0));
            keys.slice(30).forEach(k => delete all[k]);
        }
        localStorage.setItem(SYS_SNAP_STORAGE_KEY, JSON.stringify(all));
    } catch { /* ignore */ }
}

function flattenPromptManagerMessages(collection, out = []) {
    if (!collection || !Array.isArray(collection.collection)) return out;
    for (const item of collection.collection) {
        if (!item) continue;
        if (Array.isArray(item.collection)) {
            const parentId = String(item.identifier || "");
            for (const sub of item.collection) {
                if (sub && (sub.content || sub.tool_calls)) {
                    out.push({ identifier: String(sub.identifier || parentId), parentId });
                }
            }
        } else if (item.content || item.tool_calls) {
            out.push({ identifier: String(item.identifier || ""), parentId: "" });
        }
    }
    return out;
}

function getActivePresetPromptIdSet() {
    const ids = new Set(["main", "nsfw", "jailbreak", "enhanceDefinitions", "impersonate", "bias", "quietPrompt"]);
    try {
        const ctx = window.SillyTavern?.getContext?.() || {};
        if (Array.isArray(ctx.chatCompletionSettings?.prompts)) {
            for (const p of ctx.chatCompletionSettings.prompts) {
                if (p && typeof p.identifier === "string" && p.identifier.trim()) {
                    ids.add(p.identifier.trim());
                }
            }
        }
    } catch { /* ignore */ }
    return ids;
}

function classifyPromptTag(tag, presetIdSet = null) {
    if (!tag) return "ext";
    const id = String(tag.identifier || "").trim();
    const parentId = String(tag.parentId || "").trim();
    if (parentId === "chatHistory" || /^chatHistory/i.test(id) || id === "conversation") return "chat";
    if (["charDescription", "charPersonality", "scenario", "dialogueExamples", "examples", "prompt"].includes(id)) return "char";
    if (id === "personaDescription") return "persona";
    if (/^worldInfo(Before|After)$/i.test(id)) return "lore";
    if (!id) return "ext";
    if (presetIdSet && presetIdSet.size > 0 && !presetIdSet.has(id)) return "ext";
    return "preset";
}

function getPromptMessageText(m) {
    if (!m) return "";
    if (typeof m.content === "string") return m.content;
    if (Array.isArray(m.content)) {
        return m.content.map(c => (typeof c === "string" ? c : (c?.text || ""))).join("\n");
    }
    return "";
}

function onPromptReadyFirst(eventData) {
    try {
        const settings = getSettings();
        if (!settings.enabled || eventData?.dryRun || !Array.isArray(eventData?.chat)) return;
        const pm = cachedOpenAiModule?.promptManager;
        const src = flattenPromptManagerMessages(pm?.messages);
        if (src.length !== eventData.chat.length) return;
        for (let i = 0; i < eventData.chat.length; i++) {
            const msgObj = eventData.chat[i];
            if (msgObj && typeof msgObj === "object") {
                promptMsgTagMap.set(msgObj, src[i]);
            }
        }
    } catch { /* ignore */ }
}

function onPromptReadyLast(eventData) {
    try {
        const settings = getSettings();
        if (!settings.enabled || eventData?.dryRun || !Array.isArray(eventData?.chat)) return;
        if (pendingGenerationType && !["normal", "continue", "regenerate", "swipe"].includes(pendingGenerationType)) {
            return;
        }
        // [v3.6.5] quiet 중첩 프롬프트가 진행 중인 메인 대기 프롬프트를 덮어쓰지 않도록 보호
        const isQuietActiveLast = lastQuietGenStartedAt > lastMainGenStartedAt && (Date.now() - lastQuietGenStartedAt) < 15000 && !lastPromptTriggeredByQr;
        if (!isQuietActiveLast) {
            lastMainPromptAt = Date.now();
            lastPendingPromptMessages = clonePromptSnapshot(eventData.chat);
        }
        const curChatId = getCurrentChatId();
        if (!curChatId) return;
        const startSeq = chatGenerationSeq;
        const startFp = getCurrentPromptFingerprint();
        const presetIdSet = getActivePresetPromptIdSet();

        // 태그가 제대로 붙었는지 검증 (확장이 d.chat 객체들을 통째로 새로 교체해 태그가 유실된 경우 스냅샷 덮어쓰기 방지)
        let taggedChatCount = 0;
        let anyTagged = false;
        const pendingItems = [];
        for (const m of eventData.chat) {
            const tag = (m && typeof m === "object") ? promptMsgTagMap.get(m) : null;
            const grp = classifyPromptTag(tag, presetIdSet);
            if (tag) {
                anyTagged = true;
                if (grp === "chat") taggedChatCount += 1;
            }
            if (grp === "chat") continue;
            const text = getPromptMessageText(m).trim();
            if (text) pendingItems.push({ grp, text });
        }
        if (!anyTagged) return;
        const activeChatMsgs = Array.isArray(chat) ? chat.filter(c => c && !c.is_system).length : 0;
        if (activeChatMsgs >= 4 && taggedChatCount < Math.ceil(activeChatMsgs * 0.5)) return;

        // CHAT_COMPLETION_PROMPT_READY 전송을 블로킹하지 않도록 토크나이저 집계는 백그라운드 비동기 처리
        void (async () => {
            try {
                const groups = { preset: 0, char: 0, persona: 0, lore: 0, ext: 0, chat: 0 };
                for (const item of pendingItems) {
                    if (startSeq !== chatGenerationSeq) return;
                    groups[item.grp] += await getCachedTokenCount(item.text);
                }
                if (startSeq !== chatGenerationSeq) return;
                if (startFp && getCurrentPromptFingerprint() !== startFp) return;
                saveSysPromptBreakdownSnapshot(curChatId, groups);
            } catch { /* ignore */ }
        })();
    } catch { /* ignore */ }
}

function parseWalletsRaw(raw) {
    try {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.items)) {
            return {
                activeId: typeof parsed.activeId === "string" ? parsed.activeId : "",
                paused: Boolean(parsed.paused),
                items: parsed.items.filter(w => w && typeof w === "object" && !Array.isArray(w) && typeof w.id === "string" && w.id.trim().length > 0),
            };
        }
    } catch { /* ignore */ }
    return { activeId: "", paused: false, items: [] };
}

function loadWallets() {
    try {
        return parseWalletsRaw(localStorage.getItem(WALLETS_STORAGE_KEY));
    } catch { /* ignore */ }
    return { activeId: "", paused: false, items: [] };
}

function saveWallets(data) {
    try {
        localStorage.setItem(WALLETS_STORAGE_KEY, JSON.stringify({
            activeId: data?.activeId || "",
            paused: Boolean(data?.paused),
            items: Array.isArray(data?.items) ? data.items : [],
        }));
        return true;
    } catch (err) {
        handleStorageSaveError("크레딧 지갑", err);
        return false;
    }
}

/**
 * URL 또는 호스트 문자열에서 쿼리·경로·인증정보를 제외한 안전한 호스트명(host[:port])만 추출
 * - 일반 지갑명/프로필명/키 라벨(예: "버텍스1", "내프로필")이 호스트로 오인되지 않도록 도메인(`.`) 또는 `localhost`만 허용
 */
function normalizeWalletEndpointHost(rawValue) {
    const raw = String(rawValue || "").trim();
    if (!raw || raw.length > 240) return "";
    // 공백이 포함된 일반 라벨이나 한글/비-ASCII 문자열은 호스트가 아님
    if (/\s/.test(raw) || /[^\x21-\x7E]/.test(raw)) return "";
    try {
        const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw);
        if (!hasScheme && !raw.includes(".") && !/^localhost(?::\d+)?(?:\/|$)/i.test(raw)) return "";
        const parsed = new URL(hasScheme ? raw : `https://${raw}`);
        const hostname = String(parsed.hostname || "").toLowerCase();
        if (!hostname) return "";
        if (hostname !== "localhost" && !hostname.includes(".")) return "";
        if (!/^[a-z0-9.-]+$/.test(hostname)) return "";
        const port = parsed.port ? `:${parsed.port}` : "";
        return `${hostname}${port}`;
    } catch {
        return "";
    }
}

function getWalletMatchCompareKey(rawName) {
    const s = String(rawName || "").trim();
    if (!s) return "";
    const host = normalizeWalletEndpointHost(s);
    return host ? `host:${host}` : `name:${s.toLowerCase()}`;
}

/**
 * 실제 API 요청에 사용된 커스텀·중계 엔드포인트 호스트만 안전하게 추출
 * - 직결 요청(makersuite/vertexai/openai/claude 등)에는 이전 custom_url이나 무관한 프로필 URL을 절대 적용하지 않음
 */
function getEndpointHostFromRequest(reqBody = null, reqUrl = "") {
    try {
        const directBodyUrl = String(reqBody?.custom_url || reqBody?.reverse_proxy || "").trim();
        if (directBodyUrl) {
            const h = normalizeWalletEndpointHost(directBodyUrl);
            if (h) return h;
        }
        const rawReqUrl = String(reqUrl || "").trim();
        if (/^https?:\/\//i.test(rawReqUrl) && !rawReqUrl.toLowerCase().includes("/api/backends/")) {
            const curOriginHost = typeof window !== "undefined" && window.location?.host
                ? String(window.location.host).toLowerCase()
                : "";
            const h = normalizeWalletEndpointHost(rawReqUrl);
            if (h && (!curOriginHost || h !== curOriginHost)) return h;
        }
        // 요청 본문에 주소가 없는 경우, 명시적으로 Custom 소스일 때만 ST custom_url / Custom 프로필 URL을 보조 참조
        const reqSrc = String(reqBody?.chat_completion_source || "").trim().toLowerCase();
        if (reqSrc === "custom") {
            const ctx = window.SillyTavern?.getContext?.() || {};
            const oai = ctx.chatCompletionSettings || {};
            const stCustom = String(oai.custom_url || "").trim();
            if (stCustom) {
                const h = normalizeWalletEndpointHost(stCustom);
                if (h) return h;
            }
            const cm = extension_settings?.connectionManager;
            if (cm && Array.isArray(cm.profiles) && cm.selectedProfile) {
                const found = cm.profiles.find(p => p && p.id === cm.selectedProfile);
                const pApi = String(found?.api || "").trim().toLowerCase();
                if (!pApi || pApi === "custom") {
                    const pUrl = String(found?.["api-url"] || found?.custom_url || "").trim();
                    if (pUrl) {
                        const h = normalizeWalletEndpointHost(pUrl);
                        if (h) return h;
                    }
                }
            }
        }
    } catch { /* ignore */ }
    return "";
}

/**
 * 현재 SillyTavern 설정/연결 프로필의 활성 커스텀·중계 엔드포인트 호스트 조회 (UI 자동 채우기·카드 표시용)
 * - 직결 소스(AI Studio/Vertex/OpenAI/Claude 등)에서는 reverse_proxy만 확인하고 이전 custom_url은 무시
 */
function getActiveCustomEndpointHost(reqBody = null, reqUrl = "") {
    if (reqBody || reqUrl) return getEndpointHostFromRequest(reqBody, reqUrl);
    try {
        const ctx = window.SillyTavern?.getContext?.() || {};
        const oai = ctx.chatCompletionSettings || {};
        const src = String(oai.chat_completion_source || "").trim().toLowerCase();
        if (src === "custom") {
            const stCustom = String(oai.custom_url || "").trim();
            if (stCustom) {
                const h = normalizeWalletEndpointHost(stCustom);
                if (h) return h;
            }
            const cm = extension_settings?.connectionManager;
            if (cm && Array.isArray(cm.profiles) && cm.selectedProfile) {
                const found = cm.profiles.find(p => p && p.id === cm.selectedProfile);
                const pApi = String(found?.api || "").trim().toLowerCase();
                if (!pApi || pApi === "custom") {
                    const pUrl = String(found?.["api-url"] || found?.custom_url || "").trim();
                    if (pUrl) {
                        const h = normalizeWalletEndpointHost(pUrl);
                        if (h) return h;
                    }
                }
            }
            return "";
        }
        const stProxy = String(oai.reverse_proxy || "").trim();
        if (stProxy) {
            const h = normalizeWalletEndpointHost(stProxy);
            if (h) return h;
        }
    } catch { /* ignore */ }
    return "";
}

/**
 * SillyTavern Connection Manager 현재 활성 프로필명 조회 (API 키는 절대 읽지 않음)
 */
function getActiveConnectionProfileName() {
    try {
        const cm = extension_settings?.connectionManager;
        if (cm && Array.isArray(cm.profiles) && cm.selectedProfile) {
            const found = cm.profiles.find(p => p && p.id === cm.selectedProfile);
            if (found?.name) return String(found.name).trim();
        }
    } catch { /* ignore */ }
    return "";
}

/**
 * SillyTavern 다중 API 키 관리에서 현재 활성화된 '키 이름(label)' 목록만 안전하게 조회
 * (API 키 원문은 단 한 글자도 읽거나 저장하지 않음)
 */
function getActiveSecretLabels(preferredSource = "", strictSource = false) {
    const labels = [];
    try {
        const state = getSecretState();
        if (!state || typeof state !== "object") return labels;

        const ctx = window.SillyTavern?.getContext?.() || {};
        const source = String(preferredSource || ctx.chatCompletionSettings?.chat_completion_source || "").toLowerCase();
        const sourceToSecretKey = {
            vertexai: "api_key_vertexai",
            makersuite: "api_key_makersuite",
            openrouter: "api_key_openrouter",
            nanogpt: "api_key_nanogpt",
            custom: "api_key_custom",
            openai: "api_key_openai",
            claude: "api_key_claude",
            deepseek: "api_key_deepseek",
            xai: "api_key_xai",
        };

        const orderedKeys = [];
        if (sourceToSecretKey[source]) orderedKeys.push(sourceToSecretKey[source]);
        const liveStSource = String(ctx.chatCompletionSettings?.chat_completion_source || "").toLowerCase();
        if (source === "nanogpt" && liveStSource === "custom" && !orderedKeys.includes("api_key_custom")) {
            orderedKeys.push("api_key_custom");
        }
        if (!strictSource || !sourceToSecretKey[source]) {
            Object.keys(state).forEach(k => {
                if (!orderedKeys.includes(k)) orderedKeys.push(k);
            });
        }

        for (const sKey of orderedKeys) {
            const arr = state[sKey];
            if (!Array.isArray(arr)) continue;
            for (const entry of arr) {
                if (entry && entry.active === true && typeof entry.label === "string") {
                    const lbl = entry.label.trim();
                    if (lbl && !labels.includes(lbl)) labels.push(lbl);
                }
            }
        }
    } catch { /* ignore */ }
    return labels;
}

function inferWalletSourceBucket(wallet, strictBindingOnly = false) {
    if (!wallet) return "";
    try {
        const names = parseWalletMatchNames(wallet.profileName).map(n => n.toLowerCase());
        const secretState = getSecretState();
        if (names.length > 0 && secretState && typeof secretState === "object") {
            const keyToSource = {
                api_key_vertexai: "vertexai",
                api_key_makersuite: "makersuite",
                api_key_openrouter: "openrouter",
                api_key_nanogpt: "nanogpt",
                api_key_deepseek: "deepseek",
                api_key_claude: "claude",
                api_key_openai: "openai",
                api_key_xai: "xai",
                api_key_custom: "custom",
            };
            for (const [sKey, src] of Object.entries(keyToSource)) {
                const arr = secretState[sKey];
                if (!Array.isArray(arr)) continue;
                if (arr.some(e => e && typeof e.label === "string" && names.includes(e.label.trim().toLowerCase()))) {
                    return src;
                }
            }
        }
    } catch { /* ignore */ }
    const prov = String(strictBindingOnly ? (wallet.customProvider || "") : (wallet.customProvider || wallet.lastProvider || "")).toLowerCase();
    if (!prov) return "";
    if (prov.includes("vertex")) return "vertexai";
    if (prov.includes("ai studio") || prov.includes("makersuite")) return "makersuite";
    if (prov.includes("openrouter")) return "openrouter";
    if (prov.includes("nanogpt") || prov.includes("nano-gpt")) return "nanogpt";
    if (prov.includes("deepseek")) return "deepseek";
    if (prov.includes("anthropic") || prov.includes("claude")) return "claude";
    if (prov.includes("openai")) return "openai";
    if (prov.includes("xai") || prov.includes("grok")) return "xai";
    if (prov.includes("copilot") || prov.includes("프록시") || prov.includes("중계") || prov.includes("custom")) return "custom";
    return "";
}

/**
 * 지갑에 등록된 쉼표(,) 구분 자동 매칭 이름 목록 파싱
 */
function parseWalletMatchNames(raw) {
    return String(raw || "")
        .split(",")
        .map(s => s.trim())
        .filter(Boolean);
}

/**
 * 다른 지갑에 이미 등록된 키 이름(라벨) 중복 여부 확인
 */
function findDuplicateWalletKeys(walletsData, matchNames, excludeWalletId = "") {
    const conflicts = [];
    const items = Array.isArray(walletsData?.items) ? walletsData.items : [];
    const targetKeys = new Set(matchNames.map(n => getWalletMatchCompareKey(n)).filter(Boolean));
    if (targetKeys.size === 0) return conflicts;

    for (const w of items) {
        if (!w || w.id === excludeWalletId) continue;
        const wNames = parseWalletMatchNames(w.profileName);
        for (const wn of wNames) {
            const k = getWalletMatchCompareKey(wn);
            if (k && targetKeys.has(k)) {
                conflicts.push({ keyName: wn, walletName: w.name });
            }
        }
    }
    return conflicts;
}

function getSecretLabelById(secretId) {
    const targetId = String(secretId || "").trim();
    if (!targetId) return "";
    try {
        const state = getSecretState();
        if (!state || typeof state !== "object") return "";
        for (const arr of Object.values(state)) {
            if (!Array.isArray(arr)) continue;
            const found = arr.find(e => e && String(e.id || "").trim() === targetId && typeof e.label === "string");
            if (found?.label?.trim()) return found.label.trim();
        }
    } catch { /* ignore */ }
    return "";
}

function resolveProfileFromRequestBody(reqBody) {
    if (!reqBody || typeof reqBody !== "object") return { explicitKeyLabels: [], explicitProfiles: [] };
    const explicitKeyLabels = [];
    const explicitProfiles = [];
    const pushUnique = (arr, val) => {
        const s = String(val || "").trim();
        if (s && !arr.includes(s)) arr.push(s);
    };
    try {
        // 1) 요청 본문에 secret_id / profile_id가 직접 실린 경우 (ST ConnectionManagerRequestService 등)
        const reqSecretId = reqBody.secret_id || reqBody.secretId || "";
        if (reqSecretId) {
            pushUnique(explicitKeyLabels, getSecretLabelById(reqSecretId));
        }

        const cm = extension_settings?.connectionManager;
        const profiles = Array.isArray(cm?.profiles) ? cm.profiles : [];
        if (profiles.length > 0) {
            const reqProfileId = String(reqBody.profile_id || reqBody.profileId || "").trim();
            if (reqProfileId) {
                const byId = profiles.find(p => p && String(p.id || "").trim() === reqProfileId);
                if (byId) {
                    pushUnique(explicitProfiles, byId.name);
                    if (byId["secret-id"]) pushUnique(explicitKeyLabels, getSecretLabelById(byId["secret-id"]));
                }
            }
            if (reqSecretId) {
                for (const p of profiles) {
                    if (p && String(p["secret-id"] || "").trim() === String(reqSecretId).trim()) {
                        pushUnique(explicitProfiles, p.name);
                    }
                }
            }
            // 2) custom_url / reverse_proxy 또는 source+model이 특정 프로필과 유일하게 일치하는 경우 역추적
            if (explicitKeyLabels.length === 0 && explicitProfiles.length === 0) {
                const reqUrl = String(reqBody.custom_url || reqBody.reverse_proxy || "").trim().replace(/\/+$/, "").toLowerCase();
                const reqSrc = String(reqBody.chat_completion_source || "").trim().toLowerCase();
                const reqModel = String(reqBody.model || "").trim().toLowerCase();
                if (reqUrl) {
                    const urlMatches = profiles.filter(p => {
                        if (!p) return false;
                        const pUrl = String(p["api-url"] || p.custom_url || "").trim().replace(/\/+$/, "").toLowerCase();
                        return pUrl && pUrl === reqUrl;
                    });
                    const narrowed = (urlMatches.length > 1 && reqModel)
                        ? urlMatches.filter(p => String(p.model || "").trim().toLowerCase() === reqModel)
                        : urlMatches;
                    const finalList = narrowed.length === 1 ? narrowed : (urlMatches.length === 1 ? urlMatches : []);
                    if (finalList.length === 1) {
                        const p = finalList[0];
                        pushUnique(explicitProfiles, p.name);
                        if (p["secret-id"]) pushUnique(explicitKeyLabels, getSecretLabelById(p["secret-id"]));
                    }
                } else if (reqSrc && reqModel) {
                    const srcMatches = profiles.filter(p =>
                        p && String(p.api || "").trim().toLowerCase() === reqSrc
                        && String(p.model || "").trim().toLowerCase() === reqModel
                    );
                    if (srcMatches.length === 1) {
                        const p = srcMatches[0];
                        pushUnique(explicitProfiles, p.name);
                        if (p["secret-id"]) pushUnique(explicitKeyLabels, getSecretLabelById(p["secret-id"]));
                    }
                }
            }
        }
    } catch { /* ignore */ }
    return { explicitKeyLabels, explicitProfiles };
}

function captureWalletMatchHint(reqBody, category, caller, callerLabel, reqUrl = "") {
    const { explicitKeyLabels, explicitProfiles } = resolveProfileFromRequestBody(reqBody);
    const snapshotSecretState = (() => {
        const out = {};
        try {
            const state = getSecretState();
            if (state && typeof state === "object") {
                for (const [k, arr] of Object.entries(state)) {
                    if (!Array.isArray(arr)) continue;
                    const active = arr
                        .filter(e => e && e.active === true && typeof e.label === "string" && e.label.trim())
                        .map(e => e.label.trim());
                    if (active.length > 0) out[k] = active;
                }
            }
        } catch { /* ignore */ }
        return out;
    })();
    const callerNames = category !== "main"
        ? [...new Set([caller, callerLabel].map(v => String(v || "").trim()).filter(Boolean))]
        : [];
    const curWallets = loadWallets();
    const snapshotWallets = {
        activeId: curWallets.activeId,
        paused: Boolean(curWallets.paused),
        items: Array.isArray(curWallets.items) ? curWallets.items.map(w => ({ ...w })) : [],
    };
    return {
        explicitKeyLabels,
        explicitProfiles,
        callerNames,
        snapshotSecretState,
        snapshotProfile: getActiveConnectionProfileName(),
        snapshotEndpointHost: getEndpointHostFromRequest(reqBody, reqUrl),
        snapshotWallets,
    };
}

function getActiveSecretLabelsFromSnapshot(snapshotSecretState, preferredSource = "", strictSource = false) {
    const labels = [];
    if (!snapshotSecretState || typeof snapshotSecretState !== "object") return labels;
    const ctx = window.SillyTavern?.getContext?.() || {};
    const source = String(preferredSource || ctx.chatCompletionSettings?.chat_completion_source || "").toLowerCase();
    const sourceToSecretKey = {
        vertexai: "api_key_vertexai",
        makersuite: "api_key_makersuite",
        openrouter: "api_key_openrouter",
        nanogpt: "api_key_nanogpt",
        custom: "api_key_custom",
        openai: "api_key_openai",
        claude: "api_key_claude",
        deepseek: "api_key_deepseek",
        xai: "api_key_xai",
    };
    const orderedKeys = [];
    if (sourceToSecretKey[source]) orderedKeys.push(sourceToSecretKey[source]);
    const liveStSource = String(ctx.chatCompletionSettings?.chat_completion_source || "").toLowerCase();
    if (source === "nanogpt" && liveStSource === "custom" && !orderedKeys.includes("api_key_custom")) {
        orderedKeys.push("api_key_custom");
    }
    if (!strictSource || !sourceToSecretKey[source]) {
        Object.keys(snapshotSecretState).forEach(k => {
            if (!orderedKeys.includes(k)) orderedKeys.push(k);
        });
    }
    for (const sKey of orderedKeys) {
        const arr = snapshotSecretState[sKey];
        if (!Array.isArray(arr)) continue;
        for (const lbl of arr) {
            if (lbl && !labels.includes(lbl)) labels.push(lbl);
        }
    }
    return labels;
}

/**
 * 현재 API 호출에 적용할 크레딧 지갑 결정
 * - 사용자가 명시적으로 '차감 안 함(paused)' 선택 시 자동 매칭도 일시 중지
 * 1순위: 요청 본문(reqBody)에서 역추적된 명시적 API 키 라벨 / 프로필명
 * 2순위: 확장/부가 호출자명(예: 예시확장)이 지갑 연동 이름에 직접 등록된 경우
 * 3순위: 요청 시점 스냅샷(또는 현재 활성) API 키 이름(label) 매칭
 * 4순위: 요청 시점 스냅샷(또는 현재 활성) SillyTavern 연결 프로필 이름 매칭
 * 5순위: 사용자가 선택한 기본 활성 지갑
 */
function resolveTargetWalletWithReason(walletsData, preferredSource = "", walletHint = null) {
    const items = Array.isArray(walletsData?.items) ? walletsData.items : [];
    if (items.length === 0 || walletsData?.paused) return { wallet: null, matchedBy: "", matchedName: "" };

    const normSource = String(preferredSource || "").toLowerCase().trim();
    // [최적화] 각 지갑의 연동 이름·호스트를 1회만 파싱해 0~4순위 매칭 전체에서 재사용
    const prepared = items.map(w => {
        const names = parseWalletMatchNames(w?.profileName);
        const lowerSet = new Set();
        const hostSet = new Set();
        for (const n of names) {
            lowerSet.add(n.toLowerCase());
            const h = normalizeWalletEndpointHost(n);
            if (h) hostSet.add(h);
        }
        return { wallet: w, hasBinding: names.length > 0, lowerSet, hostSet };
    });
    const isSourceBoundMismatch = (entry) => {
        if (!normSource || !entry?.wallet || !entry.hasBinding) return false;
        const wBucket = inferWalletSourceBucket(entry.wallet, true);
        return Boolean(wBucket && wBucket !== normSource);
    };

    // 0. 커스텀·중계 엔드포인트 주소(호스트) 직접 매칭 (API 키를 통일해 쓰는 다중 Vercel/프록시 환경에서 최우선 구분)
    const activeHost = (walletHint && typeof walletHint.snapshotEndpointHost === "string")
        ? walletHint.snapshotEndpointHost
        : getActiveCustomEndpointHost();
    if (activeHost) {
        for (const entry of prepared) {
            if (entry.hostSet.has(activeHost)) {
                return { wallet: entry.wallet, matchedBy: "endpoint", matchedName: activeHost };
            }
        }
    }

    // 1. 요청 본문에서 직접 역추적된 키 라벨 / 프로필명 최우선 매칭
    if (walletHint) {
        const expKeys = Array.isArray(walletHint.explicitKeyLabels) ? walletHint.explicitKeyLabels : [];
        for (const lbl of expKeys) {
            const lblLower = String(lbl || "").toLowerCase();
            if (!lblLower) continue;
            for (const entry of prepared) {
                if (entry.lowerSet.has(lblLower)) {
                    return { wallet: entry.wallet, matchedBy: "reqKey", matchedName: lbl };
                }
            }
        }
        const expProfs = Array.isArray(walletHint.explicitProfiles) ? walletHint.explicitProfiles : [];
        for (const prof of expProfs) {
            const profLower = String(prof || "").toLowerCase();
            if (!profLower) continue;
            for (const entry of prepared) {
                if (entry.lowerSet.has(profLower)) {
                    return { wallet: entry.wallet, matchedBy: "reqProfile", matchedName: prof };
                }
            }
        }

        // 2. 확장/부가 호출자명 보조 지정 (지갑 연동 이름에 확장명을 직접 적어둔 경우)
        const callers = Array.isArray(walletHint.callerNames) ? walletHint.callerNames : [];
        for (const cName of callers) {
            const cLower = String(cName || "").toLowerCase();
            if (!cLower) continue;
            for (const entry of prepared) {
                if (entry.lowerSet.has(cLower)) {
                    return { wallet: entry.wallet, matchedBy: "caller", matchedName: cName };
                }
            }
        }
    }

    // 3. 요청 시점 스냅샷(또는 현재) 제공사의 활성 API 키 이름(label) 매칭
    const activeLabels = (walletHint && walletHint.snapshotSecretState)
        ? getActiveSecretLabelsFromSnapshot(walletHint.snapshotSecretState, normSource, Boolean(normSource))
        : getActiveSecretLabels(normSource, Boolean(normSource));
    if (activeLabels.length > 0) {
        for (const lbl of activeLabels) {
            const lblLower = lbl.toLowerCase();
            for (const entry of prepared) {
                if (entry.lowerSet.has(lblLower)) {
                    return { wallet: entry.wallet, matchedBy: "keyLabel", matchedName: lbl };
                }
            }
        }
    }

    // 4. 요청 시점 스냅샷(또는 현재) 연결 프로필 이름 매칭 (다른 제공사 키에 묶인 전용 지갑은 제외)
    const activeProfile = (walletHint && typeof walletHint.snapshotProfile === "string")
        ? walletHint.snapshotProfile
        : getActiveConnectionProfileName();
    if (activeProfile) {
        const lowerProf = activeProfile.toLowerCase();
        for (const entry of prepared) {
            if (entry.lowerSet.has(lowerProf)) {
                if (isSourceBoundMismatch(entry)) continue;
                return { wallet: entry.wallet, matchedBy: "profile", matchedName: activeProfile };
            }
        }
    }

    // 5. 수동 선택 활성 지갑 (키 매칭으로 다른 제공사에 묶인 전용 지갑이면 오차감 방지를 위해 건너뜀)
    if (walletsData.activeId) {
        const byId = prepared.find(e => e.wallet && e.wallet.id === walletsData.activeId);
        if (byId && !isSourceBoundMismatch(byId)) {
            return { wallet: byId.wallet, matchedBy: "manual", matchedName: "" };
        }
    }
    return { wallet: null, matchedBy: "", matchedName: "" };
}

function resolveTargetWallet(walletsData, preferredSource = "", walletHint = null) {
    return resolveTargetWalletWithReason(walletsData, preferredSource, walletHint).wallet;
}

function getJpyRate100(settings = null) {
    const raw = Number(settings?.jpyExchangeRate100 ?? getSettings()?.jpyExchangeRate100);
    return Number.isFinite(raw) && raw > 0 ? raw : 900;
}

function krwToJpy(krw, jpyRate100 = 900) {
    const r = Number.isFinite(Number(jpyRate100)) && Number(jpyRate100) > 0 ? Number(jpyRate100) : 900;
    return ((Number(krw) || 0) * 100) / r;
}

function jpyToKrw(jpy, jpyRate100 = 900) {
    const r = Number.isFinite(Number(jpyRate100)) && Number(jpyRate100) > 0 ? Number(jpyRate100) : 900;
    return ((Number(jpy) || 0) * r) / 100;
}

function fmtJpy(jpyVal) {
    const num = Number.isFinite(Number(jpyVal)) ? Number(jpyVal) : 0;
    const sign = num < 0 ? "-" : "";
    const abs = Math.abs(num);
    if (abs === 0) return "¥0";
    const r = Math.round(abs * 10) / 10;
    if (r === 0) return `${sign}<¥0.1`;
    if (r < 10) return `${sign}¥${r.toFixed(1)}`;
    return `${sign}¥${Math.round(abs).toLocaleString()}`;
}

function formatWalletAmount(amount, currency) {
    const num = Number(amount) || 0;
    if (currency === "KRW") {
        return `${Math.round(num).toLocaleString()}원`;
    }
    if (currency === "JPY") {
        const sign = num < 0 ? "-" : "";
        return `${sign}¥${Math.round(Math.abs(num)).toLocaleString()}`;
    }
    const sign = num < 0 ? "-" : "";
    return `${sign}$${Math.abs(num).toFixed(2)}`;
}

function getWalletExpiryDiffDays(expiresAt, nowDate = new Date()) {
    if (!expiresAt) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(expiresAt).trim());
    if (!m) return null;
    const exp = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
    const today = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime();
    return Math.round((exp - today) / (24 * 60 * 60 * 1000));
}

function getWalletDdayLabel(expiresAt, nowDate = new Date()) {
    const diffDays = getWalletExpiryDiffDays(expiresAt, nowDate);
    if (diffDays === null) return "";
    if (diffDays < 0) return "만료됨";
    if (diffDays === 0) return "D-Day";
    return `D-${diffDays}`;
}

function getWalletExpiryAlertDays(settings) {
    const mode = String(settings?.walletExpiryAlertDays ?? "7");
    if (mode === "off") return 0;
    if (mode === "3") return 3;
    return 7;
}

/**
 * [v3.7.2] 크레딧 만료 임박 1회 알림 (잔액 > 0일 때만, 같은 지갑·만료일·단계 중복 차단)
 */
function checkWalletExpiryAlert(wallet, settingsOverride = null, nowDate = new Date()) {
    if (!wallet || !wallet.id || !wallet.expiresAt || !window.toastr) return false;
    const bal = Number(wallet.balance) || 0;
    if (bal <= 0) return false;
    const s = settingsOverride || getSettings();
    const thresholdDays = getWalletExpiryAlertDays(s);
    if (thresholdDays <= 0) return false;
    const diffDays = getWalletExpiryDiffDays(wallet.expiresAt, nowDate);
    if (diffDays === null || diffDays < 0 || diffDays > thresholdDays) return false;

    const stage = diffDays === 0 ? "d0" : (diffDays <= 3 ? "d3" : "d7");
    const flagKey = `wexp:${wallet.id}:${wallet.expiresAt}:${stage}`;
    if (notifiedWalletFlags.has(flagKey)) return false;
    notifiedWalletFlags.add(flagKey);

    const balStr = formatWalletAmount(bal, wallet.currency);
    const whenText = diffDays === 0 ? "오늘 만료 예정" : `만료까지 ${diffDays}일(오늘 포함 ${diffDays + 1}일)`;
    window.toastr.warning(
        `${whenText} · 남은 잔액 ${balStr} (D-Day 배지를 눌러 일일 사용 목표를 확인해 보세요)`,
        `[${toastText(wallet.name)}] 크레딧 만료 임박`
    );
    return true;
}

/**
 * [v3.7.2] 지갑별 독립 소진 예상(남은 턴·잔여일) + 만료일 사용 계획 계산 (타 지갑 간섭 제거)
 */
function computeWalletForecast(wallet, allLogs, dailyStats, nowDate = new Date()) {
    if (!wallet || !wallet.id) return null;
    const currency = wallet.currency || "USD";
    const bal = Number(wallet.balance) || 0;
    const logs = Array.isArray(allLogs) ? allLogs : [];
    const stats = (dailyStats && typeof dailyStats === "object") ? dailyStats : {};

    // 1. 해당 지갑에 실제 연결된 유료 메인 호출만 사용 (메인만)
    const walletMainLogs = logs
        .filter(l => l && l.category === "main" && l.walletId === wallet.id && Number(l.walletDeducted) > 0)
        .slice(0, 20);
    const avgTurnAmount = walletMainLogs.length > 0
        ? (walletMainLogs.reduce((acc, l) => acc + Number(l.walletDeducted), 0) / walletMainLogs.length)
        : 0;
    const estTurns = (bal > 0 && avgTurnAmount > 1e-8) ? Math.floor(bal / avgTurnAmount) : null;

    // 2. 해당 지갑의 일별 차감(byWallet[wallet.id])만 사용 (메인+보조 포함 · 원래 지갑 통화)
    const wKey = safeStatKey(wallet.id, "wallet");
    const todayStart = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
    const fmtDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    let earliestWalletDate = "";
    for (const [dk, dObj] of Object.entries(stats)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dk) || !dObj?.byWallet?.[wKey]) continue;
        if ((Number(dObj.byWallet[wKey].deducted) || 0) > 0) {
            if (!earliestWalletDate || dk < earliestWalletDate) earliestWalletDate = dk;
        }
    }

    let sum7 = 0;
    let activeDays7 = 0;
    let calendarDays7 = 0;
    if (earliestWalletDate) {
        for (let i = 0; i < 7; i++) {
            const dt = new Date(todayStart.getTime() - i * 86400000);
            const dk = fmtDate(dt);
            if (dk < earliestWalletDate) continue;
            calendarDays7 += 1;
            const entry = stats[dk]?.byWallet?.[wKey];
            const ded = entry ? (Number(entry.deducted) || 0) : 0;
            if (ded > 0) {
                sum7 += ded;
                activeDays7 += 1;
            }
        }
    }
    const activeDailyAvg = activeDays7 > 0 ? (sum7 / activeDays7) : 0;
    const calendarDailyAvg = calendarDays7 > 0 ? (sum7 / calendarDays7) : 0;
    const hasReliablePace = activeDays7 >= 2 && activeDailyAvg > 1e-8;
    const estDaysActive = (bal > 0 && hasReliablePace) ? (bal / activeDailyAvg) : null;
    const estDaysCalendar = (bal > 0 && hasReliablePace && calendarDailyAvg > 1e-8) ? (bal / calendarDailyAvg) : null;

    // 3. 크레딧 만료일 사용 계획 (expiresAt 설정 시에만)
    const diffDays = getWalletExpiryDiffDays(wallet.expiresAt, nowDate);
    let expiryPlan = null;
    if (diffDays !== null) {
        const isExpired = diffDays < 0;
        const daysInclusive = isExpired ? 0 : (diffDays + 1);
        const dailyTarget = (!isExpired && daysInclusive > 0 && bal > 0) ? (bal / daysInclusive) : 0;
        let outcome = "no_balance";
        let projectedLeftover = 0;
        let earlyDepleteDays = null;
        if (isExpired) {
            outcome = "expired";
        } else if (bal <= 0) {
            outcome = "depleted";
        } else if (!hasReliablePace || calendarDailyAvg <= 1e-8) {
            outcome = "insufficient_sample";
        } else {
            const projectedSpend = calendarDailyAvg * daysInclusive;
            projectedLeftover = bal - projectedSpend;
            const eps = currency === "USD" ? 0.01 : 1;
            if (projectedLeftover > eps) {
                outcome = "leftover";
            } else if (projectedLeftover < -eps) {
                outcome = "early_deplete";
                earlyDepleteDays = Math.max(0, Math.floor(bal / calendarDailyAvg));
            } else {
                outcome = "on_time";
            }
        }
        expiryPlan = {
            expiresAt: wallet.expiresAt,
            diffDays,
            daysInclusive,
            isExpired,
            dailyTarget,
            calendarDailyAvg,
            activeDailyAvg,
            calendarDays7,
            activeDays7,
            hasReliablePace,
            outcome,
            projectedLeftover: Math.max(0, projectedLeftover),
            earlyDepleteDays,
        };
    }

    return {
        currency,
        balance: bal,
        turnSampleCount: walletMainLogs.length,
        avgTurnAmount,
        estTurns,
        activeDays7,
        calendarDays7,
        activeDailyAvg,
        calendarDailyAvg,
        hasReliablePace,
        estDaysActive,
        estDaysCalendar,
        expiryPlan,
    };
}

function getWalletAlertThresholdPct(settings) {
    const mode = settings?.walletAlertMode;
    if (mode === "off") return 0;
    if (mode === "5") return 5;
    if (mode === "custom") {
        const raw = Number(settings?.walletAlertCustomPct);
        return Number.isFinite(raw) ? Math.min(99, Math.max(1, Math.round(raw))) : 15;
    }
    return 10;
}

function checkWalletAlert(wallet, settingsOverride = null) {
    if (!wallet || !window.toastr) return;
    const s = settingsOverride || getSettings();
    checkWalletExpiryAlert(wallet, s);
    const thresholdPct = getWalletAlertThresholdPct(s);
    if (thresholdPct <= 0) return;

    const init = Number(wallet.initialAmount) || 0;
    const bal = Number(wallet.balance) || 0;
    const balStr = formatWalletAmount(bal, wallet.currency);

    if (bal <= 0) {
        const flag0 = `w0:${wallet.id}`;
        if (!notifiedWalletFlags.has(flag0)) {
            notifiedWalletFlags.add(flag0);
            notifiedWalletFlags.add(`w${thresholdPct}:${wallet.id}`);
            window.toastr.error(`잔액 ${balStr} · 실제 클라우드 콘솔에서 크레딧 소진 여부를 확인해 주세요.`, `[${toastText(wallet.name)}] 크레딧 소진`);
        }
    } else if (init > 0 && ((bal / init) * 100) <= thresholdPct) {
        const flagWarn = `w${thresholdPct}:${wallet.id}`;
        if (!notifiedWalletFlags.has(flagWarn)) {
            notifiedWalletFlags.add(flagWarn);
            const pctNow = Math.max(0, Math.round((bal / init) * 100));
            window.toastr.warning(`남은 잔액 ${balStr} (${pctNow}%) · 오차·누락 방지를 위해 실제 콘솔 잔액을 확인해 주세요.`, `[${toastText(wallet.name)}] 크레딧 부족`);
        }
    }
}

function rearmWalletAlert(wallet) {
    if (!wallet || !wallet.id) return;
    const init = Number(wallet.initialAmount) || 0;
    const bal = Number(wallet.balance) || 0;
    const pct = getWalletAlertThresholdPct(getSettings());
    if (bal > 0) notifiedWalletFlags.delete(`w0:${wallet.id}`);
    if (bal > 0 && (init <= 0 || (bal / init) * 100 > pct)) {
        for (const k of [...notifiedWalletFlags]) {
            if (k.endsWith(`:${wallet.id}`)) notifiedWalletFlags.delete(k);
        }
    }
}

function resolveWalletProviderLabel(wallet) {
    if (!wallet) return "";
    if (wallet.customProvider && String(wallet.customProvider).trim()) {
        return String(wallet.customProvider).trim();
    }
    if (wallet.lastProvider && String(wallet.lastProvider).trim()) {
        return String(wallet.lastProvider).trim();
    }
    try {
        const names = parseWalletMatchNames(wallet.profileName).map(n => n.toLowerCase());
        const secretState = getSecretState();
        if (names.length > 0 && secretState && typeof secretState === "object") {
            const bucketLabels = {
                api_key_vertexai: "Vertex AI",
                api_key_makersuite: "AI Studio",
                api_key_openrouter: "OpenRouter",
                api_key_nanogpt: "NanoGPT",
                api_key_deepseek: "DeepSeek",
                api_key_claude: "Anthropic",
                api_key_openai: "OpenAI",
                api_key_xai: "xAI",
            };
            for (const [sKey, provLabel] of Object.entries(bucketLabels)) {
                const arr = secretState[sKey];
                if (!Array.isArray(arr)) continue;
                if (arr.some(e => e && typeof e.label === "string" && names.includes(e.label.trim().toLowerCase()))) {
                    return provLabel;
                }
            }
        }
    } catch { /* ignore */ }
    return "";
}

function deductFromWallet(costUsd, costKrw, preferredSource = "", providerLabel = "", walletHint = null, jpyRate100 = null, deferAlert = false, preloadedWallets = null) {
    const wallets = preloadedWallets || loadWallets();
    let target = null;
    let walletReason = "";
    if (walletHint && walletHint.snapshotWallets) {
        // 요청 발송 시점에 선택·매칭된 지갑 ID(및 일시중지 상태)를 고정하여, 응답 대기 중 지갑 전환 시 오차감 방지
        // 대기 중 해당 지갑이 삭제된 경우 다른 지갑으로 넘기지 않고 미배정 처리
        const lockedRes = resolveTargetWalletWithReason(walletHint.snapshotWallets, preferredSource, walletHint);
        const lockedTarget = lockedRes?.wallet || null;
        walletReason = lockedRes?.reason || "";
        if (!lockedTarget || !lockedTarget.id) return { walletId: "", walletDeducted: 0, walletCurrency: "", walletReason: walletReason || "unassigned", saveOk: true, alertTarget: null };
        target = wallets.items.find(w => w.id === lockedTarget.id) || null;
        if (!target) return { walletId: "", walletDeducted: 0, walletCurrency: "", walletReason: "deleted_wallet", saveOk: true, alertTarget: null };
    } else {
        const res = resolveTargetWalletWithReason(wallets, preferredSource, walletHint);
        target = res?.wallet || null;
        walletReason = res?.reason || "";
    }
    if (!target) return { walletId: "", walletDeducted: 0, walletCurrency: "", walletReason: walletReason || (wallets.paused ? "paused" : "unassigned"), saveOk: true, alertTarget: null };

    const effectiveJpyRate = (Number(jpyRate100) > 0) ? Number(jpyRate100) : getJpyRate100();
    const deduct = target.currency === "KRW"
        ? (Number(costKrw) || 0)
        : (target.currency === "JPY" ? krwToJpy(costKrw, effectiveJpyRate) : (Number(costUsd) || 0));
    target.balance = Math.round(((Number(target.balance) || 0) - deduct) * 1e6) / 1e6;
    if (providerLabel && providerLabel !== "기본 연결") {
        target.lastProvider = providerLabel;
    }
    target.updatedAt = Date.now();
    if (!saveWallets(wallets)) return { walletId: "", walletDeducted: 0, walletCurrency: "", walletReason, walletCalibrationEpoch: 0, saveOk: false, alertTarget: null };
    if (!deferAlert) checkWalletAlert(target);
    return {
        walletId: target.id,
        walletDeducted: deduct,
        walletCurrency: target.currency || "USD",
        walletReason,
        walletCalibrationEpoch: Math.max(0, Math.floor(Number(target.calibrationEpoch) || 0)),
        saveOk: true,
        alertTarget: target,
    };
}

function loadErrorLogs() {
    try {
        return JSON.parse(localStorage.getItem(ERROR_LOGS_KEY)) || [];
    } catch {
        return [];
    }
}

function saveErrorLogs(logs) {
    try {
        localStorage.setItem(ERROR_LOGS_KEY, JSON.stringify(logs.slice(0, 30)));
    } catch { /* ignore */ }
}

function recordErrorLog(code, context, err) {
    try {
        const logs = loadErrorLogs();
        const message = err instanceof Error ? err.message : String(err ?? "Unknown error");
        const stack = err instanceof Error && err.stack
            ? err.stack.split("\n").slice(0, 4).map(s => s.trim()).join(" | ")
            : "";
        logs.unshift({
            code: String(code || "GCOST-ERR"),
            time: `${getTodayKey()} ${getTimeStr()}`,
            ts: Date.now(),
            context: String(context || ""),
            message: message.slice(0, 300),
            stack: stack.slice(0, 500),
        });
        saveErrorLogs(logs);
    } catch { /* ignore */ }
}

/**
 * 해당 오류 코드의 작업이 정상적으로 성공하면 이전 오류 기록을 자동 해소
 */
function resolveErrorCode(code) {
    try {
        const logs = loadErrorLogs();
        if (!logs.length) return;
        const filtered = logs.filter(e => e.code !== code);
        if (filtered.length === logs.length) return;
        saveErrorLogs(filtered);
        const $btn = $(".gcost-diag-btn");
        if ($btn.length) {
            if (filtered.length > 0) {
                $btn.addClass("has-error").text(`오류 확인 · ${filtered.length}`);
            } else {
                $btn.removeClass("has-error").text("오류 확인");
            }
        }
        $(".gcost-gear-btn").toggleClass("has-error-dot", filtered.length > 0);
    } catch { /* ignore */ }
}

function clearErrorLogs() {
    try {
        localStorage.removeItem(ERROR_LOGS_KEY);
    } catch { /* ignore */ }
}

function buildDiagnosticReportText() {
    const s = getSettings();
    const errors = loadErrorLogs();
    const lines = [
        `[Gemini Cost Calculator 진단 리포트]`,
        `- 버전: v${EXT_VERSION}`,
        `- 시각: ${getTodayKey()} ${getTimeStr()}`,
        `- 설정: preset=${s.preset}, intercept=${s.interceptFetch}, autoModel=${s.autoModelPricing}, autoCache=${s.autoCache}, autoBase=${s.autoBasePrompt}, rate=${s.exchangeRate}, conservative=${s.conservativeMode ? `+${normalizeConservativeMarginPct(s.conservativeMarginPct)}%` : "off"}`,
        `- 환경: ${navigator.userAgent}`,
        `- 기록된 오류: ${errors.length}건`,
    ];

    if (errors.length > 0) {
        lines.push("", "--- 오류 상세 ---");
        errors.slice(0, 15).forEach((e, i) => {
            lines.push(`${i + 1}. [${e.code}] (${e.time}) ${e.context ? `[${e.context}] ` : ""}${e.message}`);
            if (e.stack) lines.push(`   stack: ${e.stack}`);
        });
    }

    return lines.join("\n");
}

async function copyTextToClipboard(text) {
    try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch { /* fallback below */ }

    try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        return ok;
    } catch {
        return false;
    }
}

function getEffectivePresetPricing(_key, basePricing) {
    return basePricing;
}

function hasHigherTierPricing(pricing) {
    if (!pricing || typeof pricing !== "object") return false;
    const inBase = Number(pricing.inBase) || 0;
    const outBase = Number(pricing.outBase) || 0;
    const inHigh = Number(pricing.inHigh ?? inBase) || 0;
    const outHigh = Number(pricing.outHigh ?? outBase) || 0;
    return inHigh > inBase || outHigh > outBase;
}

function findPresetByKey(key, settings) {
    if (!key) return null;
    if (PRESETS[key]) return getEffectivePresetPricing(key, PRESETS[key]);
    if (HIDDEN_PRESETS[key]) return HIDDEN_PRESETS[key];
    const customs = Array.isArray(settings?.customPresets) ? settings.customPresets : [];
    const found = customs.find(c => c.id === key);
    if (found) {
        return {
            label: `${found.label} (커스텀)`,
            shortLabel: found.label,
            tierThreshold: found.tierThreshold ?? 200000,
            inBase: found.inBase,
            cacheBase: found.cacheBase,
            outBase: found.outBase,
            inHigh: found.inHigh ?? found.inBase,
            cacheHigh: found.cacheHigh ?? found.cacheBase,
            outHigh: found.outHigh ?? found.outBase,
            isCustom: true,
        };
    }
    return null;
}

function getDefaultPresetKey() {
    return "gemini-4-carbon-std";
}

/**
 * 제공사·모델별 공식 프롬프트 캐싱 최소 토큰 임계값
 * - DeepSeek: 64t
 * - Claude 5.5·5.6 / Opus 5 / Fable·Mythos 5.x: 512t | Sonnet 5 / 4.x 기본: 1,024t | Opus 4.7: 2,048t | Haiku 4.5 / Opus 4.5·4.6: 4,096t
 * - OpenAI (GPT / o-시리즈): 1,024t
 * - Gemini 2.5 계열: 2,048t | Gemini 3.x / 4 계열: 4,096t
 */
function getMinCacheTokens(modelHint = "") {
    const lower = String(modelHint || "").toLowerCase();
    if (lower.includes("deepseek")) return 64;
    if (lower.includes("claude")) {
        if (/(haiku[-_\s]*4[.\-_]?5|opus[-_\s]*4[.\-_]?[56])/.test(lower)) return 4096;
        if (/(opus[-_\s]*4[.\-_]?7|mythos[-_\s]*preview)/.test(lower)) return 2048;
        if (/(sonnet[-_\s]*5(?![.\-_]?[56]))/.test(lower)) return 1024;
        if (/((^|[^0-9])5[.\-_][56]([^0-9]|$)|opus[-_\s]*5(?![.\-_]?[0-4](?!\d))|fable[-_\s]*5|mythos[-_\s]*5)/.test(lower)) return 512;
        return 1024;
    }
    if (/\b(gpt|chatgpt|o[134])([-_\s.\d]|$)/.test(lower) || lower.includes("openai")) return 1024;
    if (lower.includes("2.5") || lower.includes("2-5")) return 2048;
    return 4096;
}

function minCacheTokensOf(o) {
    return getMinCacheTokens(`${o?.modelKey || ""} ${o?.modelLabel || ""} ${o?.rawModel || ""}`);
}

function isGeminiPresetKey(key) {
    const p = key ? (PRESETS[key] || HIDDEN_PRESETS[key]) : null;
    return Boolean(p && p.group === "gemini");
}

function normalizeProxyMultiplier(raw) {
    const num = Number(raw);
    if (!Number.isFinite(num) || num <= 0) return null;
    return Math.min(10, Math.max(0.05, Math.round(num * 1000) / 1000));
}

function getProxyMultiplier(settings, targetWallet = null) {
    const walletMult = targetWallet ? normalizeProxyMultiplier(targetWallet.proxyMultiplier) : null;
    if (walletMult !== null) return walletMult;
    const globalMult = normalizeProxyMultiplier(settings?.proxyRateMultiplier);
    return globalMult !== null ? globalMult : 1;
}

function getRegionalMultiplier(settings, isCustomPricing = false, isGeminiModel = true) {
    return (settings?.vertexRegionalMarkup && !isCustomPricing && isGeminiModel) ? 1.1 : 1;
}

function normalizeConservativeMarginPct(raw) {
    if (raw == null || String(raw).trim() === "") return 5;
    const num = Number(raw);
    if (!Number.isFinite(num)) return 5;
    return Math.min(50, Math.max(1, Math.round(num * 10) / 10));
}

function getConservativeMultiplier(settings) {
    if (!settings?.conservativeMode) return 1;
    return 1 + normalizeConservativeMarginPct(settings.conservativeMarginPct) / 100;
}

function hashShortText(str) {
    const s = String(str || "");
    if (!s) return "";
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
}

function loadLastConnectionSnapshot() {
    try {
        return JSON.parse(localStorage.getItem(LAST_CONN_STORAGE_KEY)) || null;
    } catch {
        return null;
    }
}

function saveLastConnectionSnapshot(snap) {
    try {
        if (!snap) return;
        localStorage.setItem(LAST_CONN_STORAGE_KEY, JSON.stringify(snap));
    } catch { /* ignore */ }
}

function extractFlexSignalsFromRequest(options, reqBody) {
    let requestedFlex = false;
    try {
        const bodyTier = String(
            reqBody?.service_tier
            || reqBody?.config?.service_tier
            || reqBody?.generationConfig?.service_tier
            || reqBody?.custom_include_body?.service_tier
            || ""
        ).trim().toLowerCase();
        if (bodyTier === "flex") requestedFlex = true;
        const provOnly = reqBody?.provider?.only || reqBody?.custom_include_body?.provider?.only;
        if (Array.isArray(provOnly) && provOnly.some(v => String(v || "").toLowerCase().includes("/flex"))) {
            requestedFlex = true;
        }
        if (typeof reqBody?.custom_include_body === "string" && (
            /service_tier['"]?\s*:\s*['"]?flex['"]?/i.test(reqBody.custom_include_body)
            || /google-ai-studio\/flex/i.test(reqBody.custom_include_body)
        )) {
            requestedFlex = true;
        }

        const checkHeadersObj = (hdrs) => {
            if (!hdrs) return;
            if (typeof hdrs === "string") {
                if (/x-vertex-ai-llm-shared-request-type\s*:\s*flex/i.test(hdrs)) requestedFlex = true;
                return;
            }
            if (typeof Headers !== "undefined" && hdrs instanceof Headers) {
                if (String(hdrs.get("x-vertex-ai-llm-shared-request-type") || "").toLowerCase() === "flex") {
                    requestedFlex = true;
                }
                return;
            }
            if (typeof hdrs === "object") {
                for (const [k, v] of Object.entries(hdrs)) {
                    if (String(k).toLowerCase() === "x-vertex-ai-llm-shared-request-type" && String(v).toLowerCase() === "flex") {
                        requestedFlex = true;
                    }
                }
            }
        };
        checkHeadersObj(options?.headers);
        checkHeadersObj(reqBody?.custom_include_headers);
    } catch { /* ignore */ }
    return { requestedFlex };
}

function extractTierFromPayload(data) {
    if (!data || typeof data !== "object") return { tier: "", hasTrafficType: false };
    const u = data.usageMetadata || data.usage || data.message?.usage || data.response?.usageMetadata || data.response?.usage;
    const tt = String(u?.trafficType || data.trafficType || "").trim().toUpperCase();
    if (tt) {
        if (tt.includes("FLEX")) return { tier: "flex", hasTrafficType: true };
        if (tt === "ON_DEMAND" || tt === "STANDARD") return { tier: "standard", hasTrafficType: true };
        if (tt.includes("PRIORITY")) return { tier: "priority", hasTrafficType: true };
    }
    const st = String(data.service_tier || data.response?.service_tier || "").trim().toLowerCase();
    if (st === "flex") return { tier: "flex", hasTrafficType: false };
    if (st === "standard" || st === "default") return { tier: "standard", hasTrafficType: false };
    const prov = String(data.provider || "").trim().toLowerCase();
    if (prov.includes("/flex")) return { tier: "flex", hasTrafficType: false };
    return { tier: "", hasTrafficType: false };
}

function detectCurrentStConnection(url = "", reqBody = null, settings = null, hasTrafficType = false, hasCopilotUsage = false) {
    const s = settings || getSettings();
    const uLower = String(url || "").toLowerCase();
    const isDirectExternalUrl = /^https?:\/\//i.test(uLower) && !uLower.includes("/api/backends/");
    let source = "";
    let customUrl = "";
    let vertexRegion = "";
    try {
        const ctx = window.SillyTavern?.getContext?.() || {};
        const oai = ctx.chatCompletionSettings || {};
        source = String(reqBody?.chat_completion_source || (isDirectExternalUrl ? "" : oai.chat_completion_source) || "").toLowerCase();
        const fallbackCustomUrl = (!source || source === "custom") ? oai.custom_url : "";
        customUrl = String(reqBody?.custom_url || (isDirectExternalUrl ? url : fallbackCustomUrl) || url || "").toLowerCase();
        vertexRegion = String(oai.vertexai_region || "").trim();
    } catch { /* ignore */ }

    const combinedUrl = `${customUrl} ${uLower}`;

    let provider = "기본 연결";
    let isVertex = false;
    let isAiStudio = false;
    let isOllama = false;
    let isOpenRouter = false;
    let isNanoGpt = false;
    let isCopilot = false;
    if (source === "vertexai" || combinedUrl.includes("aiplatform.googleapis.com")) {
        provider = source === "custom" ? "Vertex (직결)" : "Vertex AI";
        isVertex = true;
    } else if (source === "makersuite" || combinedUrl.includes("generativelanguage.googleapis.com")) {
        provider = source === "custom" ? "AI Studio (직결)" : "AI Studio";
        isAiStudio = true;
    } else if (source === "openrouter" || combinedUrl.includes("openrouter.ai")) {
        provider = "OpenRouter";
        isOpenRouter = true;
    } else if (source === "nanogpt" || combinedUrl.includes("nano-gpt.com")) {
        provider = "NanoGPT";
        isNanoGpt = true;
    } else if (hasCopilotUsage || source.includes("copilot") || combinedUrl.includes("githubcopilot") || combinedUrl.includes("copilot")) {
        provider = "Copilot";
        isCopilot = true;
    } else if (source.includes("ollama") || combinedUrl.includes("ollama")) {
        const isCloudOllama = combinedUrl.includes("ollama.com");
        provider = isCloudOllama ? "Ollama Cloud" : "Ollama (로컬)";
        isOllama = !isCloudOllama;
    } else if (source === "deepseek" || combinedUrl.includes("api.deepseek.com")) {
        provider = "DeepSeek";
    } else if (source === "claude" || combinedUrl.includes("api.anthropic.com")) {
        provider = "Anthropic";
    } else if (source === "openai" || combinedUrl.includes("api.openai.com")) {
        provider = "OpenAI";
    } else if (source === "custom") {
        if (hasTrafficType) {
            provider = "Vertex (중계)";
            isVertex = true;
        } else {
            provider = "프록시";
        }
    } else if (source) {
        provider = source.toUpperCase();
    }

    let regionLabel = "";
    if (s.vertexRegionalMarkup) {
        regionLabel = "리전 +10%";
    } else if (isVertex) {
        regionLabel = vertexRegion && vertexRegion.toLowerCase() !== "global" ? vertexRegion : "글로벌";
    }

    let reqSource = source;
    if (isNanoGpt) {
        reqSource = "nanogpt";
    } else if (!reqSource) {
        if (isVertex) reqSource = "vertexai";
        else if (isAiStudio) reqSource = "makersuite";
        else if (isOpenRouter) reqSource = "openrouter";
        else if (combinedUrl.includes("api.deepseek.com")) reqSource = "deepseek";
        else if (combinedUrl.includes("api.anthropic.com")) reqSource = "claude";
        else if (combinedUrl.includes("api.openai.com")) reqSource = "openai";
        else if (isCopilot) reqSource = "custom";
    }

    return { provider, regionLabel, reqSource, isVertex, isAiStudio, isOllama, isOpenRouter, isNanoGpt, isCopilot };
}

function detectActiveGeminiPlatform(settings) {
    const s = settings || getSettings();
    const conn = detectCurrentStConnection("", null, s);
    if (conn.isVertex) return "vertex";
    if (conn.isAiStudio) return "ais";

    const snap = loadLastConnectionSnapshot();
    if (snap && snap.provider) {
        if (snap.isVertex || /vertex/i.test(snap.provider)) return "vertex";
        if (/ai\s*studio|makersuite/i.test(snap.provider)) return "ais";
    }

    const wData = loadWallets();
    const targetWallet = resolveTargetWallet(wData, conn.reqSource || "");
    if (targetWallet) {
        const pt = String(targetWallet.platformType || "").trim().toLowerCase();
        if (pt === "vertex" || pt === "ais") return pt;
        const cp = String(targetWallet.customProvider || "").trim().toLowerCase();
        if (cp) {
            if (cp.includes("vertex") || cp.includes("버텍스")) return "vertex";
            if (cp.includes("ais") || cp.includes("ai studio") || cp.includes("makersuite")) return "ais";
        }
    }

    if (s.vertexRegionalMarkup) return "vertex";
    return "";
}

function resolveTierPricingDecision(settings, requestedFlex, responseTier, isCustomPricing = false, isVertex = false, isGeminiModel = true, targetWallet = null) {
    const mode = settings?.serviceTierMode || "auto";
    let isFlex = false;
    let flexStatus = "";
    if (isGeminiModel) {
        if (mode === "flex") {
            isFlex = true;
            flexStatus = responseTier === "flex" ? "verified" : "manual";
        } else if (mode === "standard") {
            isFlex = false;
            flexStatus = "";
        } else {
            if (responseTier === "flex") {
                isFlex = true;
                flexStatus = "verified";
            } else if (responseTier || isVertex) {
                isFlex = false;
                flexStatus = requestedFlex ? "rejected" : "";
            } else if (requestedFlex) {
                isFlex = true;
                flexStatus = "requested";
            }
        }
    }
    const regionalMult = isFlex ? 1 : getRegionalMultiplier(settings, isCustomPricing, isGeminiModel);
    const tierMult = isFlex ? 0.5 : 1;
    const proxyMult = getProxyMultiplier(settings, targetWallet);
    const conservativeMult = getConservativeMultiplier(settings);
    return { isFlex, flexStatus, tierMult, regionalMult, proxyMult, conservativeMult, effectiveMult: regionalMult * tierMult * proxyMult * conservativeMult };
}

function getEstimateTierState(settings, isCustomPricing = false, isGeminiModel = true, targetWallet = undefined) {
    const mode = settings?.serviceTierMode || "auto";
    let isFlex = false;
    if (isGeminiModel) {
        if (mode === "flex") {
            isFlex = true;
        } else if (mode === "auto") {
            const snap = loadLastConnectionSnapshot();
            if (snap && snap.isFlex === true) isFlex = true;
        }
    }
    let resolvedWallet = targetWallet;
    if (resolvedWallet === undefined) {
        try {
            const liveConn = detectCurrentStConnection("", null, settings, false);
            resolvedWallet = resolveTargetWallet(loadWallets(), liveConn.reqSource || "");
        } catch {
            resolvedWallet = null;
        }
    }
    const regionalMult = isFlex ? 1 : getRegionalMultiplier(settings, isCustomPricing, isGeminiModel);
    const tierMult = isFlex ? 0.5 : 1;
    const proxyMult = getProxyMultiplier(settings, resolvedWallet);
    const conservativeMult = getConservativeMultiplier(settings);
    return { isFlex, regionalMult, tierMult, proxyMult, conservativeMult, effectiveMult: regionalMult * tierMult * proxyMult * conservativeMult };
}

/**
 * 캐시 적중으로 절약된 금액(USD/KRW) 계산 (일반 입력 단가 대비 차액)
 */
function calcCacheSaved(cacheTokens, totalInput, pricing, exchangeRate, multiplier = 1) {
    if (!cacheTokens || cacheTokens <= 0 || !pricing) return { savedUsd: 0, savedKrw: 0 };
    const isHighTier = totalInput > (pricing.tierThreshold || 200000);
    const pIn = (isHighTier ? (pricing.inHigh ?? pricing.inBase ?? 0) : (pricing.inBase ?? 0)) * multiplier;
    const pCache = (isHighTier ? (pricing.cacheHigh ?? pricing.cacheBase ?? 0) : (pricing.cacheBase ?? 0)) * multiplier;
    const diff = Math.max(0, pIn - pCache);
    const savedUsd = (cacheTokens * diff) / 1_000_000;
    const savedKrw = savedUsd * (Number(exchangeRate) || 1400);
    return { savedUsd, savedKrw };
}

function calcMedianNumber(values) {
    if (!Array.isArray(values) || values.length === 0) return 0;
    const sorted = values.filter(v => Number.isFinite(v)).sort((a, b) => a - b);
    if (sorted.length === 0) return 0;
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * [v3.8.0] 이번 응답은 왜 비쌌을까? — 100% 로컬 비용 상승 원인 분석
 * - 동일 채팅방·동일 모델의 직전 유료 메인 호출 2~10건의 중앙값(기준 비용, 보수적 배율 분리)과 비교
 * - 상승률이 +35% 이상일 때만 상위 관측 원인 최대 2개를 반환 (표본 부족·정상 변동 시 null)
 */
function analyzeTurnCostSpike(targetLog, priorLogs = []) {
    if (!targetLog || typeof targetLog !== "object") return null;
    if (targetLog.category && targetLog.category !== "main") return null;
    if (targetLog.isEstimated === true) return null;
    const curSplit = splitConservativeCost(targetLog.costUsd, targetLog.costKrw, targetLog.conservativeMult || 1);
    if (!(curSplit.baseUsd > 0)) return null;

    const targetChatId = String(targetLog.chatId || "").trim();
    if (!targetChatId) return null;
    const targetModelId = String(targetLog.modelKey || targetLog.modelLabel || "").trim().toLowerCase();
    if (!targetModelId) return null;

    const matched = [];
    for (const p of (Array.isArray(priorLogs) ? priorLogs : [])) {
        if (!p || p === targetLog) continue;
        if (p.category && p.category !== "main") continue;
        if (p.isEstimated === true) continue;
        const pModelId = String(p.modelKey || p.modelLabel || "").trim().toLowerCase();
        if (pModelId !== targetModelId) continue;
        const pChatId = String(p.chatId || "").trim();
        if (pChatId !== targetChatId) continue;
        const pSplit = splitConservativeCost(p.costUsd, p.costKrw, p.conservativeMult || 1);
        if (!(pSplit.baseUsd > 0)) continue;
        matched.push({ log: p, baseUsd: pSplit.baseUsd, baseKrw: pSplit.baseKrw });
        if (matched.length >= 10) break;
    }
    if (matched.length < 2) return null;

    const medianUsd = calcMedianNumber(matched.map(m => m.baseUsd));
    const medianKrw = calcMedianNumber(matched.map(m => m.baseKrw));
    if (!(medianUsd > 0)) return null;

    const rawRiseRatio = (curSplit.baseUsd - medianUsd) / medianUsd;
    if (rawRiseRatio < 0.35 - 1e-9) return null;
    const risePct = Math.round(rawRiseRatio * 100);

    const curIn = Math.max(0, Number(targetLog.totalInput) || 0);
    const curCache = Math.max(0, Number(targetLog.cacheTokens) || 0);
    const curThink = Math.max(0, Number(targetLog.thinkTokens) || 0);
    const curOut = Math.max(0, Number(targetLog.outTokens) || 0);
    const curCachePct = curIn > 0 ? Math.round((curCache / curIn) * 100) : 0;
    const curIsHigh = targetLog.pricingTier === "high" || targetLog.isHighTier === true;

    const medIn = calcMedianNumber(matched.map(m => Math.max(0, Number(m.log.totalInput) || 0)));
    const medThink = calcMedianNumber(matched.map(m => Math.max(0, Number(m.log.thinkTokens) || 0)));
    const medOut = calcMedianNumber(matched.map(m => Math.max(0, Number(m.log.outTokens) || 0)));
    const reportedPriorCachePcts = matched
        .filter(m => classifyLogCacheStatus(m.log).isCacheReported && (Number(m.log.totalInput) || 0) > 0)
        .map(m => Math.round(((Number(m.log.cacheTokens) || 0) / Number(m.log.totalInput)) * 100));
    const medCachePct = reportedPriorCachePcts.length > 0 ? Math.round(calcMedianNumber(reportedPriorCachePcts)) : null;
    const priorHighRatio = matched.filter(m => m.log.pricingTier === "high" || m.log.isHighTier === true).length / matched.length;

    const candidates = [];
    if (curIsHigh && priorHighRatio < 0.5) {
        candidates.push({ score: 95, label: "장문 구간 진입" });
    }
    if (classifyLogCacheStatus(targetLog).isCacheReported && medCachePct !== null && medCachePct >= 25) {
        if (curCachePct === 0) {
            candidates.push({ score: 90, label: "캐시 미적중(0%)" });
        } else if (medCachePct - curCachePct >= 20) {
            candidates.push({ score: 80, label: `캐시 적중률 하락(${medCachePct}%→${curCachePct}%)` });
        }
    }
    if (curThink - medThink >= 500 && (medThink === 0 || curThink >= medThink * 1.4)) {
        candidates.push({ score: 75, label: `추론(생각) +${fmtK(Math.round(curThink - medThink))}t` });
    }
    if (curIn - medIn >= 3000 && (medIn === 0 || curIn >= medIn * 1.2)) {
        candidates.push({ score: 65, label: `입력 컨텍스트 +${fmtK(Math.round(curIn - medIn))}t` });
    }
    if (curOut - medOut >= 500 && (medOut === 0 || curOut >= medOut * 1.4)) {
        candidates.push({ score: 60, label: `출력 분량 +${fmtK(Math.round(curOut - medOut))}t` });
    }

    candidates.sort((a, b) => b.score - a.score);
    const reasons = candidates.slice(0, 2).map(c => c.label);
    if (reasons.length === 0) {
        reasons.push("토큰·단가 조건 복합 증가");
    }

    return {
        risePct,
        medianUsd,
        medianKrw,
        curBaseUsd: curSplit.baseUsd,
        curBaseKrw: curSplit.baseKrw,
        sampleCount: matched.length,
        reasons,
        modelLabel: String(targetLog.modelLabel || targetLog.modelKey || "").trim(),
        scopeLabel: "동일 채팅방",
        rerollCount: Math.max(0, Number(targetLog.rerollCount) || 0),
    };
}

/**
 * [v3.8.0] 이번 달 캐시 순절약 효과 집계 (읽기 할인 − 쓰기 추가비 · 보수적 배율 미혼합)
 */
function computeMonthlyCacheNetSavings(dailyStats, recentLogs, monthPrefix, _settings = null) {
    const stats = (dailyStats && typeof dailyStats === "object") ? dailyStats : {};
    const logs = Array.isArray(recentLogs) ? recentLogs : [];
    const prefix = String(monthPrefix || getTodayKey().slice(0, 7));

    let readSavedUsd = 0, readSavedKrw = 0;
    let writeExtraUsd = 0, writeExtraKrw = 0;
    let reportedCalls = 0, unreportedCalls = 0;
    let reportedInput = 0, cacheHitTokens = 0;
    let trackedStartDate = "";
    let hasUntrackedDays = false;
    let trackedBaseKrw = 0;

    const sortedDates = Object.keys(stats).filter(dk => dk.startsWith(prefix)).sort();
    for (const dk of sortedDates) {
        const d = stats[dk];
        if (!d || typeof d !== "object") continue;
        const cs = (d.cacheStats && typeof d.cacheStats === "object") ? d.cacheStats : null;
        const dayReported = Math.max(0, Number(cs?.reportedCalls) || 0);
        const dayUnreported = Math.max(0, Number(cs?.unreportedCalls) || 0);
        if (cs && (dayReported > 0 || dayUnreported > 0)) {
            if (!trackedStartDate) trackedStartDate = dk;
            readSavedUsd += Math.max(0, Number(cs.readSavedUsd) || 0);
            readSavedKrw += Math.max(0, Number(cs.readSavedKrw) || 0);
            writeExtraUsd += Math.max(0, Number(cs.writeExtraUsd) || 0);
            writeExtraKrw += Math.max(0, Number(cs.writeExtraKrw) || 0);
            reportedCalls += dayReported;
            unreportedCalls += dayUnreported;
            reportedInput += Math.max(0, Number(cs.reportedInput) || 0);
            cacheHitTokens += Math.max(0, Number(cs.cacheHitTokens) || 0);
            trackedBaseKrw += Math.max(0, Number(d.marginTracked ? d.baseKrw : d.krw) || 0);
        } else if ((Number(d.turns) || 0) > 0 || (Number(d.krw) || 0) > 0) {
            hasUntrackedDays = true;
        }
    }

    let avgMainTurnKrw = 0;
    const paidMainLogs = logs.filter(l =>
        l && l.category === "main"
        && !l.statsDetached
        && String(l.date || "").startsWith(prefix)
        && (Number(l.costKrw) || 0) > 0
    );
    if (paidMainLogs.length >= 1) {
        const sumBase = paidMainLogs.reduce((acc, l) => acc + splitConservativeCost(l.costUsd, l.costKrw, l.conservativeMult || 1).baseKrw, 0);
        avgMainTurnKrw = sumBase / paidMainLogs.length;
    }

    const netSavedUsd = readSavedUsd - writeExtraUsd;
    const netSavedKrw = readSavedKrw - writeExtraKrw;
    const denomKrw = trackedBaseKrw + Math.max(0, netSavedKrw);
    const savingRatePct = (denomKrw > 0 && netSavedKrw > 0)
        ? Math.min(99, Math.round((netSavedKrw / denomKrw) * 100))
        : 0;
    const extraTurns = (netSavedKrw > 0 && avgMainTurnKrw > 0)
        ? Math.floor(netSavedKrw / avgMainTurnKrw)
        : 0;

    return {
        hasData: reportedCalls > 0,
        readSavedUsd,
        readSavedKrw,
        writeExtraUsd,
        writeExtraKrw,
        netSavedUsd,
        netSavedKrw,
        savingRatePct,
        extraTurns,
        avgMainTurnKrw,
        reportedCalls,
        unreportedCalls,
        reportedInput,
        cacheHitTokens,
        trackedStartDate,
        hasUntrackedDays,
    };
}

function getLogSavedKrw(log, settings) {
    if (!log || !log.cacheTokens || log.cacheTokens <= 0) return 0;
    if (typeof log.savedKrw === "number" && Number.isFinite(log.savedKrw)) return log.savedKrw;
    const resolved = resolveModelPricing(log.modelLabel || log.modelKey || "", settings);
    const rate = log.exchangeRate || settings.exchangeRate || 1400;
    const mult = getRegionalMultiplier(settings, !resolved.matched && (settings.preset === "custom" || Boolean(findPresetByKey(settings.preset, settings)?.isCustom)));
    return calcCacheSaved(log.cacheTokens, log.totalInput || 0, resolved.pricing, rate, mult).savedKrw;
}

function formatElapsedMs(ms) {
    if (!Number.isFinite(ms) || ms < 0) return "";
    const sec = Math.round(ms / 1000);
    if (sec < 60) return `${sec}초`;
    const min = Math.floor(sec / 60);
    const remSec = sec % 60;
    if (min < 60) return remSec > 0 ? `${min}분 ${remSec}초` : `${min}분`;
    const hr = Math.floor(min / 60);
    const remMin = min % 60;
    return remMin > 0 ? `${hr}시간 ${remMin}분` : `${hr}시간`;
}

/**
 * 로그의 타임스탬프(ms) 추출 (구버전 로그 호환: ts → id 앞자리 → date+time 폴백)
 */
function getLogTimestamp(log) {
    if (!log) return 0;
    if (typeof log.ts === "number" && Number.isFinite(log.ts) && log.ts > 0) return log.ts;
    if (typeof log.id === "string") {
        const prefix = parseInt(log.id.split("_")[0], 10);
        if (Number.isFinite(prefix) && prefix > 1_600_000_000_000) return prefix;
    }
    if (log.date && log.time) {
        const parsed = Date.parse(`${log.date}T${log.time}:00`);
        if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    return 0;
}

function getSettings() {
    if (!extension_settings[MODULE_NAME]) {
        const defKey = getDefaultPresetKey();
        const { label, shortLabel, group, provider, platforms, platformNote, compareSubNote, ...pricing } = PRESETS[defKey];
        extension_settings[MODULE_NAME] = { ...DEFAULT_SETTINGS, preset: defKey, ...pricing, customPresets: [] };
    }
    const merged = Object.assign({}, DEFAULT_SETTINGS, extension_settings[MODULE_NAME]);
    if (!Array.isArray(merged.customPresets)) merged.customPresets = [];
    if (merged.preset !== "custom" && !findPresetByKey(merged.preset, merged)) {
        const defKey = getDefaultPresetKey();
        const { label, shortLabel, group, provider, platforms, platformNote, compareSubNote, ...pricing } = PRESETS[defKey];
        Object.assign(merged, { preset: defKey, ...pricing });
        extension_settings[MODULE_NAME] = merged;
    }
    if (merged.preset && PRESETS[merged.preset]) {
        const { label, shortLabel, group, provider, platforms, platformNote, compareSubNote, ...effPricing } = getEffectivePresetPricing(merged.preset, PRESETS[merged.preset]);
        Object.assign(merged, effPricing);
    }
    // 레거시 autoCache: false 저장값으로 API 실측 usage/OpenRouter 청구액이 영구 무시되는 현상 방지
    merged.autoCache = true;
    return merged;
}

function syncDarkThemeInputs(root = document, isDark = document.body.classList.contains("gcost-theme-dark")) {
    const scope = root && typeof root.querySelectorAll === "function" ? root : document;
    const fields = scope.querySelectorAll(".gcost-modal input.gcost-mset-input, .gcost-modal select.gcost-mset-select, .gcost-modal select.gcost-wallet-select");
    for (const el of fields) {
        if (isDark) {
            el.style.setProperty("background", "#151921", "important");
            el.style.setProperty("background-color", "#151921", "important");
            el.style.setProperty("background-image", "none", "important");
            el.style.setProperty("color", "#e5eaf2", "important");
            el.style.setProperty("-webkit-text-fill-color", "#e5eaf2", "important");
            el.style.setProperty("border", "1px solid rgba(148, 163, 184, 0.28)", "important");
            el.style.setProperty("box-shadow", "inset 0 0 0 100px #151921", "important");
            el.style.setProperty("filter", "none", "important");
            el.style.setProperty("backdrop-filter", "none", "important");
            el.style.setProperty("opacity", "1", "important");
            el.style.setProperty("color-scheme", "dark", "important");
        } else {
            ["background", "background-color", "background-image", "color", "-webkit-text-fill-color", "border", "box-shadow", "filter", "backdrop-filter", "opacity", "color-scheme"].forEach(prop => {
                el.style.removeProperty(prop);
            });
        }
    }
}

function resolveEffectiveDarkTheme(settings) {
    const mode = settings?.theme || "auto";
    if (mode === "dark") return true;
    if (mode === "light") return false;
    try {
        const bg = window.getComputedStyle?.(document.body)?.backgroundColor || "";
        const m = bg.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
        if (m) {
            const alpha = m[4] !== undefined ? parseFloat(m[4]) : 1;
            if (alpha > 0.1) {
                const lum = (0.2126 * Number(m[1])) + (0.7152 * Number(m[2])) + (0.0722 * Number(m[3]));
                return lum < 128;
            }
        }
    } catch { /* ignore */ }
    return Boolean(window.matchMedia?.("(prefers-color-scheme: dark)")?.matches);
}

function applyThemeClass(settings) {
    const isDark = resolveEffectiveDarkTheme(settings);
    document.body.classList.toggle("gcost-theme-dark", isDark);
    syncDarkThemeInputs(document, isDark);
}

function updateSettings(partial) {
    extension_settings[MODULE_NAME] = Object.assign(getSettings(), partial);
    if ("theme" in partial) applyThemeClass(extension_settings[MODULE_NAME]);
    saveSettingsDebounced();
}

/**
 * 요청/응답의 모델 문자열로부터 자동으로 단가 프리셋 매칭
 */
function getActiveStModelName() {
    try {
        const oai = window.SillyTavern?.getContext?.()?.chatCompletionSettings;
        if (!oai) return "";
        const src = String(oai.chat_completion_source || "").toLowerCase();
        const bySource = {
            custom: oai.custom_model,
            vertexai: oai.vertexai_model,
            makersuite: oai.google_model,
            claude: oai.claude_model,
            openai: oai.openai_model,
            openrouter: oai.openrouter_model,
            deepseek: oai.deepseek_model,
            ai21: oai.ai21_model,
            mistralai: oai.mistralai_model,
            cohere: oai.cohere_model,
            perplexity: oai.perplexity_model,
            groq: oai.groq_model,
            nanogpt: oai.nanogpt_model,
            xai: oai.xai_model,
        };
        if (src) {
            const picked = Object.prototype.hasOwnProperty.call(bySource, src) ? bySource[src] : oai[`${src}_model`];
            return typeof picked === "string" ? picked.trim() : "";
        }
        for (const v of [oai.custom_model, oai.vertexai_model, oai.google_model, oai.claude_model, oai.openai_model, oai.openrouter_model]) {
            if (typeof v === "string" && v.trim()) return v.trim();
        }
    } catch { /* ignore */ }
    return "";
}

function resolveModelPricing(modelName, settings, connInfo = null) {
    const raw = String(modelName || "").trim();
    const lower = raw.toLowerCase();

    if (settings.autoModelPricing && lower) {
        // 1순위: 사용자가 커스텀 프리셋에 지정한 자동 인식 키워드 매칭
        const customs = Array.isArray(settings.customPresets) ? settings.customPresets : [];
        for (const c of customs) {
            if (!c || !c.keywords) continue;
            const kws = String(c.keywords).split(",").map(k => k.trim().toLowerCase()).filter(Boolean);
            if (kws.some(kw => lower.includes(kw))) {
                return {
                    key: c.id,
                    shortLabel: c.label,
                    pricing: {
                        tierThreshold: c.tierThreshold ?? 200000,
                        inBase: c.inBase, cacheBase: c.cacheBase, outBase: c.outBase,
                        inHigh: c.inHigh ?? c.inBase, cacheHigh: c.cacheHigh ?? c.cacheBase, outHigh: c.outHigh ?? c.outBase,
                    },
                    matched: true,
                    isCustom: true,
                    isGemini: false,
                };
            }
        }

        // 2순위: 내장 Gemini 9종 (음성·이미지·실시간·임베딩 파생 모델 및 타사 브랜드명 오매칭 방지)
        const isNonTextDerivative = /(?:^|[-_.\/:])(image|imagen|tts|audio|realtime|embedding|embed|live|transcribe|whisper|moderation)(?:$|[-_.\/:])/i.test(lower);
        const isOtherVendorBrand = lower.includes("claude") || lower.includes("anthropic") || lower.includes("gpt") || lower.includes("openai") || lower.includes("deepseek") || lower.includes("glm") || lower.includes("mimo") || lower.includes("gemma") || lower.includes("qwen") || lower.includes("llama") || lower.includes("mistral") || lower.includes("grok") || lower.includes("kimi") || lower.includes("minimax") || lower.includes("command") || lower.includes("sonar") || lower.includes("phi") || lower.includes("nemotron") || lower.includes("olmo") || lower.includes("hermes") || /\byi\b|[-_]yi[-_.]/.test(lower);
        if (!isNonTextDerivative) {
        if (!isOtherVendorBrand && lower.includes("carbon")) {
            const key = "gemini-4-carbon-std";
            const eff = getEffectivePresetPricing(key, PRESETS[key]);
            return { key, shortLabel: eff.shortLabel, pricing: eff, matched: true, isGemini: true };
        }
        if (!isOtherVendorBrand && lower.includes("argon")) {
            const key = "gemini-4-argon";
            const eff = getEffectivePresetPricing(key, PRESETS[key]);
            return { key, shortLabel: eff.shortLabel, pricing: eff, matched: true, isGemini: true };
        }
        if (!isOtherVendorBrand && lower.includes("hydrogen")) {
            return { key: "gemini-4-hydrogen", shortLabel: PRESETS["gemini-4-hydrogen"].shortLabel, pricing: PRESETS["gemini-4-hydrogen"], matched: true, isGemini: true };
        }
        if (!isOtherVendorBrand && lower.includes("helium")) {
            return { key: "gemini-helium", shortLabel: PRESETS["gemini-helium"].shortLabel, pricing: PRESETS["gemini-helium"], matched: true, isGemini: true };
        }
        if (!isOtherVendorBrand && lower.includes("neon")) {
            return { key: "gemini-4-neon", shortLabel: PRESETS["gemini-4-neon"].shortLabel, pricing: PRESETS["gemini-4-neon"], matched: true, isGemini: true };
        }
        if (!isOtherVendorBrand && /(^|[^0-9])3[.-]8([^0-9]|$)/.test(lower)) {
            const eff = getEffectivePresetPricing("gemini-3.8-flash", PRESETS["gemini-3.8-flash"]);
            return { key: "gemini-3.8-flash", shortLabel: eff.shortLabel, pricing: eff, matched: true, isGemini: true };
        }
        if (!isOtherVendorBrand && (lower.includes("3.1-flash-lite") || lower.includes("3.1_flash_lite") || lower.includes("3-1-flash-lite") || (/(^|[^0-9])3[.-]1([^0-9]|$)/.test(lower) && lower.includes("lite")))) {
            return { key: "gemini-3.1-flash-lite", shortLabel: PRESETS["gemini-3.1-flash-lite"].shortLabel, pricing: PRESETS["gemini-3.1-flash-lite"], matched: true, isGemini: true };
        }
        if (!isOtherVendorBrand && (/(^|[^0-9])3[.-]5([^0-9]|$)/.test(lower) && (lower.includes("flash-lite") || lower.includes("flash_lite") || lower.includes("lite")))) {
            return { key: "gemini-3.5-flash-lite", shortLabel: PRESETS["gemini-3.5-flash-lite"].shortLabel, pricing: PRESETS["gemini-3.5-flash-lite"], matched: true, isGemini: true };
        }
        if (!isOtherVendorBrand && (lower.includes("3.1-pro") || lower.includes("3.1_pro"))) {
            return { key: "gemini-3.1-pro", shortLabel: PRESETS["gemini-3.1-pro"].shortLabel, pricing: PRESETS["gemini-3.1-pro"], matched: true, isGemini: true };
        }
        if (!isOtherVendorBrand && !lower.includes("lite") && !lower.includes("image") && !lower.includes("tts") && (lower.includes("2.5-flash") || lower.includes("2.5_flash") || lower.includes("2-5-flash"))) {
            const p = HIDDEN_PRESETS["gemini-2.5-flash"];
            return { key: "gemini-2.5-flash", shortLabel: p.shortLabel, pricing: p, matched: true, isGemini: true };
        }

        // 3순위: 내장 타사 최신 모델 12종 + 숨김 경량/특수 모델 (Claude · GPT · DeepSeek · GLM · MiMo · Gemma)
        if (lower.includes("opus") && (lower.includes("5.6") || lower.includes("5-6") || lower.includes("5.5") || lower.includes("5-5"))) {
            const p = PRESETS["claude-opus-5.5"];
            const is56 = lower.includes("5.6") || lower.includes("5-6");
            return { key: "claude-opus-5.5", shortLabel: is56 ? "Opus 5.6" : "Opus 5.5", pricing: p, matched: true, isGemini: false };
        }
        if (lower.includes("sonnet") && (lower.includes("5.6") || lower.includes("5-6") || lower.includes("5.5") || lower.includes("5-5"))) {
            const p = PRESETS["claude-sonnet-5.5"];
            const is56 = lower.includes("5.6") || lower.includes("5-6");
            return { key: "claude-sonnet-5.5", shortLabel: is56 ? "Sonnet 5.6" : "Sonnet 5.5", pricing: p, matched: true, isGemini: false };
        }
        if (lower.includes("haiku") && (lower.includes("5.5") || lower.includes("5-5"))) {
            const p = HIDDEN_PRESETS["claude-haiku-5-5"];
            return { key: "claude-haiku-5-5", shortLabel: p.shortLabel, pricing: p, matched: true, isGemini: false };
        }
        if (lower.includes("fable") && (lower.includes("5.2") || lower.includes("5-2"))) {
            const p = HIDDEN_PRESETS["claude-fable-5-2"];
            return { key: "claude-fable-5-2", shortLabel: p.shortLabel, pricing: p, matched: true, isGemini: false };
        }
        if (lower.includes("astra") && (/(^|[^0-9])6[.-][23]([^0-9]|$)/.test(lower) || (lower.includes("gpt") && !/(^|[^0-9])[0-5]([^0-9]|$)/.test(lower)))) {
            const p = PRESETS["gpt-6.2-astra"];
            const is63 = lower.includes("6.3") || lower.includes("6-3");
            return { key: "gpt-6.2-astra", shortLabel: is63 ? "GPT-6.3 Astra" : "GPT-6.2 Astra", pricing: p, matched: true, isGemini: false };
        }
        if (/\bsol\b|[-_.]sol\b|6[.-][12][-_.]?sol/.test(lower) && (lower.includes("gpt") || lower.includes("6.2") || lower.includes("6.1") || lower.includes("6-2") || lower.includes("6-1"))) {
            const p = PRESETS["gpt-6.2-sol"];
            return { key: "gpt-6.2-sol", shortLabel: p.shortLabel, pricing: p, matched: true, isGemini: false };
        }
        if (/\bterra\b|[-_.]terra\b/.test(lower) && (lower.includes("gpt") || lower.includes("6.1") || lower.includes("6-1"))) {
            const p = HIDDEN_PRESETS["gpt-6.1-terra"];
            return { key: "gpt-6.1-terra", shortLabel: p.shortLabel, pricing: p, matched: true, isGemini: false };
        }
        if (/\bluna\b|[-_.]luna\b/.test(lower) && (lower.includes("gpt-6") || lower.includes("gpt_6") || /(^|[^0-9.])6([.-]0)?[-_.]?luna/.test(lower))) {
            const p = HIDDEN_PRESETS["gpt-6-luna"];
            return { key: "gpt-6-luna", shortLabel: p.shortLabel, pricing: p, matched: true, isGemini: false };
        }
        if (lower.includes("deepseek")) {
            if (lower.includes("flash") || lower.includes("v4-f") || lower.includes("v4.1") || lower.includes("v4-1")) {
                const p = PRESETS["deepseek-v4.1-flash"];
                return { key: "deepseek-v4.1-flash", shortLabel: p.shortLabel, pricing: p, matched: true, isGemini: false };
            }
            if (lower.includes("v4") || ((lower.includes("pro") || lower.includes("reasoner")) && !/(v[0-35-9]|r[0-9]|2\.5|3\.[0-9])/.test(lower))) {
                const p = PRESETS["deepseek-v4-pro"];
                return { key: "deepseek-v4-pro", shortLabel: p.shortLabel, pricing: p, matched: true, isGemini: false };
            }
        }
        if (lower.includes("glm")) {
            if (lower.includes("flashx")) {
                const p = HIDDEN_PRESETS["glm-5.3-flashx"];
                return { key: "glm-5.3-flashx", shortLabel: p.shortLabel, pricing: p, matched: true, isGemini: false };
            }
            if (lower.includes("flash")) {
                const p = PRESETS["glm-5.3-flash"];
                return { key: "glm-5.3-flash", shortLabel: p.shortLabel, pricing: p, matched: true, isGemini: false };
            }
            if (lower.includes("5.4") || lower.includes("5-4") || lower.includes("5.3") || lower.includes("5-3") || lower.includes("5.2") || lower.includes("5-2")) {
                const p = PRESETS["glm-5.4"];
                return { key: "glm-5.4", shortLabel: p.shortLabel, pricing: p, matched: true, isGemini: false };
            }
        }
        if (lower.includes("mimo") && /(^|[^0-9])2[.-]6([^0-9]|$)/.test(lower)) {
            if (lower.includes("ultraspeed")) {
                const p = HIDDEN_PRESETS["mimo-v2.6-pro-ultraspeed"];
                return { key: "mimo-v2.6-pro-ultraspeed", shortLabel: p.shortLabel, pricing: p, matched: true, isGemini: false };
            }
            if (lower.includes("flash")) {
                const p = PRESETS["mimo-v2.6-flash"];
                return { key: "mimo-v2.6-flash", shortLabel: p.shortLabel, pricing: p, matched: true, isGemini: false };
            }
            const p = PRESETS["mimo-v2.6-pro"];
            return { key: "mimo-v2.6-pro", shortLabel: p.shortLabel, pricing: p, matched: true, isGemini: false };
        }
        if (lower.includes("gemma")) {
            const isFreeGemma = Boolean(connInfo?.isAiStudio) || Boolean(connInfo?.isOllama) || lower.includes(":free");
            const gKey = isFreeGemma ? "gemma-ais" : "gemma-paid";
            const p = PRESETS[gKey];
            return { key: gKey, shortLabel: p.shortLabel, pricing: p, matched: true, isGemini: false };
        }
        }
    }

    const activePresetObj = findPresetByKey(settings.preset, settings);
    const fallbackLabel = raw
        || (settings.preset === "custom" ? (settings.customName?.trim() || "직접 입력") : activePresetObj?.shortLabel)
        || "Custom";
    return {
        key: settings.preset || "custom",
        shortLabel: fallbackLabel.length > 22 ? fallbackLabel.slice(0, 22) + "…" : fallbackLabel,
        pricing: settings,
        matched: false,
        isCustom: settings.preset === "custom" || Boolean(activePresetObj?.isCustom),
        isGemini: isGeminiPresetKey(settings.preset),
    };
}

function calcTurnCostUsd(normalInput, cacheTokens, outTokens, thinkTokens, totalInput, pricing, multiplier = 1, cacheWriteTokens = 0) {
    const safeTot = Math.max(0, Number(totalInput) || 0);
    const safeNorm = Math.max(0, Number(normalInput) || 0);
    const safeCache = Math.max(0, Number(cacheTokens) || 0);
    const safeCacheWrite = Math.max(0, Number(cacheWriteTokens) || 0);
    const safeOut = Math.max(0, Number(outTokens) || 0);
    const safeThink = Math.max(0, Number(thinkTokens) || 0);
    const safeMult = Number.isFinite(Number(multiplier)) && Number(multiplier) >= 0 ? Number(multiplier) : 1;
    const safePrice = (v) => {
        const n = Number(v);
        return Number.isFinite(n) && n >= 0 ? n : 0;
    };
    const isHighTier = safeTot > (pricing?.tierThreshold || 200000);
    const pIn = safePrice(isHighTier ? (pricing?.inHigh ?? pricing?.inBase) : pricing?.inBase) * safeMult;
    const pCache = safePrice(isHighTier ? (pricing?.cacheHigh ?? pricing?.cacheBase) : pricing?.cacheBase) * safeMult;
    const pOut = safePrice(isHighTier ? (pricing?.outHigh ?? pricing?.outBase) : pricing?.outBase) * safeMult;

    const thinkCostUsd = (safeThink * pOut) / 1_000_000;
    // 캐시 쓰기(Claude 5.5 · GPT-6 등)는 기본 입력 단가의 1.25배 (캐시 쓰기 토큰이 0이면 기존과 완전히 동일)
    const costUsd = ((safeNorm * pIn) + (safeCache * pCache) + (safeCacheWrite * pIn * 1.25) + ((safeOut + safeThink) * pOut)) / 1_000_000;
    return { costUsd, thinkCostUsd, isHighTier };
}

/**
 * 일별·월별 통계 기록 (카테고리별 + 모델별 + 호출 출처별 분리 집계)
 */
function getCurrentChatId() {
    try {
        const ctx = window.SillyTavern?.getContext?.() || {};
        if (ctx.chatId) return String(ctx.chatId);
    } catch { /* ignore */ }
    return "";
}

const FORBIDDEN_STAT_KEYS = new Set(["__proto__", "constructor", "prototype", "toString", "valueOf"]);
function safeStatKey(raw, fallback = "Unknown") {
    const k = String(raw || "").trim() || fallback;
    return FORBIDDEN_STAT_KEYS.has(k) ? `_${k}` : k;
}

/**
 * [v3.7.1] GCC 최종 반영액을 기준 비용 + 보수적 여유분으로 정밀 분리 (base + margin === total 보장)
 */
function splitConservativeCost(costUsd, costKrw, conservativeMult = 1) {
    const totalUsd = Math.max(0, Number(costUsd) || 0);
    const totalKrw = Math.max(0, Number(costKrw) || 0);
    const mult = (Number(conservativeMult) > 1 && Number.isFinite(Number(conservativeMult)))
        ? Number(conservativeMult)
        : 1;
    if (mult <= 1 || totalUsd <= 0) {
        return { baseUsd: totalUsd, baseKrw: totalKrw, marginUsd: 0, marginKrw: 0 };
    }
    const baseUsd = totalUsd / mult;
    const baseKrw = totalKrw / mult;
    const marginUsd = Math.max(0, totalUsd - baseUsd);
    const marginKrw = Math.max(0, totalKrw - baseKrw);
    return { baseUsd, baseKrw, marginUsd, marginKrw };
}

/**
 * [v3.7.1] 캐시 쓰기(1.25x)로 인한 추가 비용(+0.25x) 산출 (보수적 배율 미혼합)
 */
function calcCacheWriteExtra(cacheWriteTokens, totalInput, pricing, rate, baseMult = 1) {
    const wt = Math.max(0, Number(cacheWriteTokens) || 0);
    if (wt <= 0 || !pricing) return { writeExtraUsd: 0, writeExtraKrw: 0 };
    const threshold = Number(pricing.tierThreshold) || 200000;
    const isHigh = Number(totalInput) > threshold;
    const inRate = isHigh ? (pricing.inHigh ?? pricing.inBase ?? 0) : (pricing.inBase ?? 0);
    const mult = (Number(baseMult) > 0 && Number.isFinite(Number(baseMult))) ? Number(baseMult) : 1;
    const writeExtraUsd = (wt / 1_000_000) * inRate * 0.25 * mult;
    const writeExtraKrw = writeExtraUsd * (Number(rate) || 1400);
    return { writeExtraUsd, writeExtraKrw };
}

function recordApiUsage({ id = "", category, caller, callerLabel, modelKey, modelLabel, rawModel = "", chatId = "", cacheReported = true, costUsd, costKrw, thinkCostUsd = 0, thinkCostKrw = 0, savedUsd = 0, savedKrw = 0, writeExtraUsd = 0, writeExtraKrw = 0, normalInput, cacheTokens, cacheWriteTokens = 0, outTokens, thinkTokens, isHighTier = false, isEstimated, costSource = "", reqSource = "", providerLabel = "", walletHint = null, exchangeRate, jpyRate100 = null, isFlex = false, flexStatus = "", regionalMult = 1, proxyMult = 1, conservativeMult = 1, genType = "", prefixHash = "", configSig = "" }) {
    const prevStatsRead = readRawStorage(STATS_STORAGE_KEY);
    const prevWalletsRead = readRawStorage(WALLETS_STORAGE_KEY);
    const prevLogsRead = readRawStorage(RECENT_LOGS_KEY);
    if (!prevStatsRead.ok || !prevWalletsRead.ok || !prevLogsRead.ok) {
        const failedLabel = !prevStatsRead.ok ? "일별 통계" : (!prevWalletsRead.ok ? "크레딧 지갑" : "최근 로그");
        const failedErr = prevStatsRead.err || prevWalletsRead.err || prevLogsRead.err;
        handleStorageReadError(failedLabel, failedErr);
        return false;
    }
    const parsedStats = parseJsonStorageStrict(prevStatsRead.value, "object");
    const parsedWallets = parseJsonStorageStrict(prevWalletsRead.value, "wallets");
    const parsedLogs = parseJsonStorageStrict(prevLogsRead.value, "array");
    if (!parsedStats.ok || !parsedWallets.ok || !parsedLogs.ok) {
        if (!parsedStats.ok) preserveCorruptStorageRaw(STATS_STORAGE_KEY, prevStatsRead.value);
        if (!parsedWallets.ok) preserveCorruptStorageRaw(WALLETS_STORAGE_KEY, prevWalletsRead.value);
        if (!parsedLogs.ok) preserveCorruptStorageRaw(RECENT_LOGS_KEY, prevLogsRead.value);
        const corruptLabel = !parsedStats.ok ? "일별 통계" : (!parsedWallets.ok ? "크레딧 지갑" : "최근 로그");
        const corruptErr = parsedStats.err || parsedWallets.err || parsedLogs.err;
        handleStorageCorruptError(corruptLabel, corruptErr);
        return false;
    }
    const stats = parsedStats.value;
    const today = getTodayKey();
    const hasOwn = Object.prototype.hasOwnProperty;

    if (!hasOwn.call(stats, today) || !stats[today]) {
        stats[today] = {
            usd: 0, krw: 0, turns: 0,
            thinkUsd: 0, thinkKrw: 0, thinkTokens: 0,
            baseUsd: 0, baseKrw: 0, marginUsd: 0, marginKrw: 0, marginTracked: true,
            byCategory: {},
            byModel: {},
            byCaller: {},
            byWallet: {},
            cacheStats: { reportedCalls: 0, unreportedCalls: 0, reportedInput: 0, cacheHitTokens: 0, cacheWriteTokens: 0, readSavedUsd: 0, readSavedKrw: 0, writeExtraUsd: 0, writeExtraKrw: 0 },
            rerollUsd: 0, rerollKrw: 0, rerollCount: 0,
        };
    }

    const day = stats[today];
    const cleanConsMult = Number(conservativeMult) > 0 ? Number(conservativeMult) : 1;
    const { baseUsd, baseKrw, marginUsd, marginKrw } = splitConservativeCost(costUsd, costKrw, cleanConsMult);
    const totalIn = (Number(normalInput) || 0) + (Number(cacheTokens) || 0) + (Number(cacheWriteTokens) || 0);
    const cacheInfo = classifyLogCacheStatus({
        totalInput: totalIn,
        cacheTokens: Number(cacheTokens) || 0,
        isEstimated: Boolean(isEstimated),
        cacheReported: cacheReported !== false,
        modelKey: modelKey || "",
        modelLabel: modelLabel || "",
        rawModel: rawModel || "",
        costSource: costSource || "",
    });
    const isRerollCall = genType === "regenerate" || genType === "swipe";

    day.usd += costUsd;
    day.krw += costKrw;
    day.turns += 1;
    day.thinkUsd = (day.thinkUsd || 0) + (thinkCostUsd || 0);
    day.thinkKrw = (day.thinkKrw || 0) + (thinkCostKrw || 0);
    day.thinkTokens = (day.thinkTokens || 0) + (thinkTokens || 0);
    day.baseUsd = (day.baseUsd || 0) + baseUsd;
    day.baseKrw = (day.baseKrw || 0) + baseKrw;
    day.marginUsd = (day.marginUsd || 0) + marginUsd;
    day.marginKrw = (day.marginKrw || 0) + marginKrw;
    day.marginTracked = true;

    if (!day.cacheStats || typeof day.cacheStats !== "object") {
        day.cacheStats = { reportedCalls: 0, unreportedCalls: 0, reportedInput: 0, cacheHitTokens: 0, cacheWriteTokens: 0, readSavedUsd: 0, readSavedKrw: 0, writeExtraUsd: 0, writeExtraKrw: 0 };
    }
    if (cacheInfo.isCacheReported) {
        day.cacheStats.reportedCalls = (day.cacheStats.reportedCalls || 0) + 1;
        day.cacheStats.reportedInput = (day.cacheStats.reportedInput || 0) + totalIn;
        day.cacheStats.cacheHitTokens = (day.cacheStats.cacheHitTokens || 0) + (Number(cacheTokens) || 0);
        day.cacheStats.cacheWriteTokens = (day.cacheStats.cacheWriteTokens || 0) + (Number(cacheWriteTokens) || 0);
        day.cacheStats.readSavedUsd = (day.cacheStats.readSavedUsd || 0) + (Number(savedUsd) || 0);
        day.cacheStats.readSavedKrw = (day.cacheStats.readSavedKrw || 0) + (Number(savedKrw) || 0);
        day.cacheStats.writeExtraUsd = (day.cacheStats.writeExtraUsd || 0) + (Number(writeExtraUsd) || 0);
        day.cacheStats.writeExtraKrw = (day.cacheStats.writeExtraKrw || 0) + (Number(writeExtraKrw) || 0);
    } else if (cacheInfo.cacheStatus === "unreported") {
        day.cacheStats.unreportedCalls = (day.cacheStats.unreportedCalls || 0) + 1;
    }

    if (isRerollCall) {
        day.rerollUsd = (day.rerollUsd || 0) + (Number(costUsd) || 0);
        day.rerollKrw = (day.rerollKrw || 0) + (Number(costKrw) || 0);
        day.rerollCount = (day.rerollCount || 0) + 1;
    }

    const catKey = safeStatKey(category, "aux");
    if (!day.byCategory) day.byCategory = {};
    if (!hasOwn.call(day.byCategory, catKey)) day.byCategory[catKey] = { usd: 0, krw: 0, calls: 0 };
    day.byCategory[catKey].usd += costUsd;
    day.byCategory[catKey].krw += costKrw;
    day.byCategory[catKey].calls += 1;

    const mKey = safeStatKey(modelLabel || modelKey, "Unknown");
    if (!day.byModel) day.byModel = {};
    if (!hasOwn.call(day.byModel, mKey)) day.byModel[mKey] = { usd: 0, krw: 0, calls: 0 };
    day.byModel[mKey].usd += costUsd;
    day.byModel[mKey].krw += costKrw;
    day.byModel[mKey].calls += 1;

    const cKey = safeStatKey(callerLabel || (category === "main" ? "메인 채팅" : (caller || CATEGORY_LABELS[category] || "부가기능")), "부가기능");
    if (!day.byCaller) day.byCaller = {};
    if (!hasOwn.call(day.byCaller, cKey)) day.byCaller[cKey] = { usd: 0, krw: 0, calls: 0, category };
    else day.byCaller[cKey].category = category;
    day.byCaller[cKey].usd += costUsd;
    day.byCaller[cKey].krw += costKrw;
    day.byCaller[cKey].calls += 1;

    let walletId = "";
    let walletDeducted = 0;
    let walletCurrency = "";
    let walletReason = "";
    let alertTarget = null;
    try {
        // 크레딧 지갑 자동 차감 (요청 본문 역추적 → 확장명 지정 → 요청 시점 키 라벨/프로필 → 요청 시점 활성 지갑)
        const preloadedWallets = parsedWallets.value;
        const wRes = deductFromWallet(costUsd, costKrw, reqSource, providerLabel, walletHint, jpyRate100, true, preloadedWallets);
        walletId = wRes.walletId;
        walletDeducted = wRes.walletDeducted;
        walletCurrency = wRes.walletCurrency || "";
        walletReason = wRes.walletReason || "";
        alertTarget = wRes.alertTarget;
        if (wRes.saveOk === false) {
            return false;
        }

        if (walletId && walletDeducted > 0) {
            if (!day.byWallet || typeof day.byWallet !== "object") day.byWallet = {};
            const wKey = safeStatKey(walletId, "wallet");
            if (!hasOwn.call(day.byWallet, wKey)) {
                day.byWallet[wKey] = { deducted: 0, currency: walletCurrency || "USD", calls: 0 };
            }
            day.byWallet[wKey].deducted = Math.round(((Number(day.byWallet[wKey].deducted) || 0) + walletDeducted) * 1e6) / 1e6;
            day.byWallet[wKey].currency = walletCurrency || day.byWallet[wKey].currency || "USD";
            day.byWallet[wKey].calls = (day.byWallet[wKey].calls || 0) + 1;
        }

        if (!saveDailyStats(stats)) {
            if (walletId) restoreRawStorage(WALLETS_STORAGE_KEY, prevWalletsRead);
            return false;
        }

        const logs = parsedLogs.value;
        logs.unshift({
            id: String(id || "").trim() || `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            ts: Date.now(),
            date: today,
            time: getTimeStr(),
            chatId: category === "main" ? (chatId || getCurrentChatId()) : "",
            category,
            caller: caller || category,
            callerLabel: cKey,
            modelKey: modelKey || "",
            modelLabel: mKey,
            rawModel: String(rawModel || "").trim().slice(0, 120),
            costUsd,
            costKrw,
            baseCostUsd: baseUsd,
            baseCostKrw: baseKrw,
            marginUsd,
            marginKrw,
            statsV371: true,
            walletStatsTracked: Boolean(walletId && walletDeducted > 0),
            thinkCostUsd: thinkCostUsd || 0,
            thinkCostKrw: thinkCostKrw || 0,
            savedUsd: savedUsd || 0,
            savedKrw: savedKrw || 0,
            writeExtraUsd: Number(writeExtraUsd) || 0,
            writeExtraKrw: Number(writeExtraKrw) || 0,
            walletId,
            walletDeducted,
            ...(walletCurrency ? { walletCurrency } : {}),
            ...(walletReason ? { walletReason } : {}),
            ...(walletId ? { walletCalibrationEpoch: Math.max(0, Math.floor(Number(wRes.walletCalibrationEpoch) || 0)) } : {}),
            exchangeRate: exchangeRate || getSettings().exchangeRate,
            jpyRate100: (Number(jpyRate100) > 0) ? Number(jpyRate100) : getJpyRate100(),
            totalInput: totalIn,
            cacheTokens,
            cacheWriteTokens: cacheWriteTokens || 0,
            outTokens,
            thinkTokens,
            pricingTier: isHighTier ? "high" : "base",
            isEstimated,
            cacheReported: cacheReported !== false,
            costSource: costSource || "",
            isFlex: Boolean(isFlex),
            flexStatus: flexStatus || "",
            regionalMult: Number(regionalMult) > 0 ? Number(regionalMult) : 1,
            proxyMult: Number(proxyMult) > 0 ? Number(proxyMult) : 1,
            conservativeMult: cleanConsMult,
            ...(genType ? { genType } : {}),
            prefixHash: prefixHash || "",
            configSig: configSig || "",
        });
        if (!saveRecentLogs(logs)) {
            if (walletId) restoreRawStorage(WALLETS_STORAGE_KEY, prevWalletsRead);
            restoreRawStorage(STATS_STORAGE_KEY, prevStatsRead);
            return false;
        }
    } catch (err) {
        restoreRawStorage(WALLETS_STORAGE_KEY, prevWalletsRead);
        restoreRawStorage(STATS_STORAGE_KEY, prevStatsRead);
        handleStorageSaveError("사용 기록", err);
        return false;
    }

    storageReadWarned = false;
    storageQuotaWarned = false;
    storageCorruptWarned = false;

    try {
        if (alertTarget) checkWalletAlert(alertTarget);
        checkBudgetAlerts(stats, today);
        checkLongContextTierAlert({
            category,
            modelKey,
            modelLabel: modelLabel || rawModel || "",
            totalInput: (normalInput || 0) + (cacheTokens || 0) + (cacheWriteTokens || 0),
            chatId: chatId || getCurrentChatId(),
            isEstimated,
        });
    } catch (alertErr) {
        try { recordErrorLog("GCOST-ALERT", "지갑·예산 알림", alertErr); } catch { /* ignore */ }
    }

    // [v2.3.0] 캐시 풀 미스(0%) 실시간 알림 (사용자가 ⚙ 확장 설정에서 켠 경우에만)
    try {
        const curS = getSettings();
        const totalIn = (normalInput || 0) + (cacheTokens || 0) + (cacheWriteTokens || 0);
        const minTok = getMinCacheTokens(`${modelKey || ""} ${modelLabel || ""} ${rawModel || ""}`);
        if (curS.notifyCacheMiss && window.toastr && category === "main" && isEstimated === false && cacheReported !== false && totalIn >= minTok && (cacheTokens || 0) === 0) {
            toastr.warning(
                `입력 ${fmtK(totalIn)}t 전액 일반 과금 (약 ${Math.round(costKrw).toLocaleString()}원)`,
                "이번 턴 캐시 미적중 (0%)"
            );
        }
        // [v3.4.3] 미등록 모델 첫 감지 시 세션당 1회 안내 토스트
        if (costSource === "fallback" && isEstimated === false && window.toastr) {
            const displayModel = String(rawModel || modelLabel || "").trim();
            const unkKey = displayModel.toLowerCase();
            if (unkKey && !warnedUnknownModels.has(unkKey)) {
                warnedUnknownModels.add(unkKey);
                const basePresetObj = findPresetByKey(curS.preset, curS);
                const basePresetLabel = curS.preset === "custom"
                    ? (curS.customName?.trim() || "직접 입력")
                    : (basePresetObj?.shortLabel || "기본 프리셋");
                toastr.warning(
                    `「${toastText(displayModel)}」 모델은 단가가 등록되어 있지 않아 현재 선택된 ${toastText(basePresetLabel)} 단가로 임시 계산했어요. [전체 내역]의 +단가 버튼으로 직접 등록할 수 있어요.`,
                    "미등록 모델 안내",
                    { timeOut: 7000 }
                );
            }
        }
    } catch { /* ignore */ }
    return true;
}

/**
 * 일일 · 월간 예산 도달(80% / 100%) 시 1회성 경고 토스트 알림
 */
function getBudgetCurrency(settings = null) {
    const c = String((settings || getSettings())?.budgetCurrency || "KRW").toUpperCase();
    return (c === "USD" || c === "JPY") ? c : "KRW";
}

function formatBudgetAmountText(val, currency) {
    const num = Math.max(0, Number(val) || 0);
    if (currency === "USD") {
        const clean = Math.round(num * 100) / 100;
        return `$${Number.isInteger(clean) ? clean.toLocaleString() : clean.toFixed(2)}`;
    }
    if (currency === "JPY") {
        return `¥${Math.round(num).toLocaleString()}`;
    }
    return `${Math.round(num).toLocaleString()}원`;
}

function getBudgetState(period, stats, today, settings = null) {
    const s = settings || getSettings();
    const currency = getBudgetCurrency(s);
    const limit = currency === "USD"
        ? Math.max(0, Number(period === "daily" ? s.dailyBudgetUsd : s.monthlyBudgetUsd) || 0)
        : (currency === "JPY"
            ? Math.max(0, Number(period === "daily" ? s.dailyBudgetJpy : s.monthlyBudgetJpy) || 0)
            : Math.max(0, Number(period === "daily" ? s.dailyBudgetKrw : s.monthlyBudgetKrw) || 0));

    let spentKrw = 0;
    let spentUsd = 0;
    if (period === "daily") {
        spentKrw = Number(stats?.[today]?.krw) || 0;
        spentUsd = Number(stats?.[today]?.usd) || 0;
    } else {
        const monthPrefix = String(today || "").slice(0, 7);
        Object.entries(stats || {}).forEach(([k, v]) => {
            if (k.startsWith(monthPrefix)) {
                spentKrw += Number(v?.krw) || 0;
                spentUsd += Number(v?.usd) || 0;
            }
        });
    }

    const spent = currency === "USD"
        ? spentUsd
        : (currency === "JPY" ? krwToJpy(spentKrw, getJpyRate100(s)) : spentKrw);
    const pct = limit > 0 ? (spent / limit) * 100 : 0;
    return {
        currency,
        limit,
        spent,
        pct,
        spentText: currency === "USD" ? `$${spent.toFixed(2)}` : formatBudgetAmountText(spent, currency),
        limitText: formatBudgetAmountText(limit, currency),
    };
}

const warnedLongTierStages = new Set();

/**
 * [v3.7.3] 장문 단가 구간(200k · 272k · 100k) 진입 사전 안내 계산
 * - 실제 장문 단가 상승(inHigh > inBase 또는 outHigh > outBase)이 있는 모델에서만 반환
 * - 현재 컨텍스트 대비 남은 토큰과 기본 구간 vs 장문 구간 진입 시 1턴 예상 비용을 산출
 */
function computeLongContextTierNotice(runningContext, nextAvgOut, settings, pricing, mult = 1, opts = {}) {
    if (!hasHigherTierPricing(pricing)) return null;

    const threshold = Math.max(1, Math.round(Number(pricing.tierThreshold) || 200000));
    const currentTokens = Math.max(0, Math.round(Number(runningContext) || 0));
    const nextTokens = Number.isFinite(Number(opts?.nextTokens))
        ? Math.max(0, Math.round(Number(opts.nextTokens)))
        : currentTokens;
    const remainingTokens = Math.max(0, threshold - currentTokens);
    const pct = currentTokens > threshold
        ? Math.round((currentTokens / threshold) * 100)
        : Math.floor((currentTokens * 100) / threshold);
    const willEnterNextTurn = currentTokens <= threshold && nextTokens > threshold;
    const status = currentTokens > threshold
        ? "entered"
        : ((currentTokens * 100 >= threshold * 80 || willEnterNextTurn) ? "imminent" : "safe");

    const cachePct = Math.min(100, Math.max(0, Number(settings?.cacheRate) || 0));
    const estOut = Math.max(1, Math.round(Number(nextAvgOut) || 500));
    const exRate = Math.max(1, Number(settings?.exchangeRate) || 1400);
    const safeMult = (Number.isFinite(Number(mult)) && Number(mult) > 0) ? Number(mult) : 1;

    // [v3.7.3 QA-D] 두 금액(baseTurn vs highTurn)과 증가율(diffPct)을 동일 경계/동일 컨텍스트 기준으로 100% 통일
    // - 진입 전: 임계 직전(threshold) 기본 단가 vs 임계 직후(threshold+1) 장문 단가 비교
    // - 진입 후: 현재 컨텍스트(currentTokens)의 기본 단가 가정 vs 장문 단가 비교
    const baseCtx = status === "entered" ? currentTokens : threshold;
    const baseCache = Math.floor(baseCtx * (cachePct / 100));
    const baseNorm = Math.max(0, baseCtx - baseCache);
    const baseTurnUsd = calcTurnCostUsd(baseNorm, baseCache, estOut, 0, Math.min(baseCtx, threshold), pricing, safeMult).costUsd;

    const highCtx = status === "entered" ? currentTokens : (threshold + 1);
    const highCache = Math.floor(highCtx * (cachePct / 100));
    const highNorm = Math.max(0, highCtx - highCache);
    const highTurnUsd = calcTurnCostUsd(highNorm, highCache, estOut, 0, highCtx, pricing, safeMult).costUsd;

    const diffPct = baseTurnUsd > 0 ? Math.max(0, Math.round(((highTurnUsd - baseTurnUsd) / baseTurnUsd) * 100)) : 0;

    return {
        threshold,
        currentTokens,
        nextTokens,
        willEnterNextTurn,
        remainingTokens,
        pct,
        status,
        baseTurnUsd,
        baseTurnKrw: baseTurnUsd * exRate,
        highTurnUsd,
        highTurnKrw: highTurnUsd * exRate,
        diffPct,
        modelLabel: String(opts?.modelLabel || pricing.shortLabel || pricing.label || "").trim(),
        isMeasured: Boolean(opts?.isMeasured),
        basisLabel: opts?.isMeasured ? "실측 모델 기준" : "선택 프리셋 기준 · 추정",
    };
}

function checkLongContextTierAlert(record, settingsOverride = null) {
    try {
        if (!record || record.category !== "main") return false;
        const s = settingsOverride || getSettings();
        const mode = String(s?.tierAlertPct ?? "off");
        if (mode !== "80" && mode !== "90") return false;
        const alertPct = Number(mode);
        const totalIn = Math.max(0, Math.round(Number(record.totalInput) || 0));
        if (totalIn <= 0) return false;

        const presetObj = record.modelKey ? findPresetByKey(record.modelKey, s) : null;
        const pricing = presetObj || s;
        if (!hasHigherTierPricing(pricing)) return false;

        const threshold = Math.max(1, Math.round(Number(pricing.tierThreshold) || 200000));
        // [v3.7.3 QA-C] 반올림 조기 발송 방지: 실제 입력 × 100 >= 임계값 × 비율로 정확히 판정
        if (totalIn * 100 < threshold * alertPct) return false;
        const pct = totalIn > threshold
            ? Math.round((totalIn / threshold) * 100)
            : Math.floor((totalIn * 100) / threshold);

        const stage = totalIn > threshold ? "entered" : `imminent_${alertPct}`;
        const chatKey = String(record.chatId || "global");
        const modelId = String(record.modelKey || record.modelLabel || s.preset || "model").toLowerCase();
        const dedupeKey = `${chatKey}|${modelId}|${stage}`;
        if (warnedLongTierStages.has(dedupeKey)) return false;
        warnedLongTierStages.add(dedupeKey);

        if (window.toastr) {
            const mLabel = toastText(record.modelLabel || pricing.shortLabel || "현재 모델");
            const basisNote = record.isEstimated ? "추정" : "실측";
            if (stage === "entered") {
                window.toastr.warning(
                    `${mLabel} 입력이 ${fmtK(totalIn)}t로 장문 구간(${fmtK(threshold)}+)에 진입했어요 (${basisNote} 기준).`,
                    "장문 단가 구간 진입",
                    { timeOut: 6500 }
                );
            } else {
                const remain = Math.max(0, threshold - totalIn);
                window.toastr.info(
                    `${mLabel} 장문 구간(${fmtK(threshold)})까지 약 ${fmtK(remain)}t 남았어요 (${pct}% · ${basisNote} 기준).`,
                    "장문 단가 진입 임박",
                    { timeOut: 6500 }
                );
            }
        }
        return true;
    } catch {
        return false;
    }
}

function checkBudgetAlerts(stats, today, settingsOverride = null) {
    if (!window.toastr) return;
    const s = settingsOverride || getSettings();
    const bCur = getBudgetCurrency(s);
    const rawDailyLimit = bCur === "USD" ? s.dailyBudgetUsd : (bCur === "JPY" ? s.dailyBudgetJpy : s.dailyBudgetKrw);
    const rawMonthlyLimit = bCur === "USD" ? s.monthlyBudgetUsd : (bCur === "JPY" ? s.monthlyBudgetJpy : s.monthlyBudgetKrw);
    if ((Number(rawDailyLimit) || 0) <= 0 && (Number(rawMonthlyLimit) || 0) <= 0) return;

    const daily = (Number(rawDailyLimit) || 0) > 0 ? getBudgetState("daily", stats, today, s) : { limit: 0 };
    const monthly = (Number(rawMonthlyLimit) || 0) > 0 ? getBudgetState("monthly", stats, today, s) : { limit: 0 };
    if (daily.limit <= 0 && monthly.limit <= 0) return;

    if (daily.limit > 0) {
        const flag100 = `d100:${today}`;
        const flag80 = `d80:${today}`;
        if (daily.pct >= 100 && !notifiedBudgetFlags.has(flag100)) {
            notifiedBudgetFlags.add(flag100);
            notifiedBudgetFlags.add(flag80);
            window.toastr.error(`${daily.spentText} / ${daily.limitText}`, "오늘 예산 초과");
        } else if (daily.pct >= 80 && !notifiedBudgetFlags.has(flag80)) {
            notifiedBudgetFlags.add(flag80);
            window.toastr.warning(`${daily.spentText} / ${daily.limitText}`, `오늘 예산 ${Math.round(daily.pct)}% 도달`);
        }
    }

    if (monthly.limit > 0) {
        const monthPrefix = String(today || "").slice(0, 7);
        const flag100 = `m100:${monthPrefix}`;
        const flag80 = `m80:${monthPrefix}`;
        if (monthly.pct >= 100 && !notifiedBudgetFlags.has(flag100)) {
            notifiedBudgetFlags.add(flag100);
            notifiedBudgetFlags.add(flag80);
            window.toastr.error(`${monthly.spentText} / ${monthly.limitText}`, "이번 달 예산 초과");
        } else if (monthly.pct >= 80 && !notifiedBudgetFlags.has(flag80)) {
            notifiedBudgetFlags.add(flag80);
            window.toastr.warning(`${monthly.spentText} / ${monthly.limitText}`, `이번 달 예산 ${Math.round(monthly.pct)}% 도달`);
        }
    }
}

/**
 * [v3.7.1] 지갑 보정 입력창 기본값 포맷 (USD 00.XX, KRW/JPY 정수 · 수동 입력은 소수 6자리까지 허용)
 */
function formatWalletCalibrationDefault(balance, currency = "USD") {
    const clean = Math.round((Number(balance) || 0) * 1e6) / 1e6;
    if (currency === "KRW" || currency === "JPY") {
        return String(Math.round(clean));
    }
    return clean.toFixed(2);
}

/**
 * [v3.7.1] 보정 모달 잔액·차이 표시 포맷 (USD $00.XX, KRW/JPY 정수)
 */
function formatWalletCalibrationDisplay(amount, currency = "USD") {
    const clean = Math.round((Number(amount) || 0) * 1e6) / 1e6;
    if (currency === "KRW") return `${Math.round(clean).toLocaleString()}원`;
    if (currency === "JPY") return `¥${Math.round(clean).toLocaleString()}`;
    return `$${clean.toFixed(2)}`;
}

/**
 * [v3.6.5 QA-03] 삭제 확인창용 정밀 금액 표기 (소액 $0.0001 / ¥24.5 등 0으로 뭉개짐 방지)
 */
function formatPreciseWalletAmount(amount, currency = "USD") {
    const clean = Math.round((Number(amount) || 0) * 1e6) / 1e6;
    const abs = Math.abs(clean);
    const sign = clean < 0 ? "-" : "";
    if (currency === "KRW") {
        if (abs > 0 && abs < 1) return `${sign}1원 미만`;
        if (Number.isInteger(clean)) return `${clean.toLocaleString()}원`;
        return `${clean.toLocaleString(undefined, { maximumFractionDigits: 2 })}원`;
    }
    if (currency === "JPY") {
        if (abs > 0 && abs < 1) return `${sign}¥1 미만`;
        if (Number.isInteger(clean)) return `${sign}¥${abs.toLocaleString()}`;
        return `${sign}¥${abs.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
    }
    if (abs > 0 && abs < 0.01) {
        return `${sign}$${abs.toFixed(6).replace(/0+$/, "").replace(/\.$/, "")}`;
    }
    const fixed2 = Number(abs.toFixed(2));
    if (Math.abs(abs - fixed2) > 1e-7) {
        return `${sign}$${abs.toFixed(6).replace(/0+$/, "").replace(/\.$/, "")}`;
    }
    return `${sign}$${abs.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * [v3.6.5] 최근 로그 삭제 확인창 문구 생성 (통계 차감 + 지갑 환급/잔액 변화 사전 안내)
 */
function buildDeleteLogConfirmMessage(log, wallets = []) {
    const lines = ["이 호출 로그를 삭제할까요?"];
    if (log && typeof log === "object") {
        if (log.date && !log.statsDetached) {
            const rawKrw = Number(log.costKrw) || 0;
            const krwLabel = (rawKrw > 0 && Math.round(rawKrw) === 0)
                ? "1원 미만"
                : `${Math.round(rawKrw).toLocaleString()}원`;
            lines.push(`• ${log.date} 일별 통계에서 ${krwLabel} 차감`);
        } else if (log.statsDetached) {
            lines.push("• 이미 통계에서 분리된 기록이라 일별 통계는 바뀌지 않아요.");
        }
        const delta = Number(log.walletDeducted) || 0;
        const wallet = (log.walletId && delta !== 0 && Array.isArray(wallets))
            ? wallets.find(w => w && w.id === log.walletId)
            : null;
        if (wallet) {
            const prevBal = Number(wallet.balance) || 0;
            const nextBal = Math.round((prevBal + delta) * 1e6) / 1e6;
            const prevStr = formatPreciseWalletAmount(prevBal, wallet.currency);
            const nextStr = formatPreciseWalletAmount(nextBal, wallet.currency);
            if (delta > 0) {
                lines.push(`• [${wallet.name}] 지갑에 ${formatPreciseWalletAmount(delta, wallet.currency)} 환급 (${prevStr} → ${nextStr})`);
            } else {
                lines.push(`• [${wallet.name}] 지갑에서 ${formatPreciseWalletAmount(Math.abs(delta), wallet.currency)} 차감 (${prevStr} → ${nextStr})`);
            }
        }
    }
    return lines.join("\n");
}

const CALIBRATION_REASONS = ["", "계산 차이·누락", "청구 지연", "다른 기기·앱 사용", "환율·기타"];
const LEGACY_CALIBRATION_REASONS = ["청구 반영 대기", "다른 환경 사용", "모름"];
const ALL_VALID_CALIBRATION_REASONS = [...CALIBRATION_REASONS, ...LEGACY_CALIBRATION_REASONS];
const MAX_CALIBRATION_HISTORY = 30;

/**
 * [v3.7.0] 호출 로그와 연결 지갑의 보정 기준 번호(calibrationEpoch) 관계 판별 (차감액 0 여부와 무관)
 * - "none": 지갑 미연결 / 지갑 삭제됨
 * - "current": 최근 절대 보정 이후 기록 (또는 보정 이력 없는 지갑)
 * - "before_calibration": 최근 절대 보정 이전에 기록된 로그
 * - "legacy_unknown": 보정 기준 번호가 없는 구버전 로그 + 이미 보정된 지갑
 */
function classifyLogWalletCalibrationEpoch(log, wallet) {
    if (!log || typeof log !== "object" || !wallet || typeof wallet !== "object") return "none";
    if (!log.walletId || log.walletId !== wallet.id) return "none";
    const walletEpoch = Math.max(0, Math.floor(Number(wallet.calibrationEpoch) || 0));
    if (typeof log.walletCalibrationEpoch === "number" && Number.isFinite(log.walletCalibrationEpoch)) {
        const logEpoch = Math.max(0, Math.floor(log.walletCalibrationEpoch));
        return logEpoch < walletEpoch ? "before_calibration" : "current";
    }
    return walletEpoch > 0 ? "legacy_unknown" : "current";
}

/**
 * [v3.7.0] 삭제 환급용: 호출 로그와 연결 지갑의 보정 관계 판별 (차감액 0이면 환급 대상 없음 → "none")
 */
function classifyLogWalletCalibrationRelation(log, wallet) {
    const epochRel = classifyLogWalletCalibrationEpoch(log, wallet);
    if (epochRel === "none") return "none";
    const delta = Number(log.walletDeducted) || 0;
    if (delta === 0) return "none";
    return epochRel;
}

/**
 * [v3.7.0] 지갑 절대 잔액 보정 실행 + 보정 기준 번호(calibrationEpoch) 증가 + 보정 이력(최대 30건) 저장
 * - 충전(+topup)과 엄격 분리, 오차율 단정·자동 배율 변경 없음
 */
function applyWalletCalibration(walletId, nextBalance, reason = "", opts = {}) {
    if (!walletId || !Number.isFinite(Number(nextBalance))) return { ok: false, error: "invalid_input" };
    const prevWRead = readRawStorage(WALLETS_STORAGE_KEY);
    if (!prevWRead.ok) {
        return { ok: false, error: "read_failed", err: prevWRead.err };
    }
    const parsedW = parseJsonStorageStrict(prevWRead.value, "wallets");
    if (!parsedW.ok) {
        preserveCorruptStorageRaw(WALLETS_STORAGE_KEY, prevWRead.value);
        return { ok: false, error: "corrupt", err: parsedW.err };
    }
    const wData = parsedW.value;
    const target = wData.items.find(w => w && w.id === walletId);
    if (!target) return { ok: false, error: "not_found" };

    const prevBalMicro = Math.round((Number(target.balance) || 0) * 1e6);
    const prevBal = prevBalMicro / 1e6;
    if (opts.expectedBeforeBalance !== undefined) {
        const expectedMicro = Math.round(Number(opts.expectedBeforeBalance) * 1e6);
        if (prevBalMicro !== expectedMicro) {
            return { ok: false, conflict: true, currentBalance: prevBal, wallet: target };
        }
    }

    const cleanNext = Math.round(Number(nextBalance) * 1e6) / 1e6;
    const diff = Math.round((cleanNext - prevBal) * 1e6) / 1e6;
    const nextEpoch = Math.max(0, Math.floor(Number(target.calibrationEpoch) || 0)) + 1;
    const curSettings = getSettings();
    const consMult = getConservativeMultiplier(curSettings);
    const cleanReason = ALL_VALID_CALIBRATION_REASONS.includes(reason) ? reason : "";
    const entry = {
        id: `cal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        ts: Date.now(),
        date: getTodayKey(),
        time: getTimeStr(),
        currency: target.currency || "USD",
        beforeBalance: prevBal,
        afterBalance: cleanNext,
        diff,
        conservativeMult: consMult,
        reason: cleanReason,
        epoch: nextEpoch,
    };

    const prevHistory = Array.isArray(target.calibrationHistory) ? target.calibrationHistory.slice() : [];
    target.balance = cleanNext;
    if (cleanNext > (Number(target.initialAmount) || 0)) target.initialAmount = cleanNext;
    target.calibrationEpoch = nextEpoch;
    target.calibrationHistory = [entry, ...prevHistory].slice(0, MAX_CALIBRATION_HISTORY);
    target.updatedAt = Date.now();

    if (!saveWallets(wData)) {
        return { ok: false, error: "save_failed" };
    }
    try { rearmWalletAlert(target); } catch { /* ignore */ }
    return { ok: true, wallet: target, entry };
}

/**
 * [v3.7.1] 잘못 기록된 보정 이력 1건 삭제 (현재 잔액·calibrationEpoch는 유지)
 */
function deleteWalletCalibrationEntry(walletId, entryId) {
    if (!walletId || !entryId) return { ok: false, error: "invalid_input" };
    const prevWRead = readRawStorage(WALLETS_STORAGE_KEY);
    if (!prevWRead.ok) return { ok: false, error: "read_failed", err: prevWRead.err };
    const parsedW = parseJsonStorageStrict(prevWRead.value, "wallets");
    if (!parsedW.ok) {
        preserveCorruptStorageRaw(WALLETS_STORAGE_KEY, prevWRead.value);
        return { ok: false, error: "corrupt", err: parsedW.err };
    }
    const wData = parsedW.value;
    const target = wData.items.find(w => w && w.id === walletId);
    if (!target) return { ok: false, error: "not_found" };
    const prevList = Array.isArray(target.calibrationHistory) ? target.calibrationHistory : [];
    const nextList = prevList.filter(h => h && h.id !== entryId);
    if (nextList.length === prevList.length) return { ok: false, error: "entry_not_found" };
    target.calibrationHistory = nextList;
    target.updatedAt = Date.now();
    if (!saveWallets(wData)) return { ok: false, error: "save_failed" };
    return { ok: true, wallet: target };
}

/**
 * 최근 로그 개별 삭제 + 해당 날짜 일별 통계에서 정확히 차감 (opts.refundWallet=false 시 통계만 정리)
 */
function deleteRecentLogByIndex(idx, preloadedLogs = null, opts = {}) {
    const prevLogsRead = readRawStorage(RECENT_LOGS_KEY);
    if (!prevLogsRead.ok) {
        handleStorageReadError("최근 로그", prevLogsRead.err);
        return false;
    }
    const parsedLogs = Array.isArray(preloadedLogs)
        ? { ok: true, value: preloadedLogs }
        : parseJsonStorageStrict(prevLogsRead.value, "array");
    if (!parsedLogs.ok) {
        preserveCorruptStorageRaw(RECENT_LOGS_KEY, prevLogsRead.value);
        handleStorageCorruptError("최근 로그", parsedLogs.err);
        return false;
    }
    const logs = parsedLogs.value;
    if (idx < 0 || idx >= logs.length) return false;
    const targetLog = logs[idx];

    const allowWalletRefund = opts?.refundWallet !== false;
    const expectedWalletState = opts?.expectedWalletState || null;
    const needWalletRefund = allowWalletRefund && Boolean(targetLog?.walletId && Number(targetLog?.walletDeducted));
    const needWalletCheck = needWalletRefund || Boolean(allowWalletRefund && expectedWalletState && targetLog?.walletId);
    const needStatsAdjust = Boolean(targetLog && targetLog.date && !targetLog.statsDetached);

    const prevWalletsRead = needWalletCheck ? readRawStorage(WALLETS_STORAGE_KEY) : { ok: true, value: null };
    const prevStatsRead = needStatsAdjust ? readRawStorage(STATS_STORAGE_KEY) : { ok: true, value: null };
    if (!prevWalletsRead.ok || !prevStatsRead.ok) {
        const failedLabel = !prevWalletsRead.ok ? "크레딧 지갑" : "일별 통계";
        handleStorageReadError(failedLabel, !prevWalletsRead.ok ? prevWalletsRead.err : prevStatsRead.err);
        return false;
    }
    const parsedWallets = needWalletCheck ? parseJsonStorageStrict(prevWalletsRead.value, "wallets") : { ok: true, value: null };
    const parsedStats = needStatsAdjust ? parseJsonStorageStrict(prevStatsRead.value, "object") : { ok: true, value: null };
    if (!parsedWallets.ok || !parsedStats.ok) {
        if (!parsedWallets.ok) preserveCorruptStorageRaw(WALLETS_STORAGE_KEY, prevWalletsRead.value);
        if (!parsedStats.ok) preserveCorruptStorageRaw(STATS_STORAGE_KEY, prevStatsRead.value);
        handleStorageCorruptError(!parsedWallets.ok ? "크레딧 지갑" : "일별 통계", !parsedWallets.ok ? parsedWallets.err : parsedStats.err);
        return false;
    }

    if (allowWalletRefund && expectedWalletState) {
        const freshWallet = (parsedWallets.value && Array.isArray(parsedWallets.value.items) && targetLog?.walletId)
            ? parsedWallets.value.items.find(w => w && w.id === targetLog.walletId) || null
            : null;
        const freshRelation = classifyLogWalletCalibrationRelation(targetLog, freshWallet);
        const freshEpoch = freshWallet ? Math.max(0, Math.floor(Number(freshWallet.calibrationEpoch) || 0)) : 0;
        const freshDeductedMicro = Math.round((Number(targetLog?.walletDeducted) || 0) * 1e6);
        const expDeductedMicro = Math.round((Number(expectedWalletState.walletDeducted) || 0) * 1e6);
        const walletChanged = String(targetLog?.walletId || "") !== String(expectedWalletState.walletId || "")
            || freshDeductedMicro !== expDeductedMicro
            || freshEpoch !== Math.max(0, Math.floor(Number(expectedWalletState.walletEpoch) || 0))
            || freshRelation !== expectedWalletState.relation;
        if (walletChanged) {
            opts.conflictInfo = { log: targetLog, wallet: freshWallet, relation: freshRelation };
            return false;
        }
    }

    const [removed] = logs.splice(idx, 1);
    if (!saveRecentLogs(logs)) {
        logs.splice(idx, 0, removed);
        return false;
    }

    let walletUpdated = false;
    if (needWalletRefund) {
        const wData = parsedWallets.value;
        const wTarget = wData.items.find(w => w.id === removed.walletId);
        if (wTarget) {
            const delta = Number(removed.walletDeducted) || 0;
            wTarget.balance = Math.round(((Number(wTarget.balance) || 0) + delta) * 1e6) / 1e6;
            wTarget.updatedAt = Date.now();
            if (!saveWallets(wData)) {
                logs.splice(idx, 0, removed);
                restoreRawStorage(RECENT_LOGS_KEY, prevLogsRead);
                return false;
            }
            walletUpdated = true;
            try {
                if (delta < 0) checkWalletAlert(wTarget);
                else rearmWalletAlert(wTarget);
            } catch { /* ignore */ }
        }
    }

    if (needStatsAdjust) {
        const stats = parsedStats.value;
        const day = stats[removed.date];
        if (day) {
            day.usd = Math.max(0, (day.usd || 0) - (removed.costUsd || 0));
            day.krw = Math.max(0, (day.krw || 0) - (removed.costKrw || 0));
            day.turns = Math.max(0, (day.turns || 0) - 1);
            day.thinkUsd = Math.max(0, (day.thinkUsd || 0) - (removed.thinkCostUsd || 0));
            day.thinkKrw = Math.max(0, (day.thinkKrw || 0) - (removed.thinkCostKrw || 0));
            day.thinkTokens = Math.max(0, (day.thinkTokens || 0) - (removed.thinkTokens || 0));
            if (removed.statsV371) {
                day.baseUsd = Math.max(0, (day.baseUsd || 0) - (removed.baseCostUsd || 0));
                day.baseKrw = Math.max(0, (day.baseKrw || 0) - (removed.baseCostKrw || 0));
                day.marginUsd = Math.max(0, (day.marginUsd || 0) - (removed.marginUsd || 0));
                day.marginKrw = Math.max(0, (day.marginKrw || 0) - (removed.marginKrw || 0));
            }
            const statsWId = removed.statsWalletId || removed.walletId;
            const statsWDeduct = Number(removed.statsWalletDeducted) > 0
                ? Number(removed.statsWalletDeducted)
                : (Number(removed.walletDeducted) || 0);
            if (removed.walletStatsTracked && statsWId && statsWDeduct > 0 && day.byWallet) {
                const wKey = safeStatKey(statsWId, "wallet");
                if (day.byWallet[wKey]) {
                    day.byWallet[wKey].deducted = Math.max(0, Math.round(((Number(day.byWallet[wKey].deducted) || 0) - statsWDeduct) * 1e6) / 1e6);
                    day.byWallet[wKey].calls = Math.max(0, (day.byWallet[wKey].calls || 0) - 1);
                    if (day.byWallet[wKey].calls === 0 && day.byWallet[wKey].deducted < 1e-6) delete day.byWallet[wKey];
                }
            }
            if (removed.statsV371 && day.cacheStats && typeof day.cacheStats === "object") {
                const cInfo = classifyLogCacheStatus(removed);
                if (cInfo.isCacheReported) {
                    day.cacheStats.reportedCalls = Math.max(0, (day.cacheStats.reportedCalls || 0) - 1);
                    day.cacheStats.reportedInput = Math.max(0, (day.cacheStats.reportedInput || 0) - (Number(removed.totalInput) || 0));
                    day.cacheStats.cacheHitTokens = Math.max(0, (day.cacheStats.cacheHitTokens || 0) - (Number(removed.cacheTokens) || 0));
                    day.cacheStats.cacheWriteTokens = Math.max(0, (day.cacheStats.cacheWriteTokens || 0) - (Number(removed.cacheWriteTokens) || 0));
                    day.cacheStats.readSavedUsd = Math.max(0, (day.cacheStats.readSavedUsd || 0) - (Number(removed.savedUsd) || 0));
                    day.cacheStats.readSavedKrw = Math.max(0, (day.cacheStats.readSavedKrw || 0) - (Number(removed.savedKrw) || 0));
                    day.cacheStats.writeExtraUsd = Math.max(0, (day.cacheStats.writeExtraUsd || 0) - (Number(removed.writeExtraUsd) || 0));
                    day.cacheStats.writeExtraKrw = Math.max(0, (day.cacheStats.writeExtraKrw || 0) - (Number(removed.writeExtraKrw) || 0));
                } else if (cInfo.cacheStatus === "unreported") {
                    day.cacheStats.unreportedCalls = Math.max(0, (day.cacheStats.unreportedCalls || 0) - 1);
                }
            }
            if (removed.statsV371 && (removed.genType === "regenerate" || removed.genType === "swipe") && typeof day.rerollCount === "number") {
                day.rerollUsd = Math.max(0, (day.rerollUsd || 0) - (removed.costUsd || 0));
                day.rerollKrw = Math.max(0, (day.rerollKrw || 0) - (removed.costKrw || 0));
                day.rerollCount = Math.max(0, (day.rerollCount || 0) - 1);
            }

            const cat = removed.category;
            if (cat && day.byCategory?.[cat]) {
                day.byCategory[cat].usd = Math.max(0, (day.byCategory[cat].usd || 0) - (removed.costUsd || 0));
                day.byCategory[cat].krw = Math.max(0, (day.byCategory[cat].krw || 0) - (removed.costKrw || 0));
                day.byCategory[cat].calls = Math.max(0, (day.byCategory[cat].calls || 0) - 1);
                if (day.byCategory[cat].calls === 0) delete day.byCategory[cat];
            }

            const mKey = removed.modelLabel;
            if (mKey && day.byModel?.[mKey]) {
                day.byModel[mKey].usd = Math.max(0, (day.byModel[mKey].usd || 0) - (removed.costUsd || 0));
                day.byModel[mKey].krw = Math.max(0, (day.byModel[mKey].krw || 0) - (removed.costKrw || 0));
                day.byModel[mKey].calls = Math.max(0, (day.byModel[mKey].calls || 0) - 1);
                if (day.byModel[mKey].calls === 0) delete day.byModel[mKey];
            }

            const cKey = removed.callerLabel;
            if (cKey && day.byCaller?.[cKey]) {
                day.byCaller[cKey].usd = Math.max(0, (day.byCaller[cKey].usd || 0) - (removed.costUsd || 0));
                day.byCaller[cKey].krw = Math.max(0, (day.byCaller[cKey].krw || 0) - (removed.costKrw || 0));
                day.byCaller[cKey].calls = Math.max(0, (day.byCaller[cKey].calls || 0) - 1);
                if (day.byCaller[cKey].calls === 0) delete day.byCaller[cKey];
            }

            if (day.turns === 0 && day.krw < 0.01) {
                delete stats[removed.date];
            }
            if (!saveDailyStats(stats)) {
                logs.splice(idx, 0, removed);
                if (walletUpdated) restoreRawStorage(WALLETS_STORAGE_KEY, prevWalletsRead);
                restoreRawStorage(RECENT_LOGS_KEY, prevLogsRead);
                return false;
            }
        }
    }

    clearSyncIdbState();
    return true;
}

/**
 * [v3.4.3] 커스텀 단가 등록 시 기존 임시 계산(fallback) 로그·일별 통계·지갑·현재 채팅 배지 소급 재계산
 */
function findMatchingFallbackLogs(customPreset, logs = null) {
    if (!customPreset) return [];
    const kws = String(customPreset.keywords || "")
        .split(",")
        .map(k => k.trim().toLowerCase())
        .filter(Boolean);
    if (kws.length === 0 && customPreset.label) {
        kws.push(String(customPreset.label).trim().toLowerCase());
    }
    if (kws.length === 0) return [];
    const list = Array.isArray(logs) ? logs : loadRecentLogs();
    return list.filter(l => {
        if (!l || l.costSource !== "fallback") return false;
        const target = `${l.rawModel || ""} ${l.modelLabel || ""}`.toLowerCase();
        return kws.some(kw => target.includes(kw));
    });
}

function recalcFallbackLogsForCustomPreset(customPreset, opts = {}) {
    if (!customPreset) return { updatedLogs: 0, updatedMsgs: 0 };
    const kws = String(customPreset.keywords || "")
        .split(",")
        .map(k => k.trim().toLowerCase())
        .filter(Boolean);
    if (kws.length === 0 && customPreset.label) {
        kws.push(String(customPreset.label).trim().toLowerCase());
    }
    if (kws.length === 0) return { updatedLogs: 0, updatedMsgs: 0 };

    const settings = getSettings();
    const prevLogsSnapshot = loadRecentLogs();
    const prevWalletsSnapshot = loadWallets();
    const logs = loadRecentLogs();
    const stats = loadDailyStats();
    const walletsData = loadWallets();
    const walletDeltas = new Map();
    let updatedLogs = 0;
    let statsDirty = false;
    let walletsDirty = false;

    for (const l of logs) {
        if (!l || l.costSource !== "fallback") continue;
        const target = `${l.rawModel || ""} ${l.modelLabel || ""}`.toLowerCase();
        if (!kws.some(kw => target.includes(kw))) continue;

        const oldUsd = Number(l.costUsd) || 0;
        const oldKrw = Number(l.costKrw) || 0;
        const oldThinkUsd = Number(l.thinkCostUsd) || 0;
        const oldThinkKrw = Number(l.thinkCostKrw) || 0;
        const oldLabel = l.modelLabel || "";
        const rate = Number(l.exchangeRate) || settings.exchangeRate || 1400;
        const totalIn = Number(l.totalInput) || ((Number(l.normalInput) || 0) + (Number(l.cacheTokens) || 0) + (Number(l.cacheWriteTokens) || 0));
        const normalIn = Math.max(0, totalIn - (Number(l.cacheTokens) || 0) - (Number(l.cacheWriteTokens) || 0));
        const baseMult = Number(l.proxyMult) > 0 ? Number(l.proxyMult) : 1;
        const consMult = Number(l.conservativeMult) > 0 ? Number(l.conservativeMult) : 1;
        const mult = baseMult * consMult;

        const calcRes = calcTurnCostUsd(
            normalIn,
            l.cacheTokens || 0,
            l.outTokens || 0,
            l.thinkTokens || 0,
            totalIn,
            customPreset,
            mult,
            l.cacheWriteTokens || 0
        );
        const newUsd = calcRes.costUsd;
        const newKrw = newUsd * rate;
        const newThinkUsd = calcRes.thinkCostUsd;
        const newThinkKrw = newThinkUsd * rate;
        const { savedUsd: newSavedUsd, savedKrw: newSavedKrw } = calcCacheSaved(
            l.cacheTokens || 0,
            totalIn,
            customPreset,
            rate,
            baseMult
        );
        const { writeExtraUsd: newWriteExtraUsd, writeExtraKrw: newWriteExtraKrw } = calcCacheWriteExtra(
            l.cacheWriteTokens || 0,
            totalIn,
            customPreset,
            rate,
            baseMult
        );
        const { baseUsd: newBaseUsd, baseKrw: newBaseKrw, marginUsd: newMarginUsd, marginKrw: newMarginKrw } = splitConservativeCost(newUsd, newKrw, consMult);
        const oldBaseUsd = typeof l.baseCostUsd === "number" ? l.baseCostUsd : null;
        const oldBaseKrw = typeof l.baseCostKrw === "number" ? l.baseCostKrw : null;
        const oldMarginUsd = typeof l.marginUsd === "number" ? l.marginUsd : 0;
        const oldMarginKrw = typeof l.marginKrw === "number" ? l.marginKrw : 0;
        const oldSavedUsd = Number(l.savedUsd) || 0;
        const oldSavedKrw = Number(l.savedKrw) || 0;
        const oldWriteExtraUsd = Number(l.writeExtraUsd) || 0;
        const oldWriteExtraKrw = Number(l.writeExtraKrw) || 0;
        const newLabelKey = safeStatKey(customPreset.label, "Custom");

        // 지갑 잔액 차액 보정 ($0 임시 프리셋 → 유료 커스텀 단가 소급 포함 · 보정 이전/구버전 미상 로그는 기본 지갑 미반영 보호)
        let walletAppliedObj = null;
        let prevWalletDeductedForStats = l.walletStatsTracked
            ? (Number(l.statsWalletDeducted) > 0 ? Number(l.statsWalletDeducted) : (Number(l.walletDeducted) || 0))
            : 0;
        let nextWalletDeductedForStats = prevWalletDeductedForStats;
        let walletWasSkipped = false;
        if (l.walletId) {
            const wObj = walletsData.items.find(w => w.id === l.walletId);
            if (wObj) {
                const calRel = classifyLogWalletCalibrationEpoch(l, wObj);
                const skipPreCalWallet = ((calRel === "before_calibration" || calRel === "legacy_unknown") && !opts?.applyToPreCalibrationWallet);
                walletWasSkipped = skipPreCalWallet;
                if (!skipPreCalWallet) {
                    walletAppliedObj = wObj;
                    const logJpyRate = (Number(l.jpyRate100) > 0)
                        ? Number(l.jpyRate100)
                        : ((oldKrw > 0 && Number(l.walletDeducted) > 0) ? ((oldKrw / Number(l.walletDeducted)) * 100) : getJpyRate100(settings));
                    const newDeduct = wObj.currency === "KRW"
                        ? newKrw
                        : (wObj.currency === "JPY" ? krwToJpy(newKrw, logJpyRate) : newUsd);
                    const diff = (Number(l.walletDeducted) || 0) - newDeduct;
                    if (Math.abs(diff) > 1e-8) {
                        wObj.balance = Math.round(((Number(wObj.balance) || 0) + diff) * 1e6) / 1e6;
                        wObj.updatedAt = Date.now();
                        walletDeltas.set(wObj.id, (walletDeltas.get(wObj.id) || 0) + diff);
                        walletsDirty = true;
                    }
                    l.walletDeducted = newDeduct;
                    nextWalletDeductedForStats = newDeduct;
                }
            }
        }

        // 일별 통계 차액 보정 (오늘 지출 초기화로 분리된 statsDetached 로그는 통계에 재가산 금지)
        if (l.date && stats[l.date] && !l.statsDetached) {
            const day = stats[l.date];
            const dUsd = newUsd - oldUsd;
            const dKrw = newKrw - oldKrw;
            const dThinkUsd = newThinkUsd - oldThinkUsd;
            const dThinkKrw = newThinkKrw - oldThinkKrw;
            day.usd = Math.max(0, (day.usd || 0) + dUsd);
            day.krw = Math.max(0, (day.krw || 0) + dKrw);
            day.thinkUsd = Math.max(0, (day.thinkUsd || 0) + dThinkUsd);
            day.thinkKrw = Math.max(0, (day.thinkKrw || 0) + dThinkKrw);
            if (l.statsV371 && oldBaseUsd !== null && day.marginTracked) {
                day.baseUsd = Math.max(0, (day.baseUsd || 0) + (newBaseUsd - oldBaseUsd));
                day.baseKrw = Math.max(0, (day.baseKrw || 0) + (newBaseKrw - oldBaseKrw));
                day.marginUsd = Math.max(0, (day.marginUsd || 0) + (newMarginUsd - oldMarginUsd));
                day.marginKrw = Math.max(0, (day.marginKrw || 0) + (newMarginKrw - oldMarginKrw));
            }
            if (l.statsV371 && l.walletId && walletAppliedObj && !walletWasSkipped) {
                const wasTracked = Boolean(l.walletStatsTracked);
                const willTrack = nextWalletDeductedForStats > 0;
                if (wasTracked || willTrack) {
                    if (!day.byWallet || typeof day.byWallet !== "object") day.byWallet = {};
                    const wKey = safeStatKey(l.walletId, "wallet");
                    if (!day.byWallet[wKey] && willTrack) {
                        day.byWallet[wKey] = { deducted: 0, currency: walletAppliedObj.currency || "USD", calls: 0 };
                    }
                    if (day.byWallet[wKey]) {
                        const prevD = Number(day.byWallet[wKey].deducted) || 0;
                        const deltaD = (willTrack ? nextWalletDeductedForStats : 0) - (wasTracked ? prevWalletDeductedForStats : 0);
                        day.byWallet[wKey].deducted = Math.max(0, Math.round((prevD + deltaD) * 1e6) / 1e6);
                        if (!wasTracked && willTrack) {
                            day.byWallet[wKey].calls = (day.byWallet[wKey].calls || 0) + 1;
                        } else if (wasTracked && !willTrack) {
                            day.byWallet[wKey].calls = Math.max(0, (day.byWallet[wKey].calls || 0) - 1);
                        }
                        if (day.byWallet[wKey].calls === 0 && day.byWallet[wKey].deducted < 1e-6) {
                            delete day.byWallet[wKey];
                        }
                    }
                    l.walletStatsTracked = willTrack;
                    if (willTrack && (l.statsWalletId || Number(l.statsWalletDeducted) > 0)) {
                        l.statsWalletId = l.walletId;
                        l.statsWalletDeducted = nextWalletDeductedForStats;
                    } else if (!willTrack) {
                        delete l.statsWalletId;
                        delete l.statsWalletDeducted;
                    }
                }
            }
            if (l.statsV371 && day.cacheStats && classifyLogCacheStatus(l).isCacheReported) {
                day.cacheStats.readSavedUsd = Math.max(0, (day.cacheStats.readSavedUsd || 0) + (newSavedUsd - oldSavedUsd));
                day.cacheStats.readSavedKrw = Math.max(0, (day.cacheStats.readSavedKrw || 0) + (newSavedKrw - oldSavedKrw));
                day.cacheStats.writeExtraUsd = Math.max(0, (day.cacheStats.writeExtraUsd || 0) + (newWriteExtraUsd - oldWriteExtraUsd));
                day.cacheStats.writeExtraKrw = Math.max(0, (day.cacheStats.writeExtraKrw || 0) + (newWriteExtraKrw - oldWriteExtraKrw));
            }
            if (l.statsV371 && (l.genType === "regenerate" || l.genType === "swipe") && typeof day.rerollUsd === "number") {
                day.rerollUsd = Math.max(0, (day.rerollUsd || 0) + dUsd);
                day.rerollKrw = Math.max(0, (day.rerollKrw || 0) + dKrw);
            }

            const cat = l.category;
            if (cat && day.byCategory?.[cat]) {
                day.byCategory[cat].usd = Math.max(0, (day.byCategory[cat].usd || 0) + dUsd);
                day.byCategory[cat].krw = Math.max(0, (day.byCategory[cat].krw || 0) + dKrw);
            }
            const cKey = l.callerLabel;
            if (cKey && day.byCaller?.[cKey]) {
                day.byCaller[cKey].usd = Math.max(0, (day.byCaller[cKey].usd || 0) + dUsd);
                day.byCaller[cKey].krw = Math.max(0, (day.byCaller[cKey].krw || 0) + dKrw);
            }
            if (day.byModel) {
                if (oldLabel && day.byModel[oldLabel]) {
                    day.byModel[oldLabel].usd = Math.max(0, (day.byModel[oldLabel].usd || 0) - oldUsd);
                    day.byModel[oldLabel].krw = Math.max(0, (day.byModel[oldLabel].krw || 0) - oldKrw);
                    day.byModel[oldLabel].calls = Math.max(0, (day.byModel[oldLabel].calls || 0) - 1);
                    if (day.byModel[oldLabel].calls === 0) delete day.byModel[oldLabel];
                }
                if (!day.byModel[newLabelKey]) day.byModel[newLabelKey] = { usd: 0, krw: 0, calls: 0 };
                day.byModel[newLabelKey].usd += newUsd;
                day.byModel[newLabelKey].krw += newKrw;
                day.byModel[newLabelKey].calls += 1;
            }
            statsDirty = true;
        }

        l.modelKey = customPreset.id;
        l.modelLabel = newLabelKey;
        l.costSource = "custom";
        l.pricingMatched = true;
        l.isFlex = false;
        l.costUsd = newUsd;
        l.costKrw = newKrw;
        if (l.statsV371) {
            l.baseCostUsd = newBaseUsd;
            l.baseCostKrw = newBaseKrw;
            l.marginUsd = newMarginUsd;
            l.marginKrw = newMarginKrw;
            l.writeExtraUsd = newWriteExtraUsd;
            l.writeExtraKrw = newWriteExtraKrw;
            l.pricingTier = calcRes.isHighTier ? "high" : "base";
        }
        l.thinkCostUsd = newThinkUsd;
        l.thinkCostKrw = newThinkKrw;
        l.savedUsd = newSavedUsd;
        l.savedKrw = newSavedKrw;
        updatedLogs++;
    }

    if (updatedLogs > 0) {
        if (!saveRecentLogs(logs)) return { updatedLogs: 0, updatedMsgs: 0 };
        if (walletsDirty && !saveWallets(walletsData)) {
            saveRecentLogs(prevLogsSnapshot);
            return { updatedLogs: 0, updatedMsgs: 0 };
        }
        if (statsDirty && !saveDailyStats(stats)) {
            if (walletsDirty) saveWallets(prevWalletsSnapshot);
            saveRecentLogs(prevLogsSnapshot);
            return { updatedLogs: 0, updatedMsgs: 0 };
        }
        for (const [wId, netDelta] of walletDeltas.entries()) {
            const targetW = walletsData.items.find(w => w.id === wId);
            if (!targetW) continue;
            if (netDelta < 0) checkWalletAlert(targetW);
            else rearmWalletAlert(targetW);
        }
    }

    // 현재 채팅방 말풍선 배지 소급 교정
    let updatedMsgs = 0;
    if (Array.isArray(chat)) {
        for (const msg of chat) {
            const info = msg?.extra?.gemini_cost;
            if (!info || info.pricingMatched !== false || info.costSource === "openrouter" || info.costSource === "copilot") continue;
            const target = `${info.rawModel || ""} ${info.modelLabel || ""}`.toLowerCase();
            if (!kws.some(kw => target.includes(kw))) continue;

            const rate = Number(info.exchangeRate) || settings.exchangeRate || 1400;
            const totalIn = Number(info.totalInput) || ((Number(info.normalInput) || 0) + (Number(info.cacheTokens) || 0) + (Number(info.cacheWriteTokens) || 0));
            const normalIn = Math.max(0, totalIn - (Number(info.cacheTokens) || 0) - (Number(info.cacheWriteTokens) || 0));
            const mult = (Number(info.proxyMult) > 0 ? Number(info.proxyMult) : 1) * (Number(info.conservativeMult) > 0 ? Number(info.conservativeMult) : 1);
            const calcRes = calcTurnCostUsd(
                normalIn,
                info.cacheTokens || 0,
                info.outTokens || 0,
                info.thinkTokens || 0,
                totalIn,
                customPreset,
                mult,
                info.cacheWriteTokens || 0
            );
            info.modelKey = customPreset.id;
            info.modelLabel = safeStatKey(customPreset.label, "Custom");
            info.costSource = "api";
            info.pricingMatched = true;
            info.isFlex = false;
            info.isHighTier = calcRes.isHighTier;
            info.tierThreshold = customPreset.tierThreshold || 200000;
            info.costUsd = calcRes.costUsd;
            info.costKrw = calcRes.costUsd * rate;
            info.thinkCostUsd = calcRes.thinkCostUsd;
            info.thinkCostKrw = calcRes.thinkCostUsd * rate;
            updatedMsgs++;
        }
    }

    for (const k of [...warnedUnknownModels]) {
        if (kws.some(kw => k.includes(kw))) warnedUnknownModels.delete(k);
    }

    return { updatedLogs, updatedMsgs };
}

function csvEscapeCell(val) {
    let s = String(val ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
}

function buildLogsCsvString(logs, stats = null) {
    const rows = [];
    const statEntries = (stats && typeof stats === "object" && !Array.isArray(stats))
        ? Object.entries(stats)
            .filter(([dk, d]) => /^\d{4}-\d{2}-\d{2}$/.test(dk) && d && typeof d === "object")
            .sort((a, b) => (a[0] < b[0] ? 1 : -1))
        : [];

    if (statEntries.length > 0) {
        rows.push([`[전체 일자별 지출 요약 (${statEntries.length}일)]`].map(csvEscapeCell).join(","));
        rows.push(["날짜", "총호출", "메인(KRW)", "확장·부가(KRW)", "합계(KRW)", "합계(USD)", "추론(KRW)"].map(csvEscapeCell).join(","));
        for (const [dk, d] of statEntries) {
            const totalKrw = Number(d.krw) || 0;
            const mainKrw = Number(d.byCategory?.main?.krw) || 0;
            const auxKrw = Math.max(0, totalKrw - mainKrw);
            rows.push([
                dk,
                Number(d.turns) || 0,
                Math.round(mainKrw),
                Math.round(auxKrw),
                Math.round(totalKrw),
                (Number(d.usd) || 0).toFixed(6),
                Math.round(Number(d.thinkKrw) || 0),
            ].map(csvEscapeCell).join(","));
        }
        rows.push("");
    }

    const list = Array.isArray(logs) ? logs : [];
    if (statEntries.length > 0) {
        rows.push([`[최근 상세 호출 로그 (${list.length}건)]`].map(csvEscapeCell).join(","));
    }
    const header = ["날짜", "시각", "구분", "출처", "모델", "기준", "입력토큰", "캐시토큰", "캐시쓰기토큰", "출력토큰", "생각토큰", "비용(USD)", "비용(KRW)", "절약액(KRW)", "채팅방", "캐시보고상태", "가격근거"];
    rows.push(header.map(csvEscapeCell).join(","));
    for (const l of list) {
        if (!l || typeof l !== "object") continue;
        const src = l.costSource === "copilot"
            ? "Copilot 실측"
            : (l.costSource === "openrouter" ? "OpenRouter 실측" : (l.isEstimated ? "로컬 추정" : "API 실측"));
        const cls = classifyLogCacheStatus(l);
        rows.push([
            l.date || "",
            l.time || "",
            CATEGORY_LABELS[l.category] || l.category || "",
            l.callerLabel || l.caller || "",
            l.rawModel || l.modelLabel || l.modelKey || "",
            src,
            Number(l.totalInput) || 0,
            Number(l.cacheTokens) || 0,
            Number(l.cacheWriteTokens) || 0,
            Number(l.outTokens) || 0,
            Number(l.thinkTokens) || 0,
            (Number(l.costUsd) || 0).toFixed(6),
            Math.round(Number(l.costKrw) || 0),
            Math.round(Number(l.savedKrw) || 0),
            l.chatId || "",
            cls.csvCacheLabel,
            cls.csvPriceLabel,
        ].map(csvEscapeCell).join(","));
    }
    return "\uFEFF" + rows.join("\r\n");
}

function getCsvExportRangeTooltip(stats, logs) {
    const dateKeys = (stats && typeof stats === "object")
        ? Object.keys(stats).filter(dk => /^\d{4}-\d{2}-\d{2}$/.test(dk) && ((Number(stats[dk]?.turns) || 0) > 0 || (Number(stats[dk]?.krw) || 0) > 0)).sort()
        : [];
    const logCount = Array.isArray(logs) ? logs.length : 0;
    if (dateKeys.length === 0 && logCount === 0) {
        return "아직 CSV로 내보낼 지출 기록이 없어요";
    }
    if (dateKeys.length > 0) {
        const first = dateKeys[0];
        const last = dateKeys[dateKeys.length - 1];
        const rangeText = first === last ? `${first} (1일간)` : `${first} ~ ${last} (${dateKeys.length}일간)`;
        return `${rangeText} 일별 요약 + 최근 상세 로그 ${logCount}건을 CSV로 내보낼 수 있어요`;
    }
    return `최근 상세 호출 로그 ${logCount}건을 CSV로 내보낼 수 있어요`;
}

function exportLogsCsv() {
    const stats = loadDailyStats();
    const logs = loadRecentLogs();
    const statCount = Object.keys(stats).filter(dk => /^\d{4}-\d{2}-\d{2}$/.test(dk)).length;
    if (!logs.length && statCount === 0) {
        if (window.toastr) toastr.info("내보낼 지출 기록이 아직 없어요.");
        return;
    }
    const csv = buildLogsCsvString(logs, stats);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `gemini-cost-report-${getTodayKey()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    if (window.toastr) {
        toastr.success(`일별 통계 ${statCount}일 치와 최근 로그 ${logs.length}건을 CSV로 내보냈습니다.`);
    }
}

function formatChatRoomLabel(chatId) {
    const raw = String(chatId || "").trim();
    if (!raw) return "알 수 없는 채팅";
    const cleaned = raw.replace(/\s*-\s*\d{4}-\d{2}-\d{2}@.*$/, "").replace(/\.jsonl$/i, "").trim() || raw;
    return cleaned.length > 26 ? `${cleaned.slice(0, 26)}…` : cleaned;
}

function formatBytesShort(bytes) {
    const b = Math.max(0, Number(bytes) || 0);
    if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
    if (b >= 1024) return `${(b / 1024).toFixed(1)} KB`;
    return `${Math.round(b)} B`;
}

function getStorageHealthSummary() {
    const keys = [
        { key: STATS_STORAGE_KEY, label: "일별 통계", kind: "object" },
        { key: WALLETS_STORAGE_KEY, label: "크레딧 지갑", kind: "wallets" },
        { key: RECENT_LOGS_KEY, label: "최근 로그", kind: "array" },
        { key: ERROR_LOGS_KEY, label: "오류 로그", kind: null },
        { key: SYS_SNAP_STORAGE_KEY, label: "프롬프트 스냅샷", kind: null },
        { key: LAST_CONN_STORAGE_KEY, label: "연결 스냅샷", kind: null },
    ];
    let readFailed = false;
    const corruptLabels = [];
    let totalBytes = 0;
    let daysCount = 0;
    const encoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;
    for (const item of keys) {
        const res = readRawStorage(item.key);
        if (!res.ok) {
            readFailed = true;
            continue;
        }
        if (typeof res.value === "string") {
            totalBytes += encoder ? encoder.encode(res.value).length : res.value.length;
        }
        if (item.kind) {
            const parsed = parseJsonStorageStrict(res.value, item.kind);
            if (!parsed.ok) {
                corruptLabels.push(item.label);
            } else if (item.key === STATS_STORAGE_KEY && parsed.value) {
                daysCount = Object.keys(parsed.value).filter(dk => /^\d{4}-\d{2}-\d{2}$/.test(dk)).length;
            }
        }
    }
    const s = getSettings();
    let lastBackupLabel = "기록 없음";
    if (typeof s.lastBackupAt === "string" && s.lastBackupAt) {
        const dt = new Date(s.lastBackupAt);
        if (!isNaN(dt.getTime())) {
            lastBackupLabel = `${dt.getFullYear()}.${String(dt.getMonth() + 1).padStart(2, "0")}.${String(dt.getDate()).padStart(2, "0")}`;
        }
    }
    const status = readFailed ? "error" : (corruptLabels.length > 0 ? "corrupt" : "normal");
    const statusLabel = status === "normal"
        ? "정상"
        : (status === "corrupt" ? `주의 (${corruptLabels.join("·")} 손상)` : "접근 오류");
    return { status, statusLabel, daysCount, totalBytes, sizeLabel: formatBytesShort(totalBytes), lastBackupLabel };
}

/**
 * 통계 & 로그 & 선택 설정 JSON 백업 다운로드
 */
function buildExportBackupPayload(options = null) {
    const s = getSettings();
    const opts = options && typeof options === "object"
        ? options
        : {
            dailyStats: true,
            recentLogs: true,
            wallets: true,
            customPresets: true,
            rateCurrency: false,
            budgetAlerts: false,
            calibration: false,
            appearance: false,
        };
    const settingsExport = {};
    if (opts.rateCurrency) {
        settingsExport.exchangeRate = s.exchangeRate;
        settingsExport.jpyExchangeRate100 = s.jpyExchangeRate100;
        settingsExport.displayMode = s.displayMode;
    }
    if (opts.budgetAlerts) {
        settingsExport.budgetCurrency = s.budgetCurrency;
        settingsExport.dailyBudgetKrw = s.dailyBudgetKrw;
        settingsExport.monthlyBudgetKrw = s.monthlyBudgetKrw;
        settingsExport.dailyBudgetUsd = s.dailyBudgetUsd;
        settingsExport.monthlyBudgetUsd = s.monthlyBudgetUsd;
        settingsExport.dailyBudgetJpy = s.dailyBudgetJpy;
        settingsExport.monthlyBudgetJpy = s.monthlyBudgetJpy;
        settingsExport.walletAlertMode = s.walletAlertMode;
        settingsExport.walletAlertCustomPct = s.walletAlertCustomPct;
        settingsExport.walletExpiryAlertDays = s.walletExpiryAlertDays;
        settingsExport.tierAlertPct = s.tierAlertPct;
        settingsExport.notifyCacheMiss = Boolean(s.notifyCacheMiss);
        settingsExport.longChatToastThreshold = s.longChatToastThreshold;
    }
    if (opts.calibration) {
        settingsExport.conservativeMode = Boolean(s.conservativeMode);
        settingsExport.conservativeMarginPct = normalizeConservativeMarginPct(s.conservativeMarginPct);
        settingsExport.vertexRegionalMarkup = Boolean(s.vertexRegionalMarkup);
        settingsExport.serviceTierMode = s.serviceTierMode;
        settingsExport.proxyRateMultiplier = normalizeProxyMultiplier(s.proxyRateMultiplier);
        settingsExport.autoCacheRate = Boolean(s.autoCacheRate);
        settingsExport.cacheRate = s.cacheRate;
        settingsExport.autoBasePrompt = Boolean(s.autoBasePrompt);
        settingsExport.basePromptTokens = s.basePromptTokens;
    }
    if (opts.appearance) {
        settingsExport.theme = s.theme;
        settingsExport.showBadges = Boolean(s.showBadges);
        settingsExport.menuLocation = s.menuLocation;
        settingsExport.monthlyReportStyle = s.monthlyReportStyle === "classic" ? "classic" : "recap";
    }
    const hasSettings = Object.keys(settingsExport).length > 0;
    const payload = {
        schemaVersion: hasSettings ? 3 : 2,
        version: EXT_VERSION,
        exportedAt: new Date().toISOString(),
    };
    const failedLabels = [];
    let includedCount = 0;
    if (opts.dailyStats) {
        const rStats = readRawStorage(STATS_STORAGE_KEY);
        const pStats = rStats.ok ? parseJsonStorageStrict(rStats.value, "object") : { ok: false };
        if (!rStats.ok || !pStats.ok) failedLabels.push("일별 통계");
        else { payload.dailyStats = pStats.value; includedCount++; }
    }
    if (opts.recentLogs) {
        const rLogs = readRawStorage(RECENT_LOGS_KEY);
        const pLogs = rLogs.ok ? parseJsonStorageStrict(rLogs.value, "array") : { ok: false };
        if (!rLogs.ok || !pLogs.ok) failedLabels.push("최근 로그");
        else { payload.recentLogs = pLogs.value; includedCount++; }
    }
    if (opts.wallets) {
        const rWallets = readRawStorage(WALLETS_STORAGE_KEY);
        const pWallets = rWallets.ok ? parseJsonStorageStrict(rWallets.value, "wallets") : { ok: false };
        if (!rWallets.ok || !pWallets.ok) failedLabels.push("크레딧 지갑");
        else { payload.wallets = pWallets.value; includedCount++; }
    }
    if (opts.customPresets) {
        payload.customPresets = Array.isArray(s.customPresets) ? s.customPresets : [];
        includedCount++;
    }
    if (hasSettings) {
        payload.settings = settingsExport;
        includedCount++;
    }
    if (failedLabels.length > 0) {
        return { __exportError: `선택한 항목(${failedLabels.join("·")})을 읽지 못했거나 데이터가 손상되어 백업을 중단했습니다.` };
    }
    if (includedCount <= 0) return null;
    // 지갑·커스텀 단가만 단독 선택했는데 실제 저장된 항목이 모두 0개이면 빈 파일 생성 방지
    const hasOverwritableOrSettings = Boolean(opts.dailyStats || opts.recentLogs || hasSettings);
    if (!hasOverwritableOrSettings) {
        const walletCount = Array.isArray(payload.wallets?.items) ? payload.wallets.items.length : 0;
        const presetCount = Array.isArray(payload.customPresets) ? payload.customPresets.length : 0;
        if (walletCount === 0 && presetCount === 0) {
            return { __exportError: "선택한 항목(크레딧 지갑·커스텀 단가)에 백업할 데이터가 없습니다." };
        }
    }
    return payload;
}

function exportCostData(options = null) {
    const payload = buildExportBackupPayload(options);
    if (!payload) {
        if (window.toastr) toastr.warning("백업할 항목을 1개 이상 선택해 주세요.");
        return false;
    }
    if (payload.__exportError) {
        if (window.toastr) toastr.error(payload.__exportError);
        return false;
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `gemini-cost-backup-${getTodayKey()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    updateSettings({ lastBackupAt: payload.exportedAt });
    const parts = [];
    if (payload.dailyStats) parts.push("통계");
    if (payload.recentLogs) parts.push("로그");
    if (payload.wallets) parts.push("지갑");
    if (payload.customPresets) parts.push("프리셋");
    if (payload.settings) parts.push("설정");
    if (window.toastr) toastr.success(`선택한 항목(${parts.join("·")})을 JSON 파일로 백업했습니다.`);
    return true;
}

function normalizeImportedBackup(parsed) {
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const numOr = (v, def = 0) => (Number.isFinite(Number(v)) ? Number(v) : def);
    const cleanStr = (v, maxLen = 80) => String(v ?? "").replace(/[<>]/g, "").trim().slice(0, maxLen);

    let dailyStats = null;
    if (parsed.dailyStats && typeof parsed.dailyStats === "object" && !Array.isArray(parsed.dailyStats)) {
        const rawEntries = Object.entries(parsed.dailyStats);
        const cleanStats = {};
        for (const [dk, d] of rawEntries) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(dk) || !d || typeof d !== "object" || Array.isArray(d)) continue;
            const normBucket = (obj) => {
                const out = {};
                if (!obj || typeof obj !== "object" || Array.isArray(obj)) return out;
                for (const [k, v] of Object.entries(obj)) {
                    if (!v || typeof v !== "object" || Array.isArray(v)) continue;
                    const sk = safeStatKey(k, "Unknown");
                    out[sk] = {
                        usd: Math.max(0, numOr(v.usd, 0)),
                        krw: Math.max(0, numOr(v.krw, 0)),
                        calls: Math.max(0, Math.round(numOr(v.calls, 0))),
                        ...(v.category ? { category: safeStatKey(v.category, "ext") } : {}),
                    };
                }
                return out;
            };
            const normWalletBucket = (obj) => {
                const out = {};
                if (!obj || typeof obj !== "object" || Array.isArray(obj)) return out;
                for (const [k, v] of Object.entries(obj)) {
                    if (!v || typeof v !== "object" || Array.isArray(v)) continue;
                    const wk = safeStatKey(k, "wallet");
                    out[wk] = {
                        deducted: Math.max(0, Math.round(numOr(v.deducted, 0) * 1e6) / 1e6),
                        currency: (v.currency === "KRW" || v.currency === "JPY") ? v.currency : "USD",
                        calls: Math.max(0, Math.round(numOr(v.calls, 0))),
                    };
                }
                return out;
            };
            const cs = (d.cacheStats && typeof d.cacheStats === "object" && !Array.isArray(d.cacheStats)) ? d.cacheStats : null;
            cleanStats[dk] = {
                usd: Math.max(0, numOr(d.usd, 0)),
                krw: Math.max(0, numOr(d.krw, 0)),
                turns: Math.max(0, Math.round(numOr(d.turns, 0))),
                thinkUsd: Math.max(0, numOr(d.thinkUsd, 0)),
                thinkKrw: Math.max(0, numOr(d.thinkKrw, 0)),
                thinkTokens: Math.max(0, Math.round(numOr(d.thinkTokens, 0))),
                ...(d.marginTracked ? {
                    baseUsd: Math.max(0, numOr(d.baseUsd, 0)),
                    baseKrw: Math.max(0, numOr(d.baseKrw, 0)),
                    marginUsd: Math.max(0, numOr(d.marginUsd, 0)),
                    marginKrw: Math.max(0, numOr(d.marginKrw, 0)),
                    marginTracked: true,
                } : {}),
                byCategory: normBucket(d.byCategory),
                byModel: normBucket(d.byModel),
                byCaller: normBucket(d.byCaller),
                ...(d.byWallet && typeof d.byWallet === "object" ? { byWallet: normWalletBucket(d.byWallet) } : {}),
                ...(cs ? {
                    cacheStats: {
                        reportedCalls: Math.max(0, Math.round(numOr(cs.reportedCalls, 0))),
                        unreportedCalls: Math.max(0, Math.round(numOr(cs.unreportedCalls, 0))),
                        reportedInput: Math.max(0, Math.round(numOr(cs.reportedInput, 0))),
                        cacheHitTokens: Math.max(0, Math.round(numOr(cs.cacheHitTokens, 0))),
                        cacheWriteTokens: Math.max(0, Math.round(numOr(cs.cacheWriteTokens, 0))),
                        readSavedUsd: Math.max(0, numOr(cs.readSavedUsd, 0)),
                        readSavedKrw: Math.max(0, numOr(cs.readSavedKrw, 0)),
                        writeExtraUsd: Math.max(0, numOr(cs.writeExtraUsd, 0)),
                        writeExtraKrw: Math.max(0, numOr(cs.writeExtraKrw, 0)),
                    },
                } : {}),
                ...(typeof d.rerollCount === "number" ? {
                    rerollUsd: Math.max(0, numOr(d.rerollUsd, 0)),
                    rerollKrw: Math.max(0, numOr(d.rerollKrw, 0)),
                    rerollCount: Math.max(0, Math.round(numOr(d.rerollCount, 0))),
                } : {}),
            };
        }
        // 명시적으로 비어 있는 통계 객체({})는 그대로 복원 허용하고, 모든 항목이 잘못된 객체는 손상으로 거부
        if (rawEntries.length > 0 && Object.keys(cleanStats).length === 0) return null;
        dailyStats = cleanStats;
    }

    let recentLogs = null;
    if (Array.isArray(parsed.recentLogs)) {
        const cleanLogs = [];
        for (const l of parsed.recentLogs) {
            if (!l || typeof l !== "object" || Array.isArray(l)) continue;
            if (!l.ts && !l.date && !l.modelLabel && !l.modelKey) continue;
            cleanLogs.push({
                id: cleanStr(l.id, 48) || `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                ts: numOr(l.ts, 0),
                date: typeof l.date === "string" ? l.date.slice(0, 10) : "",
                time: typeof l.time === "string" ? l.time.slice(0, 8) : "",
                chatId: cleanStr(l.chatId, 200),
                category: safeStatKey(l.category, "aux"),
                caller: cleanStr(l.caller || l.category || "aux", 60),
                callerLabel: cleanStr(l.callerLabel || l.caller || "부가기능", 60),
                modelKey: cleanStr(l.modelKey, 60),
                modelLabel: cleanStr(l.modelLabel || l.modelKey || "Unknown", 60),
                rawModel: cleanStr(l.rawModel, 120),
                costUsd: Math.max(0, numOr(l.costUsd, 0)),
                costKrw: Math.max(0, numOr(l.costKrw, 0)),
                ...(typeof l.baseCostUsd === "number" ? {
                    baseCostUsd: Math.max(0, numOr(l.baseCostUsd, 0)),
                    baseCostKrw: Math.max(0, numOr(l.baseCostKrw, 0)),
                    marginUsd: Math.max(0, numOr(l.marginUsd, 0)),
                    marginKrw: Math.max(0, numOr(l.marginKrw, 0)),
                } : {}),
                ...(l.statsV371 ? { statsV371: true } : {}),
                ...(l.walletStatsTracked ? { walletStatsTracked: true } : {}),
                ...(l.statsWalletId ? { statsWalletId: cleanStr(l.statsWalletId, 60) } : {}),
                ...(numOr(l.statsWalletDeducted, 0) > 0 ? { statsWalletDeducted: Math.max(0, numOr(l.statsWalletDeducted, 0)) } : {}),
                thinkCostUsd: Math.max(0, numOr(l.thinkCostUsd, 0)),
                thinkCostKrw: Math.max(0, numOr(l.thinkCostKrw, 0)),
                savedUsd: Math.max(0, numOr(l.savedUsd, 0)),
                savedKrw: Math.max(0, numOr(l.savedKrw, 0)),
                ...(typeof l.writeExtraUsd === "number" ? {
                    writeExtraUsd: Math.max(0, numOr(l.writeExtraUsd, 0)),
                    writeExtraKrw: Math.max(0, numOr(l.writeExtraKrw, 0)),
                } : {}),
                walletId: cleanStr(l.walletId, 60),
                walletDeducted: Math.max(0, numOr(l.walletDeducted, 0)),
                ...(l.walletCurrency === "KRW" || l.walletCurrency === "JPY" || l.walletCurrency === "USD" ? { walletCurrency: l.walletCurrency } : {}),
                ...(l.walletReason ? { walletReason: cleanStr(l.walletReason, 60) } : {}),
                ...(typeof l.walletCalibrationEpoch === "number" && Number.isFinite(l.walletCalibrationEpoch) && l.walletCalibrationEpoch >= 0
                    ? { walletCalibrationEpoch: Math.floor(l.walletCalibrationEpoch) }
                    : {}),
                exchangeRate: Math.max(1, numOr(l.exchangeRate, 1400)),
                ...(numOr(l.jpyRate100, 0) > 0 ? { jpyRate100: numOr(l.jpyRate100, 0) } : {}),
                totalInput: Math.max(0, Math.round(numOr(l.totalInput, 0))),
                cacheTokens: Math.max(0, Math.round(numOr(l.cacheTokens, 0))),
                cacheWriteTokens: Math.max(0, Math.round(numOr(l.cacheWriteTokens, 0))),
                outTokens: Math.max(0, Math.round(numOr(l.outTokens, 0))),
                thinkTokens: Math.max(0, Math.round(numOr(l.thinkTokens, 0))),
                ...(l.pricingTier === "high" || l.pricingTier === "base" ? { pricingTier: l.pricingTier } : {}),
                isEstimated: Boolean(l.isEstimated),
                ...(typeof l.cacheReported === "boolean"
                    ? { cacheReported: l.cacheReported }
                    : (Math.max(0, Math.round(numOr(l.cacheTokens, 0))) > 0 ? { cacheReported: true } : {})),
                costSource: cleanStr(l.costSource, 24),
                isFlex: Boolean(l.isFlex),
                flexStatus: cleanStr(l.flexStatus, 24),
                ...(numOr(l.regionalMult, 0) > 0 ? { regionalMult: numOr(l.regionalMult, 1) } : {}),
                proxyMult: numOr(l.proxyMult, 1) > 0 ? numOr(l.proxyMult, 1) : 1,
                conservativeMult: numOr(l.conservativeMult, 1) > 0 ? numOr(l.conservativeMult, 1) : 1,
                ...(l.genType ? { genType: cleanStr(l.genType, 24) } : {}),
                statsDetached: Boolean(l.statsDetached),
                prefixHash: cleanStr(l.prefixHash, 32),
                configSig: cleanStr(l.configSig, 64),
            });
        }
        if (parsed.recentLogs.length > 0 && cleanLogs.length === 0) return null;
        recentLogs = cleanLogs.slice(0, 100);
    }

    const customPresets = [];
    if (Array.isArray(parsed.customPresets)) {
        for (const c of parsed.customPresets) {
            if (!c || typeof c !== "object" || Array.isArray(c)) continue;
            const id = cleanStr(c.id, 60);
            const label = cleanStr(c.label, 40);
            if (!id || !label) continue;
            const inBase = Math.max(0, numOr(c.inBase, 0));
            const cacheBase = Math.max(0, numOr(c.cacheBase, 0));
            const outBase = Math.max(0, numOr(c.outBase, 0));
            customPresets.push({
                id,
                label,
                keywords: cleanStr(c.keywords, 120),
                tierThreshold: Math.max(0, Math.round(numOr(c.tierThreshold, 200000))),
                inBase, cacheBase, outBase,
                inHigh: Math.max(0, numOr(c.inHigh, inBase)),
                cacheHigh: Math.max(0, numOr(c.cacheHigh, cacheBase)),
                outHigh: Math.max(0, numOr(c.outHigh, outBase)),
            });
        }
    }

    let wallets = null;
    if (parsed.wallets && typeof parsed.wallets === "object" && Array.isArray(parsed.wallets.items)) {
        const cleanItems = [];
        for (const w of parsed.wallets.items) {
            if (!w || typeof w !== "object" || Array.isArray(w)) continue;
            const id = cleanStr(w.id, 60);
            const name = cleanStr(w.name, 30);
            if (!id || !name) continue;
            const cleanCalHist = [];
            if (Array.isArray(w.calibrationHistory)) {
                for (const h of w.calibrationHistory.slice(0, MAX_CALIBRATION_HISTORY)) {
                    if (!h || typeof h !== "object" || Array.isArray(h)) continue;
                    const beforeBalance = numOr(h.beforeBalance, NaN);
                    const afterBalance = numOr(h.afterBalance, NaN);
                    if (!Number.isFinite(beforeBalance) || !Number.isFinite(afterBalance)) continue;
                    const hReason = cleanStr(h.reason, 24);
                    cleanCalHist.push({
                        id: cleanStr(h.id, 48) || `cal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                        ts: numOr(h.ts, 0),
                        date: typeof h.date === "string" ? h.date.slice(0, 10) : "",
                        time: typeof h.time === "string" ? h.time.slice(0, 8) : "",
                        currency: (h.currency === "KRW" || h.currency === "JPY") ? h.currency : ((w.currency === "KRW" || w.currency === "JPY") ? w.currency : "USD"),
                        beforeBalance: Math.round(beforeBalance * 1e6) / 1e6,
                        afterBalance: Math.round(afterBalance * 1e6) / 1e6,
                        diff: Math.round(numOr(h.diff, afterBalance - beforeBalance) * 1e6) / 1e6,
                        conservativeMult: numOr(h.conservativeMult, 1) > 0 ? numOr(h.conservativeMult, 1) : 1,
                        reason: ALL_VALID_CALIBRATION_REASONS.includes(hReason) ? hReason : "",
                        epoch: Math.max(0, Math.floor(numOr(h.epoch, 0))),
                    });
                }
            }
            const cleanCalEpoch = Math.max(
                0,
                Math.floor(numOr(w.calibrationEpoch, 0)),
                cleanCalHist.reduce((mx, h) => Math.max(mx, h.epoch || 0), 0)
            );
            cleanItems.push({
                id,
                name,
                currency: (w.currency === "KRW" || w.currency === "JPY") ? w.currency : "USD",
                initialAmount: Math.max(0, numOr(w.initialAmount, 0)),
                balance: numOr(w.balance, 0),
                expiresAt: typeof w.expiresAt === "string" && /^\d{4}-\d{2}-\d{2}$/.test(w.expiresAt) ? w.expiresAt : "",
                profileName: cleanStr(w.profileName, 140),
                customProvider: cleanStr(w.customProvider, 30),
                lastProvider: cleanStr(w.lastProvider, 30),
                proxyMultiplier: w.proxyMultiplier != null ? normalizeProxyMultiplier(w.proxyMultiplier) : null,
                platformType: (w.platformType === "ais" || w.platformType === "vertex") ? w.platformType : "",
                calibrationEpoch: cleanCalEpoch,
                calibrationHistory: cleanCalHist,
                updatedAt: numOr(w.updatedAt, Date.now()),
            });
        }
        if (cleanItems.length > 0) {
            const rawActiveId = cleanStr(parsed.wallets.activeId, 60);
            const isPaused = Boolean(parsed.wallets.paused);
            const validActiveId = cleanItems.some(w => w.id === rawActiveId)
                ? rawActiveId
                : (isPaused ? "" : cleanItems[0].id);
            wallets = {
                activeId: validActiveId,
                paused: isPaused,
                items: cleanItems,
            };
        }
    }

    let settingsPatch = null;
    if (parsed.settings && typeof parsed.settings === "object" && !Array.isArray(parsed.settings)) {
        const rs = parsed.settings;
        const cleanS = {};
        if (Number.isFinite(Number(rs.exchangeRate)) && Number(rs.exchangeRate) >= 1 && Number(rs.exchangeRate) <= 100000) {
            cleanS.exchangeRate = Number(rs.exchangeRate);
        }
        if (Number.isFinite(Number(rs.jpyExchangeRate100)) && Number(rs.jpyExchangeRate100) >= 1 && Number(rs.jpyExchangeRate100) <= 100000) {
            cleanS.jpyExchangeRate100 = Number(rs.jpyExchangeRate100);
        }
        if (["krw", "usd", "jpy", "both", "krw_jpy", "usd_jpy", "all"].includes(rs.displayMode)) {
            cleanS.displayMode = rs.displayMode;
        }
        if (["KRW", "USD", "JPY"].includes(rs.budgetCurrency)) {
            cleanS.budgetCurrency = rs.budgetCurrency;
        }
        for (const bk of ["dailyBudgetKrw", "monthlyBudgetKrw", "dailyBudgetUsd", "monthlyBudgetUsd", "dailyBudgetJpy", "monthlyBudgetJpy"]) {
            if (rs[bk] !== undefined && Number.isFinite(Number(rs[bk])) && Number(rs[bk]) >= 0) {
                cleanS[bk] = Number(rs[bk]);
            }
        }
        if (["off", "10", "5", "custom"].includes(rs.walletAlertMode)) {
            cleanS.walletAlertMode = rs.walletAlertMode;
        }
        if (rs.walletAlertCustomPct !== undefined && Number.isFinite(Number(rs.walletAlertCustomPct))) {
            cleanS.walletAlertCustomPct = Math.max(1, Math.min(99, Math.round(Number(rs.walletAlertCustomPct))));
        }
        if (["off", "7", "3"].includes(String(rs.walletExpiryAlertDays ?? ""))) {
            cleanS.walletExpiryAlertDays = String(rs.walletExpiryAlertDays);
        }
        if (["off", "80", "90"].includes(String(rs.tierAlertPct ?? ""))) {
            cleanS.tierAlertPct = String(rs.tierAlertPct);
        }
        if (typeof rs.notifyCacheMiss === "boolean") cleanS.notifyCacheMiss = rs.notifyCacheMiss;
        if (rs.longChatToastThreshold !== undefined && Number.isFinite(Number(rs.longChatToastThreshold))) {
            cleanS.longChatToastThreshold = Math.max(0, Math.round(Number(rs.longChatToastThreshold)));
        }
        if (typeof rs.conservativeMode === "boolean") cleanS.conservativeMode = rs.conservativeMode;
        if (rs.conservativeMarginPct !== undefined && Number.isFinite(Number(rs.conservativeMarginPct))) {
            cleanS.conservativeMarginPct = normalizeConservativeMarginPct(rs.conservativeMarginPct);
        }
        if (typeof rs.vertexRegionalMarkup === "boolean") cleanS.vertexRegionalMarkup = rs.vertexRegionalMarkup;
        if (["auto", "standard", "flex"].includes(rs.serviceTierMode)) cleanS.serviceTierMode = rs.serviceTierMode;
        if (rs.proxyRateMultiplier !== undefined && Number.isFinite(Number(rs.proxyRateMultiplier))) {
            cleanS.proxyRateMultiplier = normalizeProxyMultiplier(rs.proxyRateMultiplier);
        }
        if (typeof rs.autoCacheRate === "boolean") cleanS.autoCacheRate = rs.autoCacheRate;
        if (rs.cacheRate !== undefined && Number.isFinite(Number(rs.cacheRate))) {
            cleanS.cacheRate = Math.max(0, Math.min(100, Math.round(Number(rs.cacheRate))));
        }
        if (typeof rs.autoBasePrompt === "boolean") cleanS.autoBasePrompt = rs.autoBasePrompt;
        if (rs.basePromptTokens !== undefined && Number.isFinite(Number(rs.basePromptTokens))) {
            cleanS.basePromptTokens = Math.max(0, Math.round(Number(rs.basePromptTokens)));
        }
        if (["auto", "light", "dark"].includes(rs.theme)) cleanS.theme = rs.theme;
        if (typeof rs.showBadges === "boolean") cleanS.showBadges = rs.showBadges;
        if (["wand", "options", "both"].includes(rs.menuLocation)) {
            cleanS.menuLocation = rs.menuLocation;
        } else if (rs.menuLocation === "extensions") {
            cleanS.menuLocation = "options";
        }
        if (["recap", "classic"].includes(rs.monthlyReportStyle)) cleanS.monthlyReportStyle = rs.monthlyReportStyle;
        if (Object.keys(cleanS).length > 0) settingsPatch = cleanS;
    }

    if (dailyStats === null && recentLogs === null && customPresets.length === 0 && !wallets && !settingsPatch) return null;
    const schemaVersion = Math.max(1, Math.round(numOr(parsed.schemaVersion, 1)));
    return { schemaVersion, dailyStats, recentLogs, customPresets, wallets, settingsPatch };
}

function reconcileImportedLogsWithWallets(recentLogs, preExistingWalletIds, newlyRestoredWalletIds, prevLogsBeforeImport = []) {
    if (!Array.isArray(recentLogs)) return null;
    const prevLiveDeductions = new Map();
    if (Array.isArray(prevLogsBeforeImport)) {
        for (const pl of prevLogsBeforeImport) {
            if (!pl || !pl.id || !pl.walletId) continue;
            const d = Number(pl.walletDeducted) || 0;
            if (d > 0 || (pl.costSource === "fallback" && d >= 0)) {
                prevLiveDeductions.set(pl.id, { walletId: pl.walletId, deducted: d });
            }
        }
    }
    const seenWalletLogIds = new Set();
    return recentLogs.map((l, idx) => {
        if (!l) return l;
        if (l.id) {
            if (seenWalletLogIds.has(l.id)) {
                return {
                    ...l,
                    id: `${l.id}_dup_${idx}_${Math.random().toString(36).slice(2, 5)}`,
                    walletId: "",
                    walletDeducted: 0,
                    walletStatsTracked: false,
                    statsWalletId: "",
                    statsWalletDeducted: 0,
                };
            }
            seenWalletLogIds.add(l.id);
        }
        if (!l.walletId) return l;
        if (newlyRestoredWalletIds && newlyRestoredWalletIds.has(l.walletId)) return l;
        if (preExistingWalletIds && preExistingWalletIds.has(l.walletId)) {
            const live = prevLiveDeductions.get(l.id);
            if (live && live.walletId === l.walletId) {
                const origStatsDeduct = Number(l.statsWalletDeducted) > 0
                    ? Number(l.statsWalletDeducted)
                    : (Number(l.walletDeducted) || 0);
                const needStatsWalletDiff = Boolean(l.walletStatsTracked)
                    && origStatsDeduct > 0
                    && Math.abs(origStatsDeduct - (Number(live.deducted) || 0)) > 1e-8;
                return {
                    ...l,
                    ...(needStatsWalletDiff ? {
                        statsWalletId: l.statsWalletId || l.walletId,
                        statsWalletDeducted: origStatsDeduct,
                    } : {}),
                    walletDeducted: live.deducted,
                };
            }
        }
        // 환불 권한(walletId/walletDeducted)은 해제하되, 일별 byWallet 통계 정리용 귀속 정보는 독립 보존 (환불·소급 권한 부활 없음)
        const preserveStatsWallet = Boolean(l.walletStatsTracked) && (Number(l.statsWalletDeducted) > 0 || Number(l.walletDeducted) > 0);
        return {
            ...l,
            ...(preserveStatsWallet ? {
                statsWalletId: l.statsWalletId || l.walletId,
                statsWalletDeducted: Number(l.statsWalletDeducted) > 0 ? Number(l.statsWalletDeducted) : (Number(l.walletDeducted) || 0),
            } : {}),
            walletId: "",
            walletDeducted: 0,
        };
    });
}

/**
 * JSON 파일로부터 통계 & 로그 & 커스텀 프리셋 & 크레딧 지갑 복원
 */
function triggerImportCostData(onImported) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json,.json";
    input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return;
        try {
            const text = await file.text();
            const parsed = JSON.parse(text);
            const normalized = normalizeImportedBackup(parsed);
            if (!normalized) {
                throw new Error("올바른 Gemini 비용 계산기 백업 파일이 아니거나 유효한 데이터가 없습니다.");
            }
            if (normalized.schemaVersion > 3 && window.toastr) {
                toastr.info(`상위 스키마(v${normalized.schemaVersion}) 백업 파일입니다. 호환 가능한 항목만 안전하게 복원합니다.`);
            }
            const summaryLines = [];
            if (normalized.dailyStats !== null) summaryLines.push(`• 일별 통계: ${Object.keys(normalized.dailyStats).length}일 (덮어쓰기)`);
            if (normalized.recentLogs !== null) summaryLines.push(`• 최근 로그: ${normalized.recentLogs.length}건 (덮어쓰기)`);
            if (normalized.wallets && normalized.wallets.items.length > 0) summaryLines.push(`• 크레딧 지갑: ${normalized.wallets.items.length}개 (신규 항목 병합)`);
            if (normalized.customPresets.length > 0) summaryLines.push(`• 커스텀 단가: ${normalized.customPresets.length}개 (신규 항목 병합)`);
            if (normalized.settingsPatch) summaryLines.push(`• 환경 설정: ${Object.keys(normalized.settingsPatch).length}항목 (포함 항목만 반영)`);
            if (!confirm(`백업 파일 검증을 마쳤습니다. 아래 항목을 복원할까요?\n\n${summaryLines.join("\n")}`)) {
                return;
            }
            const needStats = normalized.dailyStats !== null || normalized.recentLogs !== null;
            const needLogs = normalized.dailyStats !== null || normalized.recentLogs !== null;
            const needWallets = (normalized.wallets && normalized.wallets.items.length > 0) || normalized.recentLogs !== null;

            const prevStatsRead = needStats ? readRawStorage(STATS_STORAGE_KEY) : { ok: true, value: null };
            const prevLogsRead = needLogs ? readRawStorage(RECENT_LOGS_KEY) : { ok: true, value: null };
            const prevWalletsRead = needWallets ? readRawStorage(WALLETS_STORAGE_KEY) : { ok: true, value: null };
            if (!prevStatsRead.ok || !prevLogsRead.ok || !prevWalletsRead.ok) {
                const failedLabel = !prevStatsRead.ok ? "일별 통계" : (!prevLogsRead.ok ? "최근 로그" : "크레딧 지갑");
                throw new Error(`기존 ${failedLabel} 데이터를 읽지 못해 안전을 위해 복원을 중단했습니다.`);
            }
            const parsedPrevLogs = needLogs ? parseJsonStorageStrict(prevLogsRead.value, "array") : { ok: true, value: [] };
            const parsedPrevWallets = needWallets ? parseJsonStorageStrict(prevWalletsRead.value, "wallets") : { ok: true, value: { activeId: "", paused: false, items: [] } };
            const prevLogsBeforeImport = parsedPrevLogs.ok ? parsedPrevLogs.value : [];
            let curW = parsedPrevWallets.ok ? parsedPrevWallets.value : { activeId: "", paused: false, items: [] };
            if (needWallets && !parsedPrevWallets.ok && normalized.wallets && normalized.wallets.items.length > 0) {
                const quarantined = preserveCorruptStorageRaw(WALLETS_STORAGE_KEY, prevWalletsRead.value);
                if (!quarantined) {
                    throw new Error("기존 손상 지갑 원문을 안전하게 보관하지 못해 복원을 중단했습니다.");
                }
                const replaceCorrupt = confirm(
                    "기존 크레딧 지갑 데이터가 손상되어 병합할 수 없습니다.\n손상된 원문을 별도 보관한 뒤, 백업 파일의 지갑 목록으로 교체할까요?"
                );
                if (!replaceCorrupt) return;
                curW = { activeId: "", paused: false, items: [] };
            }
            const preExistingWalletIds = new Set(curW.items.map(w => w.id));

            let restoredWalletCount = 0;
            const newlyRestoredWalletIds = new Set();
            if (normalized.wallets && normalized.wallets.items.length > 0) {
                const wasEmpty = curW.items.length === 0;
                const existingIds = new Set(curW.items.map(w => w.id));
                normalized.wallets.items.forEach(w => {
                    if (!existingIds.has(w.id)) {
                        curW.items.push(w);
                        existingIds.add(w.id);
                        newlyRestoredWalletIds.add(w.id);
                        restoredWalletCount += 1;
                    }
                });
                if (wasEmpty) {
                    curW.paused = normalized.wallets.paused;
                    curW.activeId = curW.items.some(w => w.id === normalized.wallets.activeId)
                        ? normalized.wallets.activeId
                        : (curW.paused ? "" : (curW.items[0]?.id || ""));
                } else if (!curW.activeId && !curW.paused && normalized.wallets.activeId && curW.items.some(w => w.id === normalized.wallets.activeId)) {
                    curW.activeId = normalized.wallets.activeId;
                }
            }

            // 기존 지갑 잔액을 유지(덮어쓰지 않음)할 때 이미 환불·삭제된 과거 거래의 환불·소급 권리가 부활해 이중 환불되는 현상 차단
            let logsToSave = normalized.recentLogs !== null
                ? reconcileImportedLogsWithWallets(normalized.recentLogs, preExistingWalletIds, newlyRestoredWalletIds, prevLogsBeforeImport)
                : null;
            // 통계 단독 복원 시 기존 로그를 일별 통계에서 분리(지갑 환불 권리는 유지)하여 구 로그 삭제가 새 통계를 오염시키지 않도록 방지
            if (normalized.dailyStats !== null && logsToSave === null && Array.isArray(prevLogsBeforeImport) && prevLogsBeforeImport.length > 0) {
                logsToSave = prevLogsBeforeImport.map(l => (l && !l.statsDetached ? { ...l, statsDetached: true } : l));
            } else if (normalized.dailyStats === null && logsToSave !== null) {
                const liveAttachedById = new Map(
                    (Array.isArray(prevLogsBeforeImport) ? prevLogsBeforeImport : [])
                        .filter(l => l && l.id && !l.statsDetached)
                        .map(l => [l.id, l])
                );
                const claimedStatsIds = new Set();
                logsToSave = logsToSave.map(l => {
                    if (!l) return l;
                    const live = l.id ? liveAttachedById.get(l.id) : null;
                    if (!live || claimedStatsIds.has(l.id)) {
                        return { ...l, statsDetached: true };
                    }
                    claimedStatsIds.add(l.id);
                    const liveStatsWId = live.statsWalletId || live.walletId || "";
                    const liveStatsWDeduct = Number(live.statsWalletDeducted) > 0
                        ? Number(live.statsWalletDeducted)
                        : (Number(live.walletDeducted) || 0);
                    const sameStatsImpact =
                        live.date === l.date
                        && Math.abs((Number(live.costKrw) || 0) - (Number(l.costKrw) || 0)) < 1e-6
                        && Math.abs((Number(live.costUsd) || 0) - (Number(l.costUsd) || 0)) < 1e-6
                        && Math.abs((Number(live.thinkCostKrw) || 0) - (Number(l.thinkCostKrw) || 0)) < 1e-6
                        && Math.abs((Number(live.baseCostUsd) || 0) - (Number(l.baseCostUsd) || 0)) < 1e-6
                        && Math.abs((Number(live.marginUsd) || 0) - (Number(l.marginUsd) || 0)) < 1e-6
                        && Math.abs((Number(live.savedUsd) || 0) - (Number(l.savedUsd) || 0)) < 1e-6
                        && Math.abs((Number(live.writeExtraUsd) || 0) - (Number(l.writeExtraUsd) || 0)) < 1e-6
                        && Boolean(live.statsV371) === Boolean(l.statsV371)
                        && Boolean(live.walletStatsTracked) === Boolean(l.walletStatsTracked)
                        && liveStatsWId === (l.statsWalletId || l.walletId || "")
                        && Math.abs(liveStatsWDeduct - (Number(l.statsWalletDeducted) > 0 ? Number(l.statsWalletDeducted) : (Number(l.walletDeducted) || 0))) < 1e-6
                        && (Number(live.totalInput) || 0) === (Number(l.totalInput) || 0)
                        && (Number(live.cacheTokens) || 0) === (Number(l.cacheTokens) || 0)
                        && (Number(live.cacheWriteTokens) || 0) === (Number(l.cacheWriteTokens) || 0)
                        && Boolean(live.cacheReported) === Boolean(l.cacheReported)
                        && Boolean(live.isEstimated) === Boolean(l.isEstimated)
                        && (live.pricingTier || "") === (l.pricingTier || "")
                        && (live.genType || "") === (l.genType || "")
                        && (live.category || "") === (l.category || "")
                        && (live.modelKey || "") === (l.modelKey || "")
                        && (live.modelLabel || "") === (l.modelLabel || "")
                        && (live.costSource || "") === (l.costSource || "")
                        && (live.callerLabel || "") === (l.callerLabel || "");
                    if (!sameStatsImpact) {
                        const merged = {
                            ...l,
                            date: live.date,
                            costUsd: live.costUsd,
                            costKrw: live.costKrw,
                            thinkCostUsd: live.thinkCostUsd || 0,
                            thinkCostKrw: live.thinkCostKrw || 0,
                            thinkTokens: live.thinkTokens || 0,
                            savedUsd: live.savedUsd || 0,
                            savedKrw: live.savedKrw || 0,
                            totalInput: live.totalInput || 0,
                            cacheTokens: live.cacheTokens || 0,
                            cacheWriteTokens: live.cacheWriteTokens || 0,
                            cacheReported: live.cacheReported,
                            isEstimated: Boolean(live.isEstimated),
                            ...(Number(live.jpyRate100) > 0 ? { jpyRate100: live.jpyRate100 } : {}),
                            category: live.category,
                            modelKey: live.modelKey,
                            modelLabel: live.modelLabel,
                            costSource: live.costSource || "",
                            callerLabel: live.callerLabel,
                            conservativeMult: Number(live.conservativeMult) > 0 ? Number(live.conservativeMult) : 1,
                        };
                        if (typeof live.baseCostUsd === "number") {
                            merged.baseCostUsd = live.baseCostUsd;
                            merged.baseCostKrw = live.baseCostKrw;
                            merged.marginUsd = live.marginUsd || 0;
                            merged.marginKrw = live.marginKrw || 0;
                        } else {
                            delete merged.baseCostUsd;
                            delete merged.baseCostKrw;
                            delete merged.marginUsd;
                            delete merged.marginKrw;
                        }
                        if (typeof live.writeExtraUsd === "number") {
                            merged.writeExtraUsd = live.writeExtraUsd;
                            merged.writeExtraKrw = live.writeExtraKrw || 0;
                        } else {
                            delete merged.writeExtraUsd;
                            delete merged.writeExtraKrw;
                        }
                        if (live.statsV371) merged.statsV371 = true;
                        else delete merged.statsV371;
                        if (live.walletStatsTracked) {
                            merged.walletStatsTracked = true;
                            if (!merged.walletId && liveStatsWId && liveStatsWDeduct > 0) {
                                merged.statsWalletId = liveStatsWId;
                                merged.statsWalletDeducted = liveStatsWDeduct;
                            } else {
                                delete merged.statsWalletId;
                                delete merged.statsWalletDeducted;
                            }
                        } else {
                            delete merged.walletStatsTracked;
                            delete merged.statsWalletId;
                            delete merged.statsWalletDeducted;
                        }
                        if (live.pricingTier) merged.pricingTier = live.pricingTier;
                        else delete merged.pricingTier;
                        if (live.genType) merged.genType = live.genType;
                        else delete merged.genType;
                        return merged;
                    }
                    return l;
                });
            }

            if (normalized.dailyStats !== null) {
                if (!saveDailyStats(normalized.dailyStats)) {
                    throw new Error("저장 공간이 부족하여 일별 통계를 복원하지 못했습니다.");
                }
            }
            if (logsToSave !== null) {
                if (!saveRecentLogs(logsToSave)) {
                    if (normalized.dailyStats !== null && !restoreRawStorage(STATS_STORAGE_KEY, prevStatsRead)) {
                        recordErrorLog("GCOST-IMPORT", "복원 롤백 실패(일별 통계)", new Error("restore failed"));
                    }
                    throw new Error("저장 공간이 부족하여 최근 로그를 복원하지 못했습니다.");
                }
            }
            if (restoredWalletCount > 0) {
                if (!saveWallets(curW)) {
                    if (logsToSave !== null) restoreRawStorage(RECENT_LOGS_KEY, prevLogsRead);
                    if (normalized.dailyStats !== null) restoreRawStorage(STATS_STORAGE_KEY, prevStatsRead);
                    throw new Error("저장 공간이 부족하여 크레딧 지갑을 복원하지 못했습니다.");
                }
            }
            if (normalized.dailyStats !== null) {
                notifiedBudgetFlags.clear();
            }
            let restoredPresetCount = 0;
            if (normalized.customPresets.length > 0) {
                const cur = getSettings();
                const existing = Array.isArray(cur.customPresets) ? [...cur.customPresets] : [];
                const existingIds = new Set(existing.map(c => c.id));
                normalized.customPresets.forEach(c => {
                    if (!existingIds.has(c.id)) {
                        existing.push(c);
                        existingIds.add(c.id);
                        restoredPresetCount += 1;
                    }
                });
                if (restoredPresetCount > 0) {
                    updateSettings({ customPresets: existing });
                }
            }
            let restoredSettingsCount = 0;
            let restoredSettingKeys = [];
            if (normalized.settingsPatch) {
                const beforeSettings = getSettings();
                const budgetKeys = ["budgetCurrency", "dailyBudgetKrw", "monthlyBudgetKrw", "dailyBudgetUsd", "monthlyBudgetUsd", "dailyBudgetJpy", "monthlyBudgetJpy"];
                const budgetChanged = budgetKeys.some(k => normalized.settingsPatch[k] !== undefined && normalized.settingsPatch[k] !== beforeSettings[k]);
                const menuChanged = normalized.settingsPatch.menuLocation !== undefined && normalized.settingsPatch.menuLocation !== beforeSettings.menuLocation;
                updateSettings(normalized.settingsPatch);
                restoredSettingKeys = Object.keys(normalized.settingsPatch);
                restoredSettingsCount = restoredSettingKeys.length;
                if (budgetChanged) {
                    notifiedBudgetFlags.clear();
                }
                if (normalized.settingsPatch.theme !== undefined) {
                    applyThemeClass(getSettings());
                }
                if (menuChanged) {
                    injectChatMenuButtons();
                }
                if (normalized.settingsPatch.showBadges !== undefined || normalized.settingsPatch.displayMode !== undefined) {
                    renderAllBadges();
                }
            }
            if (normalized.dailyStats !== null || logsToSave !== null || restoredWalletCount > 0) {
                clearSyncIdbState();
            }
            resolveErrorCode("GCOST-IMPORT");
            const extras = [];
            if (restoredPresetCount > 0) extras.push(`프리셋 ${restoredPresetCount}개`);
            if (restoredWalletCount > 0) extras.push(`지갑 ${restoredWalletCount}개`);
            if (restoredSettingsCount > 0) extras.push(`설정 ${restoredSettingsCount}항목`);
            const extraMsg = extras.length > 0 ? ` (${extras.join(" · ")} 포함)` : "";
            if (window.toastr) toastr.success(`백업 파일 복원을 완료했습니다.${extraMsg}`);
            if (typeof onImported === "function") onImported(restoredSettingKeys);
        } catch (err) {
            recordErrorLog("GCOST-IMPORT", "백업 JSON 복원", err);
            if (window.toastr) toastr.error(`복원 실패: ${toastText(err?.message || "파일을 읽을 수 없습니다.")}`);
        }
    };
    input.click();
}


/**
 * 호출 스택에서 API 요청을 시작한 확장 폴더명(또는 메인 채팅)을 식별
 */
function captureCallStack(limit = 25) {
    const prevLimit = Error.stackTraceLimit;
    try {
        if (typeof prevLimit === "number" && prevLimit < limit) Error.stackTraceLimit = limit;
        return new Error().stack || "";
    } catch {
        return "";
    } finally {
        if (typeof prevLimit === "number" && Error.stackTraceLimit !== prevLimit) {
            Error.stackTraceLimit = prevLimit;
        }
    }
}

function detectCallerFromStack(preCapturedStack = "") {
    try {
        const stack = typeof preCapturedStack === "string" && preCapturedStack
            ? preCapturedStack
            : captureCallStack(25);
        const frames = [];

        for (const line of stack.split("\n")) {
            const thirdMatch = line.match(/\/scripts\/extensions\/third-party\/([^/?#]+)\//);
            if (thirdMatch) {
                const extName = decodeURIComponent(thirdMatch[1]);
                const extLower = extName.toLowerCase();
                const isWrapper = WRAPPER_EXTENSION_FRAMES.some(w =>
                    w.ext.toLowerCase() === extLower && (!w.sub || line.includes(w.sub))
                );
                if (!isWrapper) {
                    frames.push({ kind: "ext", name: extName });
                }
                continue;
            }

            const builtinMatch = line.match(/\/scripts\/extensions\/([^/?#]+)\//);
            if (builtinMatch && builtinMatch[1] !== "third-party") {
                frames.push({ kind: "ext", name: decodeURIComponent(builtinMatch[1]) });
                continue;
            }

            if (/\/scripts\/(openai|textgen-settings|kai-settings|nai-settings|horde)\.js|\/script\.js/.test(line)) {
                frames.push({ kind: "core" });
            }
        }

        const firstCore = frames.findIndex(f => f.kind === "core");
        const outerExts = frames.filter((f, idx) => f.kind === "ext" && (firstCore < 0 || idx > firstCore));
        if (outerExts.length > 0) {
            return outerExts[outerExts.length - 1].name;
        }
        if (firstCore >= 0) {
            return "main";
        }
    } catch { /* ignore */ }
    return "unknown";
}

/**
 * URL이 추적 대상 LLM/AI 생성 엔드포인트인지 판별 (ST 백엔드 + 외부 직접 API 호출)
 */
function isTrackedApiRequest(url, method) {
    if (String(method || "GET").toUpperCase() !== "POST") return false;
    const raw = String(url || "");
    if (!raw) return false;

    let pathname = raw;
    try {
        pathname = new URL(raw, window.location.origin).pathname;
    } catch { /* keep raw */ }
    const lowerPath = pathname.toLowerCase();

    // 1. SillyTavern 기본 백엔드 생성 엔드포인트
    if (
        lowerPath.includes("/api/backends/chat-completions/generate") ||
        lowerPath.includes("/api/backends/text-completions/generate")
    ) {
        return true;
    }

    // 2. SillyTavern Google 엔드포인트 (단순 목록 조회 list-* 제외)
    if (lowerPath.includes("/api/google/")) {
        if (lowerPath.includes("list-") || lowerPath.includes("/models")) return false;
        return lowerPath.includes("generate");
    }

    // 3. 확장 내부에서 외부 API로 직접 호출하는 경우
    if (/\/chat\/completions\/?$/.test(lowerPath)) return true;
    if (/\/v1\/messages\/?$/.test(lowerPath)) return true;
    if (/\/v1\/responses\/?$/.test(lowerPath) || /\/responses\/?$/.test(lowerPath)) return true;
    if (/\/models\/[^/?:]+:(?:streamgeneratecontent|generatecontent)\/?$/.test(lowerPath)) return true;

    return false;
}

/**
 * Gemini 네이티브 URL 경로(/models/{model}:generateContent)에서 모델명 추출
 */
function extractModelFromUrl(url) {
    try {
        const pathname = new URL(String(url || ""), window.location.origin).pathname;
        const m = pathname.match(/\/models\/([^/?:]+):(?:streamGenerateContent|generateContent)/i);
        if (m && m[1]) return decodeURIComponent(m[1]);
    } catch { /* ignore */ }
    return "";
}

/**
 * 요청 본문에서 입력 텍스트 추출 (OpenAI / Anthropic / Gemini 네이티브 / Text Completion 대응)
 */
function extractInputTextFromBody(reqBody) {
    if (!reqBody || typeof reqBody !== "object") return "";
    const chunks = [];

    if (typeof reqBody.system === "string") {
        chunks.push(reqBody.system);
    } else if (Array.isArray(reqBody.system)) {
        chunks.push(reqBody.system.map(p => (typeof p === "string" ? p : (p?.text || ""))).join("\n"));
    }

    const sysInst = reqBody.systemInstruction || reqBody.system_instruction;
    if (sysInst?.parts && Array.isArray(sysInst.parts)) {
        chunks.push(sysInst.parts.map(p => p?.text || "").join("\n"));
    }

    if (typeof reqBody.instructions === "string") {
        chunks.push(reqBody.instructions);
    }
    if (typeof reqBody.input === "string") {
        chunks.push(reqBody.input);
    } else if (Array.isArray(reqBody.input)) {
        reqBody.input.forEach(item => {
            if (typeof item === "string") chunks.push(item);
            else if (typeof item?.content === "string") chunks.push(item.content);
            else if (Array.isArray(item?.content)) {
                chunks.push(item.content.map(c => (typeof c === "string" ? c : (c?.text || ""))).join("\n"));
            }
        });
    }

    if (Array.isArray(reqBody.messages)) {
        reqBody.messages.forEach(m => {
            if (typeof m?.content === "string") {
                chunks.push(m.content);
            } else if (Array.isArray(m?.content)) {
                chunks.push(m.content.map(c => (typeof c === "string" ? c : (c?.text || ""))).join("\n"));
            }
        });
    } else if (Array.isArray(reqBody.contents)) {
        reqBody.contents.forEach(c => {
            if (Array.isArray(c?.parts)) {
                chunks.push(c.parts.map(p => p?.text || "").join("\n"));
            }
        });
    } else if (typeof reqBody.prompt === "string") {
        chunks.push(reqBody.prompt);
    }

    return chunks.filter(Boolean).join("\n");
}

/**
 * 비스트리밍 JSON 응답에서 본문/추론 텍스트 추출 (OpenAI / Gemini / Anthropic 대응)
 */
function extractOutputFromResponseData(data) {
    if (!data || typeof data !== "object") return { outText: "", thinkText: "" };
    let outText = "";
    let thinkText = "";

    const choiceMsg = data.choices?.[0]?.message;
    if (choiceMsg) {
        if (typeof choiceMsg.content === "string") outText += choiceMsg.content;
        if (typeof choiceMsg.reasoning_content === "string") thinkText += choiceMsg.reasoning_content;
        else if (typeof choiceMsg.reasoning === "string") thinkText += choiceMsg.reasoning;
        return { outText, thinkText };
    }

    const gemParts = data.candidates?.[0]?.content?.parts;
    if (Array.isArray(gemParts)) {
        gemParts.forEach(p => {
            if (!p?.text) return;
            if (p.thought) thinkText += p.text;
            else outText += p.text;
        });
        return { outText, thinkText };
    }

    if (Array.isArray(data.content)) {
        data.content.forEach(p => {
            if (p?.type === "thinking" && typeof p.thinking === "string") thinkText += p.thinking;
            else if (typeof p?.text === "string") outText += p.text;
        });
        return { outText, thinkText };
    }

    if (typeof data.output_text === "string" && data.output_text) {
        outText += data.output_text;
    }
    if (Array.isArray(data.output)) {
        data.output.forEach(item => {
            if (!item || typeof item !== "object") return;
            if (item.type === "reasoning" && Array.isArray(item.summary)) {
                item.summary.forEach(s => { if (typeof s?.text === "string") thinkText += s.text; });
            } else if (!outText && Array.isArray(item.content)) {
                item.content.forEach(c => {
                    if (typeof c?.text === "string") outText += c.text;
                });
            }
        });
        if (outText || thinkText) return { outText, thinkText };
    }

    if (typeof data.choices?.[0]?.text === "string") {
        outText = data.choices[0].text;
    }

    return { outText, thinkText };
}

/**
 * [v3.6.5] 프롬프트 메시지 배열을 불변 { role, content } 스냅샷으로 복제 (원본 객체 변이/교체 일관성 보장)
 */
function clonePromptSnapshot(msgs) {
    if (!Array.isArray(msgs)) return null;
    return msgs.map(m => {
        if (!m || typeof m !== "object") return { role: "", content: "" };
        const raw = typeof m.content === "string"
            ? m.content
            : (Array.isArray(m.content) ? m.content.filter(p => p?.type === "text").map(p => p.text || "").join("") : "");
        return { role: String(m.role || ""), content: String(raw || "") };
    });
}

/**
 * [v3.6.5 P1-B] 전체 문자열 기반 경량 2-lane 해시 (프롬프트 원문 미보관 · 끝부분 지시 차이까지 구분)
 */
function hashFullString(str) {
    const s = String(str || "");
    let h1 = 2166136261 >>> 0;
    let h2 = 33554467 >>> 0;
    for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        h1 ^= c;
        h1 = Math.imul(h1, 16777619) >>> 0;
        h2 ^= (c + (i & 255));
        h2 = Math.imul(h2, 2246822519) >>> 0;
    }
    return `${h1.toString(36)}_${h2.toString(36)}`;
}

/**
 * [v3.6.5 P1-02 / P1-B] 재시도 가능한 메인 실패 요청의 전체 메시지(텍스트+이미지)·역할·순서·정규화 URL·공급자·모델 지문 생성
 */
function buildRequestRetrySignature(reqBody, url = "") {
    if (!reqBody || typeof reqBody !== "object") return "";
    let urlKey = String(url || "").split("?")[0].toLowerCase();
    try {
        const base = (typeof window !== "undefined" && (window.location?.origin || window.location?.href)) || "http://localhost/";
        const parsed = new URL(String(url || ""), base);
        urlKey = `${parsed.origin}${parsed.pathname}`.toLowerCase();
    } catch { /* fallback to stripped urlKey */ }
    const provider = String(reqBody.chat_completion_source || "").toLowerCase();
    const model = String(
        reqBody.model
        || reqBody.custom_model
        || reqBody.vertexai_model
        || reqBody.google_model
        || reqBody.claude_model
        || reqBody.openai_model
        || ""
    ).toLowerCase();
    const parts = [urlKey, provider, model];
    const hashPartValue = (val) => {
        const s = String(val || "");
        return s.length > 512 ? `${s.length}:${hashFullString(s)}` : `${s.length}:${s}`;
    };
    const serializeContent = (content) => {
        if (typeof content === "string") return `s:${content.length}:${content}`;
        if (!Array.isArray(content)) return "";
        return content.map(p => {
            if (!p || typeof p !== "object") return "";
            const pType = String(p.type || "").toLowerCase();
            if (pType === "text" || typeof p.text === "string") {
                const t = String(p.text || "");
                return `t:${t.length}:${t}`;
            }
            if (p.image_url !== undefined) {
                const imgUrl = typeof p.image_url === "string" ? p.image_url : (p.image_url?.url || "");
                const detail = typeof p.image_url === "object" ? (p.image_url?.detail || "") : "";
                return `img:${detail}:${hashPartValue(imgUrl)}`;
            }
            const inline = p.inlineData || p.inline_data;
            if (inline && typeof inline === "object") {
                return `inl:${String(inline.mimeType || inline.mime_type || "")}:${hashPartValue(inline.data || "")}`;
            }
            if (p.source && typeof p.source === "object") {
                return `src:${String(p.source.type || "")}:${String(p.source.media_type || "")}:${hashPartValue(p.source.data || p.source.url || "")}`;
            }
            if (p.fileData || p.file_data) {
                const fd = p.fileData || p.file_data;
                return `fd:${String(fd.mimeType || fd.mime_type || "")}:${hashPartValue(fd.fileUri || fd.file_uri || "")}`;
            }
            return `o:${pType}:${hashPartValue(JSON.stringify(p))}`;
        }).join("\u001e");
    };
    if (Array.isArray(reqBody.messages)) {
        parts.push(`m:${reqBody.messages.length}`);
        for (const m of reqBody.messages) {
            parts.push(`${String(m?.role || "").toLowerCase()}:${serializeContent(m?.content)}`);
        }
    } else if (typeof reqBody.prompt === "string") {
        parts.push(`p:${reqBody.prompt.length}:${reqBody.prompt}`);
    } else if (Array.isArray(reqBody.contents)) {
        parts.push(`c:${reqBody.contents.length}`);
        for (const c of reqBody.contents) {
            parts.push(`${String(c?.role || "").toLowerCase()}:${serializeContent(c?.parts)}`);
        }
    }
    return hashFullString(parts.join("\u001f"));
}

/**
 * [v3.6.5] 요청 본문(reqBody.messages)이 방금 준비된 메인 채팅 프롬프트와 동일한 본 채팅 요청인지 엄격 판별
 * - 마지막 지시(메시지)의 방향성 일치 필수: 앞부분만 공유하고 마지막 지시가 다른 보조 호출 차단(P1-B)
 * - 짧은 마지막 메시지에 접두사([user] 등)가 붙은 새 객체 교체는 방향성 포함(r.includes(p))으로 허용(P1-A)
 */
function doesRequestMatchPendingMainPrompt(reqBody, pendingMsgs) {
    if (!reqBody || typeof reqBody !== "object") return false;
    const reqType = String(reqBody.type || "").toLowerCase();
    if (reqType && !["normal", "continue", "regenerate", "swipe"].includes(reqType)) {
        return false;
    }
    const reqMsgs = Array.isArray(reqBody.messages) ? reqBody.messages : null;
    if (!reqMsgs || reqMsgs.length === 0) return false;

    const toNormEntry = (m) => {
        if (!m || typeof m !== "object") return null;
        const raw = typeof m.content === "string"
            ? m.content
            : (Array.isArray(m.content) ? m.content.filter(p => p?.type === "text").map(p => p.text || "").join("") : "");
        const text = String(raw || "").replace(/\s+/g, " ").trim();
        if (!text) return null;
        return { role: String(m.role || "").toLowerCase(), text };
    };

    const rList = reqMsgs.map(toNormEntry).filter(Boolean);
    if (rList.length === 0) return false;

    const matchesCandidateList = (candMsgs) => {
        if (!Array.isArray(candMsgs) || candMsgs.length === 0) return false;
        const pList = candMsgs.map(toNormEntry).filter(Boolean);
        if (pList.length === 0) return false;

        const msgMatchesDirectional = (p, r) => {
            if (p.role && r.role && p.role !== r.role) return false;
            if (p.text === r.text) return true;
            const pHead = p.text.slice(0, 160);
            const rHead = r.text.slice(0, 160);
            if (pHead === rHead) return true;
            // 전송 직전 접두사/래핑 추가([user] 등): 요청이 대기 원문 전체를 포함(최소 6자)할 때만 허용 (짧은 단어 역포함 차단)
            if (p.text.length >= 6 && r.text.includes(p.text)) return true;
            if (pHead.length >= 24 && rHead.length >= 24 && (r.text.includes(pHead) || p.text.includes(rHead))) {
                return true;
            }
            return false;
        };

        if (pList.length === 1) {
            if (rList.length === 1) return msgMatchesDirectional(pList[0], rList[0]);
            if (rList.length === 2 && rList[1].role === "system") return msgMatchesDirectional(pList[0], rList[0]);
            return false;
        }

        const maxExtra = Math.max(3, Math.ceil(pList.length * 0.25));
        if (rList.length < pList.length - 1 || rList.length > pList.length + maxExtra) {
            return false;
        }

        // 1. 마지막 메시지(최종 지시)가 요청 꼬리(최대 뒤 3개, 후행 system 훅 허용)에서 반드시 일치해야 함
        const pLast = pList[pList.length - 1];
        const tailStart = Math.max(0, rList.length - 3);
        let matchedLastIdx = -1;
        for (let j = rList.length - 1; j >= tailStart; j--) {
            if (msgMatchesDirectional(pLast, rList[j])) {
                matchedLastIdx = j;
                break;
            }
        }
        if (matchedLastIdx < 0) return false;

        // 2. 앞부분 메시지들(pList[0..n-2])도 역할·순서를 보존하며 충분히 일치해야 함
        const prefixCount = pList.length - 1;
        let rCursor = 0;
        let prefixMatched = 0;
        for (let i = 0; i < prefixCount && rCursor < matchedLastIdx; i++) {
            for (let j = rCursor; j < matchedLastIdx; j++) {
                if (msgMatchesDirectional(pList[i], rList[j])) {
                    prefixMatched += 1;
                    rCursor = j + 1;
                    break;
                }
            }
        }
        const minPrefixRequired = Math.max(1, Math.ceil(prefixCount * 0.7));
        return prefixMatched >= minPrefixRequired;
    };

    if (matchesCandidateList(pendingMsgs)) return true;
    if (lastSettingsReadyMessages && (Date.now() - lastSettingsReadyAt) < 180000) {
        if (matchesCandidateList(lastSettingsReadyMessages)) return true;
    }
    return false;
}

/**
 * 요청 URL, 페이로드, 호출 스택 기반으로 용도(메인/확장/요약/번역/부가기능) 및 출처 자동 분류
 */
function classifyCall(url, reqBody, caller, isQrMain = false) {
    const u = String(url || "").toLowerCase();
    const cLower = String(caller || "").toLowerCase();
    const isExternalExt = caller && caller !== "main" && caller !== "unknown";

    // 명확하게 메인 채팅 코어에서 호출된 경우
    if (caller === "main") {
        if (u.includes("translate")) {
            return { category: "translate", caller: "main", callerLabel: "번역" };
        }
        // Quick Reply(/gen·전개지시 QR 등)로 트리거된 생성은 quiet 타입이거나 팝업 입력 후 호출되어도 메인 QR 채팅으로 정확히 분류
        if (isQrMain) {
            lastMainGenStartedAt = 0;
            return { category: "main", caller: "qr", callerLabel: "QR" };
        }
        // 확장이 ctx.generateRaw() 등으로 채팅 없이 독립 호출한 경우 (GENERATION_STARTED 신호 없음 또는 quiet)
        // quiet 생성은 1회 소비해 메인 생성 도중 끼어든 generateQuietPrompt가 직후 메인 fetch를 덮어쓰지 않도록 분리
        const reqBodyTypeMain = String(reqBody?.type || "").toLowerCase();
        const isExplicitQuietMain = reqBodyTypeMain === "quiet";
        const hasMainGenSignal = (Date.now() - lastMainGenStartedAt) < 30000;
        const isActiveQuiet = lastQuietGenStartedAt > lastMainGenStartedAt && (Date.now() - lastQuietGenStartedAt) < 15000;
        const matchesPendingForCore = !isExplicitQuietMain && lastMainPromptAt > 0 && (Date.now() - lastMainPromptAt) < 180000 && doesRequestMatchPendingMainPrompt(reqBody, lastPendingPromptMessages);
        if (isExplicitQuietMain || (!matchesPendingForCore && (isActiveQuiet || !hasMainGenSignal))) {
            if (isActiveQuiet) lastQuietGenStartedAt = 0;
            return { category: "aux", caller: "external", callerLabel: "확장 · 부가기능" };
        }
        lastMainGenStartedAt = 0;
        lastMainPromptAt = 0;
        lastPendingPromptMessages = null;
        return { category: "main", caller: "main", callerLabel: "메인 채팅" };
    }

    // 방금 메인 채팅 전송(GENERATION_STARTED + CHAT_COMPLETION_PROMPT_READY) 또는 QR(/gen) 생성이 발생한 직후의 ST 백엔드 생성 요청은
    // QR/단축키/편의 확장을 거쳐 트리거되었더라도 본 채팅 요청이므로 메인으로 정확히 분류 (중복 집계 방지)
    // 1회 매칭 후 신호를 소비(0)하여 직후 1~2초 내 실행되는 자동 번역·요약 확장 및 generateRaw() 오분류를 차단
    const isStBackend = u.includes("/api/backends/");
    const isQrCaller = cLower === "quick-reply";
    const reqBodyType = String(reqBody?.type || "").toLowerCase();
    const isExplicitQuietBody = reqBodyType === "quiet" && !(isQrMain || isQrCaller);
    const isActiveQuietBackend = lastQuietGenStartedAt > lastMainGenStartedAt && (Date.now() - lastQuietGenStartedAt) < 15000;
    const isKnownAuxExtName = cLower.includes("translat") || cLower.includes("deepl") || cLower.includes("papago") || cLower.includes("summar") || cLower.includes("memory");
    const hasRecentPrompt180s = lastMainPromptAt > 0 && (Date.now() - lastMainPromptAt) < 180000;
    const isRecentMain = !isExternalExt && !isExplicitQuietBody && (Date.now() - lastMainGenStartedAt) < 30000 && (Date.now() - lastMainPromptAt) < 4000 && !isActiveQuietBackend;
    // 엄격한 다중 메시지 일치(역할·순서 보존) 시 180초 폴백 창과 동일하게 메인으로 귀속해 지연/래핑 이중 집계 차단
    const matchesPendingMain = hasRecentPrompt180s && !isExplicitQuietBody && !isKnownAuxExtName && doesRequestMatchPendingMainPrompt(reqBody, lastPendingPromptMessages);
    const isRecentQrMain = isQrCaller
        || (isQrMain && !isExternalExt && (Date.now() - lastMainPromptAt) < 10000);
    if ((isRecentMain || matchesPendingMain || isRecentQrMain) && isStBackend && !u.includes("translate")) {
        lastMainPromptAt = 0;
        lastMainGenStartedAt = 0;
        lastPendingPromptMessages = null;
        const triggeredByQr = isQrMain || cLower === "quick-reply";
        if (triggeredByQr) {
            return { category: "main", caller: "qr", callerLabel: "QR" };
        }
        return { category: "main", caller: "main", callerLabel: "메인 채팅" };
    }

    // 프롬프트 샘플 텍스트 (요약/번역 판별용)
    let sampleText = "";
    if (Array.isArray(reqBody?.messages)) {
        const lastMsgs = reqBody.messages.slice(-2);
        sampleText = lastMsgs.map(m => typeof m.content === "string" ? m.content : "").join(" ").toLowerCase();
    } else if (typeof reqBody?.prompt === "string") {
        sampleText = reqBody.prompt.slice(-600).toLowerCase();
    } else if (Array.isArray(reqBody?.contents)) {
        sampleText = reqBody.contents.slice(-2).flatMap(c => (c.parts || []).map(p => p.text || "")).join(" ").toLowerCase();
    }

    // 특정 서드파티/내장 확장이 독립 호출한 경우 (본 채팅과 무관하므로 main으로 오분류하지 않음)
    // 확장명이 이미 특정된 상태에서는 프롬프트 본문 키워드(예: 충돌 리포트·CSS 내 translate/요약 단어)로 오분류하지 않고 URL·확장명 기준으로만 판별
    if (isExternalExt) {
        if (u.includes("translate") || cLower.includes("translat") || cLower.includes("deepl") || cLower.includes("papago")) {
            return { category: "translate", caller, callerLabel: caller };
        }
        if (cLower.includes("summar") || cLower.includes("memory")) {
            return { category: "summary", caller, callerLabel: caller };
        }
        return { category: "ext", caller, callerLabel: caller };
    }

    // 스택으로 호출자를 특정하지 못한 경우 기존 휴리스틱 폴백
    if (u.includes("translate")) {
        return { category: "translate", caller: "translate", callerLabel: "번역" };
    }

    if (sampleText.includes("summarize") || sampleText.includes("summary") || sampleText.includes("요약")) {
        return { category: "summary", caller: "summary", callerLabel: "요약" };
    }
    if (sampleText.includes("translate") || sampleText.includes("번역")) {
        return { category: "translate", caller: "translate", callerLabel: "번역" };
    }
    return { category: isStBackend ? "aux" : "ext", caller: "external", callerLabel: isStBackend ? "부가기능" : "외부 API" };
}

/**
 * 응답 JSON 또는 SSE 청크에서 usage 메타데이터 추출
 * - Gemini 네이티브(candidatesTokenCount + thoughtsTokenCount): 별도 분리되어 있어 합산 대상
 * - OpenAI 호환(completion_tokens / output_tokens + reasoning_tokens): 스펙상 출력 총합에 reasoning이 이미 포함되어 있으므로 이중 합산 방지
 */
function extractUsageFromPayload(data) {
    if (!data || typeof data !== "object") return null;
    const rawU = data.usageMetadata || data.usage || data.message?.usage || data.response?.usageMetadata || data.response?.usage || null;
    const copilotUsage = data.copilot_usage || data.response?.copilot_usage || null;
    if (!rawU && (!copilotUsage || typeof copilotUsage !== "object")) return null;
    const u = rawU || {};

    const cacheTokens = Number(
        u.cachedContentTokenCount
        ?? u.cached_content_token_count
        ?? u.prompt_tokens_details?.cached_tokens
        ?? u.prompt_tokens_details?.cached_content_token_count
        ?? u.input_tokens_details?.cached_tokens
        ?? u.cached_tokens
        ?? u.cache_read_input_tokens
        ?? u.prompt_cache_hit_tokens
        ?? 0
    ) || 0;

    const cacheWriteTokens = Number(
        u.cache_creation_input_tokens
        ?? u.input_tokens_details?.cache_write_tokens
        ?? u.prompt_tokens_details?.cache_write_tokens
        ?? 0
    ) || 0;

    // Anthropic 네이티브 포맷은 input_tokens에 캐시 읽기/쓰기가 포함되지 않고 별도 분리됨
    const isAnthropicNative = (u.cache_creation_input_tokens !== undefined || u.cache_read_input_tokens !== undefined)
        && u.prompt_tokens === undefined
        && u.promptTokenCount === undefined;
    const totalInput = isAnthropicNative
        ? ((Number(u.input_tokens) || 0) + cacheTokens + cacheWriteTokens)
        : (Number(u.promptTokenCount ?? u.prompt_tokens ?? u.input_tokens ?? 0) || 0);

    let outTokens = 0;
    let thinkTokens = 0;
    let isSeparateThink = false;
    let hasExplicitOut = false;

    if (u.candidatesTokenCount !== undefined) {
        // Gemini 네이티브 포맷: candidatesTokenCount(본문)와 thoughtsTokenCount(생각)가 별도
        outTokens = Number(u.candidatesTokenCount) || 0;
        thinkTokens = Number(u.thoughtsTokenCount) || 0;
        isSeparateThink = true;
        hasExplicitOut = true;
    } else {
        // OpenAI / OpenRouter / Anthropic / Responses API 호환 포맷
        const rawOut = Number(u.completion_tokens ?? u.output_tokens ?? 0) || 0;
        const rawThink = Number(
            u.completion_tokens_details?.reasoning_tokens
            ?? u.output_tokens_details?.reasoning_tokens
            ?? u.reasoning_tokens
            ?? u.thoughtsTokenCount
            ?? 0
        ) || 0;
        const totalTokens = Number(u.total_tokens ?? u.totalTokenCount ?? 0) || 0;
        hasExplicitOut = rawOut > 0;

        // 예외적으로 total_tokens === input + rawOut + rawThink인 공급자(별도 분리형)만 그대로 합산하고,
        // 표준 OpenAI 포맷(rawOut 안에 reasoning이 이미 포함된 경우)은 본문/생각을 분리해 이중 과금 방지
        const isSeparateProvider = rawThink > 0 && totalTokens > 0 && (totalTokens === totalInput + rawOut + rawThink);
        isSeparateThink = isSeparateProvider;
        if (isSeparateProvider || rawThink === 0) {
            outTokens = rawOut;
            thinkTokens = rawThink;
        } else {
            outTokens = Math.max(0, rawOut - rawThink);
            thinkTokens = rawThink;
        }
    }

    // OpenRouter 실측 청구 달러(usage.cost / BYOK upstream_inference_cost) 및 GitHub Copilot 실측(copilot_usage) 추출
    // - BYOK는 플랫폼 수수료(u.cost)와 실제 추론비(upstream_inference_cost)가 분리되므로 우선 합산
    // - :free 무료 모델은 u.cost === 0(비-BYOK)으로 내려오므로 정확히 0원 처리
    // - Copilot은 1 AIU = $0.01 (1 USD = 1e11 nano-AIU) 기준으로 total_nano_aiu 또는 token_details 합산
    const hasCostField = u.cost !== undefined && u.cost !== null;
    const rawCost = hasCostField ? Number(u.cost) : NaN;
    const rawUpstreamCost = Number(u.cost_details?.upstream_inference_cost);
    let exactCostUsd = null;
    let exactCostSource = "";
    if (u.is_byok && Number.isFinite(rawUpstreamCost) && rawUpstreamCost > 0) {
        exactCostUsd = rawUpstreamCost + (Number.isFinite(rawCost) && rawCost > 0 ? rawCost : 0);
        exactCostSource = "openrouter";
    } else if (Number.isFinite(rawCost) && rawCost > 0) {
        exactCostUsd = rawCost;
        exactCostSource = "openrouter";
    } else if (hasCostField && rawCost === 0 && !u.is_byok) {
        exactCostUsd = 0;
        exactCostSource = "openrouter";
    }

    let extraCacheWrite = cacheWriteTokens;
    if (copilotUsage && typeof copilotUsage === "object") {
        if (Array.isArray(copilotUsage.token_details) && extraCacheWrite === 0) {
            const cwItem = copilotUsage.token_details.find(d => d && d.token_type === "cache_write");
            if (cwItem) extraCacheWrite = Number(cwItem.token_count) || 0;
        }
        if (exactCostUsd === null) {
            const nanoAiu = Number(copilotUsage.total_nano_aiu);
            if (copilotUsage.total_nano_aiu !== undefined && copilotUsage.total_nano_aiu !== null && Number.isFinite(nanoAiu) && nanoAiu >= 0) {
                exactCostUsd = nanoAiu / 1e11;
                exactCostSource = "copilot";
            } else if (Array.isArray(copilotUsage.token_details) && copilotUsage.token_details.length > 0) {
                let sumUsd = 0;
                let hasValid = false;
                for (const d of copilotUsage.token_details) {
                    const tc = Number(d?.token_count) || 0;
                    const bs = Number(d?.batch_size) || 1_000_000;
                    const cpb = Number(d?.cost_per_batch);
                    if (Number.isFinite(cpb) && bs > 0) {
                        sumUsd += (tc / bs) * (cpb / 1e11);
                        hasValid = true;
                    }
                }
                if (hasValid) {
                    exactCostUsd = sumUsd;
                    exactCostSource = "copilot";
                }
            }
        }
    }

    const hasExplicitCacheField = (
        u.cachedContentTokenCount !== undefined
        || u.cached_content_token_count !== undefined
        || u.prompt_tokens_details?.cached_tokens !== undefined
        || u.prompt_tokens_details?.cached_content_token_count !== undefined
        || u.input_tokens_details?.cached_tokens !== undefined
        || u.cached_tokens !== undefined
        || u.cache_read_input_tokens !== undefined
        || u.prompt_cache_hit_tokens !== undefined
    );
    const isGeminiNativeUsage = (
        u.candidatesTokenCount !== undefined
        || u.promptTokenCount !== undefined
        || data.usageMetadata !== undefined
        || data.response?.usageMetadata !== undefined
    );
    const cacheReported = Boolean(hasExplicitCacheField || isGeminiNativeUsage || isAnthropicNative || cacheTokens > 0);

    if (totalInput === 0 && outTokens === 0 && thinkTokens === 0 && exactCostUsd === null) return null;
    const clampedCache = totalInput > 0 ? Math.min(totalInput, Math.max(0, cacheTokens)) : Math.max(0, cacheTokens);
    const clampedCacheWrite = totalInput > 0 ? Math.min(Math.max(0, totalInput - clampedCache), Math.max(0, extraCacheWrite)) : Math.max(0, extraCacheWrite);
    const rawOutTotal = (!isSeparateThink && hasExplicitOut) ? (outTokens + thinkTokens) : 0;
    return {
        totalInput,
        cacheTokens: clampedCache,
        cacheWriteTokens: clampedCacheWrite,
        outTokens,
        thinkTokens,
        rawOutTotal,
        exactCostUsd,
        exactCostSource,
        isCopilotUsage: Boolean(copilotUsage),
        cacheReported,
        isSeparateThink,
        hasExplicitOut,
    };
}

/**
 * 다중 SSE 청크에 걸쳐 usage가 분산·부분 전달되는 프록시(Cloudflare/Anthropic 등)에서
 * 앞선 청크의 cached_tokens·cacheWriteTokens 등이 뒤 청크의 0/미포함 값으로 덮어쓰여 소실되지 않도록 필드 단위 병합
 */
function mergeUsage(prev, next) {
    if (!next) return prev;
    if (!prev) return next;
    const totalInput = Math.max(Number(prev.totalInput) || 0, Number(next.totalInput) || 0);
    let cacheTokens = Math.max(Number(prev.cacheTokens) || 0, Number(next.cacheTokens) || 0);
    if (totalInput > 0 && cacheTokens > totalInput) cacheTokens = totalInput;
    const cacheWriteTokens = Math.max(Number(prev.cacheWriteTokens) || 0, Number(next.cacheWriteTokens) || 0);
    const prevOut = Number(prev.outTokens) || 0;
    const nextOut = Number(next.outTokens) || 0;
    const prevThink = Number(prev.thinkTokens) || 0;
    const nextThink = Number(next.thinkTokens) || 0;
    const isSeparateThink = Boolean(prev.isSeparateThink || next.isSeparateThink);
    const hasExplicitOut = Boolean(prev.hasExplicitOut || next.hasExplicitOut);
    let outTokens = Math.max(prevOut, nextOut);
    const thinkTokens = Math.max(prevThink, nextThink);
    let rawOutTotal = 0;
    // OpenAI 호환 SSE(출력 총합 안에 reasoning이 포함되는 규격)에서 청크별로 총 출력과 reasoning_tokens가 분리·반복 도착할 때 이중 합산 방지
    if (!isSeparateThink) {
        const prevRawTotal = Number(prev.rawOutTotal) || (prev.hasExplicitOut ? (prevOut + prevThink) : 0);
        const nextRawTotal = Number(next.rawOutTotal) || (next.hasExplicitOut ? (nextOut + nextThink) : 0);
        rawOutTotal = Math.max(prevRawTotal, nextRawTotal);
        if (rawOutTotal > 0) {
            outTokens = Math.max(0, rawOutTotal - thinkTokens);
        }
    }
    const hasNextCost = next.exactCostUsd !== null && next.exactCostUsd !== undefined;
    return {
        totalInput,
        cacheTokens,
        cacheWriteTokens,
        outTokens,
        thinkTokens,
        rawOutTotal,
        exactCostUsd: hasNextCost ? next.exactCostUsd : prev.exactCostUsd,
        exactCostSource: hasNextCost ? next.exactCostSource : prev.exactCostSource,
        isCopilotUsage: Boolean(prev.isCopilotUsage || next.isCopilotUsage),
        cacheReported: Boolean(prev.cacheReported || next.cacheReported),
        isSeparateThink,
        hasExplicitOut,
    };
}

/**
 * 비표준/분할 SSE 꼬리에서 공식 캐시 토큰 키가 JSON 파싱에 누락된 경우에만 제한적으로 추출 (미확인 시 0 유지)
 */
function extractCacheTokensFromSseTail(sseTail, maxInput) {
    if (!sseTail || !maxInput || maxInput <= 0) return 0;
    const re = /"(?:cachedContentTokenCount|cached_content_token_count|cached_tokens|cache_read_input_tokens|prompt_cache_hit_tokens)"\s*:\s*(\d+)/g;
    let best = 0;
    let m;
    while ((m = re.exec(sseTail)) !== null) {
        const val = Number(m[1]) || 0;
        if (val > best) best = val;
    }
    return best > 0 ? Math.min(best, maxInput) : 0;
}

/**
 * Gemini 4 Token 0 직렬화(도구 선언 · 추론 강도) 변경 감지용 경량 설정 지문 추출
 */
function extractRequestConfigSig(reqBody) {
    if (!reqBody || typeof reqBody !== "object") return "";
    try {
        const parts = [];
        const tools = Array.isArray(reqBody.tools) ? reqBody.tools : (Array.isArray(reqBody.functions) ? reqBody.functions : null);
        if (tools && tools.length > 0) {
            const names = tools.map(t => t?.function?.name || t?.name || (Array.isArray(t?.functionDeclarations) ? t.functionDeclarations.map(d => d?.name || "").join(",") : "") || "tool").sort();
            parts.push(`t:${hashShortText(names.join("|"))}`);
        }
        const thinkLevel = reqBody.reasoning_effort
            ?? reqBody.reasoning?.effort
            ?? reqBody.generationConfig?.thinkingConfig?.thinkingLevel
            ?? reqBody.generationConfig?.thinkingConfig?.thinkingBudget
            ?? reqBody.thinking?.budget_tokens
            ?? "";
        if (thinkLevel !== "" && thinkLevel !== undefined && thinkLevel !== null) {
            parts.push(`r:${String(thinkLevel).toLowerCase()}`);
        }
        return parts.join("|");
    } catch {
        return "";
    }
}

/**
 * [핵심 기능] window.fetch 인터셉터로 모든 LLM 호출(메인 + 독립 확장/외부 직접 API/요약/번역/멀티모델) 자동 추적
 */
function installFetchInterceptor() {
    if (window.__gcostFetchInstalled) return;
    window.__gcostFetchInstalled = true;

    const originalFetch = window.fetch.bind(window);

    window.fetch = async function (...args) {
        // [최적화 Fast-Path] 일반 GET 요청(아바타·CSS·설정 등)은 settings 조회나 URL 파싱 없이 즉시 통과
        const req0 = args[0];
        const options = args[1] || {};
        const method = options.method || (req0 && typeof req0 === "object" && !(req0 instanceof URL) ? req0.method : "") || "GET";
        if (String(method).toUpperCase() !== "POST") {
            return originalFetch(...args);
        }

        const url = typeof req0 === "string"
            ? req0
            : (req0 instanceof URL ? req0.href : (req0?.url || ""));
        const lowerUrl = url.toLowerCase();
        if (
            !lowerUrl.includes("generate") &&
            !lowerUrl.includes("completions") &&
            !lowerUrl.includes("/v1/messages") &&
            !lowerUrl.includes("/responses")
        ) {
            return originalFetch(...args);
        }

        const settings = getSettings();
        const isGenEndpoint =
            settings.enabled &&
            settings.interceptFetch &&
            isTrackedApiRequest(url, method);

        if (!isGenEndpoint) {
            return originalFetch(...args);
        }

        // fetch 호출 시점의 동기 스택을 1회만 캡처해 호출자 식별과 QR 경유 여부를 함께 판별
        const rawStack = captureCallStack(25);
        const detectedCaller = detectCallerFromStack(rawStack);
        const isQuietNow = lastQuietGenStartedAt > lastMainGenStartedAt && (Date.now() - lastQuietGenStartedAt) < 15000;
        const hasMainSigNow = (Date.now() - lastMainGenStartedAt) < 30000;
        const isQrMain = lastPromptTriggeredByQr
            || /\/quick-reply\//i.test(rawStack)
            || (!isQuietNow && hasMainSigNow && (Date.now() - lastQrTriggerAt) < 15000);

        let reqBody = null;
        try {
            if (typeof options.body === "string") {
                reqBody = JSON.parse(options.body);
            } else if (options.body === undefined && typeof Request !== "undefined" && req0 instanceof Request) {
                const clonedReqText = await req0.clone().text();
                if (clonedReqText) reqBody = JSON.parse(clonedReqText);
            }
        } catch { /* ignore */ }

        const flexOptions = (options.headers === undefined && typeof Request !== "undefined" && req0 instanceof Request)
            ? { ...options, headers: req0.headers }
            : options;
        const { requestedFlex } = extractFlexSignalsFromRequest(flexOptions, reqBody);
        const snapshotPendingPromptMessages = Array.isArray(lastPendingPromptMessages) ? lastPendingPromptMessages.slice() : null;
        const reqRetrySig = buildRequestRetrySignature(reqBody, url);
        let { category, caller, callerLabel } = classifyCall(url, reqBody, detectedCaller, isQrMain);
        // [v3.6.5 P1-02] 외부 재시도 확장이 429/연결 오류 후 같은 본문으로 재전송 시 메인으로 복구
        const reqBodyTypeRetry = String(reqBody?.type || "").toLowerCase();
        if (
            category !== "main"
            && lowerUrl.includes("/api/backends/")
            && !lowerUrl.includes("translate")
            && reqBodyTypeRetry !== "quiet"
            && lastRetryableMainFailure
            && lastRetryableMainFailure.chatSeq === chatGenerationSeq
            && reqRetrySig
            && lastRetryableMainFailure.sig === reqRetrySig
            && (Date.now() - lastRetryableMainFailure.ts) < 60000
        ) {
            category = "main";
            caller = lastRetryableMainFailure.caller || "main";
            callerLabel = lastRetryableMainFailure.callerLabel || "메인 채팅";
            lastRetryableMainFailure = null;
        }
        const reqWalletHint = captureWalletMatchHint(reqBody, category, caller, callerLabel, url);
        const callGenType = (category === "main") ? lastMainGenType : "";
        const reqChatSeq = chatGenerationSeq;
        const reqChatId = category === "main" ? getCurrentChatId() : "";
        const reqPrefixHash = (category === "main" && lastPromptPrefixHash && (!lastPromptPrefixChatId || lastPromptPrefixChatId === reqChatId))
            ? lastPromptPrefixHash
            : "";
        const reqPromptTokens = category === "main" ? lastPromptTokens : 0;
        const reqPendingPromptMessages = (category === "main") ? snapshotPendingPromptMessages : null;
        const reqMainSeq = category === "main" ? ++mainFetchSeq : 0;
        if (category === "main") {
            lastPromptTriggeredByQr = false;
            lastQrTriggerAt = 0;
            // 이전 Impersonate 등 미소비 레코드가 새 응답 말풍선에 잘못 붙는 현상 차단
            lastCapturedMainRecord = null;
        }
        const reqModel = reqBody?.model
            || reqBody?.custom_model
            || reqBody?.vertexai_model
            || reqBody?.google_model
            || reqBody?.claude_model
            || reqBody?.openai_model
            || extractModelFromUrl(url)
            || (category === "main" ? getActiveStModelName() : "")
            || reqBody?.chat_completion_source
            || "";

        const isStBackendReq = lowerUrl.includes("/api/backends/") && category !== "translate" && category !== "summary" && category !== "ext" && category !== "aux";
        const reqBackendSeq = isStBackendReq ? ++stBackendFetchSeq : 0;
        if (isStBackendReq) {
            lastStBackendFetchStartedAt = Date.now();
            lastStBackendRecord = null;
        }
        let response;
        try {
            response = await originalFetch(...args);
        } catch (fetchErr) {
            const isUserAbort = fetchErr?.name === "AbortError" || /abort/i.test(String(fetchErr?.message || ""));
            if (category === "main" && reqMainSeq === mainFetchSeq) {
                if (isUserAbort) {
                    lastRetryableMainFailure = null;
                } else if (reqRetrySig && reqMainSeq > stoppedMainFetchSeq) {
                    lastRetryableMainFailure = {
                        chatSeq: reqChatSeq,
                        sig: reqRetrySig,
                        caller,
                        callerLabel,
                        ts: Date.now(),
                    };
                }
            }
            throw fetchErr;
        }

        if (category === "main" && reqMainSeq === mainFetchSeq) {
            if (response.ok) {
                lastRetryableMainFailure = null;
            } else if (reqRetrySig && reqMainSeq > stoppedMainFetchSeq && (response.status === 429 || response.status === 408 || response.status >= 500)) {
                lastRetryableMainFailure = {
                    chatSeq: reqChatSeq,
                    sig: reqRetrySig,
                    caller,
                    callerLabel,
                    ts: Date.now(),
                };
            }
        }

        // 비동기 백그라운드에서 복제된 응답 분석 (실리태번 스트리밍/성능에 영향 없음)
        const analyzePromise = (async () => {
            try {
                if (!response.ok) {
                    // [v3.4.4] 429/5xx 등 메인 응답 실패 시 대기 프롬프트 상태를 비워 기본 프리셋(Carbon) 폴백 오표기 차단
                    if (category === "main" && reqMainSeq === mainFetchSeq) {
                        lastPromptTokens = 0;
                        lastPendingPromptMessages = null;
                        if (window.toastr && (Date.now() - lastHttpErrorToastAt) > 3000) {
                            lastHttpErrorToastAt = Date.now();
                            const statusLabel = response.status ? `HTTP ${response.status}` : "응답 오류";
                            toastr.info(
                                `응답이 정상 완료되지 않아(${statusLabel}) 이번 턴은 비용 집계에서 제외했어요.`,
                                "응답 미완료 안내",
                                { timeOut: 5000 }
                            );
                        }
                    }
                    return;
                }
                const cloned = response.clone();
                const contentType = (cloned.headers.get("content-type") || "").toLowerCase();
                const respTierHeader = String(cloned.headers.get("x-gemini-service-tier") || "").trim().toLowerCase();
                let responseTier = (respTierHeader === "flex" || respTierHeader === "standard" || respTierHeader === "priority") ? respTierHeader : "";
                let hasTrafficType = false;

                // 바이너리(오디오/이미지) 응답은 LLM 텍스트 단가와 다르므로 본문 파싱·집계 생략
                const isBinaryResp = contentType.startsWith("audio/") || contentType.startsWith("image/") || contentType.includes("octet-stream");

                let usage = null;
                let sseTail = "";
                let hasStreamError = false;
                let hasRateLimit429Error = false;
                let wasStreamAborted = false;
                let hasFinalUsage = false;
                let respModel = reqModel;
                let hasModelVersion = false;
                const applyModelFromPayload = (obj) => {
                    if (!obj || typeof obj !== "object") return;
                    const mv = obj.modelVersion || obj.response?.modelVersion;
                    if (mv) {
                        respModel = mv;
                        hasModelVersion = true;
                        return;
                    }
                    if (hasModelVersion) return;
                    const m = obj.model || obj.message?.model || obj.response?.model;
                    if (m) respModel = m;
                };
                const outChunks = [];
                const thinkChunks = [];

                const processSseLine = (line) => {
                    const trimmed = line.trim();
                    if (!trimmed.startsWith("data:")) return;
                    const jsonStr = trimmed.slice(5).trim();
                    if (!jsonStr || jsonStr === "[DONE]") return;
                    try {
                        const chunk = JSON.parse(jsonStr);
                        if (chunk?.error || chunk?.response?.error || chunk?.type === "error" || chunk?.type === "response.failed") {
                            hasStreamError = true;
                            const errCode = Number(chunk?.error?.code ?? chunk?.response?.error?.code ?? chunk?.error?.status);
                            if (errCode === 429) hasRateLimit429Error = true;
                        }
                        applyModelFromPayload(chunk);
                        const tInfo = extractTierFromPayload(chunk);
                        if (tInfo.hasTrafficType) hasTrafficType = true;
                        if (tInfo.tier) responseTier = tInfo.tier;
                        const u = extractUsageFromPayload(chunk);
                        if (u) {
                            usage = mergeUsage(usage, u);
                            const isInitialOnly = chunk?.type === "message_start" || (Boolean(chunk?.message?.usage) && !chunk?.usage);
                            if (!isInitialOnly && u.hasExplicitOut && (u.outTokens > 0 || u.thinkTokens > 0)) {
                                hasFinalUsage = true;
                            }
                        }

                        // OpenAI SSE
                        const delta = chunk.choices?.[0]?.delta;
                        if (delta?.content) outChunks.push(delta.content);
                        if (delta?.reasoning_content || delta?.reasoning) {
                            thinkChunks.push(delta.reasoning_content || delta.reasoning);
                        }

                        // OpenAI Responses API SSE
                        if (chunk.type === "response.output_text.delta" && typeof chunk.delta === "string") {
                            outChunks.push(chunk.delta);
                        }
                        if (chunk.type === "response.reasoning_summary_text.delta" && typeof chunk.delta === "string") {
                            thinkChunks.push(chunk.delta);
                        }

                        // Anthropic SSE
                        if (chunk.delta?.type === "text_delta" && chunk.delta.text) {
                            outChunks.push(chunk.delta.text);
                        }
                        if (chunk.delta?.type === "thinking_delta" && chunk.delta.thinking) {
                            thinkChunks.push(chunk.delta.thinking);
                        }

                        // Gemini 네이티브 SSE
                        const gemParts = chunk.candidates?.[0]?.content?.parts;
                        if (Array.isArray(gemParts)) {
                            for (const p of gemParts) {
                                if (!p?.text) continue;
                                if (p.thought) thinkChunks.push(p.text);
                                else outChunks.push(p.text);
                            }
                        }
                    } catch { /* ignore partial */ }
                };

                const looksLikeStream = contentType.includes("text/event-stream")
                    || (Boolean(reqBody?.stream || reqBody?.streaming) && !contentType.includes("application/json"));
                let parsedAsSse = looksLikeStream;

                if (isBinaryResp) {
                    cloned.body?.cancel().catch(() => {});
                } else if (looksLikeStream) {
                    const reader = cloned.body?.getReader();
                    if (reader) {
                        const decoder = new TextDecoder("utf-8");
                        let buffer = "";
                        while (true) {
                            let step;
                            try {
                                step = await reader.read();
                            } catch (readErr) {
                                // [v3.5.7] HTTP 200 스트림 수신 중 사용자 Stop(AbortError)뿐만 아니라 프록시 타임아웃·네트워크 끊김도
                                // 서버가 이미 프롬프트를 처리한 상태이므로 전송된 입력·부분 출력 비용을 보수적으로 보존
                                if (!(readErr?.name === "AbortError" || /abort/i.test(String(readErr?.message || "")))) {
                                    recordErrorLog("GCOST-FETCH", "스트림 수신 중 연결 끊김", readErr);
                                }
                                wasStreamAborted = true;
                                break;
                            }
                            const { done, value } = step;
                            if (done) {
                                const tail = decoder.decode();
                                if (tail) {
                                    sseTail = (sseTail + tail).slice(-16384);
                                    buffer += tail;
                                }
                                break;
                            }
                            const decoded = decoder.decode(value, { stream: true });
                            sseTail = (sseTail + decoded).slice(-16384);
                            buffer += decoded;
                            const lines = buffer.split("\n");
                            buffer = lines.pop() || "";
                            for (const line of lines) processSseLine(line);
                        }
                        if (buffer.trim()) processSseLine(buffer);
                        if (wasStreamAborted) {
                            // 생성 중지(Stop) 시에도 이미 전송된 입력·일부 출력 비용을 보수적으로 보존
                            cloned.body?.cancel().catch(() => {});
                        }
                    }
                    if (usage && usage.totalInput > 0 && usage.cacheTokens === 0) {
                        const fallbackCache = extractCacheTokensFromSseTail(sseTail, usage.totalInput);
                        if (fallbackCache > 0) {
                            usage.cacheTokens = Math.min(usage.totalInput, fallbackCache);
                            if (usage.cacheTokens + (usage.cacheWriteTokens || 0) > usage.totalInput) {
                                usage.cacheWriteTokens = Math.max(0, usage.totalInput - usage.cacheTokens);
                            }
                            usage.cacheReported = true;
                        }
                    }
                } else {
                    const rawText = await cloned.text();
                    const trimmedRaw = rawText.trimStart();
                    if (!trimmedRaw) {
                        // 빈 응답은 무시
                    } else if (trimmedRaw.startsWith("data:") || trimmedRaw.includes("\ndata:")) {
                        // Content-Type이 text/event-stream이 아니어도 본문이 SSE 형식이면 SSE 파서로 안전 처리
                        parsedAsSse = true;
                        trimmedRaw.split("\n").forEach(processSseLine);
                        if (usage && usage.totalInput > 0 && usage.cacheTokens === 0) {
                            const fallbackCache = extractCacheTokensFromSseTail(trimmedRaw.slice(-16384), usage.totalInput);
                            if (fallbackCache > 0) {
                                usage.cacheTokens = Math.min(usage.totalInput, fallbackCache);
                                usage.cacheReported = true;
                            }
                        }
                    } else if (trimmedRaw.startsWith("<")) {
                        // 프록시(Cloudflare 등)가 HTTP 200으로 HTML 오류 페이지를 반환한 경우 JSON 파싱 오류 없이 무시
                    } else {
                        const data = JSON.parse(trimmedRaw);
                        const items = Array.isArray(data) ? data : [data];
                        for (const item of items) {
                            if (!item || typeof item !== "object") continue;
                            if (item?.error || item?.response?.error || item?.type === "error") {
                                hasStreamError = true;
                                const errCode = Number(item?.error?.code ?? item?.response?.error?.code ?? item?.error?.status);
                                if (errCode === 429) hasRateLimit429Error = true;
                            }
                            applyModelFromPayload(item);
                            const tInfo = extractTierFromPayload(item);
                            if (tInfo.hasTrafficType) hasTrafficType = true;
                            if (tInfo.tier) responseTier = tInfo.tier;
                            const u = extractUsageFromPayload(item);
                            if (u) {
                                usage = mergeUsage(usage, u);
                                hasFinalUsage = true;
                            }
                            const extracted = extractOutputFromResponseData(item);
                            if (extracted.outText) outChunks.push(extracted.outText);
                            if (extracted.thinkText) thinkChunks.push(extracted.thinkText);
                        }
                    }
                }

                const curSettings = getSettings();
                const connInfo = detectCurrentStConnection(url, reqBody, curSettings, hasTrafficType, Boolean(usage?.isCopilotUsage));
                // [v3.4.5] 12/15 AI Studio Argon 지원 종료 후 Argon 요청이 Carbon으로 자동 라우팅된 경우 세션당 1회 안내
                if (!warnedArgonRouted && window.toastr && String(reqModel || "").toLowerCase().includes("argon") && String(respModel || "").toLowerCase().includes("carbon")) {
                    warnedArgonRouted = true;
                    toastr.info(
                        "AI Studio의 Argon 지원이 끝났어요. 방금 요청은 Carbon으로 연결됐어요.",
                        "Argon → Carbon 자동 연결",
                        { timeOut: 7000 }
                    );
                }
                const resolved = resolveModelPricing(respModel, curSettings, connInfo);

                let totalInput = 0;
                let cacheTokens = 0;
                let cacheWriteTokens = 0;
                let normalInput = 0;
                let outTokens = 0;
                let thinkTokens = 0;
                let isEstimated = true;
                let cacheReported = true;
                let exactCostUsd = null;

                if (curSettings.autoCache && usage) {
                    totalInput = usage.totalInput;
                    cacheTokens = totalInput > 0 ? Math.min(totalInput, usage.cacheTokens) : usage.cacheTokens;
                    cacheWriteTokens = totalInput > 0
                        ? Math.min(Math.max(0, totalInput - cacheTokens), usage.cacheWriteTokens || 0)
                        : (usage.cacheWriteTokens || 0);
                    normalInput = Math.max(0, totalInput - cacheTokens - cacheWriteTokens);
                    outTokens = usage.outTokens;
                    thinkTokens = usage.thinkTokens;
                    exactCostUsd = usage.exactCostUsd ?? null;
                    cacheReported = usage.cacheReported !== false;
                    isEstimated = false;
                    // 명시적 429 레이트 리밋 오류 청크가 확정 청구액·실질 출력 없이 입력 usage만 실어 보낸 경우 오과금 방지
                    if (hasRateLimit429Error && exactCostUsd === null && outTokens === 0 && thinkTokens === 0 && !outChunks.join("").trim() && !thinkChunks.join("").trim()) {
                        if (category === "main" && reqMainSeq === mainFetchSeq) {
                            lastPromptTokens = 0;
                            lastPendingPromptMessages = null;
                        }
                        return;
                    }
                    // 앞선 청크에 초기 usage만 실린 뒤 스트림이 끊기거나 최종 출력 usage 없이 EOF로 종료된 경우(Claude message_start·Gemini 앞청크·OpenAI 입력 단독 등)
                    // 수집된 부분 출력·생각 텍스트 토큰으로 보완하고 추정으로 표시하되, 확정 청구액(exactCostUsd)과 정상 최종 usage는 유지
                    if ((wasStreamAborted || hasStreamError || (parsedAsSse && !hasFinalUsage)) && exactCostUsd === null) {
                        const partialOutText = outChunks.join("");
                        const partialThinkText = thinkChunks.join("");
                        const partialOutTok = partialOutText ? await getTokenCountAsync(partialOutText) : 0;
                        const partialThinkTok = partialThinkText ? await getTokenCountAsync(partialThinkText) : 0;
                        const mergedTotal = Math.max(outTokens + thinkTokens, partialOutTok + partialThinkTok);
                        if (mergedTotal > outTokens + thinkTokens || (wasStreamAborted && !hasFinalUsage)) isEstimated = true;
                        thinkTokens = Math.max(thinkTokens, partialThinkTok);
                        outTokens = Math.max(0, mergedTotal - thinkTokens);
                    }
                } else {
                    // API가 usage 실측도 안 주고 실질적인 출력·생각 텍스트가 없거나(프록시 keep-alive 공백 포함),
                    // 스트림 내부 에러(429/5xx)만 내려온 경우 0원(무시) 처리
                    // (단, 검열 차단이라도 서버가 usage를 내려준 경우는 위 분기에서 입력 토큰만 정상 과금됨)
                    const accumulatedOutText = outChunks.join("");
                    const accumulatedThinkText = thinkChunks.join("");
                    // HTTP 200 스트림 수신 중 사용자 Stop(AbortError)은 첫 토큰 전이라도 전송된 입력 토큰을 보수적으로 추정 반영
                    if (!wasStreamAborted && !accumulatedOutText.trim() && !accumulatedThinkText.trim()) {
                        if (category === "main" && reqMainSeq === mainFetchSeq) {
                            lastPromptTokens = 0;
                            lastPendingPromptMessages = null;
                        }
                        return;
                    }
                    if (hasStreamError && accumulatedOutText.trim().length < 20 && !accumulatedThinkText.trim()) {
                        if (category === "main" && reqMainSeq === mainFetchSeq) {
                            lastPromptTokens = 0;
                            lastPendingPromptMessages = null;
                        }
                        return;
                    }

                    // 메타데이터가 없을 때만 로컬 토크나이저로 지연 추정 (요청 시점 스냅샷 우선 사용)
                    if (category === "main") {
                        if (reqPromptTokens > 0) {
                            totalInput = reqPromptTokens;
                        } else if (reqPendingPromptMessages && reqPendingPromptMessages.length > 0) {
                            let sum = 0;
                            for (const m of reqPendingPromptMessages) {
                                const text = typeof m?.content === "string"
                                    ? m.content
                                    : (Array.isArray(m?.content) ? m.content.map(c => c?.text || "").join("") : "");
                                if (text) sum += await getTokenCountAsync(text);
                            }
                            totalInput = sum;
                        } else {
                            totalInput = await resolveLastPromptTokens();
                        }
                    }
                    if (!totalInput) {
                        const inputText = extractInputTextFromBody(reqBody);
                        if (inputText) {
                            totalInput = await getTokenCountAsync(inputText);
                        }
                    }

                    // 부가기능/독립 확장 호출은 단발성인 경우가 많아 캐시 적중률 0,
                    // 메인은 실측 데이터가 없는 자동 모드일 때 보수적으로 0%(수동 설정 시 사용자 값) 적용
                    const estCachePct = getEffectiveFallbackCacheRate(curSettings);
                    const appliedCacheRate = category === "main" ? (estCachePct / 100) : 0;
                    cacheTokens = Math.floor(totalInput * appliedCacheRate);
                    normalInput = Math.max(0, totalInput - cacheTokens);

                    outTokens = accumulatedOutText ? await getTokenCountAsync(accumulatedOutText) : 0;
                    thinkTokens = accumulatedThinkText ? await getTokenCountAsync(accumulatedThinkText) : 0;
                }

                if (totalInput === 0 && outTokens === 0 && exactCostUsd === null) return;

                const isCustomPricing = Boolean(resolved.isCustom) || (!resolved.matched && (curSettings.preset === "custom" || Boolean(findPresetByKey(curSettings.preset, curSettings)?.isCustom)));
                const isGeminiModel = resolved.isGemini !== false;
                const callTargetWallet = reqWalletHint?.snapshotWallets
                    ? resolveTargetWallet(reqWalletHint.snapshotWallets, connInfo.reqSource || "", reqWalletHint)
                    : resolveTargetWallet(loadWallets(), connInfo.reqSource || "", reqWalletHint);
                const tierDecision = resolveTierPricingDecision(settings, requestedFlex, responseTier, isCustomPricing, connInfo.isVertex, isGeminiModel, callTargetWallet);
                const calcRes = calcTurnCostUsd(
                    normalInput, cacheTokens, outTokens, thinkTokens, totalInput, resolved.pricing, tierDecision.effectiveMult, cacheWriteTokens
                );
                const isExactProviderCost = exactCostUsd !== null;
                const costSource = isExactProviderCost
                    ? (usage?.exactCostSource || "openrouter")
                    : (!resolved.matched && respModel ? "fallback" : (isCustomPricing ? "custom" : ""));
                const costUsd = isExactProviderCost ? (exactCostUsd * tierDecision.proxyMult * tierDecision.conservativeMult) : calcRes.costUsd;
                const thinkCostUsd = isExactProviderCost && calcRes.costUsd > 0 && thinkTokens > 0
                    ? costUsd * (calcRes.thinkCostUsd / calcRes.costUsd)
                    : calcRes.thinkCostUsd;
                const isHighTier = calcRes.isHighTier;
                const appliedExchangeRate = settings.exchangeRate;
                const appliedJpyRate100 = getJpyRate100(settings);
                const costKrw = costUsd * appliedExchangeRate;
                const thinkCostKrw = thinkCostUsd * appliedExchangeRate;
                const { savedUsd, savedKrw } = (exactCostUsd === 0)
                    ? { savedUsd: 0, savedKrw: 0 }
                    : calcCacheSaved(cacheTokens, totalInput, resolved.pricing, appliedExchangeRate, tierDecision.regionalMult * tierDecision.tierMult * tierDecision.proxyMult);
                const { writeExtraUsd, writeExtraKrw } = (exactCostUsd === 0)
                    ? { writeExtraUsd: 0, writeExtraKrw: 0 }
                    : calcCacheWriteExtra(cacheWriteTokens, totalInput, resolved.pricing, appliedExchangeRate, tierDecision.regionalMult * tierDecision.tierMult * tierDecision.proxyMult);

                const curChatId = reqChatId;
                const prefixHash = reqPrefixHash;
                const configSig = category === "main" ? extractRequestConfigSig(reqBody) : "";

                const record = {
                    chatId: curChatId,
                    category,
                    caller,
                    callerLabel,
                    modelKey: resolved.key,
                    modelLabel: resolved.shortLabel,
                    rawModel: String(respModel || "").trim(),
                    normalInput,
                    cacheTokens,
                    cacheWriteTokens,
                    outTokens,
                    thinkTokens,
                    totalInput,
                    isHighTier,
                    tierThreshold: Number(resolved.pricing?.tierThreshold) || 200000,
                    isEstimated,
                    cacheReported,
                    costSource,
                    reqSource: connInfo.reqSource || "",
                    providerLabel: connInfo.provider || "",
                    walletHint: reqWalletHint,
                    costUsd,
                    costKrw,
                    thinkCostUsd,
                    thinkCostKrw,
                    savedUsd,
                    savedKrw,
                    writeExtraUsd,
                    writeExtraKrw,
                    exchangeRate: appliedExchangeRate,
                    jpyRate100: appliedJpyRate100,
                    isFlex: tierDecision.isFlex,
                    flexStatus: tierDecision.flexStatus,
                    regionalMult: tierDecision.regionalMult,
                    proxyMult: tierDecision.proxyMult,
                    conservativeMult: tierDecision.conservativeMult,
                    prefixHash,
                    configSig,
                    genType: callGenType,
                    pricingMatched: Boolean(resolved.matched),
                    id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                    capturedAt: Date.now(),
                };

                if (category === "main") {
                    const effIn = (isHighTier ? (resolved.pricing.inHigh ?? resolved.pricing.inBase) : resolved.pricing.inBase) * tierDecision.effectiveMult;
                    const effCache = (isHighTier ? (resolved.pricing.cacheHigh ?? resolved.pricing.cacheBase) : resolved.pricing.cacheBase) * tierDecision.effectiveMult;
                    const effOut = (isHighTier ? (resolved.pricing.outHigh ?? resolved.pricing.outBase) : resolved.pricing.outBase) * tierDecision.effectiveMult;
                    saveLastConnectionSnapshot({
                        ts: Date.now(),
                        provider: connInfo.provider,
                        regionLabel: tierDecision.isFlex ? "" : connInfo.regionLabel,
                        modelLabel: resolved.shortLabel,
                        modelKey: resolved.key,
                        isFlex: tierDecision.isFlex,
                        flexStatus: tierDecision.flexStatus,
                        requestedFlex,
                        responseTier,
                        inRate: effIn,
                        cacheRate: effCache,
                        outRate: effOut,
                    });
                }

                const recordedOk = await withStorageWriteLock(() => recordApiUsage(record));
                if (recordedOk !== false) {
                    if (isStBackendReq) {
                        lastStBackendRecordedAt = Date.now();
                        if (reqChatSeq === chatGenerationSeq && reqBackendSeq === stBackendFetchSeq) {
                            lastStBackendRecord = record;
                        }
                    }
                    if (!wasStreamAborted && !hasStreamError) resolveErrorCode("GCOST-FETCH");

                    if (category === "main" && reqChatSeq === chatGenerationSeq && reqMainSeq === mainFetchSeq) {
                        lastCapturedMainRecord = record;
                    }
                }
            } catch (err) {
                if (err?.name === "AbortError" || /abort/i.test(String(err?.message || ""))) {
                    return;
                }
                recordErrorLog("GCOST-FETCH", "네트워크 응답 분석", err);
                console.warn(`[Gemini Cost v${EXT_VERSION}] 네트워크 응답 분석 중 오류:`, err);
            }
        })();

        if (category === "main" && reqChatSeq === chatGenerationSeq && reqMainSeq === mainFetchSeq) {
            pendingMainFetchIsQr = (caller === "qr");
            let wrappedPromise = null;
            wrappedPromise = analyzePromise.finally(() => {
                if (pendingMainFetchPromise === wrappedPromise) {
                    pendingMainFetchPromise = null;
                    pendingMainFetchIsQr = false;
                }
            });
            pendingMainFetchPromise = wrappedPromise;
        }
        if (isStBackendReq && reqChatSeq === chatGenerationSeq && reqBackendSeq === stBackendFetchSeq) {
            let wrappedBackendPromise = null;
            wrappedBackendPromise = analyzePromise.finally(() => {
                if (pendingStBackendFetchPromise === wrappedBackendPromise) {
                    pendingStBackendFetchPromise = null;
                }
            });
            pendingStBackendFetchPromise = wrappedBackendPromise;
        }

        return response;
    };
}

async function resolveLastPromptTokens() {
    if (lastPromptTokens > 0) return lastPromptTokens;
    if (!Array.isArray(lastPendingPromptMessages) || lastPendingPromptMessages.length === 0) return 0;
    try {
        const msgs = lastPendingPromptMessages;
        lastPendingPromptMessages = null;
        const fullText = msgs.map(m => {
            if (typeof m?.content === "string") return m.content;
            if (Array.isArray(m?.content)) {
                return m.content.filter(c => c?.type === "text").map(c => c.text).join("\n");
            }
            return "";
        }).join("\n");
        lastPromptTokens = fullText ? await getTokenCountAsync(fullText) : 0;
        resolveErrorCode("GCOST-PROMPT");
    } catch (err) {
        recordErrorLog("GCOST-PROMPT", "프롬프트 토큰 계산", err);
        lastPromptTokens = 0;
    }
    return lastPromptTokens;
}

function onPromptReady(eventData) {
    const settings = getSettings();
    if (!settings.enabled || eventData?.dryRun) return;
    // [v3.6.5] quiet 중첩 프롬프트가 진행 중인 메인 대기 프롬프트를 덮어쓰지 않도록 보호
    const isQrRecent = (Date.now() - lastQrTriggerAt) < 60000;
    const isQuietActiveNow = lastQuietGenStartedAt > lastMainGenStartedAt && (Date.now() - lastQuietGenStartedAt) < 15000 && !isQrRecent;
    if (isQuietActiveNow) return;

    // [최적화] 전송 직전에는 시각과 메시지 참조만 기록하고 즉시 반환
    // API 실측(usage)이 오면 대형 토크나이저 호출을 아예 생략하고, 폴백 추정 시에만 지연 계산
    lastMainPromptAt = Date.now();
    lastPromptTriggeredByQr = isQrRecent;
    lastPromptTokens = 0;
    lastPendingPromptMessages = clonePromptSnapshot(eventData?.chat);
    try {
        if (Array.isArray(eventData?.chat) && eventData.chat.length > 0) {
            // [v3.3.0] Gemini 4 최소 캐싱 임계값(4,096t)을 충분히 포괄하도록 마지막 신규 메시지를 제외한 앞부분 최대 16,000자 지문 생성
            const prefixMsgs = eventData.chat.length > 1
                ? eventData.chat.slice(0, eventData.chat.length - 1)
                : eventData.chat;
            const buf = [];
            let charCount = 0;
            const MAX_PREFIX_CHARS = 16000;
            for (const m of prefixMsgs) {
                if (charCount >= MAX_PREFIX_CHARS) break;
                const c = typeof m?.content === "string"
                    ? m.content
                    : (Array.isArray(m?.content) ? m.content.filter(p => p?.type === "text").map(p => p.text).join("") : "");
                const remain = MAX_PREFIX_CHARS - charCount;
                const slice = c.slice(0, remain);
                buf.push(`${m?.role || ""}:${slice}`);
                charCount += slice.length;
            }
            lastPromptPrefixHash = hashShortText(buf.join("|"));
            lastPromptPrefixChatId = getCurrentChatId();
        }
    } catch { /* ignore */ }
}

function extractSwipeFallbackCost(msg) {
    if (!msg || !Array.isArray(msg.swipe_info)) return null;
    for (let i = msg.swipe_info.length - 1; i >= 0; i--) {
        const c = msg.swipe_info[i]?.extra?.gemini_cost;
        if (c && typeof c.costUsd === "number") return { ...c };
    }
    return null;
}

function seedLastAttachedMainCostFromChat() {
    try {
        if (!Array.isArray(chat) || chat.length === 0) return;
        const curChatId = getCurrentChatId();
        for (let i = chat.length - 1; i >= 0; i--) {
            const m = chat[i];
            if (!m || m.is_system) continue;
            if (m.is_user) break;
            const c = (m.extra?.gemini_cost && typeof m.extra.gemini_cost.costUsd === "number")
                ? { ...m.extra.gemini_cost }
                : extractSwipeFallbackCost(m);
            if (c) {
                lastAttachedMainCost = { chatId: curChatId, msgIndex: i, cost: c };
            }
            break;
        }
    } catch { /* ignore */ }
}

function capturePendingRerollCost(genType) {
    if (genType !== "regenerate" && genType !== "swipe") {
        if (genType === "normal") {
            pendingRerollPrevCost = null;
            lastAttachedMainCost = null;
        }
        return;
    }
    const curChatId = getCurrentChatId();
    let prevCost = null;
    if (Array.isArray(chat)) {
        for (let i = chat.length - 1; i >= 0; i--) {
            const m = chat[i];
            if (!m || m.is_system) continue;
            // 맨 끝 비시스템 메시지가 유저 메시지라면(예: 새 턴 전송 후 429 실패) 이전 턴 AI 비용을 가져오지 않음
            if (m.is_user) break;
            if (m.extra?.gemini_cost && typeof m.extra.gemini_cost.costUsd === "number") {
                prevCost = { ...m.extra.gemini_cost };
            } else {
                prevCost = extractSwipeFallbackCost(m);
            }
            break;
        }
    }
    // ST가 Regenerate 직전에 마지막 AI 메시지를 이미 pop()한 경우에만, 직전 부착된 동일 인덱스 비용 복원
    if (!prevCost && lastAttachedMainCost && lastAttachedMainCost.chatId === curChatId
        && Array.isArray(chat) && lastAttachedMainCost.msgIndex === chat.length) {
        prevCost = { ...lastAttachedMainCost.cost };
    }
    // 직전 Regenerate가 429 등으로 실패하고 재시도한 경우 기존 대기 비용 1회분 유지
    if (!prevCost && pendingRerollPrevCost && pendingRerollPrevCost.chatId === curChatId) {
        prevCost = pendingRerollPrevCost.cost;
    }
    pendingRerollPrevCost = prevCost ? { chatId: curChatId, cost: prevCost } : null;
}

function attachCostToMessage(message, newRecord) {
    if (!message.extra) message.extra = {};
    const curChatId = getCurrentChatId();
    let prev = (message.extra.gemini_cost && typeof message.extra.gemini_cost.costUsd === "number")
        ? message.extra.gemini_cost
        : null;
    const isRerollType = newRecord.genType === "regenerate" || newRecord.genType === "swipe";
    if (!prev && isRerollType && pendingRerollPrevCost && pendingRerollPrevCost.chatId === curChatId) {
        prev = pendingRerollPrevCost.cost;
    }
    if (!prev && isRerollType) {
        prev = extractSwipeFallbackCost(message);
    }
    const merged = { ...newRecord };
    delete merged.walletHint;
    const recLogId = String(newRecord.logId || newRecord.id || "").trim();
    if (recLogId) merged.logId = recLogId;

    // 같은 말풍선에 스와이프/재생성으로 새 응답이 덮어씌워질 때 이전 시도 비용을 리롤 숨은 비용으로 누적 보존
    // 단, Continue(이어쓰기)는 리롤이 아니므로 같은 턴 본문 비용에 자연스럽게 합산
    if (prev && typeof prev.costUsd === "number") {
        if (newRecord.genType === "continue") {
            merged.costUsd = prev.costUsd + (Number(newRecord.costUsd) || 0);
            merged.costKrw = (prev.costKrw || 0) + (Number(newRecord.costKrw) || 0);
            merged.lastTurnInput = Number(newRecord.totalInput) || 0;
            merged.lastTurnOutTokens = Math.max(0, Number(newRecord.outTokens) || 0);
            merged.totalInput = (prev.totalInput || 0) + (Number(newRecord.totalInput) || 0);
            merged.cacheTokens = (prev.cacheTokens || 0) + (Number(newRecord.cacheTokens) || 0);
            merged.cacheWriteTokens = (prev.cacheWriteTokens || 0) + (Number(newRecord.cacheWriteTokens) || 0);
            merged.normalInput = (prev.normalInput || 0) + (Number(newRecord.normalInput) || 0);
            merged.outTokens = (prev.outTokens || 0) + (Number(newRecord.outTokens) || 0);
            merged.thinkTokens = (prev.thinkTokens || 0) + (Number(newRecord.thinkTokens) || 0);
            merged.thinkCostUsd = (prev.thinkCostUsd || 0) + (Number(newRecord.thinkCostUsd) || 0);
            merged.thinkCostKrw = (prev.thinkCostKrw || 0) + (Number(newRecord.thinkCostKrw) || 0);
            if (prev.rerollCount) {
                merged.rerollCount = prev.rerollCount;
                merged.rerollExtraUsd = prev.rerollExtraUsd || 0;
                merged.rerollExtraKrw = prev.rerollExtraKrw || 0;
            }
        } else {
            const prevExtraUsd = (prev.rerollExtraUsd || 0) + prev.costUsd;
            const prevExtraKrw = (prev.rerollExtraKrw || 0) + (prev.costKrw || 0);
            const prevCount = (prev.rerollCount || 0) + 1;
            merged.rerollCount = prevCount;
            merged.rerollExtraUsd = prevExtraUsd;
            merged.rerollExtraKrw = prevExtraKrw;
        }
    }

    message.extra.gemini_cost = merged;
    // ST가 스와이프 전환·복귀 시 swipe_info[swipe_id].extra로 message.extra를 덮어쓰므로 현재 스와이프 슬롯에도 동기화
    if (Array.isArray(message.swipe_info)) {
        const sid = Number.isInteger(message.swipe_id) ? message.swipe_id : 0;
        if (message.swipe_info[sid] && typeof message.swipe_info[sid] === "object") {
            if (!message.swipe_info[sid].extra || typeof message.swipe_info[sid].extra !== "object") {
                message.swipe_info[sid].extra = {};
            }
            message.swipe_info[sid].extra.gemini_cost = { ...merged };
        }
    }
    pendingRerollPrevCost = null;
    if (!message.is_user && !message.is_system) {
        const msgIdx = Array.isArray(chat) ? chat.indexOf(message) : -1;
        lastAttachedMainCost = { chatId: curChatId, msgIndex: msgIdx, cost: { ...merged } };
    }
}

async function onMessageReceived(messageId, eventType = "") {
    const settings = getSettings();
    if (!settings.enabled) return;
    const startSeq = chatGenerationSeq;
    const effectiveGenType = (eventType === "regenerate" || eventType === "swipe" || eventType === "continue") ? eventType : "";

    const message = chat[messageId];
    if (!message || message.is_user) return;
    // [v3.6.5 P2-01] command / extension / first_message 삽입 이벤트가 메인 실측 배지를 가로채지 않도록 차단
    const evLower = String(eventType || "").toLowerCase();
    if (evLower === "command" || evLower === "extension" || evLower === "first_message") {
        const isExplicitQrCommand = evLower === "command" && settings.interceptFetch && (
            (lastCapturedMainRecord && lastCapturedMainRecord.caller === "qr" && (Date.now() - lastCapturedMainRecord.capturedAt) < 15000)
            || (pendingMainFetchPromise && pendingMainFetchIsQr)
        );
        if (!isExplicitQrCommand) return;
    }
    if (message.is_system) {
        // 분석 QR 등 숨김 메시지(is_system: true)는 방금 캡처된 QR 실측 API 호출이 있을 때만 배지 부착 허용
        const hasFreshQrRecord = settings.interceptFetch && (
            (lastCapturedMainRecord && lastCapturedMainRecord.caller === "qr" && (Date.now() - lastCapturedMainRecord.capturedAt) < 15000)
            || (pendingMainFetchPromise && pendingMainFetchIsQr)
        );
        if (!hasFreshQrRecord) return;
    }

    // fetch 인터셉터의 백그라운드 스트림 분석이 아직 진행 중이면 최대 800ms 대기 (QR/확장 경유 ST 백엔드 호출 포함)
    const hasFreshCapturedMain = Boolean(lastCapturedMainRecord && (Date.now() - lastCapturedMainRecord.capturedAt) < 15000);
    const activeFetchPromise = (settings.interceptFetch && !hasFreshCapturedMain)
        ? (pendingMainFetchPromise || (!message.is_system ? pendingStBackendFetchPromise : null))
        : null;
    if (activeFetchPromise) {
        try {
            await Promise.race([
                activeFetchPromise,
                new Promise(resolve => setTimeout(resolve, 800)),
            ]);
        } catch { /* ignore */ }
        if (startSeq !== chatGenerationSeq) return;
    }

    // fetch 인터셉터가 방금 메인(또는 QR 경유 ST 백엔드) 응답을 캡처했다면 그 실측/모델 데이터를 그대로 말풍선에 연결 (중복 집계 방지)
    const freshMainRec = (lastCapturedMainRecord && (Date.now() - lastCapturedMainRecord.capturedAt) < 15000) ? lastCapturedMainRecord : null;
    const freshBackendRec = (!freshMainRec && !message.is_system && lastStBackendRecord && (Date.now() - lastStBackendRecord.capturedAt) < 15000) ? lastStBackendRecord : null;
    const matchedRecord = freshMainRec || freshBackendRec;
    if (settings.interceptFetch && matchedRecord) {
        if (!message.is_system || matchedRecord.caller === "qr") {
            const finalRec = (effectiveGenType && matchedRecord.genType !== effectiveGenType)
                ? { ...matchedRecord, genType: effectiveGenType }
                : matchedRecord;
            attachCostToMessage(message, finalRec);
            if (freshMainRec) lastCapturedMainRecord = null;
            if (lastStBackendRecord === matchedRecord) lastStBackendRecord = null;
            lastPromptTokens = 0;
            lastPendingPromptMessages = null;
            await saveChatConditional();
            if (startSeq !== chatGenerationSeq) return;
            renderAllBadges();
            return;
        }
    }

    // [중복 차감 원천 차단] fetch 인터셉터가 여전히 스트림을 분석 중이면(800ms 초과) 폴백으로 이중 차감하지 않고,
    // 스트림 분석이 끝난 직후 말풍선 배지만 안전하게 연결
    if (activeFetchPromise && (pendingMainFetchPromise === activeFetchPromise || pendingStBackendFetchPromise === activeFetchPromise)) {
        activeFetchPromise.then(async () => {
            if (startSeq !== chatGenerationSeq) return;
            const lateMain = (lastCapturedMainRecord && (Date.now() - lastCapturedMainRecord.capturedAt) < 30000) ? lastCapturedMainRecord : null;
            const lateBackend = (!lateMain && !message.is_system && lastStBackendRecord && (Date.now() - lastStBackendRecord.capturedAt) < 30000) ? lastStBackendRecord : null;
            const lateRec = lateMain || lateBackend;
            if (lateRec) {
                if (!message.is_system || lateRec.caller === "qr") {
                    const finalLateRec = (effectiveGenType && lateRec.genType !== effectiveGenType)
                        ? { ...lateRec, genType: effectiveGenType }
                        : lateRec;
                    attachCostToMessage(message, finalLateRec);
                    if (lateMain) lastCapturedMainRecord = null;
                    if (lastStBackendRecord === lateRec) lastStBackendRecord = null;
                    lastPromptTokens = 0;
                    lastPendingPromptMessages = null;
                    await saveChatConditional();
                    if (startSeq !== chatGenerationSeq) return;
                    renderAllBadges();
                }
            }
        }).catch(() => {});
        return;
    }

    // 일반 시스템 메시지/숨김 메시지는 실측 QR 기록 없이 추정 폴백으로 배지를 달지 않음
    if (message.is_system) return;
    // 방금 ST 백엔드 요청이 인터셉터로 시작되었거나 이미 실측 기록됐다면 폴백(기본 프리셋) 이중 차감 원천 차단
    if (settings.interceptFetch && ((Date.now() - lastStBackendRecordedAt) < 15000 || (Date.now() - lastStBackendFetchStartedAt) < 15000)) return;

    // 인터셉터가 꺼져 있거나 캡처되지 않은 경우 기존 폴백 로직 수행
    // 첫 인사말(#0) 로드나 프롬프트 전송 없이 삽입된 메시지는 실제 API 호출이 아니므로 기록하지 않음
    const hasPendingPrompt = (lastPromptTokens > 0 || (Array.isArray(lastPendingPromptMessages) && lastPendingPromptMessages.length > 0));
    const hasRecentMainPrompt = hasPendingPrompt && (Date.now() - lastMainPromptAt) < 180000;
    if (messageId === 0 || !hasRecentMainPrompt) {
        return;
    }

    const totalInput = await resolveLastPromptTokens();
    if (startSeq !== chatGenerationSeq || totalInput <= 0) return;

    let outTokens = message.extra?.token_count || await getTokenCountAsync(message.mes || "");
    let thinkTokens = message.extra?.reasoning ? await getTokenCountAsync(message.extra.reasoning) : 0;
    if (startSeq !== chatGenerationSeq) return;
    const estCachePct = getEffectiveFallbackCacheRate(settings);
    let cacheTokens = Math.floor(totalInput * (estCachePct / 100));
    let normalInput = Math.max(0, totalInput - cacheTokens);

    const activeModelName = getActiveStModelName();
    const resolved = resolveModelPricing(activeModelName, settings);
    const isCustomPricing = Boolean(resolved.isCustom);
    const isGeminiModel = resolved.matched ? Boolean(resolved.isGemini) : isGeminiPresetKey(settings.preset);
    const tierState = getEstimateTierState(settings, isCustomPricing, isGeminiModel);
    const { costUsd, thinkCostUsd, isHighTier } = calcTurnCostUsd(
        normalInput, cacheTokens, outTokens, thinkTokens, totalInput, resolved.pricing, tierState.effectiveMult
    );
    const costKrw = costUsd * settings.exchangeRate;
    const thinkCostKrw = thinkCostUsd * settings.exchangeRate;
    const { savedUsd, savedKrw } = calcCacheSaved(
        cacheTokens, totalInput, resolved.pricing, settings.exchangeRate, tierState.regionalMult * tierState.tierMult * tierState.proxyMult
    );

    const record = {
        category: "main",
        caller: "main",
        callerLabel: "메인 채팅",
        genType: lastMainGenType,
        modelKey: resolved.key,
        modelLabel: resolved.shortLabel,
        rawModel: activeModelName,
        normalInput,
        cacheTokens,
        outTokens,
        thinkTokens,
        totalInput,
        isHighTier,
        tierThreshold: Number(resolved.pricing?.tierThreshold) || 200000,
        isEstimated: true,
        costSource: (!resolved.matched && activeModelName) ? "fallback" : "",
        pricingMatched: Boolean(resolved.matched),
        costUsd,
        costKrw,
        thinkCostUsd,
        thinkCostKrw,
        savedUsd,
        savedKrw,
        isFlex: tierState.isFlex,
        flexStatus: tierState.isFlex ? "manual" : "",
        regionalMult: tierState.regionalMult,
        proxyMult: tierState.proxyMult,
        conservativeMult: tierState.conservativeMult,
        exchangeRate: settings.exchangeRate,
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    };

    attachCostToMessage(message, record);

    await withStorageWriteLock(() => recordApiUsage(record));
    lastPromptTokens = 0;
    await saveChatConditional();
    renderAllBadges();
}

/**
 * 실리태번 전송 시 자동 제거되는 주석 매크로({{// ...}}, <%# ... %>) 제외
 */
function stripStComments(text) {
    return String(text || "")
        .replace(/\{\{\/\/[\s\S]*?\}\}/g, "")
        .replace(/<%#[\s\S]*?%>/g, "")
        .trim();
}

/**
 * 현재 SillyTavern 컨텍스트의 구성요소별 토큰 내역 참고 측정 (캐시 재사용 · AI 호출 없음)
 */
async function measureContextPromptBreakdown() {
    const ctx = window.SillyTavern?.getContext?.() || {};

    // 1. 캐릭터 카드 (디스크립션·성격·시나리오·예시 등)
    const charObj = (ctx.characterId !== undefined && ctx.characters) ? ctx.characters[ctx.characterId] : null;
    const charParts = charObj ? [
        charObj.description,
        charObj.personality,
        charObj.scenario,
        charObj.system_prompt,
        charObj.post_history_instructions,
        charObj.mes_example,
    ].filter(v => typeof v === "string" && v.trim()) : [];
    const charText = stripStComments(charParts.join("\n"));

    // 2. 페르소나
    const personaText = stripStComments(ctx.powerUserSettings?.persona_description || $("#persona_description").val() || "");

    // 3. 작가의 노트 / 메모리 등 채팅 메타데이터
    const metaParts = [
        ctx.chatMetadata?.note_prompt,
        ctx.chatMetadata?.extensions?.memory,
    ].filter(v => typeof v === "string" && v.trim());
    const metaText = stripStComments(metaParts.join("\n"));

    // 4. 연결된 월드인포/로어북의 상시 활성화(constant) 항목 합산
    let loreText = "";
    try {
        const worldNames = new Set();
        const charWorld = charObj?.data?.extensions?.world;
        if (typeof charWorld === "string" && charWorld.trim()) worldNames.add(charWorld.trim());
        const chatWorld = ctx.chatMetadata?.world_info;
        if (typeof chatWorld === "string" && chatWorld.trim()) worldNames.add(chatWorld.trim());
        const globalWorlds = $("#world_info").val();
        if (Array.isArray(globalWorlds)) {
            globalWorlds.forEach(w => { if (typeof w === "string" && w.trim()) worldNames.add(w.trim()); });
        }

        if (worldNames.size > 0) {
            const reqHeaders = typeof ctx.getRequestHeaders === "function"
                ? ctx.getRequestHeaders()
                : { "Content-Type": "application/json" };
            const loreChunks = [];
            await Promise.all([...worldNames].map(async (wName) => {
                try {
                    const res = await fetch("/api/worldinfo/get", {
                        method: "POST",
                        headers: reqHeaders,
                        body: JSON.stringify({ name: wName }),
                    });
                    if (!res.ok) return;
                    const data = await res.json();
                    const entries = Object.values(data?.entries || {});
                    entries.forEach(e => {
                        if (e && !e.disable && e.constant === true && typeof e.content === "string" && e.content.trim()) {
                            loreChunks.push(e.content);
                        }
                    });
                } catch { /* ignore individual worldbook error */ }
            }));
            loreText = stripStComments(loreChunks.join("\n"));
        }
    } catch { /* ignore lorebook fetch error */ }

    const [charTokens, loreTokens, personaTokens, metaTokens] = await Promise.all([
        charText ? getCachedTokenCount(charText) : 0,
        loreText ? getCachedTokenCount(loreText) : 0,
        personaText ? getCachedTokenCount(personaText) : 0,
        metaText ? getCachedTokenCount(metaText) : 0,
    ]);

    // 5. 시스템 프롬프트 프리셋 토큰 산출 (전송 전 폴백용)
    let presetText = "";
    const oai = ctx.chatCompletionSettings;
    if (oai && Array.isArray(oai.prompts)) {
        const enabledIds = new Set();
        if (Array.isArray(oai.prompt_order)) {
            const orderEntry =
                oai.prompt_order.find(o => o.character_id === 100001)
                || oai.prompt_order.find(o => o.character_id === 100000)
                || oai.prompt_order[oai.prompt_order.length - 1];
            if (Array.isArray(orderEntry?.order)) {
                orderEntry.order.forEach(item => {
                    if (item?.enabled && item?.identifier) enabledIds.add(item.identifier);
                });
            }
        }
        const activePrompts = oai.prompts.filter(p => {
            if (!p || p.marker || !p.content || typeof p.content !== "string" || !p.content.trim()) return false;
            if (enabledIds.size > 0) return enabledIds.has(p.identifier);
            return p.enabled !== false;
        });
        presetText = stripStComments(activePrompts.map(p => p.content).join("\n"));
    }
    const presetTokens = presetText ? await getCachedTokenCount(presetText) : 0;

    return {
        presetTokens,
        charTokens,
        loreTokens,
        personaTokens,
        metaTokens,
        total: presetTokens + charTokens + loreTokens + personaTokens + metaTokens,
    };
}

/**
 * 고정 프롬프트 세부 내역을 읽기 편한 2줄(또는 3줄) 툴팁 문자열로 포맷
 */
function formatBasePromptTooltip(headerLine, breakdown, extraOtherTokens = 0, isReferenceOnly = false) {
    const items = [];
    if (breakdown.presetTokens > 0) items.push(`프리셋 ${breakdown.presetTokens.toLocaleString()}t`);
    if (breakdown.charTokens > 0) items.push(`캐릭터(디스크립션 등) ${breakdown.charTokens.toLocaleString()}t`);
    if (breakdown.personaTokens > 0) items.push(`페르소나 ${breakdown.personaTokens.toLocaleString()}t`);
    if (breakdown.loreTokens > 0) items.push(`상시 로어북 ${breakdown.loreTokens.toLocaleString()}t`);
    if (breakdown.metaTokens > 0) {
        const metaLabel = breakdown.fromPromptManager ? "확장·기타" : "작가의 노트·메모";
        items.push(`${metaLabel} ${breakdown.metaTokens.toLocaleString()}t`);
    }
    if (!isReferenceOnly && extraOtherTokens > 0) {
        items.push(`기타(키워드 로어북·확장 등) ${extraOtherTokens.toLocaleString()}t`);
    }

    if (items.length === 0) return headerLine;
    const prefix = isReferenceOnly ? "참고 측정: " : "";
    const noteLine = isReferenceOnly ? "\n※ 토크나이저·토글 차이로 참고 측정치와 다를 수 있어요" : "";
    if (items.length <= 3) {
        return `${headerLine}${noteLine}\n(${prefix}${items.join(" · ")})`;
    }
    const mid = Math.ceil(items.length / 2);
    return `${headerLine}${noteLine}\n(${prefix}${items.slice(0, mid).join(" · ")}\n${items.slice(mid).join(" · ")})`;
}

/**
 * SillyTavern 공식 promptManager.tokenHandler.getCounts()에서
 * 표준 고정 프롬프트 항목별 토큰을 직접 조회 (추가 토크나이징 0회)
 */
function readStPromptManagerBreakdown() {
    try {
        const pm = cachedOpenAiModule?.promptManager;
        const counts = pm?.tokenHandler?.getCounts?.();
        if (!counts || typeof counts !== "object") return null;

        const num = (k) => Math.max(0, Number(counts[k]) || 0);

        // SillyTavern script.js의 parseTokenCounts() 공식 화이트리스트 키만 합산
        // (ST-Prompt-Template / st-lemonaprom 등 커스텀 프롬프트 키에 남는 미실행 토글 원문 유입 차단)
        const presetTokens = num("main") + num("nsfw") + num("jailbreak")
            + num("start") + num("start_chat") + num("controlPrompts")
            + num("nudge") + num("impersonate") + num("enhanceDefinitions");

        const charTokens = num("prompt") + num("charDescription") + num("charPersonality")
            + num("scenario") + num("dialogueExamples") + num("examples");

        const personaTokens = num("personaDescription");
        const loreTokens = num("worldInfoBefore") + num("worldInfoAfter");
        const metaTokens = num("bias");

        const total = presetTokens + charTokens + personaTokens + loreTokens + metaTokens;
        if (total <= 0) return null;

        return {
            presetTokens,
            charTokens,
            loreTokens,
            personaTokens,
            metaTokens,
            fromPromptManager: true,
            total,
        };
    } catch {
        return null;
    }
}

/**
 * AI 호출 없이 현재 고정 프롬프트 토큰 자동 산출
 * 0순위: 실제 전송 최종 배열(makeFirst WeakMap 태깅 → makeLast 직접 집계) 스냅샷 + 지문 일치 검증
 * 1순위: SillyTavern 공식 promptManager 표준 키 집계 (전송 전 안전 폴백)
 * 2순위: 현재 컨텍스트 설정값 참고 합산 (구버전 ST 폴백)
 */
async function estimateBasePromptTokens(maxIdx = null) {
    const curChatId = getCurrentChatId();
    const curFp = getCurrentPromptFingerprint();
    const taggedSnap = curChatId ? loadSysPromptSnapshot()[curChatId] : null;
    const isSnapFresh = Boolean(
        taggedSnap &&
        taggedSnap.total > 0 &&
        (!taggedSnap.fingerprint || !curFp || taggedSnap.fingerprint === curFp)
    );

    // 0순위(최우선): 실제 전송 최종 배열 WeakMap 집계 스냅샷 (프리셋/캐릭터/페르소나 지문 일치 시)
    if (isSnapFresh) {
        const snapBreakdown = {
            presetTokens: taggedSnap.presetTokens || 0,
            charTokens: taggedSnap.charTokens || 0,
            personaTokens: taggedSnap.personaTokens || 0,
            loreTokens: taggedSnap.loreTokens || 0,
            metaTokens: taggedSnap.metaTokens || 0,
            fromPromptManager: true,
            total: taggedSnap.total,
        };
        const parts = [];
        if (snapBreakdown.presetTokens > 0) parts.push(`프리셋 ${snapBreakdown.presetTokens.toLocaleString()}`);
        if (snapBreakdown.charTokens > 0) parts.push(`캐릭터 ${snapBreakdown.charTokens.toLocaleString()}`);
        if (snapBreakdown.personaTokens > 0) parts.push(`페르소나 ${snapBreakdown.personaTokens.toLocaleString()}`);
        if (snapBreakdown.loreTokens > 0) parts.push(`로어북 ${snapBreakdown.loreTokens.toLocaleString()}`);
        if (snapBreakdown.metaTokens > 0) parts.push(`확장·기타 ${snapBreakdown.metaTokens.toLocaleString()}`);
        resolveErrorCode("GCOST-EST");
        return {
            tokens: snapBreakdown.total,
            source: "measured",
            detail: parts.join(" · "),
            tooltip: formatBasePromptTooltip(
                `최종 전송 프롬프트 집계 (총 ${snapBreakdown.total.toLocaleString()}t)`,
                snapBreakdown,
                0
            ) + "\n※ 실제 전송 최종본 기준 (ST 항목별 보기와 일부 다를 수 있음)",
        };
    }

    // 1순위(전송 전 또는 설정 변경 직후 폴백): SillyTavern 공식 promptManager 표준 키 집계
    const pmBreakdown = readStPromptManagerBreakdown();
    if (pmBreakdown && pmBreakdown.total > 0) {
        const parts = [];
        if (pmBreakdown.presetTokens > 0) parts.push(`프리셋 ${pmBreakdown.presetTokens.toLocaleString()}`);
        if (pmBreakdown.charTokens > 0) parts.push(`캐릭터 ${pmBreakdown.charTokens.toLocaleString()}`);
        if (pmBreakdown.personaTokens > 0) parts.push(`페르소나 ${pmBreakdown.personaTokens.toLocaleString()}`);
        if (pmBreakdown.loreTokens > 0) parts.push(`로어북 ${pmBreakdown.loreTokens.toLocaleString()}`);
        if (pmBreakdown.metaTokens > 0) parts.push(`확장·기타 ${pmBreakdown.metaTokens.toLocaleString()}`);
        resolveErrorCode("GCOST-EST");
        return {
            tokens: pmBreakdown.total,
            source: "measured",
            detail: parts.join(" · "),
            tooltip: formatBasePromptTooltip(
                `실리태번 항목별 집계 (총 ${pmBreakdown.total.toLocaleString()}t)`,
                pmBreakdown,
                0
            ) + "\n※ 전송 전 참고 집계 (1턴 전송 시 실제 최종본으로 자동 갱신)",
        };
    }

    // 2순위(구버전 ST 최후 폴백): 현재 컨텍스트 직접 합산 (장기 채팅 오차를 유발하는 역산 방식은 영구 제거)
    let rawBreakdown = { presetTokens: 0, charTokens: 0, loreTokens: 0, personaTokens: 0, metaTokens: 0, total: 0 };
    try {
        rawBreakdown = await measureContextPromptBreakdown();
    } catch (err) {
        recordErrorLog("GCOST-EST", "고정 프롬프트 구성요소 측정", err);
    }

    if (rawBreakdown.total > 0) {
        const parts = [];
        if (rawBreakdown.presetTokens > 0) parts.push(`프리셋 ${rawBreakdown.presetTokens.toLocaleString()}`);
        if (rawBreakdown.charTokens > 0) parts.push(`캐릭터 ${rawBreakdown.charTokens.toLocaleString()}`);
        if (rawBreakdown.loreTokens > 0) parts.push(`로어북 ${rawBreakdown.loreTokens.toLocaleString()}`);
        if (rawBreakdown.personaTokens > 0) parts.push(`페르소나 ${rawBreakdown.personaTokens.toLocaleString()}`);
        if (rawBreakdown.metaTokens > 0) parts.push(`메모 ${rawBreakdown.metaTokens.toLocaleString()}`);
        resolveErrorCode("GCOST-EST");
        return {
            tokens: rawBreakdown.total,
            source: "context",
            detail: parts.join(" + "),
            tooltip: formatBasePromptTooltip(
                `현재 설정 참고 합산 (총 ${rawBreakdown.total.toLocaleString()}t)`,
                rawBreakdown,
                0
            ),
        };
    }

    return {
        tokens: Math.max(0, Number(getSettings().basePromptTokens) || 2500),
        source: "manual",
        detail: "자동 측정 불가 · 기본값 사용",
        tooltip: "자동 측정 불가 · 기본값 사용 (수동 입력 가능)",
    };
}

/**
 * [v3.6.5] 호출 로그의 캐시 보고 상태 · 가격 근거 단일 분류 헬퍼
 * - 자동 캐시 추정, 전체 내역 요약, 캐싱 분석, CSV 내보내기에서 공통 사용
 */
function classifyLogCacheStatus(log) {
    const l = (log && typeof log === "object") ? log : {};
    const totalIn = Number(l.totalInput) || 0;
    const cacheIn = Number(l.cacheTokens) || 0;
    const isMeasured = l.isEstimated === false;
    const minTok = minCacheTokensOf(l);

    let priceSource = "preset";
    let csvPriceLabel = "공식 단가표";
    if (l.costSource === "copilot") {
        priceSource = "copilot";
        csvPriceLabel = "Copilot 실측";
    } else if (l.costSource === "openrouter") {
        priceSource = "openrouter";
        csvPriceLabel = "OpenRouter 실측";
    } else if (l.costSource === "fallback") {
        priceSource = "fallback";
        csvPriceLabel = "단가 대체(폴백)";
    } else if (l.costSource === "custom" || (typeof l.modelKey === "string" && l.modelKey.startsWith("custom_"))) {
        priceSource = "custom";
        csvPriceLabel = "커스텀 단가";
    } else if (!isMeasured) {
        priceSource = "estimated";
        csvPriceLabel = "로컬 추정";
    }

    let cacheStatus = "not_measured";
    let csvCacheLabel = "추정";
    if (!isMeasured || totalIn <= 0) {
        cacheStatus = "not_measured";
        csvCacheLabel = isMeasured ? "입력 없음" : "추정";
    } else if (totalIn < minTok) {
        cacheStatus = "below_threshold";
        csvCacheLabel = "임계값 미만";
    } else if (l.cacheReported === false && cacheIn === 0) {
        cacheStatus = "unreported";
        csvCacheLabel = "미제공";
    } else if (cacheIn === 0 && l.cacheReported === undefined) {
        cacheStatus = "unknown_legacy";
        csvCacheLabel = "미상(구버전)";
    } else if (cacheIn === 0) {
        cacheStatus = "zero";
        csvCacheLabel = "실제 0%";
    } else {
        cacheStatus = "hit";
        csvCacheLabel = "적중 보고";
    }

    const isCacheEligible = isMeasured && totalIn > 0 && totalIn >= minTok;
    const isCacheReported = cacheStatus === "hit" || cacheStatus === "zero";
    const isAutoEstimateEligible = isCacheReported && priceSource !== "fallback";
    return {
        cacheStatus,
        priceSource,
        csvCacheLabel,
        csvPriceLabel,
        isCacheEligible,
        isCacheReported,
        isAutoEstimateEligible,
    };
}

/**
 * 최근 API 실측 메인 호출 기록에서 평균 프롬프트 캐시 적중률 자동 산출 (AI 호출 없음)
 * 제공사·모델별 공식 프롬프트 캐싱 최소 임계값 미만 호출 및 미제공·미등록 폴백 기록 제외
 */
function estimateMeasuredCacheRate(fallbackRate = 0, preferredModelKey = "") {
    try {
        const logs = loadRecentLogs();
        const measured = logs.filter(l => {
            if (!l || l.category !== "main") return false;
            return classifyLogCacheStatus(l).isAutoEstimateEligible;
        });
        if (measured.length > 0) {
            const targetKey = String(preferredModelKey || "").trim();
            const sameModel = targetKey ? measured.filter(l => l.modelKey === targetKey) : [];
            const targetProvider = targetKey ? ((PRESETS[targetKey] || HIDDEN_PRESETS[targetKey])?.provider || "") : "";
            const sameProvider = (!sameModel.length && targetProvider)
                ? measured.filter(l => ((PRESETS[l.modelKey] || HIDDEN_PRESETS[l.modelKey])?.provider || "") === targetProvider)
                : [];
            const targetList = targetKey
                ? (sameModel.length > 0 ? sameModel : sameProvider)
                : measured;
            if (targetList.length > 0) {
                const sumIn = targetList.reduce((acc, l) => acc + (Number(l.totalInput) || 0), 0);
                const sumCache = targetList.reduce((acc, l) => acc + (Number(l.cacheTokens) || 0), 0);
                const pct = sumIn > 0 ? Math.min(99, Math.max(0, Math.round((sumCache / sumIn) * 100))) : 0;
                const modelTag = sameModel.length > 0 ? "동일 모델 " : (sameProvider.length > 0 ? `${targetProvider} ` : "");
                return {
                    rate: pct,
                    source: "measured",
                    detail: `최근 ${modelTag}실측 ${targetList.length}회 평균`,
                };
            }
        }
    } catch { /* ignore */ }

    const rawFallback = Number(fallbackRate);
    const safeRate = Number.isFinite(rawFallback) ? Math.min(99, Math.max(0, rawFallback)) : 0;
    return {
        rate: safeRate,
        source: "default",
        detail: `실측 대기 (보수적 기본 ${safeRate}%)`,
    };
}

/**
 * 로컬 추정 모드에서 적용할 유효 캐시 적중률(%) 반환
 * - autoCacheRate가 켜져 있으면 실측 평균 우선, 실측 데이터가 없으면 보수적으로 0% 적용 (과소 청구 표시 방지)
 * - 사용자가 슬라이더로 수동 설정한 경우(autoCacheRate === false) 해당 값 유지
 */
function getEffectiveFallbackCacheRate(settings) {
    if (settings?.autoCacheRate) {
        return estimateMeasuredCacheRate(0, settings?.preset || "").rate;
    }
    const raw = Number(settings?.cacheRate);
    return Number.isFinite(raw) ? Math.min(99, Math.max(0, raw)) : 0;
}

/**
 * 로컬 채팅 즉시 계산 (AI 호출 없음) + 실시간 모델/부가기능 내역 모달 열기
 */
async function computeChatCostResult(settings, upToIndex, basePromptInfo, silentToast, reqSeq) {
    if (!chat || chat.length === 0) return null;
    const maxIdx = (upToIndex !== null && upToIndex >= 0 && upToIndex < chat.length)
        ? upToIndex
        : chat.length - 1;

    const toastThreshold = Math.max(0, Number(settings.longChatToastThreshold ?? 80) || 0);
    let longChatToastTimer = null;
    if (!silentToast && toastThreshold > 0 && (maxIdx + 1) >= toastThreshold && window.toastr) {
        longChatToastTimer = setTimeout(() => {
            if (reqSeq === modalOpenSeq && window.toastr) {
                toastr.info(`장기 채팅(${maxIdx + 1}개 메시지) 토큰을 계산하고 있어요…`, "", { timeOut: 1800 });
            }
        }, 350);
    }

    try {
        const maxContextLimit = getEffectiveMaxContext();
        const minCacheTokens = getMinCacheTokens(settings.preset);
        const isCurrentCustom = settings.preset === "custom" || Boolean(findPresetByKey(settings.preset, settings)?.isCustom);
        const activeTierState = getEstimateTierState(settings, isCurrentCustom, isGeminiPresetKey(settings.preset));
        const activeRegionalMult = activeTierState.effectiveMult;
        let runningContext = Math.max(0, Number(basePromptInfo.tokens) || 0);
        let prevContextForCache = 0;
        let aiTurnCount = 0;
        let measuredTurnCount = 0;
        let sumNormalIn = 0, sumCacheIn = 0, sumOut = 0, sumThink = 0, sumUsd = 0, sumThinkUsd = 0;
        let sumRerollCount = 0, sumRerollKrw = 0;
        let contextCapped = false;
        const turnRecords = [];

        let hasAnyMeasured = false;
        let latestMeasuredInput = 0;
        let postMeasuredTokens = 0;
        let latestMeasuredContinueUncertain = false;

        for (let i = 0; i <= maxIdx; i++) {
            if (reqSeq !== modalOpenSeq) return null;
            const msg = chat[i];
            if (!msg || msg.is_system) continue;

            const prevCost = !msg.is_user ? msg.extra?.gemini_cost : null;
            const hasMeasuredOut = Boolean(
                prevCost
                && prevCost.isEstimated === false
                && Number(prevCost.totalInput) > 0
                && typeof prevCost.outTokens === "number"
                && prevCost.outTokens >= 0
            );
            const msgTokens = msg.extra?.token_count || (hasMeasuredOut ? prevCost.outTokens : await getCachedTokenCount(msg.mes || ""));
            if (msg.is_user) {
                runningContext += msgTokens;
                if (hasAnyMeasured) postMeasuredTokens += msgTokens;
                continue;
            }

            aiTurnCount += 1;
            if (prevCost?.rerollCount > 0) {
                sumRerollCount += prevCost.rerollCount;
                sumRerollKrw += prevCost.rerollExtraKrw || 0;
            }

            const hasMeasured = Boolean(prevCost && prevCost.isEstimated === false && prevCost.totalInput > 0);
            const safeCacheRate = Math.min(99, Math.max(0, Number(settings.cacheRate) || 0));
            let totalInput = 0;
            let cacheTokens = 0;
            let cacheWriteTokens = 0;
            let normalInput = 0;
            let outTokens = msgTokens;
            let thinkTokens = 0;

            let ctxInput = 0;
            if (hasMeasured) {
                measuredTurnCount += 1;
                totalInput = prevCost.totalInput;
                ctxInput = (Number(prevCost.lastTurnInput) > 0) ? Number(prevCost.lastTurnInput) : totalInput;
                cacheTokens = Math.min(prevCost.cacheTokens || 0, totalInput);
                cacheWriteTokens = Math.min(prevCost.cacheWriteTokens || 0, Math.max(0, totalInput - cacheTokens));
                normalInput = Math.max(0, totalInput - cacheTokens - cacheWriteTokens);
                outTokens = prevCost.outTokens ?? msgTokens;
                thinkTokens = prevCost.thinkTokens || 0;
                runningContext = Math.max(runningContext, ctxInput);
                // [v3.7.3 R1/R2] 최신 실측 기준 다음 턴 예측용 별도 추적 (이어쓰기 누적 출력 중복 방지)
                const hasExplicitLastOut = prevCost.lastTurnOutTokens !== undefined
                    && prevCost.lastTurnOutTokens !== null
                    && Number.isFinite(Number(prevCost.lastTurnOutTokens))
                    && Number(prevCost.lastTurnOutTokens) >= 0;
                const isLegacyContinueAmbiguous = Boolean(
                    !hasExplicitLastOut
                    && Number(prevCost.lastTurnInput) > 0
                    && Number(prevCost.totalInput) > Number(prevCost.lastTurnInput)
                );
                const turnLastOut = hasExplicitLastOut
                    ? Number(prevCost.lastTurnOutTokens)
                    : (isLegacyContinueAmbiguous ? 0 : outTokens);
                hasAnyMeasured = true;
                latestMeasuredInput = ctxInput;
                latestMeasuredContinueUncertain = isLegacyContinueAmbiguous;
                postMeasuredTokens = turnLastOut;
            } else {
                thinkTokens = msg.extra?.reasoning ? await getCachedTokenCount(msg.extra.reasoning) : 0;
                totalInput = runningContext;
                if (maxContextLimit > 0 && totalInput > maxContextLimit) {
                    totalInput = maxContextLimit;
                    contextCapped = true;
                }
                ctxInput = totalInput;

                // 공식 암묵적 캐싱 최소 토큰 임계값(2,048t / 4,096t) 이상일 때만 캐시 추정 적용
                if (aiTurnCount > 1 && prevContextForCache >= minCacheTokens && totalInput >= minCacheTokens) {
                    cacheTokens = Math.min(Math.floor(prevContextForCache * (safeCacheRate / 100)), totalInput);
                }
                normalInput = Math.max(0, totalInput - cacheTokens);
                if (hasAnyMeasured) postMeasuredTokens += outTokens;
            }

            const { costUsd, thinkCostUsd, isHighTier } = calcTurnCostUsd(
                normalInput, cacheTokens, outTokens, thinkTokens, ctxInput, settings, activeRegionalMult, cacheWriteTokens
            );

            sumNormalIn += normalInput;
            sumCacheIn += cacheTokens;
            sumOut += outTokens;
            sumThink += thinkTokens;
            sumUsd += costUsd;
            sumThinkUsd += thinkCostUsd;

            turnRecords.push({
                index: i, normalInput, cacheTokens, cacheWriteTokens, outTokens, thinkTokens,
                totalInput, ctxInput, isHighTier, hasMeasured,
                modelKey: hasMeasured ? String(prevCost.modelKey || "") : "",
                modelLabel: hasMeasured ? String(prevCost.modelLabel || "") : "",
                costUsd, costKrw: costUsd * settings.exchangeRate,
                thinkCostUsd, thinkCostKrw: thinkCostUsd * settings.exchangeRate,
            });

            runningContext += outTokens;
            prevContextForCache = maxContextLimit > 0 ? Math.min(runningContext, maxContextLimit) : runningContext;
        }

        const safeNextCacheRate = Math.min(99, Math.max(0, Number(settings.cacheRate) || 0));
        // [v3.7.3 R3] 최신 실측이 있는 채팅은 다음 1턴 예상·현재 컨텍스트·장문 안내 모두 동일한 최신 실측 기준(latestMeasuredInput + postMeasuredTokens)으로 통일
        const hasReliableMeasuredNext = hasAnyMeasured && latestMeasuredInput > 0;
        const rawNextContext = hasReliableMeasuredNext ? (latestMeasuredInput + postMeasuredTokens) : runningContext;
        const effectiveNextContext = maxContextLimit > 0 ? Math.min(rawNextContext, maxContextLimit) : rawNextContext;
        if (maxContextLimit > 0 && rawNextContext > maxContextLimit) contextCapped = true;
        const nextCache = effectiveNextContext >= minCacheTokens
            ? Math.floor(effectiveNextContext * (safeNextCacheRate / 100))
            : 0;
        const nextNormal = Math.max(0, effectiveNextContext - nextCache);
        const nextAvgOut = aiTurnCount > 0 ? Math.round((sumOut + sumThink) / aiTurnCount) : 800;
        const { costUsd: nextTurnUsd } = calcTurnCostUsd(
            nextNormal, nextCache, nextAvgOut, 0, effectiveNextContext, settings, activeRegionalMult
        );
        const { costUsd: nextTurnMissUsd } = calcTurnCostUsd(
            effectiveNextContext, 0, nextAvgOut, 0, effectiveNextContext, settings, activeRegionalMult
        );

        return {
            maxIdx, aiTurnCount, measuredTurnCount,
            runningContext: effectiveNextContext,
            latestMeasuredInput, latestMeasuredNextContext: effectiveNextContext, latestMeasuredContinueUncertain,
            maxContextLimit, contextCapped,
            sumNormalIn, sumCacheIn, sumOut, sumThink,
            sumUsd, sumKrw: sumUsd * settings.exchangeRate,
            sumThinkUsd, sumThinkKrw: sumThinkUsd * settings.exchangeRate,
            nextTurnUsd, nextTurnKrw: nextTurnUsd * settings.exchangeRate,
            nextTurnMissUsd, nextTurnMissKrw: nextTurnMissUsd * settings.exchangeRate,
            nextAvgOut, turnRecords,
            sumRerollCount, sumRerollKrw,
        };
    } finally {
        if (longChatToastTimer) clearTimeout(longChatToastTimer);
    }
}

async function openCostModal(upToIndex = null, defaultTab = "chat", opts = {}) {
    const reqSeq = ++modalOpenSeq;
    const silentToast = Boolean(opts?.silent);
    let settings = getSettings();
    let chatResult = null;
    let basePromptInfo = {
        tokens: Math.max(0, Number(settings.basePromptTokens) || 0),
        source: "manual",
        detail: "수동 설정값",
    };
    let cacheRateInfo = {
        rate: Math.min(99, Math.max(0, Number(settings.cacheRate) || 0)),
        source: "manual",
        detail: "수동 설정값",
    };

    if (settings.autoCacheRate) {
        cacheRateInfo = estimateMeasuredCacheRate(0, settings.preset || "");
        if (cacheRateInfo.rate !== settings.cacheRate) {
            updateSettings({ cacheRate: cacheRateInfo.rate });
            settings = getSettings();
        }
    }

    if (settings.autoBasePrompt) {
        const maxIdxForEst = (chat && chat.length > 0 && upToIndex !== null && upToIndex >= 0 && upToIndex < chat.length)
            ? upToIndex
            : null;
        basePromptInfo = await estimateBasePromptTokens(maxIdxForEst);
        if (basePromptInfo.source !== "manual" && basePromptInfo.tokens !== settings.basePromptTokens) {
            updateSettings({ basePromptTokens: basePromptInfo.tokens });
            settings = getSettings();
        }
    }

    const isChatInitial = defaultTab === "chat";
    if (isChatInitial && chat && chat.length > 0) {
        chatResult = await computeChatCostResult(settings, upToIndex, basePromptInfo, silentToast, reqSeq);
    }

    if (reqSeq !== modalOpenSeq) return;
    const renderOpts = isChatInitial
        ? opts
        : {
            ...opts,
            lazyChatLoader: () => computeChatCostResult(getSettings(), upToIndex, basePromptInfo, true, reqSeq),
        };
    renderCombinedModal(settings, chatResult, defaultTab, upToIndex, basePromptInfo, cacheRateInfo, renderOpts);
    if (!silentToast) announceUpdateIfNeeded("modal");
}

function fmtK(num) {
    if (num >= 100000) return `${(num / 1000).toFixed(0)}k`;
    if (num >= 10000) return `${(num / 1000).toFixed(1)}k`;
    return num.toLocaleString();
}

function escapeHtml(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function toastText(str) {
    const s = String(str ?? "");
    return window.toastr?.options?.escapeHtml ? s : escapeHtml(s);
}

function parseMoneyInput(raw) {
    let s = String(raw ?? "").trim();
    if (!s) return NaN;
    // 양끝 통화 기호·단위만 제거하고 숫자 내부 공백·비표준 쉼표("1,5", "1 2" 등) 및 이중 부호는 오입력 방지를 위해 거부
    let isNeg = false;
    let hasSign = false;
    if (/^[+-]/.test(s)) {
        hasSign = true;
        isNeg = s[0] === "-";
        s = s.slice(1).trim();
    }
    s = s.replace(/^(?:KRW|USD|JPY|[$₩원¥￥円엔])\s*/i, "").replace(/\s*(?:KRW|USD|JPY|[$₩원¥￥円엔])$/i, "").trim();
    if (/^[+-]/.test(s)) {
        if (hasSign) return NaN;
        if (s[0] === "-") isNeg = true;
        s = s.slice(1);
    }
    if (!s || /\s/.test(s)) return NaN;
    if (s.includes(",")) {
        if (!/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) return NaN;
        s = s.replace(/,/g, "");
    } else if (!/^\d+(\.\d+)?$/.test(s)) {
        return NaN;
    }
    const num = Number(s);
    if (!Number.isFinite(num)) return NaN;
    return isNeg && num !== 0 ? -num : num;
}

function setupModalFocusManagement($overlay, initialSelector, prevFocusEl, autoFocus = true) {
    if (!$overlay || !$overlay.length) return () => {};
    $overlay.data("gcostPrevFocus", prevFocusEl || null);
    const focusableQuery = "button:visible:not(:disabled), [href]:visible, input:visible:not(:disabled), select:visible:not(:disabled), textarea:visible:not(:disabled), summary:visible, [tabindex]:visible:not([tabindex='-1'])";
    $overlay.on("keydown", (e) => {
        const $initEl = $overlay.find(".is-initial-focus");
        if ($initEl.length) $initEl.removeClass("is-initial-focus");
        if (e.key !== "Tab") return;
        const $topOverlay = $(".gcost-modal-overlay, .gcost-whatsnew-overlay").last();
        if ($topOverlay.length && !$overlay.is($topOverlay)) return;
        const focusables = $overlay.find(focusableQuery).toArray();
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        const inside = $overlay[0]?.contains(active);
        if (e.shiftKey) {
            if (!inside || active === first) {
                e.preventDefault();
                last.focus();
            }
        } else if (!inside || active === last) {
            e.preventDefault();
            first.focus();
        }
    });
    if (autoFocus) {
        setTimeout(() => {
            if (!document.body.contains($overlay[0])) return;
            const $topOverlay = $(".gcost-modal-overlay, .gcost-whatsnew-overlay").last();
            if ($topOverlay.length && !$overlay.is($topOverlay)) return;
            const target = (initialSelector ? $overlay.find(initialSelector).filter(":visible:not(:disabled)")[0] : null)
                || $overlay.find(focusableQuery)[0];
            if (target && typeof target.focus === "function") {
                $(target).addClass("is-initial-focus").one("blur", function () { $(this).removeClass("is-initial-focus"); });
                try { target.focus({ preventScroll: true }); } catch { target.focus(); }
            }
        }, 0);
    }
    return () => {
        if (prevFocusEl && document.contains(prevFocusEl) && typeof prevFocusEl.focus === "function") {
            try { prevFocusEl.focus({ preventScroll: true }); } catch { prevFocusEl.focus(); }
        }
    };
}

function getPrevMonthPrefix() {
    const now = new Date();
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    return `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, "0")}`;
}

function getDateKeyOffset(daysAgo) {
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function buildWalletCardHtml(settings, preloaded = null) {
    const wallets = (preloaded?.wallets && Array.isArray(preloaded.wallets.items))
        ? preloaded.wallets
        : loadWallets();
    if (!wallets.items.length) return "";

    const curConnSource = detectCurrentStConnection("", null, settings, false).reqSource || "";
    const { wallet: current, matchedBy, matchedName } = resolveTargetWalletWithReason(wallets, curConnSource);

    const optionsHtml = `<option value="" ${!current ? "selected" : ""}>차감 안 함 (선택 해제)</option>`
        + wallets.items.map(w => {
            const sel = current && current.id === w.id ? "selected" : "";
            const balShort = formatWalletAmount(w.balance, w.currency);
            return `<option value="${escapeHtml(w.id)}" ${sel}>${escapeHtml(w.name)} (${balShort})</option>`;
        }).join("");

    if (!current) {
        return `
            <div class="gcost-wallet-card">
                <div class="gcost-wallet-top">
                    <span class="gcost-wallet-label">크레딧 지갑</span>
                    <select id="gcost_live_wallet_select" class="gcost-wallet-select">${optionsHtml}</select>
                </div>
                <div class="gcost-wallet-sub">현재 자동 차감이 꺼져 있어요. 위에서 계정을 선택하면 통장처럼 자동 차감됩니다.</div>
            </div>
        `;
    }

    const bal = Number(current.balance) || 0;
    const init = Number(current.initialAmount) || 0;
    const pctRaw = init > 0 ? Math.round((bal / init) * 100) : 0;
    const pctClamped = Math.max(0, Math.min(100, pctRaw));
    const warnThresholdPct = getWalletAlertThresholdPct(settings);
    const stateClass = bal <= 0
        ? "over"
        : (init > 0 && warnThresholdPct > 0 && ((bal / init) * 100) <= warnThresholdPct ? "warn" : "");
    const walletAlertHtml = warnThresholdPct > 0
        ? (stateClass === "over"
            ? `<div class="gcost-wallet-alert over">잔액이 모두 소진되었어요. 실제 클라우드 콘솔에서 크레딧 잔액을 확인해 주세요.</div>`
            : (stateClass === "warn"
                ? `<div class="gcost-wallet-alert warn">잔액이 ${pctRaw}% (${warnThresholdPct}% 이하)예요. 오차·누락 방지를 위해 실제 콘솔 잔액을 확인해 주세요.</div>`
                : ""))
        : "";
    const balStr = formatWalletAmount(bal, current.currency);
    const initStr = init > 0 ? formatWalletAmount(init, current.currency) : "";
    const jpyRate100 = getJpyRate100(settings);
    const krwSub = current.currency === "USD"
        ? `약 ${Math.round(bal * settings.exchangeRate).toLocaleString()}원`
        : (current.currency === "JPY" ? `약 ${Math.round(jpyToKrw(bal, jpyRate100)).toLocaleString()}원` : "");
    const dday = getWalletDdayLabel(current.expiresAt);
    const provLabel = resolveWalletProviderLabel(current);
    const provTag = provLabel ? `<span class="gcost-wallet-pill gcost-wallet-pill-prov">${escapeHtml(provLabel)}</span>` : "";

    const allLogs = Array.isArray(preloaded?.logs) ? preloaded.logs : loadRecentLogs();
    const dailyStats = (preloaded?.stats && typeof preloaded.stats === "object") ? preloaded.stats : loadDailyStats();
    const forecast = computeWalletForecast(current, allLogs, dailyStats);
    const expPlan = forecast?.expiryPlan || null;
    const isExpiryUrgent = Boolean(expPlan && !expPlan.isExpired && bal > 0 && expPlan.diffDays <= 7);
    const ddayTag = dday
        ? `<button type="button" class="gcost-wallet-pill gcost-wallet-dday-btn${isExpiryUrgent ? " is-urgent" : ""}" aria-expanded="false" title="클릭해 만료일 사용 계획 펼치기">${escapeHtml(dday)} ▾</button>`
        : "";
    let autoTag = "";
    if (matchedBy === "endpoint") {
        autoTag = `<span class="gcost-wallet-pill gcost-wallet-pill-auto" title="연결 주소(${escapeHtml(matchedName)})와 자동 매칭됨 (키 원문 미수집)">주소: ${escapeHtml(matchedName)}</span>`;
    } else if (matchedBy === "keyLabel") {
        autoTag = `<span class="gcost-wallet-pill gcost-wallet-pill-auto" title="활성 API 키 이름(${escapeHtml(matchedName)})과 자동 매칭됨 (키 원문 미수집)">키 이름: ${escapeHtml(matchedName)}</span>`;
    } else if (matchedBy === "profile") {
        autoTag = `<span class="gcost-wallet-pill gcost-wallet-pill-auto" title="SillyTavern 연결 프로필(${escapeHtml(matchedName)})과 자동 매칭됨">프로필: ${escapeHtml(matchedName)}</span>`;
    }

    let estDaysPart = "";
    let estDaysTip = "";
    if (forecast && bal > 0) {
        if (forecast.hasReliablePace && forecast.estDaysActive !== null) {
            const daysLeft = forecast.estDaysActive;
            const daysLabel = daysLeft < 1
                ? "오늘 소진 예상"
                : (daysLeft > 365 ? "1년 이상 여유" : `사용일 기준 약 ${Math.floor(daysLeft).toLocaleString()}일`);
            estDaysPart = `<strong>${daysLabel}</strong>`;
            estDaysTip = `이 지갑 최근 ${forecast.calendarDays7}일 중 활동 ${forecast.activeDays7}일 평균 ${formatWalletAmount(forecast.activeDailyAvg, current.currency)}/일 기준 (메인+보조 포함)`;
        } else if (forecast.activeDays7 > 0) {
            estDaysPart = `<span>지갑별 속도 집계 중 (활동 ${forecast.activeDays7}일)</span>`;
            estDaysTip = "이 지갑의 일별 기록이 2일 이상 쌓이면 정확한 잔여일을 안내해요.";
        }
    }
    const estTurnPart = (forecast && bal > 0 && forecast.estTurns !== null)
        ? `이 지갑 평균 ${formatWalletAmount(forecast.avgTurnAmount, current.currency)}/턴 · <strong>약 ${forecast.estTurns.toLocaleString()}턴</strong> <small>(메인만)</small>`
        : "";
    const estPieces = [estTurnPart, estDaysPart].filter(Boolean);
    const estTurnsHtml = estPieces.length > 0
        ? `<div class="gcost-wallet-est" ${estDaysTip ? `title="${escapeHtml(estDaysTip)}"` : ""}>${estPieces.join(" · ")}</div>`
        : "";

    let expiryPlanHtml = "";
    if (expPlan) {
        let planBody = "";
        if (expPlan.outcome === "expired") {
            planBody = `<div>만료일(<strong>${escapeHtml(expPlan.expiresAt)}</strong>)이 지났어요. 실제 클라우드 콘솔에서 잔액 만료 여부를 확인해 주세요.</div>`;
        } else if (expPlan.outcome === "depleted") {
            planBody = `<div>만료일(<strong>${escapeHtml(expPlan.expiresAt)}</strong>) 전에 잔액이 모두 소진되었어요.</div>`;
        } else {
            const targetStr = formatWalletAmount(expPlan.dailyTarget, current.currency);
            const targetLine = `<div><strong>일일 권장 목표:</strong> 하루 평균 <strong>${escapeHtml(targetStr)}</strong> <small>(오늘 포함 ${expPlan.daysInclusive}일 · 예산 한도 아님)</small></div>`;
            let paceLine = "";
            if (expPlan.outcome === "leftover") {
                paceLine = `<div><strong>현재 속도(${expPlan.calendarDays7}일 달력 평균 ${escapeHtml(formatWalletAmount(expPlan.calendarDailyAvg, current.currency))}/일):</strong> 만료 시 약 <strong>${escapeHtml(formatWalletAmount(expPlan.projectedLeftover, current.currency))}</strong> 남을 예상</div>`;
            } else if (expPlan.outcome === "on_time") {
                paceLine = `<div><strong>현재 속도(${expPlan.calendarDays7}일 달력 평균 ${escapeHtml(formatWalletAmount(expPlan.calendarDailyAvg, current.currency))}/일):</strong> <strong>만료일 무렵</strong> 소진 예상</div>`;
            } else if (expPlan.outcome === "early_deplete") {
                const earlyLabel = expPlan.earlyDepleteDays < 1 ? "오늘 중" : `약 ${expPlan.earlyDepleteDays}일 만에`;
                paceLine = `<div><strong>현재 속도(${expPlan.calendarDays7}일 달력 평균 ${escapeHtml(formatWalletAmount(expPlan.calendarDailyAvg, current.currency))}/일):</strong> 만료 전 <strong>${earlyLabel}</strong> 소진 예상</div>`;
            } else {
                paceLine = `<div class="gcost-wallet-expiry-sub">이 지갑의 활동 기록이 2일 이상 쌓이면 만료 시점 예상 잔여액·조기 소진일도 함께 계산해 드려요.</div>`;
            }
            const activeSub = expPlan.hasReliablePace
                ? `<div class="gcost-wallet-expiry-sub">사용하는 날 기준(활동 ${expPlan.activeDays7}일) 평균 ${escapeHtml(formatWalletAmount(expPlan.activeDailyAvg, current.currency))}/일 · ${escapeHtml(expPlan.expiresAt)} 만료</div>`
                : "";
            planBody = `${targetLine}${paceLine}${activeSub}`;
        }
        expiryPlanHtml = `<div class="gcost-wallet-expiry-plan gcost-hidden">${planBody}</div>`;
    }

    try { checkWalletExpiryAlert(current, settings); } catch { /* ignore */ }

    return `
        <div class="gcost-wallet-card ${stateClass}">
            <div class="gcost-wallet-top">
                <select id="gcost_live_wallet_select" class="gcost-wallet-select" title="활성 크레딧 지갑 전환">${optionsHtml}</select>
                <div class="gcost-wallet-btns">
                    <button type="button" class="gcost-inline-auto-btn gcost-wallet-topup-btn" data-wallet-id="${escapeHtml(current.id)}" aria-label="${escapeHtml(`${current.name} 크레딧 충전`)}">+ 충전</button>
                    <button type="button" class="gcost-inline-auto-btn gcost-wallet-sync-btn" data-wallet-id="${escapeHtml(current.id)}" aria-label="${escapeHtml(`${current.name} 잔액 보정`)}">보정</button>
                </div>
            </div>
            <div class="gcost-wallet-mid">
                <div class="gcost-wallet-bal-wrap">
                    <strong class="gcost-wallet-bal">${escapeHtml(balStr)}</strong>
                    ${krwSub ? `<span class="gcost-wallet-krw">${escapeHtml(krwSub)}</span>` : ""}
                </div>
                <div class="gcost-wallet-meta">
                    ${provTag}
                    ${autoTag}
                    ${ddayTag}
                    ${init > 0 ? `<span class="gcost-wallet-pct">${pctRaw}% (${escapeHtml(initStr)})</span>` : ""}
                </div>
            </div>
            ${estTurnsHtml}
            ${init > 0 ? `<div class="gcost-progress-track"><div class="gcost-progress-fill ${stateClass}" style="width:${pctClamped}%"></div></div>` : ""}
            ${expiryPlanHtml}
            ${walletAlertHtml}
        </div>
    `;
}

function buildLiveStatsHtml(logFilter = "all", logLimit = 8, segTab = "logs", preloaded = null) {
    const settings = getSettings();
    const stats = (preloaded?.stats && typeof preloaded.stats === "object") ? preloaded.stats : loadDailyStats();
    const logs = Array.isArray(preloaded?.logs) ? preloaded.logs : loadRecentLogs();
    const today = getTodayKey();
    const monthPrefix = today.slice(0, 7);
    const prevMonthPrefix = getPrevMonthPrefix();

    let monthTotalKrw = 0, monthTotalUsd = 0, monthThinkKrw = 0, monthThinkTokens = 0;
    let prevMonthTotalKrw = 0;
    const monthByCat = {};
    const monthByModel = {};
    const monthByCaller = {};

    Object.entries(stats).forEach(([dateKey, d]) => {
        if (dateKey.startsWith(prevMonthPrefix)) {
            prevMonthTotalKrw += d.krw || 0;
            return;
        }
        if (!dateKey.startsWith(monthPrefix)) return;
        monthTotalKrw += d.krw || 0;
        monthTotalUsd += d.usd || 0;
        monthThinkKrw += d.thinkKrw || 0;
        monthThinkTokens += d.thinkTokens || 0;

        Object.entries(d.byCategory || {}).forEach(([cat, v]) => {
            if (!monthByCat[cat]) monthByCat[cat] = { usd: 0, krw: 0, calls: 0 };
            monthByCat[cat].usd += v.usd || 0;
            monthByCat[cat].krw += v.krw || 0;
            monthByCat[cat].calls += v.calls || 0;
        });

        Object.entries(d.byModel || {}).forEach(([m, v]) => {
            if (!monthByModel[m]) monthByModel[m] = { usd: 0, krw: 0, calls: 0 };
            monthByModel[m].usd += v.usd || 0;
            monthByModel[m].krw += v.krw || 0;
            monthByModel[m].calls += v.calls || 0;
        });

        Object.entries(d.byCaller || {}).forEach(([c, v]) => {
            if (!monthByCaller[c]) monthByCaller[c] = { usd: 0, krw: 0, calls: 0, category: v.category || "ext" };
            monthByCaller[c].usd += v.usd || 0;
            monthByCaller[c].krw += v.krw || 0;
            monthByCaller[c].calls += v.calls || 0;
        });
    });

    const mainKrw = monthByCat.main?.krw || 0;
    const auxKrw = Math.max(0, monthTotalKrw - mainKrw);

    // 1. 예산 진행률 바 (설정한 경우에만 표시 · KRW/USD/JPY 통화 단위 반영)
    const dailyBudgetState = getBudgetState("daily", stats, today, settings);
    const monthlyBudgetState = getBudgetState("monthly", stats, today, settings);
    const budgetBars = [];
    if (dailyBudgetState.limit > 0) {
        const barPct = Math.min(100, Math.round(dailyBudgetState.pct));
        const overClass = dailyBudgetState.pct >= 100 ? "over" : (dailyBudgetState.pct >= 80 ? "warn" : "");
        budgetBars.push(`
            <div class="gcost-budget-row">
                <div class="gcost-budget-head">
                    <span>오늘 예산</span>
                    <span>${dailyBudgetState.spentText} / ${dailyBudgetState.limitText} (${Math.round(dailyBudgetState.pct)}%)</span>
                </div>
                <div class="gcost-progress-track"><div class="gcost-progress-fill ${overClass}" style="width:${barPct}%"></div></div>
            </div>
        `);
    }
    if (monthlyBudgetState.limit > 0) {
        const barPct = Math.min(100, Math.round(monthlyBudgetState.pct));
        const overClass = monthlyBudgetState.pct >= 100 ? "over" : (monthlyBudgetState.pct >= 80 ? "warn" : "");
        budgetBars.push(`
            <div class="gcost-budget-row">
                <div class="gcost-budget-head">
                    <span>이번 달 예산</span>
                    <span>${monthlyBudgetState.spentText} / ${monthlyBudgetState.limitText} (${Math.round(monthlyBudgetState.pct)}%)</span>
                </div>
                <div class="gcost-progress-track"><div class="gcost-progress-fill ${overClass}" style="width:${barPct}%"></div></div>
            </div>
        `);
    }
    const budgetHtml = budgetBars.length > 0 ? `<div class="gcost-budget-box">${budgetBars.join("")}</div>` : "";

    // 2. 실측 프롬프트 캐시 적중률 대상 필터링 (공통 분류 헬퍼 사용 · 미제공과 실제 0% 분리)
    const measuredMainLogs = [];
    let unreportedMainCount = 0;
    let belowThresholdMainCount = 0;
    for (const l of logs) {
        if (!l || l.category !== "main") continue;
        const cls = classifyLogCacheStatus(l);
        if (cls.isCacheReported) measuredMainLogs.push(l);
        else if (cls.cacheStatus === "unreported" || cls.cacheStatus === "unknown_legacy") unreportedMainCount += 1;
        else if (cls.cacheStatus === "below_threshold") belowThresholdMainCount += 1;
    }

    // 3. 선택된 세그먼트(logs / model / cat / daily / chat)만 지연 생성해 렌더링 부하 최소화
    const activeSeg = ["logs", "model", "cat", "daily", "chat"].includes(segTab) ? segTab : "logs";
    let segBodyHtml = "";
    if (activeSeg === "logs") {
        // 각 메인 로그와 직전 메인 로그의 경과 시간 맵 계산
        const prevMainGapByIdx = new Map();
        const mainIndices = [];
        logs.forEach((l, i) => { if (l.category === "main") mainIndices.push(i); });
        for (let k = 0; k < mainIndices.length - 1; k++) {
            const curIdx = mainIndices[k];
            const prevIdx = mainIndices[k + 1];
            const curTs = getLogTimestamp(logs[curIdx]);
            const prevTs = getLogTimestamp(logs[prevIdx]);
            if (curTs && prevTs && curTs >= prevTs) {
                prevMainGapByIdx.set(curIdx, curTs - prevTs);
            }
        }

        const indexedLogs = logs
            .map((l, origIdx) => ({ log: l, origIdx }))
            .filter(({ log }) => {
                if (logFilter === "main") return log.category === "main";
                if (logFilter === "aux") return log.category !== "main";
                return true;
            });

        const visibleLogs = indexedLogs.slice(0, logLimit);
        const hasMoreLogs = indexedLogs.length > visibleLogs.length;

        const recentRows = visibleLogs.map(({ log: l, origIdx }) => {
            const showCaller = l.callerLabel && l.callerLabel !== "메인 채팅" && l.callerLabel !== CATEGORY_LABELS[l.category];
            const callerTag = showCaller ? `<span class="gcost-caller-tag" title="${escapeHtml(l.callerLabel)}">${escapeHtml(l.callerLabel)}</span>` : "";
            let flexTag = "";
            let flexNote = "";
            if (l.isFlex) {
                const fLabel = l.flexStatus === "verified" ? "Flex ✓" : "Flex";
                const fTitle = l.flexStatus === "verified"
                    ? "서버 응답으로 Flex(-50%) 적용 확인됨"
                    : (l.flexStatus === "manual" ? "비용 설정에서 Flex(-50%) 수동 적용" : "요청 파라미터(service_tier: flex) 기준 50% 할인 적용");
                flexTag = `<span class="gcost-flex-tag ${l.flexStatus === "verified" ? "verified" : ""}" title="${escapeHtml(fTitle)}">${fLabel}</span>`;
                flexNote = `티어: ${fTitle}`;
            } else if (l.flexStatus === "rejected") {
                flexTag = `<span class="gcost-flex-tag rejected" title="Flex를 요청했으나 서버가 정가(Standard)로 처리함">Flex 미적용</span>`;
                flexNote = "티어: Flex 요청했으나 서버가 정가(Standard)로 처리됨";
            }
            const consPctLog = Number(l.conservativeMult) > 1 ? Math.round((Number(l.conservativeMult) - 1) * 1000) / 10 : 0;
            const consTag = consPctLog > 0 ? `<span class="gcost-cons-tag" title="보수적 계산 +${consPctLog}% 적용">(+${consPctLog}%)</span>` : "";
            const hasSplitFields = typeof l.baseCostUsd === "number";
            const splitRes = hasSplitFields
                ? { baseUsd: l.baseCostUsd, baseKrw: l.baseCostKrw, marginUsd: Number(l.marginUsd) || 0, marginKrw: Number(l.marginKrw) || 0 }
                : splitConservativeCost(l.costUsd, l.costKrw, l.conservativeMult);
            const dispTotalLogKrw = Math.round(Number(l.costKrw) || 0);
            const dispMarginLogKrw = Math.round(splitRes.marginKrw);
            const dispBaseLogKrw = Math.max(0, dispTotalLogKrw - dispMarginLogKrw);
            const consNote = splitRes.marginUsd > 1e-9
                ? `보수적 계산(+${consPctLog}%): 기준 ${dispBaseLogKrw.toLocaleString()}원 + 여유분 ${dispMarginLogKrw.toLocaleString()}원 = GCC 반영 ${dispTotalLogKrw.toLocaleString()}원`
                : (consPctLog > 0 ? `보수적 계산: +${consPctLog}% 여유분 적용` : "");
            const totalIn = l.totalInput || 0;
            const cacheIn = l.cacheTokens || 0;
            const cacheWriteIn = l.cacheWriteTokens || 0;
            const normalIn = Math.max(0, totalIn - cacheIn - cacheWriteIn);
            const outT = l.outTokens || 0;
            const thinkT = l.thinkTokens || 0;
            const hitPct = totalIn > 0 ? Math.round((cacheIn / totalIn) * 100) : 0;
            const savedKrw = getLogSavedKrw(l, settings);
            const gapMs = prevMainGapByIdx.get(origIdx);
            const gapLine = gapMs !== undefined ? `직전 메인 호출 후 ${formatElapsedMs(gapMs)} 경과 · 캐시 ${hitPct}%` : `캐시 ${hitPct}%`;
            const savedLine = savedKrw >= 1 ? ` (약 ${Math.round(savedKrw).toLocaleString()}원 절약)` : "";
            const thinkCostLine = (l.thinkCostKrw && l.thinkCostKrw >= 1) ? ` · 추론비 약 ${Math.round(l.thinkCostKrw).toLocaleString()}원` : "";
            const sourceTag = l.costSource === "copilot"
                ? "Copilot 실측"
                : (l.costSource === "openrouter"
                    ? "OpenRouter 실측"
                    : (l.isEstimated ? "로컬 추정" : "API 실측"));
            const fallbackNote = l.costSource === "fallback" ? "단가 미등록 모델 → 기본 프리셋 단가 적용" : "";
            const cacheWritePart = cacheWriteIn > 0 ? ` / 쓰기 ${cacheWriteIn.toLocaleString()}t` : "";
            const logTip = [
                `[${sourceTag}] ${l.modelLabel} (${l.date || ""} ${l.time || ""})`,
                `입력 ${totalIn.toLocaleString()}t (캐시 ${cacheIn.toLocaleString()}t${cacheWritePart} / 일반 ${normalIn.toLocaleString()}t)`,
                `출력 ${outT.toLocaleString()}t (생각 ${thinkT.toLocaleString()}t 포함${thinkCostLine})`,
                `${gapLine}${savedLine}`,
                flexNote,
                consNote,
                fallbackNote,
            ].filter(Boolean).join("\n");
            const regTargetModel = String(l.rawModel || l.modelLabel || "").replace(/…$/, "").trim();
            const regBtnHtml = (l.costSource === "fallback" && regTargetModel)
                ? `<button type="button" class="gcost-log-reg-btn" data-model-name="${escapeHtml(regTargetModel)}" title="이 모델을 커스텀 단가 프리셋으로 바로 등록">+단가</button>`
                : "";
            const priceBasisLabel = classifyLogCacheStatus(l).csvPriceLabel;
            const detailMultParts = [];
            if (l.isFlex) detailMultParts.push("Flex -50%");
            else if (Number(l.regionalMult) > 1) detailMultParts.push("리전 +10%");
            if (Number(l.proxyMult) && Number(l.proxyMult) !== 1) detailMultParts.push(`중계 ×${Number(l.proxyMult)}`);
            if (l.pricingTier === "high") detailMultParts.push("장문 구간");
            const detailMultStr = detailMultParts.length > 0 ? ` · ${detailMultParts.join(", ")}` : "";
            const detailCostLine = splitRes.marginUsd > 1e-9
                ? `기준 <strong>${dispBaseLogKrw.toLocaleString()}원</strong> ($${splitRes.baseUsd.toFixed(2)}) + 보수적 여유분 <strong>${dispMarginLogKrw.toLocaleString()}원</strong> (+${consPctLog}%) = GCC 반영 <strong>${dispTotalLogKrw.toLocaleString()}원</strong>`
                : `기준 비용 <strong>${dispTotalLogKrw.toLocaleString()}원</strong> ($${(Number(l.costUsd) || 0).toFixed(2)}) · 보수적 여유분 없음`;
            const spikeInfo = (l.category === "main" && l.isEstimated === false)
                ? analyzeTurnCostSpike(l, logs.slice(origIdx + 1))
                : null;
            const spikeLineHtml = spikeInfo
                ? `<div class="gcost-log-detail-sub gcost-log-spike-line">비용 상승 요인: 평소 대비 <strong>+${spikeInfo.risePct}%</strong> · ${escapeHtml(spikeInfo.reasons.join(", "))} (${spikeInfo.scopeLabel} 직전 ${spikeInfo.sampleCount}턴 중앙값 기준)</div>`
                : "";
            const detailMetaLine = `근거: ${escapeHtml(priceBasisLabel)}${escapeHtml(detailMultStr)} · 지갑·예산은 GCC 반영액 기준`;
            return `
                <div class="gcost-compare-row gcost-log-row" data-log-expand="1" title="${escapeHtml(logTip)}">
                    <span class="gcost-model-name">
                        <span class="gcost-cat-badge cat-${escapeHtml(l.category)}">${escapeHtml(CATEGORY_LABELS[l.category] || l.category)}</span>
                        ${callerTag}
                        ${flexTag}
                        <span class="gcost-model-label">${escapeHtml(l.modelLabel)}</span>
                        ${consTag}
                        ${regBtnHtml}
                    </span>
                    <span class="gcost-model-usd">${escapeHtml(l.time)} · ${fmtK(totalIn)}→${fmtK(outT + thinkT)}</span>
                    <span class="gcost-model-krw">${Math.round(l.costKrw).toLocaleString()}원</span>
                    <button type="button" class="gcost-log-del-btn" data-log-id="${escapeHtml(l.id || "")}" data-log-idx="${origIdx}" aria-label="${escapeHtml(`${l.date || ""} ${l.time || ""} ${l.modelLabel || ""} 로그 삭제`)}" title="이 로그 삭제 (통계·지갑 반영)">×</button>
                </div>
                <div class="gcost-log-detail gcost-hidden">
                    <div class="gcost-log-detail-line">${detailCostLine}</div>
                    ${spikeLineHtml}
                    <div class="gcost-log-detail-sub">${detailMetaLine}</div>
                </div>
            `;
        }).join("") || `<div class="gcost-empty-msg">해당 조건의 호출 로그가 없습니다.</div>`;

        const logMoreBtnHtml = hasMoreLogs ? `
            <div class="gcost-log-more-wrap">
                <button type="button" id="gcost_log_more_btn" class="gcost-btn gcost-btn-xs">더 보기 (${visibleLogs.length} / ${indexedLogs.length}건)</button>
            </div>
        ` : "";

        segBodyHtml = `
            <div class="gcost-seg-log-head">
                <span class="gcost-seg-log-cnt">총 ${indexedLogs.length}건</span>
                <div class="gcost-log-filters">
                    <button type="button" class="gcost-filter-chip ${logFilter === "all" ? "active" : ""}" data-filter="all">전체</button>
                    <button type="button" class="gcost-filter-chip ${logFilter === "main" ? "active" : ""}" data-filter="main">메인</button>
                    <button type="button" class="gcost-filter-chip ${logFilter === "aux" ? "active" : ""}" data-filter="aux">확장·부가</button>
                </div>
            </div>
            <div class="gcost-compare-list">${recentRows}</div>
            ${logMoreBtnHtml}
        `;
    } else if (activeSeg === "model") {
        const modelRows = Object.entries(monthByModel)
            .sort((a, b) => b[1].krw - a[1].krw)
            .map(([m, v]) => `
                <div class="gcost-compare-row">
                    <span class="gcost-model-name"><span class="gcost-model-label">${escapeHtml(m)}</span><span class="gcost-compare-note">(${v.calls}회)</span></span>
                    <span class="gcost-model-usd">$${v.usd.toFixed(2)}</span>
                    <span class="gcost-model-krw">${Math.round(v.krw).toLocaleString()}원</span>
                </div>
            `).join("") || `<div class="gcost-empty-msg">모델별 집계 내역이 없습니다.</div>`;
        segBodyHtml = `<div class="gcost-compare-list">${modelRows}</div>`;
    } else if (activeSeg === "cat") {
        const qrMainStats = monthByCaller["QR"] || null;
        const catRows = Object.entries(monthByCat)
            .sort((a, b) => b[1].krw - a[1].krw)
            .map(([cat, v]) => {
                const subQrRow = (cat === "main" && qrMainStats && qrMainStats.calls > 0) ? `
                    <div class="gcost-compare-row gcost-compare-subrow">
                        <span class="gcost-model-name">
                            <span class="gcost-caller-tag">QR</span>
                            <span class="gcost-model-label">중 QR 생성 (${qrMainStats.calls}회)</span>
                        </span>
                        <span class="gcost-model-usd">$${qrMainStats.usd.toFixed(2)}</span>
                        <span class="gcost-model-krw">${Math.round(qrMainStats.krw).toLocaleString()}원</span>
                    </div>
                ` : "";
                return `
                    <div class="gcost-compare-row">
                        <span class="gcost-model-name">
                            <span class="gcost-cat-badge cat-${escapeHtml(cat)}">${escapeHtml(CATEGORY_LABELS[cat] || cat)}</span>
                            <span class="gcost-model-label">${v.calls}회 호출</span>
                        </span>
                        <span class="gcost-model-usd">$${v.usd.toFixed(2)}</span>
                        <span class="gcost-model-krw">${Math.round(v.krw).toLocaleString()}원</span>
                    </div>
                    ${subQrRow}
                `;
            }).join("") || `<div class="gcost-empty-msg">아직 추적된 API 호출 기록이 없습니다.</div>`;

        const callerEntries = Object.entries(monthByCaller)
            .filter(([name]) => name !== "메인 채팅" && name !== "QR")
            .sort((a, b) => b[1].krw - a[1].krw);
        segBodyHtml = `
            <div class="gcost-compare-list">${catRows}</div>
            ${callerEntries.length > 0 ? `
                <div class="gcost-seg-subhead">확장 · 외부 독립 호출</div>
                <div class="gcost-compare-list">
                    ${callerEntries.map(([name, v]) => `
                        <div class="gcost-compare-row">
                            <span class="gcost-model-name">
                                <span class="gcost-cat-badge cat-${escapeHtml(v.category || "ext")}">${escapeHtml(CATEGORY_LABELS[v.category] || "확장")}</span>
                                <span class="gcost-model-label" title="${escapeHtml(name)}">${escapeHtml(name)}</span><span class="gcost-compare-note">(${v.calls}회)</span>
                            </span>
                            <span class="gcost-model-usd">$${v.usd.toFixed(2)}</span>
                            <span class="gcost-model-krw">${Math.round(v.krw).toLocaleString()}원</span>
                        </div>
                    `).join("")}
                </div>
            ` : ""}
        `;
    } else if (activeSeg === "daily") {
        const dailyKeySet = new Set();
        for (let i = 0; i < 7; i++) dailyKeySet.add(getDateKeyOffset(i));
        Object.keys(stats).forEach(dk => {
            if (dk.startsWith(monthPrefix)) dailyKeySet.add(dk);
        });
        const sortedDailyKeys = [...dailyKeySet].sort((a, b) => (a < b ? 1 : -1));
        const todayDk = getTodayKey();
        const yesterdayDk = getDateKeyOffset(1);
        const dailyRows = sortedDailyKeys.map(dk => {
            const d = stats[dk];
            const krw = d?.krw || 0;
            const calls = d?.turns || 0;
            const dayTag = dk === todayDk ? "오늘" : (dk === yesterdayDk ? "어제" : dk.slice(5));
            const mainK = d?.byCategory?.main?.krw || 0;
            const auxK = Math.max(0, krw - mainK);
            const dayTip = calls > 0
                ? `${dk} · 총 ${calls}회 (메인 ${Math.round(mainK).toLocaleString()}원 / 부가 ${Math.round(auxK).toLocaleString()}원)`
                : `${dk} · 기록 없음`;
            return `
                <div class="gcost-compare-row" title="${escapeHtml(dayTip)}">
                    <span class="gcost-model-name"><span class="gcost-model-label">${dayTag}</span><span class="gcost-compare-note">(${dk})</span></span>
                    <span class="gcost-model-usd">${calls}회</span>
                    <span class="gcost-model-krw">${Math.round(krw).toLocaleString()}원</span>
                </div>
            `;
        });
        segBodyHtml = `<div class="gcost-compare-list gcost-seg-scroll">${dailyRows.join("")}</div>`;
    } else {
        const byChatMap = new Map();
        for (const l of logs) {
            if (!l || l.category !== "main" || !l.chatId) continue;
            const prev = byChatMap.get(l.chatId) || { usd: 0, krw: 0, calls: 0 };
            prev.usd += Number(l.costUsd) || 0;
            prev.krw += Number(l.costKrw) || 0;
            prev.calls += 1;
            byChatMap.set(l.chatId, prev);
        }
        const topChats = [...byChatMap.entries()]
            .sort((a, b) => b[1].krw - a[1].krw)
            .slice(0, 5);
        const chatRowsHtml = topChats.length > 0
            ? topChats.map(([cid, v]) => `
                <div class="gcost-compare-row" title="${escapeHtml(cid)} · ${v.calls}회">
                    <span class="gcost-model-name"><span class="gcost-model-label">${escapeHtml(formatChatRoomLabel(cid))}</span><span class="gcost-compare-note">(${v.calls}회)</span></span>
                    <span class="gcost-model-usd">$${v.usd.toFixed(2)}</span>
                    <span class="gcost-model-krw">${Math.round(v.krw).toLocaleString()}원</span>
                </div>
            `).join("")
            : `<div class="gcost-empty-msg">최근 100건 내 채팅방별 기록이 아직 없습니다.</div>`;
        segBodyHtml = `<div class="gcost-compare-list">${chatRowsHtml}</div><div class="gcost-seg-foot-note">최근 호출 로그 100건 메인 채팅 기준 (상위 5개 방)</div>`;
    }

    const prevMonthSub = prevMonthTotalKrw > 0
        ? ` · 지난달 ${Math.round(prevMonthTotalKrw).toLocaleString()}원`
        : "";

    const walletCardHtml = buildWalletCardHtml(settings, { stats, logs, wallets: preloaded?.wallets || null });
    const csvTooltip = getCsvExportRangeTooltip(stats, logs);

    // 2열 컴팩트 인사이트 스트립 (캐시 적중률 + 추론 비용을 1줄로 통합 압축 · v3.8.0 월간 순절약 반영)
    const monthNetCache = computeMonthlyCacheNetSavings(stats, logs, monthPrefix, settings);
    let cacheStripCard = "";
    if (measuredMainLogs.length > 0) {
        const sumIn = measuredMainLogs.reduce((acc, l) => acc + (l.totalInput || 0), 0);
        const sumCache = measuredMainLogs.reduce((acc, l) => acc + (l.cacheTokens || 0), 0);
        const sumSavedKrw = measuredMainLogs.reduce((acc, l) => acc + getLogSavedKrw(l, settings), 0);
        const hitPct = sumIn > 0 ? Math.round((sumCache / sumIn) * 100) : 0;
        const isWarn = hitPct < 50;
        const unrepSuffix = unreportedMainCount > 0 ? ` · 미제공 ${unreportedMainCount}` : "";
        const useNetMonthly = monthNetCache.hasData;
        const rawNetKrw = monthNetCache.netSavedKrw;
        const netIsPos = rawNetKrw > 1e-9;
        const netIsNeg = rawNetKrw < -1e-9;
        const netAbsRound = Math.round(Math.abs(rawNetKrw));
        const extraTurnSuffix = (useNetMonthly && netIsPos && monthNetCache.extraTurns >= 1) ? ` (+${monthNetCache.extraTurns}턴)` : "";
        let subText = "";
        if (useNetMonthly) {
            if (netIsPos) {
                subText = netAbsRound >= 1
                    ? `순절약 약 ${netAbsRound.toLocaleString()}원${extraTurnSuffix}`
                    : "순절약 1원 미만";
            } else if (netIsNeg) {
                subText = netAbsRound >= 1
                    ? `약 ${netAbsRound.toLocaleString()}원 순증가`
                    : "1원 미만 순증가";
            } else {
                subText = "순절약 0원";
            }
        } else {
            subText = sumSavedKrw >= 1
                ? `약 ${Math.round(sumSavedKrw).toLocaleString()}원 절약${unrepSuffix}`
                : `보고 ${measuredMainLogs.length}회${unrepSuffix || " 평균"}`;
        }
        const netTitleAmt = netAbsRound >= 1 ? `약 ${netAbsRound.toLocaleString()}원` : (netIsPos || netIsNeg ? "1원 미만" : "0원");
        const stripReadAmt = monthNetCache.readSavedKrw > 1e-9
            ? (Math.round(monthNetCache.readSavedKrw) >= 1 ? `+${Math.round(monthNetCache.readSavedKrw).toLocaleString()}원` : "+1원 미만")
            : "0원";
        const stripWriteAmt = monthNetCache.writeExtraKrw > 1e-9
            ? (Math.round(monthNetCache.writeExtraKrw) >= 1 ? `-${Math.round(monthNetCache.writeExtraKrw).toLocaleString()}원` : "-1원 미만")
            : "0원";
        const stripTitle = useNetMonthly
            ? `이번 달 캐시 ${netIsNeg ? `순증가 ${netTitleAmt}` : `순절약 ${netTitleAmt}`} (읽기 할인 ${stripReadAmt} · 쓰기 추가비 ${stripWriteAmt} · 기준 비용)`
            : `캐시 보고 ${measuredMainLogs.length}회 기준${unreportedMainCount > 0 ? ` (미제공 ${unreportedMainCount}건 제외)` : ""}${sumSavedKrw >= 1 ? ` · 약 ${Math.round(sumSavedKrw).toLocaleString()}원 절약` : ""}`;
        const showSavedAccent = useNetMonthly ? netIsPos : (sumSavedKrw >= 1);
        const stripToneWarn = isWarn || (useNetMonthly && netIsNeg);
        cacheStripCard = `
            <div class="gcost-mini-insight ${stripToneWarn ? "warn" : "ok"}" title="${escapeHtml(stripTitle)}">
                <div class="gcost-mini-insight-left">
                    <span class="gcost-mini-insight-k">실측 캐시 적중률</span>
                    <span class="gcost-mini-insight-s${showSavedAccent ? " is-saved" : ""}">${subText}</span>
                </div>
                <strong class="gcost-mini-insight-v">${hitPct}%</strong>
            </div>
        `;
    } else if (unreportedMainCount > 0) {
        cacheStripCard = `
            <div class="gcost-mini-insight" title="프록시·중계 응답에 캐시 필드가 없는 기록(${unreportedMainCount}건)은 0% 미스로 집계하지 않아요">
                <div class="gcost-mini-insight-left">
                    <span class="gcost-mini-insight-k">실측 캐시 대기</span>
                    <span class="gcost-mini-insight-s">캐시 미제공 ${unreportedMainCount}건</span>
                </div>
                <strong class="gcost-mini-insight-v">-</strong>
            </div>
        `;
    } else if (belowThresholdMainCount > 0) {
        cacheStripCard = `
            <div class="gcost-mini-insight" title="최근 호출이 최소 캐싱 임계값(2,048~4,096t) 미만이에요">
                <div class="gcost-mini-insight-left">
                    <span class="gcost-mini-insight-k">실측 캐시 대기</span>
                    <span class="gcost-mini-insight-s">임계값 미만 ${belowThresholdMainCount}건</span>
                </div>
                <strong class="gcost-mini-insight-v">-</strong>
            </div>
        `;
    }

    const monthThinkPct = monthTotalKrw > 0 ? Math.min(100, Math.round((monthThinkKrw / monthTotalKrw) * 100)) : 0;
    const thinkStripCard = monthThinkKrw >= 1 ? `
        <div class="gcost-mini-insight" title="이번 달 추론(생각) 비용 약 ${Math.round(monthThinkKrw).toLocaleString()}원 (${fmtK(monthThinkTokens)}t)">
            <div class="gcost-mini-insight-left">
                <span class="gcost-mini-insight-k">추론(생각) 비용</span>
                <span class="gcost-mini-insight-s">약 ${Math.round(monthThinkKrw).toLocaleString()}원 · ${fmtK(monthThinkTokens)}t</span>
            </div>
            <strong class="gcost-mini-insight-v">${monthThinkPct}%</strong>
        </div>
    ` : "";

    const stripCards = [cacheStripCard, thinkStripCard].filter(Boolean);
    const compactInsightStripHtml = stripCards.length > 0
        ? `<div class="gcost-mini-insight-grid ${stripCards.length === 1 ? "single" : ""}">${stripCards.join("")}</div>`
        : "";

    return `
        ${walletCardHtml}

        <div class="gcost-live-top-bar">
            <span class="gcost-live-month-label">${monthPrefix.replace("-", "년 ")}월 요약</span>
            <div class="gcost-live-top-actions">
                <button type="button" id="gcost_live_csv_btn" class="gcost-receipt-open-btn" title="${escapeHtml(csvTooltip)}">
                    <i class="fa-solid fa-file-csv"></i>
                    <span>CSV</span>
                </button>
                <button type="button" id="gcost_open_monthly_report_btn" class="gcost-receipt-open-btn" title="이번 달 총 비용·일자별 내역·다음 달 예상 비용을 영수증으로 확인">
                    <i class="fa-solid fa-receipt"></i>
                    <span>월간 리포트</span>
                </button>
            </div>
        </div>

        <div class="gcost-summary-cards">
            <div class="gcost-card">
                <div class="gcost-card-title">이번 달 메인 채팅</div>
                <div class="gcost-card-main">${Math.round(mainKrw).toLocaleString()}원</div>
                <div class="gcost-card-sub">총 ${monthByCat.main?.calls || 0}회 호출${prevMonthSub}</div>
            </div>
            <div class="gcost-card">
                <div class="gcost-card-title">이번 달 확장·부가기능</div>
                <div class="gcost-card-main">${Math.round(auxKrw).toLocaleString()}원</div>
                <div class="gcost-card-sub">전체 합계 ${Math.round(monthTotalKrw).toLocaleString()}원 ($${monthTotalUsd.toFixed(2)})</div>
            </div>
        </div>

        ${budgetHtml}
        ${compactInsightStripHtml}

        <div class="gcost-live-seg-wrap" data-log-limit="${logLimit}">
            <div class="gcost-live-seg-bar" role="tablist" aria-label="지출 상세 분류">
                <button type="button" class="gcost-live-seg-btn ${activeSeg === "logs" ? "active" : ""}" data-seg="logs">최근 로그</button>
                <button type="button" class="gcost-live-seg-btn ${activeSeg === "model" ? "active" : ""}" data-seg="model">모델별</button>
                <button type="button" class="gcost-live-seg-btn ${activeSeg === "cat" ? "active" : ""}" data-seg="cat">용도·확장</button>
                <button type="button" class="gcost-live-seg-btn ${activeSeg === "daily" ? "active" : ""}" data-seg="daily">일자별</button>
                <button type="button" class="gcost-live-seg-btn ${activeSeg === "chat" ? "active" : ""}" data-seg="chat">채팅방별</button>
            </div>
            <div class="gcost-live-seg-body">${segBodyHtml}</div>
        </div>
    `;
}

/**
 * [v2.0.0 신규] 캐싱 분석 전용 탭 HTML 생성
 * - 실측 캐시 적중률 · 절약액 · 평균 간격 요약
 * - 호출 간격별 내 실측 캐시 적중률 구간표
 * - 최근 실측 턴별 캐시 히트 타임라인
 */
function buildCacheAnalysisHtml() {
    const settings = getSettings();
    const logs = loadRecentLogs();

    const monthPrefix = getTodayKey().slice(0, 7);
    const monthNet = computeMonthlyCacheNetSavings(loadDailyStats(), logs, monthPrefix, settings);
    let netSavingsCardHtml = "";
    if (monthNet.hasData) {
        const rawNetKrw = monthNet.netSavedKrw;
        const isPos = rawNetKrw > 1e-9;
        const isNeg = rawNetKrw < -1e-9;
        const absRoundKrw = Math.round(Math.abs(rawNetKrw));
        const readKrw = Math.round(monthNet.readSavedKrw);
        const writeKrw = Math.round(monthNet.writeExtraKrw);
        const readFootText = monthNet.readSavedKrw > 1e-9
            ? (readKrw >= 1 ? `+${readKrw.toLocaleString()}원` : "+1원 미만")
            : "0원";
        const writeFootText = monthNet.writeExtraKrw > 1e-9
            ? (writeKrw >= 1 ? `-${writeKrw.toLocaleString()}원` : "-1원 미만")
            : "0원";
        const scopeDate = (monthNet.hasUntrackedDays && monthNet.trackedStartDate)
            ? `${monthNet.trackedStartDate.slice(5).replace("-", "/")} 이후 · `
            : "";
        const scopeMeta = `${scopeDate}보고 ${monthNet.reportedCalls}건${monthNet.unreportedCalls > 0 ? ` · 미제공 ${monthNet.unreportedCalls}건 제외` : ""}`;
        const mainText = isPos
            ? (absRoundKrw >= 1 ? `약 ${absRoundKrw.toLocaleString()}원 절약` : "1원 미만 절약")
            : (isNeg
                ? (absRoundKrw >= 1 ? `약 ${absRoundKrw.toLocaleString()}원 순증가` : "1원 미만 순증가")
                : "0원 (변동 없음)");
        const turnLine = (isPos && monthNet.extraTurns >= 1 && monthNet.avgMainTurnKrw > 0)
            ? `평균 1턴(약 ${Math.round(monthNet.avgMainTurnKrw).toLocaleString()}원) 기준 <strong>약 ${monthNet.extraTurns.toLocaleString()}턴</strong> 더 대화할 수 있는 금액이에요.`
            : (isNeg ? "쓰기 추가비가 읽기 할인보다 커 순비용이 늘어난 상태예요." : "읽기 할인에서 쓰기 추가비를 제외한 순수 기준 비용 절약액이에요.");
        const rateBadge = (isPos && monthNet.savingRatePct > 0) ? ` · 약 ${monthNet.savingRatePct}% 절감` : "";
        netSavingsCardHtml = `
            <div class="gcost-cache-net-card ${isNeg ? "is-warn" : "is-ok"}">
                <div class="gcost-cache-net-head">
                    <span class="gcost-cache-net-title">이번 달 캐시 순절약 효과</span>
                    <span class="gcost-cache-net-scope">${escapeHtml(scopeMeta)}</span>
                </div>
                <div class="gcost-cache-net-main">
                    ${mainText}
                    <span class="gcost-cache-net-usd">($${Math.abs(monthNet.netSavedUsd).toFixed(2)}${rateBadge})</span>
                </div>
                <div class="gcost-cache-net-sub">${turnLine}</div>
                <div class="gcost-cache-net-foot">
                    <span>읽기 할인 ${readFootText}</span>
                    <span>쓰기 추가비 ${writeFootText}</span>
                    <span>보수적 배율 미혼합 · 기준 비용</span>
                </div>
            </div>
        `;
    }

    const allMeasuredMain = logs.filter(l => l.category === "main" && l.isEstimated === false && (l.totalInput || 0) > 0);
    const eligibleLogs = allMeasuredMain.filter(l => (l.totalInput || 0) >= minCacheTokensOf(l));
    const excludedShortCount = allMeasuredMain.length - eligibleLogs.length;

    if (eligibleLogs.length === 0) {
        const reason = excludedShortCount > 0
            ? `최근 실측 메인 호출 ${excludedShortCount}건이 모두 최소 캐싱 임계값(2,048~4,096t) 미만이라 분석 대상이 아직 없어요.`
            : "아직 API 실측(usage)으로 기록된 메인 채팅 호출이 없어요. 대화를 몇 턴 진행하시면 내 실측 캐시 패턴이 자동으로 분석됩니다.";
        return `
            ${netSavingsCardHtml}
            <div class="gcost-empty-msg" style="padding:22px 14px;line-height:1.6;">
                <span class="gcost-compare-title-wrap" style="justify-content:center;margin-bottom:4px;">
                    <strong class="gcost-empty-title" style="margin:0;">캐싱 분석 데이터 수집 대기 중</strong>
                    <button type="button" class="gcost-cache-guide-btn" aria-label="클릭 시 실전 가이드를 확인할 수 있어요" title="클릭 시 실전 가이드를 확인할 수 있어요">!</button>
                </span>
                <span style="display:block;">${reason}</span>
            </div>
            <div class="gcost-cache-spec-box">
                <div class="gcost-cache-spec-title">공식 문서 기준 안내 (Google Gemini API · Vertex AI)</div>
                <ul>
                    <li><strong>최소 임계값:</strong> Gemini 2.5 계열 2,048t · Gemini 3.x / 4 계열 4,096t 이상</li>
                    <li><strong>유지 시간:</strong> 암묵적 캐싱은 고정 만료 시간이 없으며 서버 부하·빈도에 따라 동적 관리 (Vertex Durable 최대 24시간)</li>
                    <li><strong>Gemini 4 멀티턴:</strong> 매 턴 뒤쪽 약 2,050t 재계산 · 신규 2,050t 이상 추가 시 직전 턴 전체 롤오버</li>
                </ul>
            </div>
        `;
    }

    const reportedLogs = eligibleLogs.filter(l => classifyLogCacheStatus(l).isCacheReported);
    const unreportedCount = eligibleLogs.length - reportedLogs.length;
    const hasReportedCache = reportedLogs.length > 0;

    const sumIn = reportedLogs.reduce((acc, l) => acc + (l.totalInput || 0), 0);
    const sumCache = reportedLogs.reduce((acc, l) => acc + (l.cacheTokens || 0), 0);
    const sumSavedKrw = reportedLogs.reduce((acc, l) => acc + getLogSavedKrw(l, settings), 0);
    const totalHitPct = (hasReportedCache && sumIn > 0) ? Math.round((sumCache / sumIn) * 100) : 0;
    const fullMissCount = reportedLogs.filter(l => (l.cacheTokens || 0) === 0).length;
    const fullMissPct = hasReportedCache ? Math.round((fullMissCount / reportedLogs.length) * 100) : 0;

    // [v2.3.0 / v3.6.5] 2027/1/12 Hydrogen 및 이후 모델 캐시 쓰기(1.25배) 예고 기준 참고 손익 시뮬레이션
    // 캐시 보고 기록이 0건(모두 미제공)이면 손익 조언을 보류
    let writeSimBoxHtml = "";
    if (hasReportedCache && sumIn > 0) {
        const hitRatio = sumCache / sumIn;
        const writeSimMult = 1.25 - (1.20 * hitRatio);
        const writeSimDiffPct = Math.round(Math.abs(1 - writeSimMult) * 100);
        const writeSimIsProfit = writeSimMult <= 1.0;
        const writeSimTip = `내 실측 캐시율 ${totalHitPct}% (보고 ${reportedLogs.length}회 기준 · 본전선 20.8% 대비 ${writeSimIsProfit ? "초과" : "미만"}) · ${writeSimIsProfit ? "Hydrogen 이후 모델에서도 캐싱 유지가 유리한 패턴이에요." : "프롬프트 앞부분 고정·간격 점검 시 절감 효과가 커져요."} ※ 참고 시뮬레이션이며 현재 실제 과금에는 반영되지 않아요.`;
        writeSimBoxHtml = `
        <div class="gcost-cache-diag-card ${writeSimIsProfit ? "ok" : "warn"}" tabindex="0" role="button" data-diag-title="2027/1/12 캐시 쓰기(1.25배) 예고 참고" data-diag-tip="${escapeHtml(writeSimTip)}" title="${escapeHtml(writeSimTip)}">
            <span class="gcost-cache-diag-k"><span>1/12 캐시 쓰기(1.25x) 참고</span><span class="gcost-cache-diag-info" aria-hidden="true">i</span></span>
            <strong class="gcost-cache-diag-v">${writeSimIsProfit ? `입력비 약 ${writeSimDiffPct}% 절감 (이득)` : `입력비 약 ${writeSimDiffPct}% 증가 (주의)`}</strong>
        </div>
    `;
    }

    // 호출 간격 구간별 집계 (logs는 최신순이므로 i가 newer, i+1이 older)
    const buckets = [
        { id: "0-1", label: "0 ~ 1분", min: 0, max: 60_000, count: 0, sumHit: 0 },
        { id: "1-3", label: "1 ~ 3분", min: 60_000, max: 180_000, count: 0, sumHit: 0 },
        { id: "3-5", label: "3 ~ 5분", min: 180_000, max: 300_000, count: 0, sumHit: 0 },
        { id: "5-10", label: "5 ~ 10분", min: 300_000, max: 600_000, count: 0, sumHit: 0 },
        { id: "10-30", label: "10 ~ 30분", min: 600_000, max: 1_800_000, count: 0, sumHit: 0 },
        { id: "30+", label: "30분 이상", min: 1_800_000, max: Infinity, count: 0, sumHit: 0 },
    ];

    const gapByIdx = new Map();
    let totalGapMs = 0;
    let gapCount = 0;

    for (let i = 0; i < eligibleLogs.length - 1; i++) {
        const cur = eligibleLogs[i];
        const prev = eligibleLogs[i + 1];
        // 서로 다른 채팅방으로 이동한 경우(둘 다 chatId가 있고 서로 다르면) 연속 캐시 간격 집계에서 제외
        if (cur.chatId && prev.chatId && cur.chatId !== prev.chatId) continue;
        const curTs = getLogTimestamp(cur);
        const prevTs = getLogTimestamp(prev);
        if (!curTs || !prevTs || curTs < prevTs) continue;
        const diff = curTs - prevTs;
        gapByIdx.set(i, diff);
        // 6시간(세션 변경) 이상 떨어진 호출은 평균 간격 왜곡 방지를 위해 평균에서 제외하되 30분+ 구간에는 집계
        if (diff <= 6 * 3600 * 1000) {
            totalGapMs += diff;
            gapCount += 1;
        }
        if (!classifyLogCacheStatus(cur).isCacheReported) continue;
        const hitRate = cur.totalInput > 0 ? (cur.cacheTokens || 0) / cur.totalInput : 0;
        const bucket = buckets.find(b => diff >= b.min && diff < b.max);
        if (bucket) {
            bucket.count += 1;
            bucket.sumHit += hitRate * 100;
        }
    }

    const avgGapText = gapCount > 0 ? formatElapsedMs(totalGapMs / gapCount) : "-";

    const bucketRowsHtml = buckets.map(b => {
        const avgPct = b.count > 0 ? Math.round(b.sumHit / b.count) : 0;
        const barClass = b.count === 0 ? "empty" : (avgPct >= 70 ? "high" : (avgPct >= 30 ? "mid" : "low"));
        const countLabel = b.count > 0 ? `${b.count}회` : "기록 없음";
        const pctLabel = b.count > 0 ? `${avgPct}%` : "-";
        return `
            <div class="gcost-cache-bucket-row">
                <span class="gcost-cache-bucket-label">${b.label}</span>
                <div class="gcost-cache-bar-track">
                    <div class="gcost-cache-bar-fill ${barClass}" style="width:${b.count > 0 ? Math.max(4, avgPct) : 0}%"></div>
                </div>
                <span class="gcost-cache-bucket-cnt">${countLabel}</span>
                <span class="gcost-cache-bucket-pct">${pctLabel}</span>
            </div>
        `;
    }).join("");

    const timelineRowsHtml = eligibleLogs.slice(0, 12).map((l, idx) => {
        const totalIn = l.totalInput || 0;
        const cacheIn = l.cacheTokens || 0;
        const pct = totalIn > 0 ? Math.round((cacheIn / totalIn) * 100) : 0;
        const savedKrw = getLogSavedKrw(l, settings);
        const gapMs = gapByIdx.get(idx);
        const gapBadge = gapMs !== undefined ? formatElapsedMs(gapMs) : "첫 기록";
        const dateMmDd = (typeof l.date === "string" && l.date.length >= 10) ? l.date.slice(5).replace("-", "/") : "";
        const timeText = dateMmDd ? `${dateMmDd} ${l.time || ""}`.trim() : (l.time || "");
        const tlCls = classifyLogCacheStatus(l);
        const isCacheUnreported = tlCls.cacheStatus === "unreported" || tlCls.cacheStatus === "unknown_legacy";
        const unreportedBadgeText = tlCls.cacheStatus === "unknown_legacy" ? "미상" : "미제공";
        const pctLabel = isCacheUnreported ? "-" : `${pct}%`;
        const barClass = isCacheUnreported ? "empty" : (pct >= 70 ? "high" : (pct >= 30 ? "mid" : "low"));
        const savedCellHtml = savedKrw >= 1
            ? `-${Math.round(savedKrw).toLocaleString()}원`
            : (isCacheUnreported
                ? `<span class="gcost-cache-miss-badge" title="캐시 보고 근거가 없어 적중률·풀미스 집계에서 제외됨">${unreportedBadgeText}</span>`
                : "-");
        return `
            <div class="gcost-cache-tl-row" title="${escapeHtml(`${l.date || ""} ${l.time || ""} · ${l.modelLabel} · 입력 ${totalIn.toLocaleString()}t (캐시 ${cacheIn.toLocaleString()}t)${isCacheUnreported ? " · 프록시 캐시 필드 미보고(집계 제외)" : ""}`)}">
                <span class="gcost-cache-tl-time">${escapeHtml(timeText)}</span>
                <span class="gcost-cache-tl-gap">${escapeHtml(gapBadge)}</span>
                <span class="gcost-cache-tl-in">${fmtK(totalIn)}t</span>
                <div class="gcost-cache-bar-track gcost-cache-tl-bar">
                    <div class="gcost-cache-bar-fill ${barClass}" style="width:${!isCacheUnreported && pct > 0 ? Math.max(4, pct) : 0}%"></div>
                </div>
                <span class="gcost-cache-tl-pct">${pctLabel}</span>
                <span class="gcost-cache-tl-saved">${savedCellHtml}</span>
            </div>
        `;
    }).join("");

    // [v3.3.0 / v3.4.2] 최근 5턴 이내 캐시 0% 풀미스 원인 4종 자동 구분 (2열 컴팩트 카드 + 호버/탭 상세 안내)
    let prefixDiagHtml = "";
    const diagWindow = Math.min(eligibleLogs.length - 1, 5);
    for (let i = 0; i < diagWindow; i++) {
        const cur = eligibleLogs[i];
        if ((cur.cacheTokens || 0) !== 0 || !classifyLogCacheStatus(cur).isCacheReported) continue;
        const prev = eligibleLogs[i + 1];
        if (cur.chatId && prev.chatId && cur.chatId !== prev.chatId) continue;
        let diagTone = "";
        let diagShort = "";
        let diagDetail = "";
        if (cur.modelKey && prev.modelKey && cur.modelKey !== prev.modelKey) {
            const fromModel = prev.modelLabel || prev.modelKey;
            const toModel = cur.modelLabel || cur.modelKey;
            diagTone = "ok";
            diagShort = "모델 변경 감지";
            diagDetail = `직전 턴(${fromModel})에서 ${toModel}(으)로 모델이 바뀌어 새 KV 캐시가 생성됐어요 (모델별 캐시 독립 유지 · 정상 동작)`;
        } else if ((cur.configSig || prev.configSig) && (cur.configSig || "") !== (prev.configSig || "")) {
            diagTone = "warn";
            diagShort = "도구 · 추론 강도 변경";
            diagDetail = "직전 턴과 도구(Tools) 선언 또는 추론 강도(Thinking Level)가 달라져 캐시가 초기화됐어요 (Token 0 직렬화 규칙)";
        } else if (cur.prefixHash && prev.prefixHash) {
            const changed = cur.prefixHash !== prev.prefixHash;
            diagTone = changed ? "warn" : "ok";
            diagShort = changed ? "앞부분 고정 구간 변경" : "앞부분 · 설정 동일";
            diagDetail = changed
                ? "직전 턴 대비 앞부분 고정 구간(4,096t+ 영역)이 바뀌어 캐시가 초기화됐어요 (시간·랜덤 매크로, 동적 로어북·요약 위치 점검)"
                : "앞부분과 도구·추론 설정은 동일하므로 호출 간격 경과, 리전 이동 또는 서버 일시 축출일 가능성이 높아요";
        }
        if (diagShort) {
            prefixDiagHtml = `
                <div class="gcost-cache-diag-card ${diagTone}" tabindex="0" role="button" data-diag-title="최근 캐시 0% 진단 · ${escapeHtml(diagShort)}" data-diag-tip="${escapeHtml(diagDetail)}" title="${escapeHtml(diagDetail)}">
                    <span class="gcost-cache-diag-k"><span>최근 캐시 0% 진단</span><span class="gcost-cache-diag-info" aria-hidden="true">i</span></span>
                    <strong class="gcost-cache-diag-v">${escapeHtml(diagShort)}</strong>
                </div>
            `;
        }
        break;
    }

    const cacheDiagStripHtml = (prefixDiagHtml || writeSimBoxHtml)
        ? `<div class="gcost-cache-diag-strip">${prefixDiagHtml}${writeSimBoxHtml}</div>`
        : "";

    const hitMainText = hasReportedCache ? `${totalHitPct}%` : "측정 대기";
    const hitSubText = hasReportedCache
        ? `보고 ${reportedLogs.length}/${eligibleLogs.length} · 풀미스 ${fullMissCount}회(${fullMissPct}%)${unreportedCount > 0 ? ` · 미제공 ${unreportedCount}` : ""}`
        : `미제공 ${unreportedCount}건 · 캐시 필드 없음`;
    const hitSubTitle = hasReportedCache
        ? `임계값 이상 ${eligibleLogs.length}회 중 캐시 보고 ${reportedLogs.length}회 (풀미스 ${fullMissCount}회${unreportedCount > 0 ? `, 미제공 ${unreportedCount}회 제외` : ""}) · Gemini 4는 뒤쪽 ~2,050t 재계산`
        : `프록시·API 응답에 캐시 토큰 필드가 없어 0% 미스로 집계하지 않았어요 (미제공 ${unreportedCount}건)`;
    const savedMainText = hasReportedCache ? `약 ${Math.round(sumSavedKrw).toLocaleString()}원` : "-";
    const savedSubText = hasReportedCache
        ? `보고 ${reportedLogs.length}회 합계${unreportedCount > 0 ? ` (미제공 ${unreportedCount} 제외)` : ""}`
        : "캐시 보고 기록 대기 중";

    return `
        ${netSavingsCardHtml}
        <div class="gcost-summary-cards gcost-cards-3">
            <div class="gcost-card gcost-card-highlight">
                <div class="gcost-card-title">실측 캐시 적중률</div>
                <div class="gcost-card-main">${hitMainText}</div>
                <div class="gcost-card-sub" title="${escapeHtml(hitSubTitle)}">${hitSubText}</div>
            </div>
            <div class="gcost-card">
                <div class="gcost-card-title">캐시 절약액</div>
                <div class="gcost-card-main">${savedMainText}</div>
                <div class="gcost-card-sub">${savedSubText}</div>
            </div>
            <div class="gcost-card">
                <div class="gcost-card-title">평균 호출 간격</div>
                <div class="gcost-card-main">${avgGapText}</div>
                <div class="gcost-card-sub">${gapCount > 0 ? `연속 ${gapCount}구간 기준` : "데이터 수집 중"}</div>
            </div>
        </div>

        ${cacheDiagStripHtml}

        <div class="gcost-compare-header">
            <span class="gcost-compare-title-wrap">
                <span class="gcost-compare-title">호출 간격별 내 실측 캐시 적중률</span>
                <button type="button" class="gcost-cache-guide-btn" aria-label="클릭 시 실전 가이드를 확인할 수 있어요" title="클릭 시 실전 가이드를 확인할 수 있어요">!</button>
            </span>
            <span class="gcost-compare-note">${excludedShortCount > 0 ? `임계값 미만 ${excludedShortCount}건 제외` : "실측 메인 호출 기준"}</span>
        </div>
        <div class="gcost-cache-bucket-list">${bucketRowsHtml}</div>

        <div class="gcost-compare-header">
            <span class="gcost-compare-title">최근 실측 턴별 캐시 타임라인</span>
            <span class="gcost-compare-note">날짜·시각 · 경과 · 입력 · 적중률 · 절약액</span>
        </div>
        <div class="gcost-cache-tl-list">${timelineRowsHtml}</div>

        <div class="gcost-cache-spec-box">
            <div class="gcost-cache-spec-title">공식 문서 기준 안내 (Google Gemini API · Vertex AI)</div>
            <ul>
                <li><strong>최소 임계값:</strong> Gemini 2.5 계열 2,048t · Gemini 3.x / 4 계열 4,096t 이상</li>
                <li><strong>유지 시간:</strong> 암묵적 캐싱은 고정 만료 시간이 없으며 서버 부하·빈도에 따라 동적 관리 (Vertex Durable 최대 24시간)</li>
                <li><strong>Gemini 4 멀티턴:</strong> 매 턴 뒤쪽 약 2,050t 재계산 · 신규 2,050t 이상 추가 시 직전 턴 전체 롤오버</li>
                <li><strong>KV 캐시 격리 · 초기화:</strong> 모델별 캐시는 완전 분리되며, 도구(Tool) 선언 · 추론 강도 변경 시에도 캐시가 초기화됩니다</li>
            </ul>
        </div>
    `;
}

/**
 * [v3.3.0 신규] 캐싱 분석 탭 '!' 버튼 클릭 시 표시되는 실전 캐싱 가이드 팝업
 */
function openCacheGuideModal() {
    const prevFocusEl = $(".gcost-cguide-overlay").data("gcostPrevFocus")
        || ((document.activeElement && typeof document.activeElement.focus === "function") ? document.activeElement : null);
    $(".gcost-cguide-overlay").remove();
    const guideModal = $(`
        <div class="gcost-modal-overlay gcost-cguide-overlay" role="dialog" aria-modal="true" aria-label="캐싱 적중률 실전 가이드">
            <div class="gcost-modal gcost-cguide-modal">
                <div class="gcost-modal-header">
                    <div class="gcost-modal-title-wrap">
                        <h3>캐싱 적중률 실전 가이드</h3>
                    </div>
                    <button type="button" class="gcost-modal-close gcost-cguide-close" title="닫기" aria-label="닫기">✕</button>
                </div>
                <div class="gcost-modal-body">
                    <ol class="gcost-cguide-list">
                        <li class="gcost-cguide-item">
                            <span class="gcost-cguide-num" aria-hidden="true">1</span>
                            <div class="gcost-cguide-content">
                                <div class="gcost-cguide-title">내 기록이 ‘실측’인지 ‘추정’인지 먼저 확인하세요</div>
                                <div class="gcost-cguide-desc">배지에 <strong>약</strong>이 붙거나 툴팁이 추정치면 API가 사용량(usage)을 보내지 않아 보수적 0%로 계산된 상태예요. <strong>스트리밍을 잠깐 끄고 2턴만 테스트</strong>하면 실제 적중률을 바로 확인할 수 있어요.</div>
                            </div>
                        </li>
                        <li class="gcost-cguide-item">
                            <span class="gcost-cguide-num" aria-hidden="true">2</span>
                            <div class="gcost-cguide-content">
                                <div class="gcost-cguide-title">앞부분 4,096토큰(Gemini 2.5 계열 2,048t)을 고정하세요</div>
                                <div class="gcost-cguide-desc">앞부분 공유 구간에 <code>{{time}}</code> <code>{{date}}</code> <code>{{random}}</code>, 요약·메모리, 상태창, 키워드 발동 동적 로어북이 끼어 1글자라도 바뀌면 캐시가 0%로 초기화돼요. 고정 설정은 상단에, 매 턴 변하는 블록은 하단(depth 0 근처)에 두세요.</div>
                            </div>
                        </li>
                        <li class="gcost-cguide-item">
                            <span class="gcost-cguide-num" aria-hidden="true">3</span>
                            <div class="gcost-cguide-content">
                                <div class="gcost-cguide-title">Gemini 4에서 70~80%대가 나와도 정상일 수 있어요</div>
                                <div class="gcost-cguide-desc">새 턴 추가량(출력·생각·도구·새 입력 합산)이 <strong>2,050토큰 미만</strong>이면 직전 요청의 뒤쪽 약 2,050토큰을 일반 입력으로 재계산해요(2,050t 이상 추가 시 전체 흡수). 10,000토큰 대화에서 약 79% 적중이면 사실상 최대치에 가까워요.</div>
                            </div>
                        </li>
                        <li class="gcost-cguide-item">
                            <span class="gcost-cguide-num" aria-hidden="true">4</span>
                            <div class="gcost-cguide-content">
                                <div class="gcost-cguide-title">모델 · 추론 강도 · 도구를 바꾸면 첫 턴 0%가 정상이에요</div>
                                <div class="gcost-cguide-desc">KV 캐시는 모델별로 완전 분리되며, Gemini 4는 <strong>추론 강도 → 도구 → 시스템 지시 → 대화 내역</strong> 순으로 직렬화돼요. 추론 강도나 도구가 바뀌면 맨 앞(Token 0)부터 새 캐시가 생성되고, 다음 턴부터 다시 정상 적중해요.</div>
                                <div class="gcost-cguide-concept">
                                    <strong>KV(Key-Value) 캐시란?</strong> AI가 이전 대화의 핵심 계산값(Key·Value)을 메모리에 저장해 두는 기능이에요. 전공 서적 6장을 읽을 때 1~5장을 매번 다시 읽는 대신 <strong>1~5장 핵심 메모를 펼쳐두고 6장만 새로 읽는 것</strong>과 같아, 앞부분이 유지될수록 속도는 빨라지고 입력 비용이 크게 줄어요.
                                </div>
                            </div>
                        </li>
                        <li class="gcost-cguide-item">
                            <span class="gcost-cguide-num" aria-hidden="true">5</span>
                            <div class="gcost-cguide-content">
                                <div class="gcost-cguide-title">호출 간격과 프록시 경로를 일정하게 유지하세요</div>
                                <div class="gcost-cguide-desc">암묵적 캐싱은 고정 만료 시간이 없는 동적 방식이라 대화 간격이 길어지거나 프록시 리전·키가 자주 바뀌면 적중률이 낮아질 수 있어요.</div>
                            </div>
                        </li>
                    </ol>
                </div>
                <div class="gcost-modal-footer">
                    <button type="button" id="gcost_cguide_close_btn" class="gcost-btn gcost-btn-primary">확인</button>
                </div>
            </div>
        </div>
    `);
    $("body").append(guideModal);
    const restoreGuideFocus = setupModalFocusManagement(guideModal, "#gcost_cguide_close_btn", prevFocusEl, true);
    const closeGuide = () => {
        guideModal.remove();
        restoreGuideFocus();
    };
    let downOnOverlay = false;
    guideModal.find(".gcost-cguide-close, #gcost_cguide_close_btn").on("click", closeGuide);
    guideModal.on("mousedown", (e) => { downOnOverlay = $(e.target).hasClass("gcost-cguide-overlay"); });
    guideModal.on("click", (e) => { if (downOnOverlay && $(e.target).hasClass("gcost-cguide-overlay")) closeGuide(); downOnOverlay = false; });
}

function formatUsdRate(val) {
    const clean = Math.round((Number(val) || 0) * 100) / 100;
    if (Number.isInteger(clean)) return `$${clean}`;
    return `$${clean.toFixed(2)}`;
}

function buildPresetMetaHtml(presetKey, settings) {
    if (!presetKey || presetKey === "custom") return "";
    const found = findPresetByKey(presetKey, settings);
    if (!found) return "";
    const hasHigh = (found.inHigh > found.inBase) || (found.outHigh > found.outBase);
    const thLabel = fmtK(Number(found.tierThreshold) || 200000);
    const baseText = `입력 ${formatUsdRate(found.inBase)} · 캐시 ${formatUsdRate(found.cacheBase)} · 출력 ${formatUsdRate(found.outBase)}`;
    const rightTag = hasHigh
        ? `${thLabel}+ ${formatUsdRate(found.inHigh)}/${formatUsdRate(found.cacheHigh)}/${formatUsdRate(found.outHigh)}`
        : "1M 기준";
    const subNote = found.compareSubNote
        ? `<div class="gcost-preset-meta-subnote">※ ${escapeHtml(found.compareSubNote)}</div>`
        : "";
    return `<span>${baseText}</span><span class="gcost-preset-meta-tag">${rightTag}</span>${subNote}`;
}

function buildPriceTablePopoverHtml(settings) {
    const tierState = getEstimateTierState(settings, false);
    const mult = tierState.effectiveMult;
    const consPct = tierState.conservativeMult > 1 ? Math.round((tierState.conservativeMult - 1) * 1000) / 10 : 0;
    const activeTagParts = [];
    if (tierState.isFlex) activeTagParts.push(`<span class="gcost-pt-tag flex">Flex -50%</span>`);
    else if (tierState.regionalMult > 1) activeTagParts.push(`<span class="gcost-pt-tag">리전 +10%</span>`);
    if (tierState.proxyMult !== 1) activeTagParts.push(`<span class="gcost-pt-tag">중계 ×${tierState.proxyMult}</span>`);
    if (consPct > 0) activeTagParts.push(`<span class="gcost-pt-tag">보수적 +${consPct}%</span>`);
    const activeTag = activeTagParts.join(" ");

    const renderPresetTableRow = ([key, p], rowMult) => {
        const eff = getEffectivePresetPricing(key, p);
        const hasHigh = (eff.inHigh > eff.inBase) || (eff.outHigh > eff.outBase);
        const thLabel = fmtK(Number(eff.tierThreshold) || 200000);
        const baseRow = `
            <tr>
                <td class="gcost-pt-name">${escapeHtml(eff.label || p.label)}</td>
                <td>${formatUsdRate(eff.inBase * rowMult)}</td>
                <td>${formatUsdRate(eff.cacheBase * rowMult)}</td>
                <td>${formatUsdRate(eff.outBase * rowMult)}</td>
            </tr>
        `;
        const highRow = hasHigh ? `
            <tr class="gcost-pt-subrow">
                <td class="gcost-pt-name">└ ${thLabel} 토큰 초과 구간</td>
                <td>${formatUsdRate(eff.inHigh * rowMult)}</td>
                <td>${formatUsdRate(eff.cacheHigh * rowMult)}</td>
                <td>${formatUsdRate(eff.outHigh * rowMult)}</td>
            </tr>
        ` : "";
        return baseRow + highRow;
    };

    const geminiRows = Object.entries(PRESETS)
        .filter(([, p]) => p.group === "gemini")
        .map(entry => renderPresetTableRow(entry, mult))
        .join("");
    const otherEntries = Object.entries(PRESETS).filter(([, p]) => p.group === "other");
    const otherMult = tierState.proxyMult * tierState.conservativeMult;
    const otherRows = otherEntries
        .map(entry => renderPresetTableRow(entry, otherMult))
        .join("");

    return `
        <div class="gcost-price-popover" role="tooltip">
            <div class="gcost-pt-head">
                <strong>모델별 단가표 (1M 토큰당 USD)</strong>
                <span>${activeTag}</span>
            </div>
            <table class="gcost-pt-table" style="table-layout:fixed;width:100%;">
                <colgroup><col style="width:46%;"><col style="width:18%;"><col style="width:18%;"><col style="width:18%;"></colgroup>
                <thead>
                    <tr>
                        <th>모델</th>
                        <th>입력</th>
                        <th>캐시</th>
                        <th>출력·생각</th>
                    </tr>
                </thead>
                <tbody>${geminiRows}</tbody>
            </table>
            <details class="gcost-pt-other-details">
                <summary>타사 모델 단가 보기 (${otherEntries.length}종 · Claude · GPT · DeepSeek · GLM · MiMo · Gemma)</summary>
                <table class="gcost-pt-table gcost-pt-other-table" style="table-layout:fixed;width:100%;">
                    <colgroup><col style="width:46%;"><col style="width:18%;"><col style="width:18%;"><col style="width:18%;"></colgroup>
                    <tbody>${otherRows}</tbody>
                </table>
            </details>
            <div class="gcost-pt-foot">Gemini Flex(-50%) · Vertex(+10%)는 Gemini 모델에만 적용 · 중계/보수적 배수 전체 반영</div>
        </div>
    `;
}

function buildPresetSelectOptionsHtml(selectedKey, customs = []) {
    const geminiOpts = Object.entries(PRESETS)
        .filter(([, p]) => p.group === "gemini")
        .map(([key, p]) => {
            const eff = getEffectivePresetPricing(key, p);
            return `<option value="${key}" ${selectedKey === key ? "selected" : ""}>${escapeHtml(eff.label || p.label)}</option>`;
        })
        .join("");
    const otherOpts = Object.entries(PRESETS)
        .filter(([, p]) => p.group === "other")
        .map(([key, p]) => `<option value="${key}" ${selectedKey === key ? "selected" : ""}>${escapeHtml(p.label)}</option>`)
        .join("");
    const customOpts = customs.map(c =>
        `<option value="${escapeHtml(c.id)}" ${selectedKey === c.id ? "selected" : ""}>${escapeHtml(c.label)} (커스텀)</option>`
    ).join("");
    return `<optgroup label="Gemini 모델">${geminiOpts}</optgroup>`
        + `<optgroup label="타사 모델 (Claude · GPT · DeepSeek · GLM · MiMo · Gemma)">${otherOpts}</optgroup>`
        + (customOpts ? `<optgroup label="내 커스텀 · 중계 프리셋">${customOpts}</optgroup>` : "")
        + `<option value="custom" ${selectedKey === "custom" ? "selected" : ""}>직접 입력 (Custom)</option>`;
}

function buildModalSettingsHtml(settings, basePromptInfo = null, cacheRateInfo = null, preloaded = null) {
    const customs = Array.isArray(settings.customPresets) ? settings.customPresets : [];
    const presetOptions = buildPresetSelectOptionsHtml(settings.preset, customs);

    const savedCustomListHtml = customs.length > 0 ? `
        <div class="gcost-custom-saved-list">
            <div class="gcost-custom-saved-title">저장된 커스텀 프리셋 (${customs.length})</div>
            ${customs.map(c => {
                const kwBadge = c.keywords ? ` <small class="gcost-custom-kw-tag" title="자동 매칭 키워드: ${escapeHtml(c.keywords)}">키워드:${escapeHtml(c.keywords)}</small>` : "";
                return `
                    <div class="gcost-custom-saved-row">
                        <span class="gcost-custom-saved-name" title="${escapeHtml(c.label)}">${escapeHtml(c.label)}${kwBadge}</span>
                        <span class="gcost-custom-saved-price">$${c.inBase} / $${c.cacheBase} / $${c.outBase}</span>
                        <button type="button" class="gcost-log-del-btn gcost-custom-del-btn" data-custom-id="${escapeHtml(c.id)}" title="이 커스텀 프리셋 삭제">×</button>
                    </div>
                `;
            }).join("")}
        </div>
    ` : "";

    const quickRates = [1300, 1350, 1400, 1450, 1500];
    const rateChips = quickRates.map(r => {
        const active = Number(settings.exchangeRate) === r ? "active" : "";
        return `<button type="button" class="gcost-rate-chip ${active}" data-rate="${r}">${r.toLocaleString()}원</button>`;
    }).join("");

    const curJpyRate100 = getJpyRate100(settings);
    const quickJpyRates = [800, 850, 900, 950];
    const jpyRateChips = quickJpyRates.map(r => {
        const active = curJpyRate100 === r ? "active" : "";
        return `<button type="button" class="gcost-rate-chip ${active}" data-jpy-rate="${r}">${r.toLocaleString()}원</button>`;
    }).join("");

    const autoActiveClass = settings.autoBasePrompt ? "active" : "";
    const autoHint = basePromptInfo?.tooltip
        ? escapeHtml(basePromptInfo.tooltip)
        : (basePromptInfo?.detail
            ? `현재 산출: ${escapeHtml(basePromptInfo.detail)}`
            : "현재 캐릭터·프리셋·페르소나 기준으로 자동 측정");

    const autoCacheClass = settings.autoCacheRate ? "active" : "";
    const autoCacheDetail = cacheRateInfo?.detail || (settings.autoCacheRate ? "실측 대기 (기본값)" : "수동 설정값");
    const autoCacheHint = `현재 기준: ${escapeHtml(autoCacheDetail)}`;

    const wallets = (preloaded?.wallets && Array.isArray(preloaded.wallets.items))
        ? preloaded.wallets
        : loadWallets();
    const activeProfileName = getActiveConnectionProfileName();
    const activeSecretLabels = getActiveSecretLabels();
    const activeEndpointHost = getActiveCustomEndpointHost();
    const buildQuickFillBtnsHtml = (targetMode) => {
        const btns = [];
        if (activeSecretLabels.length > 0) {
            btns.push(`<button type="button" class="gcost-inline-auto-btn gcost-w-quick-fill" data-fill-kind="key" data-fill-target="${targetMode}" title="현재 활성 API 키 라벨(${escapeHtml(activeSecretLabels[0])}) 추가 · 키 원문 미수집">+키 라벨</button>`);
        }
        if (activeProfileName) {
            btns.push(`<button type="button" class="gcost-inline-auto-btn gcost-w-quick-fill" data-fill-kind="profile" data-fill-target="${targetMode}" title="현재 연결 프로필(${escapeHtml(activeProfileName)}) 추가">+프로필</button>`);
        }
        if (activeEndpointHost) {
            btns.push(`<button type="button" class="gcost-inline-auto-btn gcost-w-quick-fill" data-fill-kind="endpoint" data-fill-target="${targetMode}" title="현재 연결 주소(${escapeHtml(activeEndpointHost)}) 추가 · 키가 같아도 주소별로 구분">+주소</button>`);
        }
        return btns.length > 0 ? `<span style="display:inline-flex;gap:4px;flex-wrap:wrap;">${btns.join("")}</span>` : "";
    };
    const editQuickFillBtnsHtml = buildQuickFillBtnsHtml("edit");
    const addQuickFillBtnsHtml = buildQuickFillBtnsHtml("add");
    const savedWalletsHtml = wallets.items.length > 0 ? `
        <div class="gcost-custom-saved-list" style="margin-bottom:8px;">
            <div class="gcost-custom-saved-title">등록된 크레딧 지갑 (${wallets.items.length}) · 클릭해 활성 전환</div>
            ${wallets.items.map(w => {
                const isActive = wallets.activeId === w.id;
                const balStr = formatWalletAmount(w.balance, w.currency);
                const dday = getWalletDdayLabel(w.expiresAt);
                const wProv = resolveWalletProviderLabel(w);
                const wProvTag = wProv ? `<span class="gcost-wallet-prov-badge">${escapeHtml(wProv)}</span>` : "";
                const wMult = normalizeProxyMultiplier(w.proxyMultiplier);
                const subTags = [
                    w.profileName ? `매칭:${w.profileName}` : "",
                    wMult !== null ? `배율 ×${wMult}` : "",
                    dday,
                ].filter(Boolean).join(" · ");
                return `
                    <div class="gcost-wallet-saved-row ${isActive ? "active" : ""}">
                        <div class="gcost-wallet-row-top">
                            <button type="button" class="gcost-wallet-pick-btn" data-wallet-id="${escapeHtml(w.id)}" title="이 지갑을 기본 활성 지갑으로 선택">
                                <span class="gcost-wallet-dot ${isActive ? "on" : ""}"></span>
                                ${wProvTag}
                                <span class="gcost-wallet-pick-name">${escapeHtml(w.name)}</span>
                            </button>
                            <span class="gcost-custom-saved-price">${escapeHtml(balStr)}</span>
                        </div>
                        <div class="gcost-wallet-row-bot">
                            <span class="gcost-wallet-sub-meta" title="${escapeHtml(subTags)}">${subTags ? escapeHtml(subTags) : "기본 활성 선택 가능"}</span>
                            <div class="gcost-wallet-row-actions">
                                <button type="button" class="gcost-inline-auto-btn gcost-wallet-edit-btn" data-wallet-id="${escapeHtml(w.id)}" aria-label="${escapeHtml(`${w.name} 지갑 편집`)}" title="지갑 이름 · 키 매칭 · 만료일 · 제공사 라벨 편집">편집</button>
                                <button type="button" class="gcost-inline-auto-btn gcost-wallet-topup-btn" data-wallet-id="${escapeHtml(w.id)}" aria-label="${escapeHtml(`${w.name} 크레딧 충전`)}" title="크레딧 추가 충전">+충전</button>
                                <button type="button" class="gcost-inline-auto-btn gcost-wallet-sync-btn" data-wallet-id="${escapeHtml(w.id)}" aria-label="${escapeHtml(`${w.name} 잔액 보정`)}" title="실제 콘솔 잔액과 맞추기">보정</button>
                                <button type="button" class="gcost-log-del-btn gcost-wallet-del-btn" data-wallet-id="${escapeHtml(w.id)}" aria-label="${escapeHtml(`${w.name} 지갑 삭제`)}" title="이 지갑 삭제">×</button>
                            </div>
                        </div>
                    </div>
                    <div class="gcost-wallet-edit-box" data-wallet-edit-id="${escapeHtml(w.id)}" style="display:none;">
                        <div class="gcost-mset-grid2">
                            <div class="gcost-mset-row">
                                <label class="gcost-mset-label">지갑 이름</label>
                                <input type="text" maxlength="24" class="gcost-mset-input gcost-we-name" value="${escapeHtml(w.name)}" />
                            </div>
                            <div class="gcost-mset-row">
                                <label class="gcost-mset-label">제공사 라벨 (선택 · 비우면 자동)</label>
                                <input type="text" maxlength="20" class="gcost-mset-input gcost-we-provider" placeholder="예: Vertex AI, AI Studio, Copilot" value="${escapeHtml(w.customProvider || "")}" />
                            </div>
                        </div>
                        <div class="gcost-mset-grid2" style="margin-top:6px;">
                            <div class="gcost-mset-row">
                                <label class="gcost-mset-label">
                                    <span>자동 매칭 (키 라벨 · 프로필 · 주소)</span>
                                    ${editQuickFillBtnsHtml}
                                </label>
                                <input type="text" maxlength="120" class="gcost-mset-input gcost-we-keys" placeholder="예: 버텍스1, 프로필명, proxy.vercel.app" value="${escapeHtml(w.profileName || "")}" />
                            </div>
                            <div class="gcost-mset-row">
                                <label class="gcost-mset-label">만료일 (선택)</label>
                                <input type="date" class="gcost-mset-input gcost-we-expires" value="${escapeHtml(w.expiresAt || "")}" />
                            </div>
                        </div>
                        <div class="gcost-mset-grid2" style="margin-top:6px;">
                            <div class="gcost-mset-row">
                                <label class="gcost-mset-label">개별 중계 배율 (선택 · 비우면 전체 배율 따름)</label>
                                <input type="number" step="0.005" min="0.05" max="10" class="gcost-mset-input gcost-we-mult" placeholder="비우면 전체 설정 적용 (예: 0.5, 1, 1.1)" value="${wMult !== null ? escapeHtml(String(wMult)) : ""}" />
                            </div>
                            <div class="gcost-mset-row">
                                <label class="gcost-mset-label">연결 플랫폼 (프록시용 · 선택)</label>
                                <div class="gcost-we-plat-pills" data-plat-value="${escapeHtml(w.platformType || "")}">
                                    <button type="button" class="gcost-rate-chip gcost-we-plat-btn ${!w.platformType ? "active" : ""}" data-plat="">자동</button>
                                    <button type="button" class="gcost-rate-chip gcost-we-plat-btn ${w.platformType === "ais" ? "active" : ""}" data-plat="ais">AIS</button>
                                    <button type="button" class="gcost-rate-chip gcost-we-plat-btn ${w.platformType === "vertex" ? "active" : ""}" data-plat="vertex">Vertex</button>
                                </div>
                            </div>
                        </div>
                        <div class="gcost-wallet-edit-actions">
                            <button type="button" class="gcost-btn gcost-btn-xs gcost-we-cancel-btn">취소</button>
                            <button type="button" class="gcost-btn gcost-btn-primary gcost-btn-xs gcost-we-save-btn" data-wallet-id="${escapeHtml(w.id)}">저장</button>
                        </div>
                    </div>
                `;
            }).join("")}
        </div>
    ` : "";

    return `
        <div class="gcost-mset-group">
            <div class="gcost-mset-row">
                <label class="gcost-mset-label">
                    <span>크레딧 지갑 (다계정 잔액 차감)</span>
                    <button type="button" id="gcost_w_toggle_form_btn" class="gcost-inline-auto-btn active">+ 지갑 추가하기</button>
                </label>
                ${savedWalletsHtml}
                <div id="gcost_w_add_form" class="gcost-mset-custom-box" style="display:none;margin-bottom:0;">
                    <div class="gcost-mset-grid3">
                        <div class="gcost-mset-row">
                            <label class="gcost-mset-label" for="gcost_w_name">계정 이름</label>
                            <input id="gcost_w_name" type="text" maxlength="24" class="gcost-mset-input" placeholder="예: 버텍스 본계정" />
                        </div>
                        <div class="gcost-mset-row">
                            <label class="gcost-mset-label" for="gcost_w_currency">통화</label>
                            <select id="gcost_w_currency" class="gcost-mset-select">
                                <option value="USD">달러 (USD $)</option>
                                <option value="KRW">원화 (KRW 원)</option>
                                <option value="JPY">엔화 (JPY ¥)</option>
                            </select>
                        </div>
                        <div class="gcost-mset-row">
                            <label class="gcost-mset-label" for="gcost_w_amount">초기 잔액</label>
                            <input id="gcost_w_amount" type="number" step="0.01" min="0" class="gcost-mset-input" placeholder="예: 300" />
                        </div>
                    </div>
                    <div class="gcost-mset-grid2" style="margin-top:8px;">
                        <div class="gcost-mset-row">
                            <label class="gcost-mset-label" for="gcost_w_expires">만료일 (선택)</label>
                            <input id="gcost_w_expires" type="date" class="gcost-mset-input" />
                        </div>
                        <div class="gcost-mset-row">
                            <label class="gcost-mset-label" for="gcost_w_profile">
                                <span>자동 매칭 (키 라벨 · 프로필 · 주소)</span>
                                ${addQuickFillBtnsHtml}
                            </label>
                            <input id="gcost_w_profile" type="text" maxlength="120" class="gcost-mset-input" placeholder="예: 버텍스1, 프로필명, proxy.vercel.app" />
                        </div>
                    </div>
                    <div class="gcost-custom-add-row">
                        <span class="gcost-mset-hint">API 키 라벨·연결 프로필·중계 주소(도메인)·확장명을 쉼표로 넣으면 자동 분리 차감합니다</span>
                        <button type="button" id="gcost_w_add_btn" class="gcost-btn gcost-btn-primary gcost-btn-xs">+ 지갑 추가</button>
                    </div>
                </div>
            </div>
        </div>

        <div class="gcost-mset-group">
            <div class="gcost-rate-tabs-head">
                <span class="gcost-mset-label" style="margin:0;">환율 설정</span>
                <div class="gcost-rate-tabs" role="tablist" aria-label="환율 통화 선택">
                    <button type="button" class="gcost-rate-tab-btn active" data-rate-tab="usd" role="tab" aria-selected="true">달러 ${Number(settings.exchangeRate).toLocaleString()}원</button>
                    <button type="button" class="gcost-rate-tab-btn" data-rate-tab="jpy" role="tab" aria-selected="false">엔화 ${curJpyRate100.toLocaleString()}원</button>
                </div>
            </div>
            <div class="gcost-mset-row gcost-rate-panel" data-rate-panel="usd">
                <label class="gcost-mset-label" for="gcost_modal_exchange_rate">
                    <span>달러(USD) 환율 (1 USD 기준)</span>
                    <span class="gcost-mset-sub-val" id="gcost_usd_rate_sub">현재 ${Number(settings.exchangeRate).toLocaleString()}원</span>
                </label>
                <input id="gcost_modal_exchange_rate" type="number" step="1" min="1" class="gcost-mset-input" value="${settings.exchangeRate}" />
                <div class="gcost-mset-quick-rates">
                    ${rateChips}
                </div>
            </div>
            <div class="gcost-mset-row gcost-rate-panel" data-rate-panel="jpy" style="display:none;">
                <label class="gcost-mset-label" for="gcost_modal_jpy_rate">
                    <span>엔화(JPY) 환율 (100 JPY 기준)</span>
                    <span class="gcost-mset-sub-val" id="gcost_jpy_rate_sub">현재 ${curJpyRate100.toLocaleString()}원</span>
                </label>
                <input id="gcost_modal_jpy_rate" type="number" step="1" min="1" class="gcost-mset-input" value="${curJpyRate100}" />
                <div class="gcost-mset-quick-rates">
                    ${jpyRateChips}
                </div>
            </div>
        </div>

        <div class="gcost-mset-group">
            <div class="gcost-mset-section-head">
                <span class="gcost-mset-section-title">모델 · 요금</span>
                <button type="button" class="gcost-price-help" aria-label="모델별 기본 단가표 보기">?</button>
            </div>
            <div class="gcost-mset-row">
                <label class="gcost-mset-label" for="gcost_modal_preset">기본 모델 단가 프리셋</label>
                <select id="gcost_modal_preset" class="gcost-mset-select">
                    ${presetOptions}
                </select>
                <div id="gcost_modal_preset_meta" class="gcost-preset-meta" style="${settings.preset === "custom" ? "display:none;" : ""}">${buildPresetMetaHtml(settings.preset, settings)}</div>
            </div>
            <div id="gcost_modal_custom_box" class="gcost-mset-custom-box" style="${settings.preset === "custom" ? "" : "display:none;"}">
                <div class="gcost-mset-grid2">
                    <div class="gcost-mset-row">
                        <label class="gcost-mset-label" for="gcost_modal_custom_name">직접 입력 단가 이름</label>
                        <input id="gcost_modal_custom_name" type="text" maxlength="30" class="gcost-mset-input" placeholder="예: 중계 평균 / 내 모델" value="${escapeHtml(settings.customName || "직접 입력")}" />
                    </div>
                    <div class="gcost-mset-row">
                        <label class="gcost-mset-label" for="gcost_modal_custom_keywords">자동 인식 키워드 (선택 · 쉼표 구분)</label>
                        <input id="gcost_modal_custom_keywords" type="text" maxlength="100" class="gcost-mset-input" placeholder="예: claude-4, grok, my-proxy" value="" />
                    </div>
                </div>
                <div class="gcost-mset-grid3">
                    <div class="gcost-mset-row">
                        <label class="gcost-mset-label" for="gcost_modal_in_base">일반 입력 ($)</label>
                        <input id="gcost_modal_in_base" type="number" step="0.01" min="0" class="gcost-mset-input" value="${settings.inBase}" />
                    </div>
                    <div class="gcost-mset-row">
                        <label class="gcost-mset-label" for="gcost_modal_cache_base">캐시 입력 ($)</label>
                        <input id="gcost_modal_cache_base" type="number" step="0.001" min="0" class="gcost-mset-input" value="${settings.cacheBase}" />
                    </div>
                    <div class="gcost-mset-row">
                        <label class="gcost-mset-label" for="gcost_modal_out_base">출력·생각 ($)</label>
                        <input id="gcost_modal_out_base" type="number" step="0.01" min="0" class="gcost-mset-input" value="${settings.outBase}" />
                    </div>
                </div>
                <div class="gcost-custom-add-row">
                    <span class="gcost-mset-hint">1M 토큰당 USD · 추가하면 비교표에 포함됩니다</span>
                    <button type="button" id="gcost_modal_add_custom_btn" class="gcost-btn gcost-btn-primary gcost-btn-xs">+ 프리셋 추가</button>
                </div>
            </div>
            ${savedCustomListHtml}

            <div class="gcost-setting-row">
                <div class="gcost-setting-row-left">
                    <label class="gcost-setting-row-title" for="gcost_modal_vertex_regional">Vertex 비글로벌 지역 (+10%)</label>
                    <div class="gcost-setting-row-sub">단일 리전(us-central1 등) 사용 시 · AI Studio/global은 끔</div>
                </div>
                <label class="gcost-toggle-wrap" title="구글 공식 정책상 Vertex 비글로벌 지역 호출은 요금이 10% 더 붙어요.">
                    <input id="gcost_modal_vertex_regional" type="checkbox" class="gcost-toggle-input" ${settings.vertexRegionalMarkup ? "checked" : ""} />
                    <span class="gcost-toggle-slider"></span>
                </label>
            </div>

            <div class="gcost-setting-row">
                <div class="gcost-setting-row-left">
                    <div class="gcost-setting-row-title">서비스 티어 (Flex 50% 할인)</div>
                    <div class="gcost-setting-row-sub">AI Studio · OpenRouter 등 지원 (Vertex 미지원)</div>
                </div>
                <div class="gcost-seg-control" role="group" aria-label="서비스 티어 선택">
                    <button type="button" class="gcost-seg-btn gcost-tier-chip ${(settings.serviceTierMode || "auto") === "auto" ? "active" : ""}" data-tier="auto">자동</button>
                    <button type="button" class="gcost-seg-btn gcost-tier-chip ${settings.serviceTierMode === "standard" ? "active" : ""}" data-tier="standard">Standard</button>
                    <button type="button" class="gcost-seg-btn gcost-tier-chip ${settings.serviceTierMode === "flex" ? "active" : ""}" data-tier="flex">Flex -50%</button>
                </div>
            </div>

            ${(() => {
                const curM = getProxyMultiplier(settings);
                const presetMults = [
                    { v: 0.5, label: "×0.5 (-50%)" },
                    { v: 0.7, label: "×0.7 (-30%)" },
                    { v: 1, label: "×1.0 (기본)" },
                    { v: 1.055, label: "×1.055 (+5.5%)" },
                    { v: 1.1, label: "×1.1 (+10%)" },
                    { v: 1.2, label: "×1.2 (+20%)" },
                    { v: 1.5, label: "×1.5 (+50%)" },
                    { v: 2, label: "×2.0 (2배)" },
                ];
                const matchedOpt = presetMults.find(o => Math.abs(curM - o.v) < 0.0005);
                const isCustomMult = !matchedOpt;
                const proxyHelpText = "중계 사이트나 리셀러가 공식 단가보다 할인 또는 수수료를 붙여 과금할 때 조정하세요. 공식 API 직접 연결은 ×1.0(기본)을 유지하면 됩니다.";
                const optsHtml = presetMults.map(o =>
                    `<option value="${o.v}" ${matchedOpt && matchedOpt.v === o.v ? "selected" : ""}>${o.label}</option>`
                ).join("") + `<option value="custom" ${isCustomMult ? "selected" : ""}>직접 설정...</option>`;
                return `
                    <div class="gcost-setting-row">
                        <div class="gcost-setting-row-left">
                            <div class="gcost-setting-row-title">
                                <label for="gcost_modal_proxy_select" style="margin:0;cursor:pointer;">중계 단가 배수</label>
                                <button type="button" id="gcost_proxy_help_btn" class="gcost-conservative-help" title="${proxyHelpText}" aria-label="중계 단가 배수 안내" aria-expanded="false">?</button>
                            </div>
                        </div>
                        <select id="gcost_modal_proxy_select" class="gcost-mset-select gcost-proxy-select" aria-label="중계 단가 배수 선택">
                            ${optsHtml}
                        </select>
                    </div>
                    <div id="gcost_proxy_help_pop" class="gcost-conservative-pop" style="display:none;">${proxyHelpText}</div>
                    <div id="gcost_modal_proxy_custom_tray" class="gcost-proxy-custom-tray" style="${isCustomMult ? "" : "display:none;"}">
                        <label for="gcost_modal_proxy_mult" class="gcost-proxy-custom-label">배수 직접 입력</label>
                        <input id="gcost_modal_proxy_mult" type="number" step="0.05" min="0.05" max="10" class="gcost-mset-input gcost-proxy-mult-input" value="${curM}" />
                        <span class="gcost-proxy-custom-unit">배 (0.05 ~ 10)</span>
                    </div>
                `;
            })()}
        </div>

        ${(() => {
            const isConsOn = Boolean(settings.conservativeMode);
            const consPct = normalizeConservativeMarginPct(settings.conservativeMarginPct);
            const helpText = "켜면 말풍선 배지·최근 로그·통계·크레딧 지갑 차감·예산 알림 전체에 지정한 여유분(1~50%)을 더해 실제 청구보다 보수적으로 추정·차감합니다. (캐시 절약액은 순수 단가 기준 유지)";
            const summaryParts = [];
            if (isConsOn) summaryParts.push(`보수적 +${consPct}%`);
            summaryParts.push((settings.autoCacheRate && settings.autoBasePrompt) ? "자동" : "일부 수동");
            const baseBreakdownText = basePromptInfo?.tooltip || basePromptInfo?.detail || (settings.autoBasePrompt ? "자동 측정 대기" : "수동 입력값");
            return `
        <details id="gcost_calib_details" class="gcost-mset-group gcost-calib-details"${settings._keepCalibOpen ? " open" : ""}>
            <summary class="gcost-calib-summary">
                <span class="gcost-calib-summary-left">
                    <span class="gcost-mset-section-title">계산 보정</span>
                    <span id="gcost_calib_summary_pill" class="gcost-calib-pill${isConsOn ? " is-active" : ""}">${summaryParts.join(" · ")}</span>
                </span>
                <span class="gcost-calib-caret" aria-hidden="true">▾</span>
            </summary>
            <div class="gcost-calib-body">
                <div class="gcost-setting-row">
                    <div class="gcost-setting-row-left">
                        <div class="gcost-setting-row-title">
                            <label for="gcost_modal_conservative_mode" style="margin:0;cursor:pointer;">보수적 계산 모드</label>
                            <button type="button" id="gcost_conservative_help_btn" class="gcost-conservative-help" title="${helpText}" aria-label="보수적 계산 모드 안내 보기" aria-expanded="false">?</button>
                        </div>
                    </div>
                    <div class="gcost-conservative-right">
                        <div class="gcost-conservative-ctrl">
                            <span class="gcost-conservative-prefix">+</span>
                            <input id="gcost_modal_conservative_pct" type="number" step="0.1" min="1" max="50" class="gcost-mset-input gcost-conservative-input" value="${consPct}" ${isConsOn ? "" : "disabled"} aria-label="보수적 계산 여유분 퍼센트" />
                            <span class="gcost-conservative-unit">%</span>
                        </div>
                        <label class="gcost-toggle-wrap">
                            <input id="gcost_modal_conservative_mode" type="checkbox" class="gcost-toggle-input" ${isConsOn ? "checked" : ""} />
                            <span class="gcost-toggle-slider"></span>
                        </label>
                    </div>
                </div>
                <div id="gcost_conservative_help_pop" class="gcost-conservative-pop" style="display:none;">${helpText}</div>

                <div class="gcost-mset-grid2 gcost-calib-grid">
                    <div class="gcost-mset-row">
                        <label class="gcost-mset-label" for="gcost_modal_cache_rate">
                            <span class="gcost-auto-label-wrap">
                                <span>추정 캐시 적중률</span>
                                <span id="gcost_modal_cache_auto_tag" class="gcost-auto-badge ${settings.autoCacheRate ? "is-auto" : ""}">${settings.autoCacheRate ? "자동" : "수동"}</span>
                            </span>
                            <span style="display:inline-flex;align-items:center;gap:5px;">
                                <span id="gcost_modal_cache_val">${settings.cacheRate}%</span>
                                <button type="button" id="gcost_modal_auto_cache_btn" class="gcost-inline-auto-btn ${autoCacheClass}" title="${autoCacheHint}">${settings.autoCacheRate ? "자동" : "자동 맞춤"}</button>
                            </span>
                        </label>
                        <div class="gcost-range-wrap ${settings.autoCacheRate ? "is-auto-mode" : ""}" id="gcost_modal_cache_wrap">
                            <input id="gcost_modal_cache_rate" type="range" min="0" max="99" step="1" value="${settings.cacheRate}" />
                        </div>
                        <div id="gcost_modal_cache_detail" class="gcost-mset-hint" title="${autoCacheHint}">${escapeHtml(autoCacheDetail)}</div>
                    </div>
                    <div class="gcost-mset-row">
                        <label class="gcost-mset-label" for="gcost_modal_base_prompt">
                            <span class="gcost-auto-label-wrap">
                                <span>고정 프롬프트 (토큰)</span>
                                <span id="gcost_modal_base_auto_tag" class="gcost-auto-badge ${settings.autoBasePrompt ? "is-auto" : ""}">${settings.autoBasePrompt ? "자동" : "수동"}</span>
                                <button type="button" id="gcost_base_help_btn" class="gcost-conservative-help" title="${escapeHtml(baseBreakdownText)}" aria-label="고정 프롬프트 구성요소 상세 보기" aria-expanded="false">?</button>
                            </span>
                            <button type="button" id="gcost_modal_auto_base_btn" class="gcost-inline-auto-btn ${autoActiveClass}" title="${autoHint}">${settings.autoBasePrompt ? "자동" : "자동 측정"}</button>
                        </label>
                        <input id="gcost_modal_base_prompt" type="number" step="500" min="0" class="gcost-mset-input ${settings.autoBasePrompt ? "is-auto-mode" : ""}" value="${settings.basePromptTokens}" title="${autoHint}" />
                        <div id="gcost_base_help_pop" class="gcost-conservative-pop" style="display:none;white-space:pre-line;">${escapeHtml(baseBreakdownText)}</div>
                    </div>
                </div>
            </div>
        </details>`;
        })()}

        <div class="gcost-mset-group">
            ${(() => {
                const bCur = getBudgetCurrency(settings);
                const bUnit = bCur === "USD" ? "$" : (bCur === "JPY" ? "¥" : "원");
                const bDailyStep = bCur === "USD" ? "any" : (bCur === "JPY" ? "100" : "1000");
                const bMonthStep = bCur === "USD" ? "any" : (bCur === "JPY" ? "500" : "5000");
                const bDailyVal = bCur === "USD" ? (settings.dailyBudgetUsd || 0) : (bCur === "JPY" ? (settings.dailyBudgetJpy || 0) : (settings.dailyBudgetKrw || 0));
                const bMonthVal = bCur === "USD" ? (settings.monthlyBudgetUsd || 0) : (bCur === "JPY" ? (settings.monthlyBudgetJpy || 0) : (settings.monthlyBudgetKrw || 0));
                return `
            <div class="gcost-mset-section-head">
                <span class="gcost-mset-section-title">예산 (80% 경고 · 100% 초과)</span>
                <div class="gcost-seg-control" role="tablist" aria-label="예산 통화 단위 선택">
                    <button type="button" role="tab" aria-selected="${bCur === "KRW" ? "true" : "false"}" class="gcost-seg-btn gcost-budget-cur-btn ${bCur === "KRW" ? "active" : ""}" data-bcur="KRW">원화(₩)</button>
                    <button type="button" role="tab" aria-selected="${bCur === "USD" ? "true" : "false"}" class="gcost-seg-btn gcost-budget-cur-btn ${bCur === "USD" ? "active" : ""}" data-bcur="USD">달러($)</button>
                    <button type="button" role="tab" aria-selected="${bCur === "JPY" ? "true" : "false"}" class="gcost-seg-btn gcost-budget-cur-btn ${bCur === "JPY" ? "active" : ""}" data-bcur="JPY">엔화(¥)</button>
                </div>
            </div>
            <div class="gcost-mset-grid2">
                <div class="gcost-mset-row">
                    <label class="gcost-mset-label" for="gcost_modal_daily_budget" id="gcost_modal_daily_budget_lbl">일일 예산 (${bUnit} · 0=끔)</label>
                    <input id="gcost_modal_daily_budget" type="number" step="${bDailyStep}" min="0" class="gcost-mset-input" value="${bDailyVal}" />
                </div>
                <div class="gcost-mset-row">
                    <label class="gcost-mset-label" for="gcost_modal_monthly_budget" id="gcost_modal_monthly_budget_lbl">월간 예산 (${bUnit} · 0=끔)</label>
                    <input id="gcost_modal_monthly_budget" type="number" step="${bMonthStep}" min="0" class="gcost-mset-input" value="${bMonthVal}" />
                </div>
            </div>`;
            })()}
        </div>

        <div class="gcost-mset-save-row">
            <button type="button" id="gcost_modal_save_recalc" class="gcost-btn gcost-btn-primary">설정 저장 및 다시 계산</button>
        </div>
    `;
}

/**
 * [v3.0.0] 월간 리포트 영수증 모달 (총 비용 · 일자별 정리 · 다음 달 예상 비용)
 */
function buildMonthlyReportData(targetMonth) {
    const stats = loadDailyStats();
    const todayKey = getTodayKey();
    const curMonth = todayKey.slice(0, 7);
    const month = targetMonth || curMonth;
    const [yStr, mStr] = month.split("-");
    const year = Number(yStr) || new Date().getFullYear();
    const mon = Number(mStr) || (new Date().getMonth() + 1);

    const monthSet = new Set([curMonth]);
    Object.keys(stats).forEach(dk => {
        if (/^\d{4}-\d{2}-\d{2}$/.test(dk)) monthSet.add(dk.slice(0, 7));
    });
    const months = [...monthSet].sort();

    const prevDate = new Date(year, mon - 2, 1);
    const prevMonth = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, "0")}`;
    const nextDate = new Date(year, mon, 1);
    const nextYear = nextDate.getFullYear();
    const nextMon = nextDate.getMonth() + 1;
    const daysInMonth = new Date(year, mon, 0).getDate();
    const daysInNextMonth = new Date(nextYear, nextMon, 0).getDate();

    let totalKrw = 0, totalUsd = 0, totalTurns = 0;
    let mainKrw = 0, mainUsd = 0, mainCalls = 0, auxKrw = 0, auxUsd = 0, auxCalls = 0;
    let thinkKrw = 0, thinkUsd = 0, prevTotalKrw = 0;
    let trackedBaseUsd = 0, trackedBaseKrw = 0, trackedMarginUsd = 0, trackedMarginKrw = 0;
    let trackedTotalUsd = 0, trackedTotalKrw = 0, trackedStartDate = "", hasUntrackedDays = false, hasSameDayPartial = false;
    const byModel = {};
    const dailyRows = [];
    const dayNames = ["일", "월", "화", "수", "목", "금", "토"];

    Object.entries(stats).forEach(([dateKey, d]) => {
        if (!d) return;
        if (dateKey.startsWith(prevMonth)) {
            prevTotalKrw += d.krw || 0;
            return;
        }
        if (!dateKey.startsWith(month)) return;
        const krw = Number(d.krw) || 0;
        const usd = Number(d.usd) || 0;
        const turns = Number(d.turns) || 0;
        totalKrw += krw;
        totalUsd += usd;
        totalTurns += turns;
        thinkKrw += Number(d.thinkKrw) || 0;
        thinkUsd += Number(d.thinkUsd) || 0;
        if (d.marginTracked && typeof d.baseUsd === "number") {
            const bUsd = Math.max(0, Number(d.baseUsd) || 0);
            const bKrw = Math.max(0, Number(d.baseKrw) || 0);
            const mUsd = Math.max(0, Number(d.marginUsd) || 0);
            const mKrw = Math.max(0, Number(d.marginKrw) || 0);
            const dayTrackedUsd = bUsd + mUsd;
            const dayTrackedKrw = bKrw + mKrw;
            trackedBaseUsd += bUsd;
            trackedBaseKrw += bKrw;
            trackedMarginUsd += mUsd;
            trackedMarginKrw += mKrw;
            trackedTotalUsd += dayTrackedUsd;
            trackedTotalKrw += dayTrackedKrw;
            if (!trackedStartDate || dateKey < trackedStartDate) trackedStartDate = dateKey;
            if ((usd - dayTrackedUsd) > 1e-6 || (krw - dayTrackedKrw) > 0.05) {
                hasUntrackedDays = true;
                hasSameDayPartial = true;
            }
        } else if (turns > 0 || krw > 0) {
            hasUntrackedDays = true;
        }

        const mCat = d.byCategory?.main;
        if (mCat) {
            mainKrw += mCat.krw || 0;
            mainUsd += mCat.usd || 0;
            mainCalls += mCat.calls || 0;
        }
        Object.entries(d.byCategory || {}).forEach(([cat, v]) => {
            if (cat !== "main") {
                auxKrw += v.krw || 0;
                auxUsd += v.usd || 0;
                auxCalls += v.calls || 0;
            }
        });
        Object.entries(d.byModel || {}).forEach(([mName, v]) => {
            if (!byModel[mName]) byModel[mName] = { krw: 0, usd: 0, calls: 0 };
            byModel[mName].krw += v.krw || 0;
            byModel[mName].usd += v.usd || 0;
            byModel[mName].calls += v.calls || 0;
        });

        if (krw > 0 || turns > 0) {
            const dt = new Date(`${dateKey}T00:00:00`);
            const dow = Number.isNaN(dt.getTime()) ? "" : dayNames[dt.getDay()];
            dailyRows.push({
                dateKey,
                shortDate: `${dateKey.slice(5).replace("-", "/")} (${dow})`,
                krw,
                usd,
                turns,
            });
        }
    });

    dailyRows.sort((a, b) => a.dateKey.localeCompare(b.dateKey));
    const maxDayKrw = dailyRows.reduce((m, r) => Math.max(m, r.krw), 0);

    const isCurrentMonth = month === curMonth;
    const elapsedDays = isCurrentMonth ? Math.max(1, new Date().getDate()) : daysInMonth;
    const activeDays = dailyRows.length;
    const dailyAvgKrw = totalKrw > 0 ? (totalKrw / elapsedDays) : 0;
    const dailyAvgUsd = totalUsd > 0 ? (totalUsd / elapsedDays) : 0;
    const thisMonthProjectedKrw = isCurrentMonth ? (dailyAvgKrw * daysInMonth) : totalKrw;
    const nextMonthEstKrw = dailyAvgKrw * daysInNextMonth;
    const nextMonthEstUsd = dailyAvgUsd * daysInNextMonth;

    const topModels = Object.entries(byModel)
        .sort((a, b) => b[1].krw - a[1].krw)
        .slice(0, 3)
        .map(([name, v]) => ({ name, ...v }));

    return {
        month, year, mon, months,
        nextYear, nextMon, daysInMonth, daysInNextMonth,
        isCurrentMonth, elapsedDays, activeDays,
        totalKrw, totalUsd, totalTurns,
        mainKrw, mainUsd, mainCalls, auxKrw, auxUsd, auxCalls,
        thinkKrw, thinkUsd, prevTotalKrw,
        trackedBaseUsd, trackedBaseKrw, trackedMarginUsd, trackedMarginKrw,
        trackedTotalUsd, trackedTotalKrw, trackedStartDate, hasUntrackedDays, hasSameDayPartial,
        dailyAvgKrw, thisMonthProjectedKrw,
        nextMonthEstKrw, nextMonthEstUsd,
        topModels, dailyRows, maxDayKrw,
    };
}

function buildMonthlyCalendarHtml(r) {
    const firstDow = new Date(r.year, r.mon - 1, 1).getDay();
    const todayKey = getTodayKey();
    const byDay = new Map();
    r.dailyRows.forEach(d => {
        const dayNum = parseInt(d.dateKey.slice(8, 10), 10);
        if (!isNaN(dayNum)) byDay.set(dayNum, d);
    });

    const dowHeaders = ["일", "월", "화", "수", "목", "금", "토"]
        .map((w, i) => `<div class="gcost-cal-dow ${i === 0 ? "sun" : (i === 6 ? "sat" : "")}">${w}</div>`)
        .join("");

    const cells = [];
    for (let i = 0; i < firstDow; i++) {
        cells.push(`<div class="gcost-cal-cell is-empty"></div>`);
    }
    for (let day = 1; day <= r.daysInMonth; day++) {
        const dKey = `${r.month}-${String(day).padStart(2, "0")}`;
        const isToday = dKey === todayKey;
        const rec = byDay.get(day);
        const isMax = Boolean(rec && r.maxDayKrw > 0 && rec.krw === r.maxDayKrw && r.dailyRows.length >= 2);
        let eventHtml = "";
        let tip = `${r.mon}/${day}`;
        if (rec) {
            const krwRounded = Math.round(rec.krw);
            const shortKrw = krwRounded >= 10000
                ? `${(krwRounded / 10000).toFixed(1)}만`
                : `${krwRounded.toLocaleString()}원`;
            tip = `${rec.shortDate} · ${rec.turns}회 · ${krwRounded.toLocaleString()}원 ($${rec.usd.toFixed(2)})`;
            eventHtml = `
                <div class="gcost-cal-chip ${isMax ? "is-max" : ""}">
                    <span class="gcost-cal-krw">${shortKrw}</span>
                    <span class="gcost-cal-usd">$${rec.usd.toFixed(2)}</span>
                </div>
            `;
        }
        cells.push(`
            <div class="gcost-cal-cell ${isToday ? "is-today" : ""} ${rec ? "has-spend" : ""}" title="${escapeHtml(tip)}" data-cal-tip="${rec ? escapeHtml(tip) : ""}">
                <span class="gcost-cal-day">${day}</span>
                ${eventHtml}
            </div>
        `);
    }
    const rem = cells.length % 7;
    if (rem > 0) {
        for (let i = 0; i < 7 - rem; i++) {
            cells.push(`<div class="gcost-cal-cell is-empty"></div>`);
        }
    }

    return `
        <div class="gcost-cal-grid">
            ${dowHeaders}
            ${cells.join("")}
        </div>
    `;
}

function openMonthlyReportModal(targetMonth = null, initialView = "list", initialCard = 0, initialStyle = null, focusSelector = "#gcost_rcpt_close_btn") {
    const prevFocusEl = $(".gcost-receipt-overlay").data("gcostPrevFocus")
        || ((document.activeElement && typeof document.activeElement.focus === "function") ? document.activeElement : null);
    $(".gcost-receipt-overlay").remove();
    const r = buildMonthlyReportData(targetMonth);
    const curIdx = r.months.indexOf(r.month);
    const prevMonthKey = curIdx > 0 ? r.months[curIdx - 1] : "";
    const nextMonthKey = (curIdx >= 0 && curIdx < r.months.length - 1) ? r.months[curIdx + 1] : "";
    let currentView = initialView === "calendar" ? "calendar" : "list";
    let currentCard = Math.max(0, Math.min(3, Number(initialCard) || 0));
    const savedStyle = getSettings().monthlyReportStyle === "classic" ? "classic" : "recap";
    const currentStyle = (initialStyle === "classic" || initialStyle === "recap") ? initialStyle : savedStyle;
    const isClassic = currentStyle === "classic";
    const cardLabels = ["총 지출 요약", "최다 지출 분석", "소비 페이스 · 예상", "일자별 · 달력"];

    let momText = "";
    if (r.prevTotalKrw > 0) {
        const diffPct = Math.round(((r.totalKrw - r.prevTotalKrw) / r.prevTotalKrw) * 100);
        const sign = diffPct > 0 ? "+" : "";
        momText = `전월(${Math.round(r.prevTotalKrw).toLocaleString()}원) 대비 ${sign}${diffPct}%`;
    }

    const calendarHtml = buildMonthlyCalendarHtml(r);
    const sampleHint = (r.isCurrentMonth && r.elapsedDays < 5)
        ? `초반 ${r.elapsedDays}일 표본 기준 참고치`
        : `${r.elapsedDays}일 경과 · 일평균 ${Math.round(r.dailyAvgKrw).toLocaleString()}원 기준`;

    const receiptPlainText = [
        `[Gemini Cost Calculator · ${r.year}년 ${r.mon}월 월간 영수증]`,
        `총 지출: ${Math.round(r.totalKrw).toLocaleString()}원 ($${r.totalUsd.toFixed(2)}) · 총 ${r.totalTurns}회`,
        `- 메인 채팅: ${Math.round(r.mainKrw).toLocaleString()}원 ($${r.mainUsd.toFixed(2)} · ${r.mainCalls}회)`,
        `- 확장·부가: ${Math.round(r.auxKrw).toLocaleString()}원 ($${r.auxUsd.toFixed(2)} · ${r.auxCalls}회)`,
        r.thinkKrw >= 1 ? `- 추론(생각): 약 ${Math.round(r.thinkKrw).toLocaleString()}원 ($${r.thinkUsd.toFixed(2)})` : "",
        `다음 달(${r.nextYear}년 ${r.nextMon}월) 예상: 약 ${Math.round(r.nextMonthEstKrw).toLocaleString()}원 ($${r.nextMonthEstUsd.toFixed(2)}) [${sampleHint}]`,
        `--- 일자별 지출 (${r.dailyRows.length}일) ---`,
        ...r.dailyRows.map(d => `${d.shortDate} | ${d.turns}회 | ${Math.round(d.krw).toLocaleString()}원 ($${d.usd.toFixed(2)})`),
    ].filter(Boolean).join("\n");

    let modalBodyHtml = "";
    if (isClassic) {
        const topModelsHtml = r.topModels.length > 0
            ? r.topModels.map(m => `
                <div class="gcost-rcpt-row">
                    <span class="gcost-rcpt-model-name">${escapeHtml(m.name)} (${m.calls}회)</span>
                    <span class="gcost-rcpt-num">${Math.round(m.krw).toLocaleString()}원 <small>($${m.usd.toFixed(2)})</small></span>
                </div>
            `).join("")
            : `<div class="gcost-rcpt-empty">기록된 모델 사용 내역이 없어요.</div>`;

        const classicDailyHtml = r.dailyRows.length > 0
            ? r.dailyRows.map(d => {
                const isMax = r.maxDayKrw > 0 && d.krw === r.maxDayKrw && r.dailyRows.length >= 2;
                return `
                    <div class="gcost-rcpt-day-row ${isMax ? "is-max" : ""}">
                        <span class="gcost-rcpt-day-date">${escapeHtml(d.shortDate)}${isMax ? ` <span class="gcost-rcpt-max-tag">MAX</span>` : ""}</span>
                        <span class="gcost-rcpt-day-cnt">${d.turns}회</span>
                        <span class="gcost-rcpt-num">${Math.round(d.krw).toLocaleString()}원 <small>($${d.usd.toFixed(2)})</small></span>
                    </div>
                `;
            }).join("")
            : `<div class="gcost-rcpt-empty">이 달에 기록된 일자별 지출 내역이 아직 없어요.</div>`;

        const thinkRowHtml = r.thinkKrw >= 1 ? `
            <div class="gcost-rcpt-row sub">
                <span>└ 중 추론(생각) 비용</span>
                <span class="gcost-rcpt-num">약 ${Math.round(r.thinkKrw).toLocaleString()}원 <small>($${r.thinkUsd.toFixed(2)})</small></span>
            </div>
        ` : "";

        const hasMonthlyMargin = (r.trackedMarginUsd > 1e-9 || r.trackedMarginKrw >= 0.01);
        const dispTrackedTotalKrw = Math.round(r.trackedTotalKrw || 0);
        const dispTrackedMarginKrw = Math.round(r.trackedMarginKrw || 0);
        const dispTrackedBaseKrw = Math.max(0, dispTrackedTotalKrw - dispTrackedMarginKrw);
        const marginScopePrefix = r.hasSameDayPartial
            ? "업데이트 이후 기록만 집계 · "
            : ((r.hasUntrackedDays && r.trackedStartDate) ? `${r.trackedStartDate.slice(5).replace("-", "/")} 이후 집계 · ` : "");
        const classicMarginHtml = hasMonthlyMargin ? `
            <div class="gcost-rcpt-margin-box">
                <div>${escapeHtml(marginScopePrefix)}기준 비용 <strong>${dispTrackedBaseKrw.toLocaleString()}원</strong> + 보수적 여유분 <strong>${dispTrackedMarginKrw.toLocaleString()}원</strong> = GCC 반영 <strong>${dispTrackedTotalKrw.toLocaleString()}원</strong></div>
                <div class="gcost-rcpt-margin-sub">지갑·예산은 보수적 여유분이 포함된 GCC 반영액 기준으로 차감돼요.</div>
            </div>
        ` : "";

        modalBodyHtml = `
            <div class="gcost-modal-body">
                <div class="gcost-receipt-paper">
                    <div class="gcost-rcpt-brand">
                        <div class="gcost-rcpt-brand-top">GEMINI COST RECEIPT</div>
                        <div class="gcost-rcpt-brand-sub">${r.year}년 ${r.mon}월 이용 명세서 · 활동 ${r.activeDays}일 / ${r.totalTurns}회</div>
                    </div>

                    <div class="gcost-rcpt-total-box">
                        <span class="gcost-rcpt-total-label">${r.isCurrentMonth ? "이번 달 총 비용" : `${r.mon}월 총 비용`}</span>
                        <strong class="gcost-rcpt-total-krw">${Math.round(r.totalKrw).toLocaleString()}원</strong>
                        <span class="gcost-rcpt-total-usd">$${r.totalUsd.toFixed(2)}${momText ? ` · ${escapeHtml(momText)}` : ""}</span>
                        ${classicMarginHtml}
                    </div>

                    <div class="gcost-rcpt-section">
                        <div class="gcost-rcpt-row">
                            <span>메인 채팅 (${r.mainCalls}회)</span>
                            <span class="gcost-rcpt-num">${Math.round(r.mainKrw).toLocaleString()}원 <small>($${r.mainUsd.toFixed(2)})</small></span>
                        </div>
                        <div class="gcost-rcpt-row">
                            <span>확장 · 부가기능 (${r.auxCalls}회)</span>
                            <span class="gcost-rcpt-num">${Math.round(r.auxKrw).toLocaleString()}원 <small>($${r.auxUsd.toFixed(2)})</small></span>
                        </div>
                        ${thinkRowHtml}
                    </div>

                    ${r.totalKrw > 0 ? `
                    <div class="gcost-rcpt-forecast">
                        <div class="gcost-rcpt-forecast-head">
                            <span>다음 달 예상 (${r.nextYear}년 ${r.nextMon}월 · ${r.daysInNextMonth}일)</span>
                            <strong class="gcost-rcpt-num">약 ${Math.round(r.nextMonthEstKrw).toLocaleString()}원 <small>($${r.nextMonthEstUsd.toFixed(2)})</small></strong>
                        </div>
                        <div class="gcost-rcpt-forecast-sub">
                            ${escapeHtml(sampleHint)}${r.isCurrentMonth ? ` · 이번 달 말 예상 약 ${Math.round(r.thisMonthProjectedKrw).toLocaleString()}원` : ""}
                        </div>
                    </div>` : ""}

                    <div class="gcost-rcpt-section">
                        <div class="gcost-rcpt-sec-title">상위 사용 모델</div>
                        ${topModelsHtml}
                    </div>

                    <div class="gcost-rcpt-section">
                        <div class="gcost-rcpt-sec-head">
                            <span class="gcost-rcpt-sec-title" style="margin:0 !important;">일자별 비용 정리 (${r.dailyRows.length}일)</span>
                            <button type="button" id="gcost_rcpt_view_toggle" class="gcost-inline-auto-btn ${currentView === "calendar" ? "active" : ""}">
                                ${currentView === "calendar" ? "목록으로 보기" : "달력으로 보기"}
                            </button>
                        </div>
                        <div id="gcost_rcpt_list_view" class="gcost-rcpt-day-list ${currentView === "calendar" ? "gcost-hidden" : ""}">${classicDailyHtml}</div>
                        <div id="gcost_rcpt_cal_view" class="${currentView === "calendar" ? "" : "gcost-hidden"}">
                            ${calendarHtml}
                            <div id="gcost_cal_detail" class="gcost-cal-detail gcost-hidden"></div>
                        </div>
                    </div>

                    <div class="gcost-rcpt-foot-note">GEMINI COST CALCULATOR v${EXT_VERSION}</div>
                </div>
            </div>
        `;
    } else {
        const dailyHtml = r.dailyRows.length > 0
            ? r.dailyRows.map(d => {
                const isMax = r.maxDayKrw > 0 && d.krw === r.maxDayKrw && r.dailyRows.length >= 2;
                return `
                    <div class="gcost-recap-day-row ${isMax ? "is-max" : ""}">
                        <span><strong>${escapeHtml(d.shortDate)}</strong>${isMax ? `<span class="gcost-recap-max-tag">MAX</span>` : ""} <small>(${d.turns}회)</small></span>
                        <span class="gcost-recap-day-amt"><strong>${Math.round(d.krw).toLocaleString()}원</strong> <small>($${d.usd.toFixed(2)})</small></span>
                    </div>
                `;
            }).join("")
            : `<div class="gcost-recap-empty">이 달에 기록된 일자별 지출 내역이 아직 없어요.</div>`;

        // Card 1: 총 지출 티켓
        const card1Html = `
            <section class="gcost-ticket gcost-ticket-c1" aria-label="월간 지출 요약">
                <div class="gcost-ticket-head">
                    <span class="gcost-ticket-head-left">
                        <svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="9" cy="6.5" rx="6" ry="2.75"/><path d="M3 6.5v4c0 3.67 12 3.67 12 0v-4M3 10.5v4q0 3 6 3"/><ellipse cx="16" cy="14" rx="5" ry="2.4"/><path d="M11 14v3.5c0 3.2 10 3.2 10 0V14"/></svg>
                        GCC / Monthly Recap
                    </span>
                    <span class="gcost-ticket-step">01 / 04</span>
                </div>
                <div class="gcost-ticket-pair${r.prevTotalKrw > 0 && Math.max(r.prevTotalKrw, r.totalKrw) >= 999999.5 ? " gcost-ticket-long" : ""}">
                    ${r.prevTotalKrw > 0 ? `
                    <div><small>${r.mon === 1 ? 12 : r.mon - 1}월 총 지출</small><b>${Math.round(r.prevTotalKrw).toLocaleString()}원</b></div>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12h19m-8-8 8 8-8 8"/></svg>` : ""}
                    <div><small>${r.mon}월 ${r.isCurrentMonth ? "누적" : "총"} 지출</small><b>${Math.round(r.totalKrw).toLocaleString()}원</b></div>
                </div>
                <div class="gcost-ticket-note">$${r.totalUsd.toFixed(2)}${momText ? " · " + escapeHtml(momText) : ""}</div>
                ${(r.trackedMarginUsd > 1e-9 || r.trackedMarginKrw >= 0.01) ? (() => {
                    const dtTot = Math.round(r.trackedTotalKrw || 0);
                    const dtMar = Math.round(r.trackedMarginKrw || 0);
                    const dtBas = Math.max(0, dtTot - dtMar);
                    const pref = r.hasSameDayPartial
                        ? "업데이트 이후 기록만 집계 · "
                        : ((r.hasUntrackedDays && r.trackedStartDate) ? `${r.trackedStartDate.slice(5).replace("-", "/")} 이후 · ` : "");
                    return `<div class="gcost-ticket-margin">${escapeHtml(pref)}기준 ${dtBas.toLocaleString()}원 + 보수적 여유분 ${dtMar.toLocaleString()}원 = ${dtTot.toLocaleString()}원<small>지갑·예산은 GCC 반영액 기준</small></div>`;
                })() : ""}
                <div class="gcost-ticket-base">
                    <strong>${r.year}년 ${r.mon}월</strong>
                    <dl>
                        <div><dt>활동 일수</dt><dd>${r.activeDays}일</dd></div>
                        <div><dt>총 호출</dt><dd>${r.totalTurns.toLocaleString()}회</dd></div>
                        <div><dt>일평균 지출</dt><dd>${Math.round(r.dailyAvgKrw).toLocaleString()}원</dd></div>
                        <div><dt>하루 최대 지출</dt><dd>${Math.round(r.maxDayKrw).toLocaleString()}원</dd></div>
                    </dl>
                    <div class="gcost-ticket-code" aria-hidden="true"></div>
                </div>
            </section>
        `;

        // Card 2: 최다 지출 분석 (모델 · 용도 · 추론)
        const top1 = r.topModels[0] || null;
        const top1Pct = top1 && r.totalKrw > 0 ? Math.round((top1.krw / r.totalKrw) * 100) : 0;
        const mainKrwSafe = Math.max(0, Number(r.mainKrw) || 0);
        const auxKrwSafe = Math.max(0, Number(r.auxKrw) || 0);
        const catSumKrw = mainKrwSafe + auxKrwSafe;
        const catEps = Math.max(1e-6, r.totalKrw * 1e-6);
        const catExceedsTotal = catSumKrw > r.totalKrw + catEps;
        const uncatKrw = Math.max(0, r.totalKrw - catSumKrw);
        const mainPct = (r.totalKrw > 0 && mainKrwSafe > 0) ? Math.min(100, Math.round((mainKrwSafe / r.totalKrw) * 100)) : 0;
        const auxPct = (r.totalKrw > 0 && auxKrwSafe > 0)
            ? (uncatKrw <= catEps ? Math.max(0, 100 - mainPct) : Math.max(0, Math.min(100 - mainPct, Math.round((auxKrwSafe / r.totalKrw) * 100))))
            : 0;
        let splitHtml = "";
        if (catSumKrw <= 0) {
            splitHtml = `
                <div class="gcost-recap-split">
                    <div class="gcost-recap-hint">카테고리 분류 내역이 없는 기록이에요. (총 ${Math.round(r.totalKrw).toLocaleString()}원)</div>
                    ${r.thinkKrw >= 1 ? `<div class="gcost-recap-think-note">└ 중 추론(생각) 비용 <strong>약 ${Math.round(r.thinkKrw).toLocaleString()}원</strong> ($${r.thinkUsd.toFixed(2)})</div>` : ""}
                </div>
            `;
        } else if (catExceedsTotal) {
            splitHtml = `
                <div class="gcost-recap-split">
                    <div class="gcost-recap-hint">카테고리 합계(${Math.round(catSumKrw).toLocaleString()}원)가 월 총액(${Math.round(r.totalKrw).toLocaleString()}원)과 일치하지 않아 비중 막대를 표시하지 않았어요.</div>
                    <div class="gcost-recap-split-legend">
                        <span><span class="gcost-recap-dot is-main"></span>메인 채팅 (${Math.round(mainKrwSafe).toLocaleString()}원 · ${r.mainCalls}회)</span>
                        <span><span class="gcost-recap-dot is-aux"></span>확장·부가 (${Math.round(auxKrwSafe).toLocaleString()}원 · ${r.auxCalls}회)</span>
                    </div>
                    ${r.thinkKrw >= 1 ? `<div class="gcost-recap-think-note">└ 중 추론(생각) 비용 <strong>약 ${Math.round(r.thinkKrw).toLocaleString()}원</strong> ($${r.thinkUsd.toFixed(2)})</div>` : ""}
                </div>
            `;
        } else {
            splitHtml = `
                <div class="gcost-recap-split">
                    <div class="gcost-recap-split-bar" aria-hidden="true">
                        <div class="gcost-recap-split-main" style="width:${mainPct}%"></div>
                        <div class="gcost-recap-split-aux" style="width:${auxPct}%"></div>
                    </div>
                    <div class="gcost-recap-split-legend">
                        <span><span class="gcost-recap-dot is-main"></span>메인 채팅 <strong>${mainPct}%</strong> (${Math.round(mainKrwSafe).toLocaleString()}원 · ${r.mainCalls}회)</span>
                        <span><span class="gcost-recap-dot is-aux"></span>확장·부가 <strong>${auxPct}%</strong> (${Math.round(auxKrwSafe).toLocaleString()}원 · ${r.auxCalls}회)</span>
                    </div>
                    ${uncatKrw >= 1 ? `<div class="gcost-recap-think-note">└ 미분류 기록 약 ${Math.round(uncatKrw).toLocaleString()}원 포함</div>` : ""}
                    ${r.thinkKrw >= 1 ? `<div class="gcost-recap-think-note">└ 중 추론(생각) 비용 <strong>약 ${Math.round(r.thinkKrw).toLocaleString()}원</strong> ($${r.thinkUsd.toFixed(2)})</div>` : ""}
                </div>
            `;
        }
        const card2BodyHtml = r.totalKrw > 0 ? `
            <div class="gcost-recap-kicker">지출이 가장 큰 모델</div>
            <div class="gcost-recap-hero-val">${top1 ? escapeHtml(top1.name) : "-"}</div>
            <div class="gcost-recap-hero-sub">${top1 ? `${Math.round(top1.krw).toLocaleString()}원 · 전체의 ${top1Pct}% (${top1.calls.toLocaleString()}회)` : ""}</div>
            ${splitHtml}
            <div class="gcost-recap-rank">
                <div class="gcost-recap-rank-head">상위 사용 모델${r.topModels.length > 0 ? ` TOP ${r.topModels.length}` : ""}</div>
                ${r.topModels.length > 0 ? r.topModels.map((m, idx) => `
                    <div class="gcost-recap-rank-row">
                        <div class="gcost-recap-rank-left">
                            <span class="gcost-recap-rank-num">0${idx + 1}</span>
                            <span class="gcost-recap-rank-name">${escapeHtml(m.name)}</span>
                        </div>
                        <div class="gcost-recap-rank-right">${Math.round(m.krw).toLocaleString()}원 <small>($${m.usd.toFixed(2)} · ${m.calls}회)</small></div>
                    </div>
                `).join("") : `<div class="gcost-recap-empty">기록된 모델 사용 내역이 없어요.</div>`}
            </div>
        ` : `<div class="gcost-recap-empty">이 달에는 아직 기록된 모델 지출이 없어요.</div>`;

        const card2Html = `
            <section class="gcost-ticket gcost-ticket-c2" aria-label="최다 지출 분석">
                <div class="gcost-ticket-head">
                    <span class="gcost-ticket-head-left">
                        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10m8 10V4m8 16v-7"/></svg>
                        Where You Spent Most
                    </span>
                    <span class="gcost-ticket-step">02 / 04</span>
                </div>
                ${card2BodyHtml}
            </section>
        `;

        // Card 3: 소비 페이스 & 다음 달 예상
        const paceDays = [...r.dailyRows]
            .sort((a, b) => String(a.dateKey).localeCompare(String(b.dateKey)))
            .slice(-7);
        const maxPaceKrw = Math.max(1, ...paceDays.map(d => d.krw));
        const maxDayRec = r.dailyRows.find(d => r.maxDayKrw > 0 && d.krw === r.maxDayKrw) || null;
        const maxDayLabel = maxDayRec ? maxDayRec.shortDate : "-";
        const avgPerTurn = r.totalTurns > 0 ? Math.round(r.totalKrw / r.totalTurns) : 0;
        const paceBarsHtml = paceDays.length > 0 ? `
            <div class="gcost-recap-pace" aria-hidden="true" style="grid-template-columns:repeat(${paceDays.length},minmax(0,1fr));">
                ${paceDays.map(d => {
                    const dayNum = parseInt(String(d.dateKey).slice(8, 10), 10);
                    const h = d.krw > 0 ? Math.max(10, Math.round((d.krw / maxPaceKrw) * 52)) : 4;
                    const isPeak = d.krw === maxPaceKrw && paceDays.length >= 2;
                    return `<div class="gcost-recap-pace-col"><div class="gcost-recap-pace-stick${isPeak ? " is-peak" : ""}" style="height:${h}px"></div><span class="gcost-recap-pace-lbl">${isNaN(dayNum) ? "" : `${dayNum}일`}</span></div>`;
                }).join("")}
            </div>
        ` : "";

        const card3BodyHtml = r.totalKrw > 0 ? `
            <div class="gcost-recap-kicker">다음 달 예상 (${r.nextYear}년 ${r.nextMon}월 · ${r.daysInNextMonth}일)</div>
            <div class="gcost-recap-hero-val">약 ${Math.round(r.nextMonthEstKrw).toLocaleString()}원</div>
            <div class="gcost-recap-hero-sub">$${r.nextMonthEstUsd.toFixed(2)}${r.isCurrentMonth ? ` · 이번 달 말 예상 약 ${Math.round(r.thisMonthProjectedKrw).toLocaleString()}원` : ""}</div>
            <div class="gcost-recap-hint">${escapeHtml(sampleHint)}</div>
            ${paceBarsHtml}
            <div class="gcost-ticket-base gcost-ticket-base-compact">
                <dl>
                    <div><dt>일평균 소비 페이스</dt><dd>${Math.round(r.dailyAvgKrw).toLocaleString()}원</dd></div>
                    <div><dt>가장 많이 쓴 날</dt><dd>${escapeHtml(maxDayLabel)}</dd></div>
                    <div><dt>평균 턴당 비용</dt><dd>${avgPerTurn.toLocaleString()}원/회</dd></div>
                    <div><dt>집계 경과</dt><dd>${r.elapsedDays}일 / ${r.daysInMonth}일</dd></div>
                </dl>
            </div>
        ` : `<div class="gcost-recap-empty">지출 기록이 쌓이면 다음 달 예상 비용과 소비 페이스를 계산해 드려요.</div>`;

        const card3Html = `
            <section class="gcost-ticket gcost-ticket-c3" aria-label="소비 페이스 및 다음 달 예상">
                <div class="gcost-ticket-head">
                    <span class="gcost-ticket-head-left">
                        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>
                        Pace &amp; Next Month
                    </span>
                    <span class="gcost-ticket-step">03 / 04</span>
                </div>
                ${card3BodyHtml}
            </section>
        `;

        // Card 4: 일자별 비용 정리 (목록 / 달력)
        const card4Html = `
            <section class="gcost-ticket gcost-ticket-c4" aria-label="일자별 비용 정리">
                <div class="gcost-ticket-head">
                    <span class="gcost-ticket-head-left">
                        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/></svg>
                        Daily Breakdown
                    </span>
                    <span class="gcost-ticket-step">04 / 04</span>
                </div>
                <div class="gcost-recap-c4-bar">
                    <span class="gcost-recap-c4-title">일자별 지출 (${r.dailyRows.length}일)</span>
                    <div class="gcost-recap-mini-seg" role="group" aria-label="일자별 보기 전환">
                        <button type="button" id="gcost_rcpt_view_list" class="${currentView === "list" ? "active" : ""}">목록</button>
                        <button type="button" id="gcost_rcpt_view_cal" class="${currentView === "calendar" ? "active" : ""}">달력</button>
                    </div>
                </div>
                <div id="gcost_rcpt_list_view" class="gcost-recap-day-list ${currentView === "calendar" ? "gcost-hidden" : ""}">${dailyHtml}</div>
                <div id="gcost_rcpt_cal_view" class="gcost-recap-cal-wrap ${currentView === "calendar" ? "" : "gcost-hidden"}">
                    ${calendarHtml}
                    <div id="gcost_cal_detail" class="gcost-cal-detail gcost-hidden"></div>
                </div>
                <div class="gcost-ticket-code gcost-ticket-code-bottom" aria-hidden="true"></div>
            </section>
        `;

        modalBodyHtml = `
            <div class="gcost-modal-body gcost-recap-body">
                <div class="gcost-recap-progress" role="tablist" aria-label="월간 리캡 단계">
                    ${cardLabels.map((lbl, i) => `
                        <button type="button" class="gcost-recap-prog-seg ${i < currentCard ? "is-done" : (i === currentCard ? "is-active" : "")}" data-recap-idx="${i}" title="${lbl}" aria-label="${i + 1}번 카드: ${lbl}" aria-selected="${i === currentCard ? "true" : "false"}">
                            <span></span>
                        </button>
                    `).join("")}
                </div>

                <div class="gcost-recap-viewport">
                    <div class="gcost-recap-track" style="transform:translateX(-${currentCard * 100}%);">
                        <div class="gcost-recap-slide"${currentCard === 0 ? "" : " inert"}>${card1Html}</div>
                        <div class="gcost-recap-slide"${currentCard === 1 ? "" : " inert"}>${card2Html}</div>
                        <div class="gcost-recap-slide"${currentCard === 2 ? "" : " inert"}>${card3Html}</div>
                        <div class="gcost-recap-slide"${currentCard === 3 ? "" : " inert"}>${card4Html}</div>
                    </div>
                </div>

                <div class="gcost-recap-controls">
                    <button type="button" id="gcost_recap_prev" class="gcost-recap-arrow-btn" ${currentCard === 0 ? "disabled" : ""}>‹ 이전</button>
                    <span id="gcost_recap_ind" class="gcost-recap-page-ind">${currentCard + 1} / 4 · ${cardLabels[currentCard]}</span>
                    <button type="button" id="gcost_recap_next" class="gcost-recap-arrow-btn" ${currentCard === 3 ? "disabled" : ""}>다음 ›</button>
                </div>
            </div>
        `;
    }

    const rcptModal = $(`
        <div class="gcost-modal-overlay gcost-receipt-overlay" role="dialog" aria-modal="true" aria-label="월간 리포트">
            <div class="gcost-modal gcost-receipt-modal">
                <div class="gcost-modal-header">
                    <div class="gcost-modal-title-wrap">
                        <h3>월간 리포트</h3>
                        <div class="gcost-rcpt-nav">
                            <button type="button" id="gcost_rcpt_prev" class="gcost-rcpt-nav-btn" ${prevMonthKey ? "" : "disabled"} title="이전 달">‹</button>
                            <span class="gcost-pill-tag">${r.year}년 ${r.mon}월</span>
                            <button type="button" id="gcost_rcpt_next" class="gcost-rcpt-nav-btn" ${nextMonthKey ? "" : "disabled"} title="다음 달">›</button>
                        </div>
                    </div>
                    <div class="gcost-rcpt-header-actions">
                        <button type="button" id="gcost_rcpt_style_toggle" class="gcost-rcpt-mode-btn${isClassic ? " is-classic" : ""}" aria-pressed="${isClassic ? "true" : "false"}" title="${isClassic ? "카드형 리캡 버전으로 전환" : "기존 세로 영수증 버전으로 전환"}">
                            ${isClassic ? "리캡 보기" : "기존 영수증"}
                        </button>
                        <button type="button" class="gcost-modal-close gcost-rcpt-close" title="닫기" aria-label="닫기">✕</button>
                    </div>
                </div>

                ${modalBodyHtml}

                <div class="gcost-modal-footer">
                    <button type="button" id="gcost_rcpt_copy_btn" class="gcost-btn">영수증 텍스트 복사</button>
                    <button type="button" id="gcost_rcpt_close_btn" class="gcost-btn gcost-btn-primary">닫기</button>
                </div>
            </div>
        </div>
    `);

    $("body").append(rcptModal);
    const restoreRcptFocus = setupModalFocusManagement(rcptModal, focusSelector || "#gcost_rcpt_close_btn", prevFocusEl, true);

    const closeRcpt = () => {
        rcptModal.remove();
        restoreRcptFocus();
    };
    let overlayMouseDown = false;
    rcptModal.find(".gcost-rcpt-close, #gcost_rcpt_close_btn").on("click", closeRcpt);
    rcptModal.on("mousedown", function (e) {
        overlayMouseDown = $(e.target).hasClass("gcost-receipt-overlay");
    });
    rcptModal.on("click", function (e) {
        if (overlayMouseDown && $(e.target).hasClass("gcost-receipt-overlay")) closeRcpt();
        overlayMouseDown = false;
    });

    rcptModal.find("#gcost_rcpt_style_toggle").on("click", () => {
        const nextStyle = isClassic ? "recap" : "classic";
        updateSettings({ monthlyReportStyle: nextStyle });
        openMonthlyReportModal(r.month, currentView, currentCard, nextStyle, "#gcost_rcpt_style_toggle");
    });

    const syncDailyView = (viewMode) => {
        currentView = viewMode === "calendar" ? "calendar" : "list";
        const isCal = currentView === "calendar";
        rcptModal.find("#gcost_rcpt_list_view").toggleClass("gcost-hidden", isCal);
        rcptModal.find("#gcost_rcpt_cal_view").toggleClass("gcost-hidden", !isCal);
        if (isClassic) {
            rcptModal.find("#gcost_rcpt_view_toggle")
                .toggleClass("active", isCal)
                .text(isCal ? "목록으로 보기" : "달력으로 보기");
        } else {
            rcptModal.find("#gcost_rcpt_view_list").toggleClass("active", !isCal);
            rcptModal.find("#gcost_rcpt_view_cal").toggleClass("active", isCal);
        }
    };

    if (!window.__gcostReceiptArrowCaptureBound && typeof document !== "undefined" && typeof document.addEventListener === "function") {
        window.__gcostReceiptArrowCaptureBound = true;
        document.addEventListener("keydown", (e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            const overlays = document.querySelectorAll(".gcost-modal-overlay");
            const topOverlay = overlays.length > 0 ? overlays[overlays.length - 1] : null;
            if (!topOverlay || !topOverlay.classList.contains("gcost-receipt-overlay")) return;
            const tgt = e.target;
            if (tgt && tgt.nodeType === 1) {
                const tag = String(tgt.tagName || "").toUpperCase();
                if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tgt.isContentEditable) return;
            }
            const inModal = Boolean(tgt && typeof topOverlay.contains === "function" && topOverlay.contains(tgt));
            const onRoot = !tgt || tgt === document || tgt === document.body || tgt === document.documentElement;
            if (!inModal && !onRoot) return;
            e.preventDefault();
            e.stopPropagation();
            if (topOverlay.querySelector(".gcost-recap-body")) {
                const btn = topOverlay.querySelector(e.key === "ArrowLeft" ? "#gcost_recap_prev" : "#gcost_recap_next");
                if (btn && !btn.disabled && typeof btn.click === "function") btn.click();
            }
        }, true);
    }

    if (isClassic) {
        rcptModal.find("#gcost_rcpt_view_toggle").on("click", () => {
            syncDailyView(currentView === "calendar" ? "list" : "calendar");
        });
    } else {
        const updateRecapCard = (nextIdx) => {
            currentCard = Math.max(0, Math.min(3, Number(nextIdx) || 0));
            const $slides = rcptModal.find(".gcost-recap-slide");
            const activeEl = document.activeElement;
            $slides.each(function (idx) {
                const isInactive = idx !== currentCard;
                if (isInactive && activeEl && typeof this.contains === "function" && this.contains(activeEl)) {
                    const targetBtn = rcptModal.find(`.gcost-recap-prog-seg[data-recap-idx="${currentCard}"]`)[0];
                    if (targetBtn && typeof targetBtn.focus === "function") targetBtn.focus();
                }
                this.inert = isInactive;
                if (typeof this.toggleAttribute === "function") this.toggleAttribute("inert", isInactive);
            });
            const vp = rcptModal.find(".gcost-recap-viewport")[0];
            if (vp) vp.scrollLeft = 0;
            rcptModal.find(".gcost-recap-track").css("transform", `translateX(-${currentCard * 100}%)`);
            rcptModal.find(".gcost-recap-prog-seg").each(function () {
                const idx = Number($(this).data("recap-idx"));
                $(this)
                    .toggleClass("is-done", idx < currentCard)
                    .toggleClass("is-active", idx === currentCard)
                    .attr("aria-selected", idx === currentCard ? "true" : "false");
            });
            const $prevBtn = rcptModal.find("#gcost_recap_prev");
            const $nextBtn = rcptModal.find("#gcost_recap_next");
            const prevDisabled = currentCard === 0;
            const nextDisabled = currentCard === 3;
            if ((prevDisabled && activeEl && activeEl === $prevBtn[0]) || (nextDisabled && activeEl && activeEl === $nextBtn[0])) {
                const fallbackBtn = (prevDisabled ? $nextBtn[0] : $prevBtn[0])
                    || rcptModal.find(`.gcost-recap-prog-seg[data-recap-idx="${currentCard}"]`)[0];
                if (fallbackBtn && typeof fallbackBtn.focus === "function") fallbackBtn.focus();
            }
            $prevBtn.prop("disabled", prevDisabled);
            $nextBtn.prop("disabled", nextDisabled);
            rcptModal.find("#gcost_recap_ind").text(`${currentCard + 1} / 4 · ${cardLabels[currentCard]}`);
        };

        rcptModal.on("click", ".gcost-recap-prog-seg", function () {
            updateRecapCard(Number($(this).data("recap-idx")));
        });
        rcptModal.find("#gcost_recap_prev").on("click", () => updateRecapCard(currentCard - 1));
        rcptModal.find("#gcost_recap_next").on("click", () => updateRecapCard(currentCard + 1));

        // 모바일 터치 좌우 스와이프 + 데스크톱 Shift+휠(및 트랙패드 가로 스크롤) 지원
        const viewportEl = rcptModal.find(".gcost-recap-viewport")[0];
        if (viewportEl && typeof viewportEl.addEventListener === "function") {
            let touchStartX = 0;
            let touchStartY = 0;
            viewportEl.addEventListener("touchstart", (e) => {
                if (!e.touches || !e.touches[0]) return;
                touchStartX = e.touches[0].clientX;
                touchStartY = e.touches[0].clientY;
            }, { passive: true });
            viewportEl.addEventListener("touchend", (e) => {
                if (!e.changedTouches || !e.changedTouches[0]) return;
                const dx = e.changedTouches[0].clientX - touchStartX;
                const dy = e.changedTouches[0].clientY - touchStartY;
                if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.2) {
                    if (dx < 0 && currentCard < 3) updateRecapCard(currentCard + 1);
                    else if (dx > 0 && currentCard > 0) updateRecapCard(currentCard - 1);
                }
            }, { passive: true });

            let lastWheelSwipeAt = 0;
            viewportEl.addEventListener("wheel", (e) => {
                const isShiftWheel = Boolean(e.shiftKey);
                const isHorizontalTrackpad = !isShiftWheel && Math.abs(e.deltaX) > 20 && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.3;
                if (!isShiftWheel && !isHorizontalTrackpad) return;
                const delta = isShiftWheel
                    ? (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY)
                    : e.deltaX;
                if (!delta) return;
                e.preventDefault();
                e.stopPropagation();
                const now = Date.now();
                if (now - lastWheelSwipeAt < 280) return;
                if (delta > 0 && currentCard < 3) {
                    lastWheelSwipeAt = now;
                    updateRecapCard(currentCard + 1);
                } else if (delta < 0 && currentCard > 0) {
                    lastWheelSwipeAt = now;
                    updateRecapCard(currentCard - 1);
                }
            }, { passive: false });
        }

        rcptModal.find("#gcost_rcpt_view_list").on("click", () => syncDailyView("list"));
        rcptModal.find("#gcost_rcpt_view_cal").on("click", () => syncDailyView("calendar"));
    }

    rcptModal.on("click", ".gcost-cal-cell.has-spend", function () {
        const tip = String($(this).data("cal-tip") || "");
        rcptModal.find(".gcost-cal-cell.is-selected").removeClass("is-selected");
        $(this).addClass("is-selected");
        if (tip) {
            rcptModal.find("#gcost_cal_detail").text(tip).removeClass("gcost-hidden");
        }
    });

    if (prevMonthKey) {
        rcptModal.find("#gcost_rcpt_prev").on("click", () => openMonthlyReportModal(prevMonthKey, currentView, currentCard, currentStyle));
    }
    if (nextMonthKey) {
        rcptModal.find("#gcost_rcpt_next").on("click", () => openMonthlyReportModal(nextMonthKey, currentView, currentCard, currentStyle));
    }
    rcptModal.find("#gcost_rcpt_copy_btn").on("click", async () => {
        const ok = await copyTextToClipboard(receiptPlainText);
        if (window.toastr) {
            if (ok) toastr.success("월간 영수증 텍스트를 클립보드에 복사했습니다.");
            else toastr.warning("자동 복사에 실패했습니다.");
        }
    });
}

/**
 * 오류 확인 및 제보용 진단 모달 열기
 */
function openDiagnosticModal() {
    const prevFocusEl = $(".gcost-diag-overlay:not(.gcost-extset-overlay)").data("gcostPrevFocus")
        || ((document.activeElement && typeof document.activeElement.focus === "function") ? document.activeElement : null);
    $(".gcost-diag-overlay:not(.gcost-extset-overlay)").remove();

    const errors = loadErrorLogs();
    const hasErrors = errors.length > 0;
    const reportText = buildDiagnosticReportText();

    const bodyHtml = hasErrors
        ? `
            <div class="gcost-diag-status warn">
                <strong>최근 감지된 오류 ${errors.length}건</strong>
                <span>아래 리포트를 복사해 제보해 주시면 빠르게 원인을 확인할 수 있어요.</span>
            </div>
            <pre class="gcost-diag-pre">${escapeHtml(reportText)}</pre>
        `
        : `
            <div class="gcost-diag-status ok">
                <strong>지금은 정상적인 상태예요.</strong>
                <span>기록된 오류가 없어요. (Gemini Cost Calculator v${EXT_VERSION})</span>
            </div>
        `;

    const footerHtml = hasErrors
        ? `
            <button type="button" id="gcost_diag_clear_btn" class="gcost-btn">기록 비우기</button>
            <button type="button" id="gcost_diag_copy_btn" class="gcost-btn gcost-btn-primary">오류 리포트 복사</button>
            <button type="button" id="gcost_diag_close_btn" class="gcost-btn">닫기</button>
        `
        : `
            <button type="button" id="gcost_diag_close_btn" class="gcost-btn gcost-btn-primary">닫기</button>
        `;

    const diagModal = $(`
        <div class="gcost-modal-overlay gcost-diag-overlay" role="dialog" aria-modal="true" aria-label="오류 확인 및 제보">
            <div class="gcost-modal gcost-diag-modal">
                <div class="gcost-modal-header">
                    <div class="gcost-modal-title-wrap">
                        <h3>오류 확인 · 제보</h3>
                        <span class="gcost-pill-tag">v${EXT_VERSION}</span>
                    </div>
                    <button type="button" class="gcost-modal-close gcost-diag-close" title="닫기" aria-label="닫기">✕</button>
                </div>
                <div class="gcost-modal-body">
                    ${bodyHtml}
                </div>
                <div class="gcost-modal-footer">
                    ${footerHtml}
                </div>
            </div>
        </div>
    `);

    $("body").append(diagModal);
    const restoreDiagFocus = setupModalFocusManagement(diagModal, "#gcost_diag_copy_btn, #gcost_diag_close_btn", prevFocusEl, true);

    const closeDiag = () => {
        diagModal.remove();
        restoreDiagFocus();
    };
    let diagOverlayMouseDown = false;
    diagModal.find(".gcost-diag-close, #gcost_diag_close_btn").on("click", closeDiag);
    diagModal.on("mousedown", function (e) {
        diagOverlayMouseDown = $(e.target).hasClass("gcost-diag-overlay");
    });
    diagModal.on("click", function (e) {
        if (diagOverlayMouseDown && $(e.target).hasClass("gcost-diag-overlay")) closeDiag();
        diagOverlayMouseDown = false;
    });

    diagModal.find("#gcost_diag_copy_btn").on("click", async () => {
        const ok = await copyTextToClipboard(reportText);
        if (window.toastr) {
            if (ok) toastr.success("오류 리포트를 복사했습니다. 제보 시 그대로 붙여넣어 주세요.");
            else toastr.warning("자동 복사에 실패했습니다. 위 박스 내용을 직접 선택해 복사해 주세요.");
        }
    });

    diagModal.find("#gcost_diag_clear_btn").on("click", () => {
        clearErrorLogs();
        $(".gcost-diag-btn").removeClass("has-error").text("오류 확인");
        $(".gcost-gear-btn").removeClass("has-error-dot");
        if (window.toastr) toastr.info("오류 기록을 비웠습니다.");
        openDiagnosticModal();
    });
}

/**
 * [v2.2.0] 확장 설정 서브 모달 (말풍선 배지 표시 ON/OFF · 표시 형식 · 추적 옵션 · 초기화)
 */
function openExtensionSettingsModal(onChanged) {
    const prevFocusEl = $(".gcost-extset-overlay").data("gcostPrevFocus")
        || ((document.activeElement && typeof document.activeElement.focus === "function") ? document.activeElement : null);
    $(".gcost-extset-overlay").remove();
    const s = getSettings();
    const errCount = loadErrorLogs().length;
    const diagBtnClass = errCount > 0 ? "gcost-diag-btn has-error" : "gcost-diag-btn";
    const diagBtnLabel = errCount > 0 ? `오류 확인 · ${errCount}` : "오류 확인";
    const diagSubText = errCount > 0
        ? `최근 감지된 오류 ${errCount}건이 있어요. 리포트를 확인해 주세요.`
        : "현재 정상 동작 중이에요. 문제 발생 시 리포트를 복사할 수 있어요.";

    const extModal = $(`
        <div class="gcost-modal-overlay gcost-diag-overlay gcost-extset-overlay" role="dialog" aria-modal="true" aria-label="확장 설정">
            <div class="gcost-modal gcost-diag-modal">
                <div class="gcost-modal-header">
                    <div class="gcost-modal-title-wrap">
                        <h3>확장 설정</h3>
                        <span class="gcost-pill-tag">v${EXT_VERSION}</span>
                    </div>
                    <button type="button" class="gcost-modal-close gcost-extset-close" title="닫기" aria-label="닫기">✕</button>
                </div>
                <div class="gcost-modal-body">
                    <div class="gcost-mset-group">
                        <div class="gcost-mset-section-title">표시</div>

                        <div class="gcost-extset-toggle-row">
                            <div>
                                <div class="gcost-extset-title">비용 계산 확장 활성화</div>
                                <div class="gcost-extset-sub">확장 전체의 추적과 배지 표시를 켜거나 꺼요.</div>
                            </div>
                            <label class="gcost-toggle-wrap">
                                <input id="gcost_ext_enabled" type="checkbox" class="gcost-toggle-input" ${s.enabled ? "checked" : ""} />
                                <span class="gcost-toggle-slider"></span>
                            </label>
                        </div>

                        <div class="gcost-extset-toggle-row">
                            <div>
                                <div class="gcost-extset-title">화면 테마</div>
                                <div class="gcost-extset-sub">자동 감지 또는 라이트·다크 수동 전환</div>
                            </div>
                            <div class="gcost-seg-control">
                                <button type="button" class="gcost-seg-btn gcost-theme-chip ${(s.theme || "auto") === "auto" ? "active" : ""}" data-theme="auto">자동</button>
                                <button type="button" class="gcost-seg-btn gcost-theme-chip ${s.theme === "light" ? "active" : ""}" data-theme="light">라이트</button>
                                <button type="button" class="gcost-seg-btn gcost-theme-chip ${s.theme === "dark" ? "active" : ""}" data-theme="dark">다크</button>
                            </div>
                        </div>

                        <div class="gcost-extset-toggle-row">
                            <div>
                                <div class="gcost-extset-title">진입 메뉴 버튼 위치</div>
                                <div class="gcost-extset-sub">계산기 바로가기를 표시할 메뉴 선택</div>
                            </div>
                            <div class="gcost-seg-control">
                                <button type="button" class="gcost-seg-btn gcost-menu-chip ${(s.menuLocation || "wand") === "wand" ? "active" : ""}" data-menu="wand">마법봉</button>
                                <button type="button" class="gcost-seg-btn gcost-menu-chip ${s.menuLocation === "options" ? "active" : ""}" data-menu="options">햄버거</button>
                                <button type="button" class="gcost-seg-btn gcost-menu-chip ${s.menuLocation === "both" ? "active" : ""}" data-menu="both">둘 다</button>
                            </div>
                        </div>

                        <div class="gcost-extset-toggle-row">
                            <div>
                                <div class="gcost-extset-title">말풍선 하단 비용 배지 표시</div>
                                <div class="gcost-extset-sub">꺼도 백그라운드 계산과 지갑 차감은 유지돼요.</div>
                            </div>
                            <label class="gcost-toggle-wrap">
                                <input id="gcost_ext_show_badges" type="checkbox" class="gcost-toggle-input" ${s.showBadges !== false ? "checked" : ""} />
                                <span class="gcost-toggle-slider"></span>
                            </label>
                        </div>

                        <div class="gcost-extset-toggle-row">
                            <div class="gcost-extset-title">배지 표시 형식</div>
                            <div class="gcost-extset-unit-checks">
                                <label class="gcost-extset-unit-item">
                                    <input id="gcost_ext_unit_krw" type="checkbox" class="gcost-extset-chk" ${["both", "krw", "krw_jpy", "all"].includes(s.displayMode || "both") ? "checked" : ""} />
                                    <span>원화</span>
                                </label>
                                <label class="gcost-extset-unit-item">
                                    <input id="gcost_ext_unit_usd" type="checkbox" class="gcost-extset-chk" ${["both", "usd", "usd_jpy", "all"].includes(s.displayMode || "both") ? "checked" : ""} />
                                    <span>달러</span>
                                </label>
                                <label class="gcost-extset-unit-item">
                                    <input id="gcost_ext_unit_jpy" type="checkbox" class="gcost-extset-chk" ${["jpy", "krw_jpy", "usd_jpy", "all"].includes(s.displayMode || "both") ? "checked" : ""} />
                                    <span>엔화</span>
                                </label>
                            </div>
                        </div>
                    </div>

                    <div class="gcost-mset-group">
                        <div class="gcost-mset-section-title">알림</div>

                        <div class="gcost-extset-toggle-row">
                            <div>
                                <div class="gcost-extset-title">캐시 풀 미스(0%) 실시간 알림</div>
                                <div class="gcost-extset-sub">임계값 이상 호출에서 캐시가 0%일 때 알려줘요.</div>
                            </div>
                            <label class="gcost-toggle-wrap">
                                <input id="gcost_ext_notify_miss" type="checkbox" class="gcost-toggle-input" ${s.notifyCacheMiss ? "checked" : ""} />
                                <span class="gcost-toggle-slider"></span>
                            </label>
                        </div>

                        <div class="gcost-extset-toggle-row">
                            <div>
                                <div class="gcost-extset-title">크레딧 지갑 소진 임박 알림</div>
                                <div class="gcost-extset-sub">설정 비율 이하일 때 콘솔 확인을 안내해요.</div>
                            </div>
                            <div class="gcost-wallet-alert-controls">
                                <div class="gcost-seg-control">
                                    <button type="button" class="gcost-seg-btn gcost-walert-chip ${(s.walletAlertMode || "10") === "off" ? "active" : ""}" data-walert="off">끄기</button>
                                    <button type="button" class="gcost-seg-btn gcost-walert-chip ${(s.walletAlertMode || "10") === "10" ? "active" : ""}" data-walert="10">10%</button>
                                    <button type="button" class="gcost-seg-btn gcost-walert-chip ${(s.walletAlertMode || "10") === "5" ? "active" : ""}" data-walert="5">5%</button>
                                    <button type="button" class="gcost-seg-btn gcost-walert-chip ${(s.walletAlertMode || "10") === "custom" ? "active" : ""}" data-walert="custom">직접</button>
                                </div>
                                <span class="gcost-walert-custom-wrap" style="${(s.walletAlertMode || "10") === "custom" ? "" : "display:none;"}">
                                    <input id="gcost_ext_wallet_alert_pct" type="number" min="1" max="99" step="1" class="gcost-mset-input" style="width:54px;text-align:right;padding:3px 6px;" value="${Math.min(99, Math.max(1, Math.round(Number(s.walletAlertCustomPct ?? 15) || 15)))}" />
                                    <span style="font-size:11.5px;font-weight:600;color:#64748b;">%</span>
                                </span>
                            </div>
                        </div>

                        <div class="gcost-extset-toggle-row">
                            <div>
                                <div class="gcost-extset-title">크레딧 만료 임박 알림</div>
                                <div class="gcost-extset-sub">잔액이 남은 지갑의 만료일이 가까워지면 1회 안내해요.</div>
                            </div>
                            <div class="gcost-seg-control">
                                <button type="button" class="gcost-seg-btn gcost-wexp-chip ${String(s.walletExpiryAlertDays ?? "7") === "off" ? "active" : ""}" data-wexp="off">끄기</button>
                                <button type="button" class="gcost-seg-btn gcost-wexp-chip ${String(s.walletExpiryAlertDays ?? "7") === "7" ? "active" : ""}" data-wexp="7">7일 전</button>
                                <button type="button" class="gcost-seg-btn gcost-wexp-chip ${String(s.walletExpiryAlertDays ?? "7") === "3" ? "active" : ""}" data-wexp="3">3일 전</button>
                            </div>
                        </div>

                        <div class="gcost-extset-toggle-row">
                            <div>
                                <div class="gcost-extset-title">장문 단가 진입 임박 알림</div>
                                <div class="gcost-extset-sub">200k·272k·100k 단가 상승 모델 진입 전 채팅방당 1회 안내해요.</div>
                            </div>
                            <div class="gcost-seg-control">
                                <button type="button" class="gcost-seg-btn gcost-tier-alert-chip ${String(s.tierAlertPct ?? "off") === "off" ? "active" : ""}" data-tier-alert="off">끄기</button>
                                <button type="button" class="gcost-seg-btn gcost-tier-alert-chip ${String(s.tierAlertPct ?? "off") === "80" ? "active" : ""}" data-tier-alert="80">80%</button>
                                <button type="button" class="gcost-seg-btn gcost-tier-alert-chip ${String(s.tierAlertPct ?? "off") === "90" ? "active" : ""}" data-tier-alert="90">90%</button>
                            </div>
                        </div>

                        <div class="gcost-extset-toggle-row">
                            <div>
                                <div class="gcost-extset-title">장기 채팅 계산 알림 기준</div>
                                <div class="gcost-extset-sub">메시지 수 기준 (0 입력 시 알림 끔)</div>
                            </div>
                            <input id="gcost_ext_long_chat_toast" type="number" min="0" step="10" class="gcost-mset-input" style="width:76px;text-align:right;flex-shrink:0;" value="${Math.max(0, Number(s.longChatToastThreshold ?? 80) || 0)}" placeholder="80" />
                        </div>
                    </div>

                    <div class="gcost-mset-group">
                        <div class="gcost-mset-section-title">데이터 관리</div>
                        ${(() => {
                            const h = getStorageHealthSummary();
                            const badgeCls = h.status === "normal" ? "is-ok" : "is-warn";
                            return `
                                <div class="gcost-data-health-card">
                                    <div class="gcost-data-health-row">
                                        <span>저장 상태</span>
                                        <strong class="gcost-data-health-status ${badgeCls}">${escapeHtml(h.statusLabel)}</strong>
                                    </div>
                                    <div class="gcost-data-health-row">
                                        <span>누적 기록</span>
                                        <strong>${h.daysCount.toLocaleString()}일</strong>
                                    </div>
                                    <div class="gcost-data-health-row">
                                        <span>저장 데이터</span>
                                        <strong>${escapeHtml(h.sizeLabel)}</strong>
                                    </div>
                                    <div class="gcost-data-health-row">
                                        <span>마지막 백업</span>
                                        <strong id="gcost_ext_last_backup">${escapeHtml(h.lastBackupLabel)}</strong>
                                    </div>
                                </div>
                            `;
                        })()}

                        <details class="gcost-backup-opts">
                            <summary>백업 항목 선택 (기본: 데이터 4종 · 설정 선택 포함)</summary>
                            <div class="gcost-backup-opt-grid">
                                <label><input type="checkbox" id="gcost_bk_stats" checked /> 일별 사용 통계</label>
                                <label><input type="checkbox" id="gcost_bk_logs" checked /> 최근 호출 기록</label>
                                <label><input type="checkbox" id="gcost_bk_wallets" checked /> 크레딧 지갑</label>
                                <label><input type="checkbox" id="gcost_bk_presets" checked /> 커스텀 모델 단가</label>
                                <label><input type="checkbox" id="gcost_bk_rate" /> 환율 · 표시 통화</label>
                                <label><input type="checkbox" id="gcost_bk_budget" /> 예산 · 알림 설정</label>
                                <label><input type="checkbox" id="gcost_bk_calib" /> 계산 보정 설정</label>
                                <label><input type="checkbox" id="gcost_bk_appear" /> 화면 표시 설정</label>
                            </div>
                            <div class="gcost-backup-opt-note">API 키 원문과 채팅 내용은 절대 포함되지 않습니다. (지갑 이름·연결 라벨은 포함)</div>
                        </details>

                        <div class="gcost-extset-action-grid">
                            <button type="button" id="gcost_ext_export_btn" class="gcost-btn">백업 내보내기</button>
                            <button type="button" id="gcost_ext_import_btn" class="gcost-btn">백업 복원</button>
                        </div>

                        <div class="gcost-extset-toggle-row">
                            <div>
                                <div class="gcost-extset-title">확장 오류 확인 및 제보</div>
                                <div class="gcost-extset-sub">${diagSubText}</div>
                            </div>
                            <button type="button" id="gcost_ext_open_diag_btn" class="${diagBtnClass}">${diagBtnLabel}</button>
                        </div>

                        <div class="gcost-extset-action-grid">
                            <button type="button" id="gcost_ext_prune_old" class="gcost-btn gcost-btn-xs" title="90일 이전의 오래된 일별 통계만 안전하게 정리">90일 이전 정리</button>
                            <button type="button" id="gcost_ext_reset_today" class="gcost-btn gcost-btn-xs">오늘 지출 초기화</button>
                        </div>

                        <div class="gcost-extset-danger-zone">
                            <button type="button" id="gcost_ext_reset_all" class="gcost-btn gcost-btn-danger">전체 통계 초기화</button>
                        </div>
                    </div>
                </div>
                <div class="gcost-modal-footer">
                    <button type="button" id="gcost_extset_close_btn" class="gcost-btn gcost-btn-primary">완료</button>
                </div>
            </div>
        </div>
    `);

    $("body").append(extModal);
    syncDarkThemeInputs(extModal[0], resolveEffectiveDarkTheme(s));
    const restoreExtFocus = setupModalFocusManagement(extModal, "#gcost_extset_close_btn", prevFocusEl, true);

    const closeExt = () => {
        extModal.remove();
        restoreExtFocus();
    };
    let extOverlayMouseDown = false;
    extModal.find(".gcost-extset-close, #gcost_extset_close_btn").on("click", closeExt);
    extModal.on("mousedown", function (e) {
        extOverlayMouseDown = $(e.target).hasClass("gcost-extset-overlay");
    });
    extModal.on("click", function (e) {
        if (extOverlayMouseDown && $(e.target).hasClass("gcost-extset-overlay")) closeExt();
        extOverlayMouseDown = false;
    });

    const syncDrawerToggles = (cfg) => {
        $("#gcost_enabled").prop("checked", cfg.enabled);
        $("#gcost_show_badges").prop("checked", cfg.showBadges !== false);
    };

    extModal.find("#gcost_ext_show_badges").on("change", function () {
        const checked = $(this).is(":checked");
        updateSettings({ showBadges: checked });
        syncDrawerToggles(getSettings());
        renderAllBadges();
        if (window.toastr) toastr.info(checked ? "말풍선 비용 배지를 표시합니다." : "말풍선 비용 배지를 숨겼습니다. (비용 추적은 계속 동작)");
    });

    const applyDisplayUnitChecks = (changedEl) => {
        const $krw = extModal.find("#gcost_ext_unit_krw");
        const $usd = extModal.find("#gcost_ext_unit_usd");
        const $jpy = extModal.find("#gcost_ext_unit_jpy");
        let useKrw = $krw.is(":checked");
        let useUsd = $usd.is(":checked");
        let useJpy = $jpy.is(":checked");
        if (!useKrw && !useUsd && !useJpy) {
            $(changedEl).prop("checked", true);
            useKrw = $krw.is(":checked");
            useUsd = $usd.is(":checked");
            useJpy = $jpy.is(":checked");
            if (window.toastr) toastr.info("원화, 달러, 엔화 중 최소 하나는 선택되어 있어야 해요.");
        }
        let mode = "both";
        if (useKrw && useUsd && useJpy) mode = "all";
        else if (useKrw && useUsd) mode = "both";
        else if (useKrw && useJpy) mode = "krw_jpy";
        else if (useUsd && useJpy) mode = "usd_jpy";
        else if (useKrw) mode = "krw";
        else if (useUsd) mode = "usd";
        else mode = "jpy";
        updateSettings({ displayMode: mode });
        syncDrawerToggles(getSettings());
        renderAllBadges();
    };

    extModal.find("#gcost_ext_unit_krw, #gcost_ext_unit_usd, #gcost_ext_unit_jpy").on("change", function () {
        applyDisplayUnitChecks(this);
    });

    extModal.find("#gcost_ext_enabled").on("change", function () {
        updateSettings({ enabled: $(this).is(":checked") });
        syncDrawerToggles(getSettings());
        renderAllBadges();
    });

    extModal.find(".gcost-theme-chip").on("click", function () {
        const rawTheme = String($(this).data("theme") || "auto");
        const nextTheme = (rawTheme === "dark" || rawTheme === "light") ? rawTheme : "auto";
        updateSettings({ theme: nextTheme });
        extModal.find(".gcost-theme-chip").removeClass("active");
        $(this).addClass("active");
    });

    extModal.find(".gcost-menu-chip").on("click", function () {
        const rawLoc = String($(this).data("menu") || "wand");
        const nextLoc = (rawLoc === "options" || rawLoc === "both") ? rawLoc : "wand";
        updateSettings({ menuLocation: nextLoc });
        extModal.find(".gcost-menu-chip").removeClass("active");
        $(this).addClass("active");
        injectChatMenuButtons();
        if (window.toastr) {
            const label = nextLoc === "wand" ? "마법봉 메뉴만" : (nextLoc === "options" ? "햄버거 메뉴만" : "마법봉 · 햄버거 둘 다");
            toastr.info(`진입 메뉴 버튼을 '${label}' 표시하도록 변경했습니다.`);
        }
    });

    extModal.find("#gcost_ext_notify_miss").on("change", function () {
        const checked = $(this).is(":checked");
        updateSettings({ notifyCacheMiss: checked });
        if (window.toastr) toastr.info(checked ? "캐시 풀 미스(0%) 실시간 알림을 켰습니다." : "캐시 풀 미스 알림을 껐습니다.");
    });

    const refreshOpenLiveCard = () => {
        const $live = $(".gcost-live-inner");
        if ($live.length) {
            const curSeg = String($live.find(".gcost-live-seg-btn.active").data("seg") || "logs");
            const curFilter = String($live.find(".gcost-log-filters .gcost-filter-chip.active").data("filter") || "all");
            const curLimit = parseInt($live.find(".gcost-live-seg-wrap").attr("data-log-limit"), 10) || 8;
            $live.html(buildLiveStatsHtml(curFilter, curLimit, curSeg));
            syncDarkThemeInputs($live[0], resolveEffectiveDarkTheme(getSettings()));
        }
    };

    extModal.find(".gcost-walert-chip").on("click", function () {
        const rawMode = String($(this).data("walert") || "10");
        const nextMode = ["off", "10", "5", "custom"].includes(rawMode) ? rawMode : "10";
        updateSettings({ walletAlertMode: nextMode });
        extModal.find(".gcost-walert-chip").removeClass("active");
        $(this).addClass("active");
        extModal.find(".gcost-walert-custom-wrap").toggle(nextMode === "custom");
        refreshOpenLiveCard();
        if (window.toastr) {
            const msg = nextMode === "off"
                ? "크레딧 지갑 소진 임박 알림을 껐습니다."
                : (nextMode === "custom"
                    ? `크레딧 지갑 임박 알림을 커스텀(${getWalletAlertThresholdPct(getSettings())}% 이하)으로 설정했습니다.`
                    : `크레딧 지갑 임박 알림을 ${nextMode}% 이하로 설정했습니다.`);
            toastr.info(msg);
        }
    });

    extModal.find("#gcost_ext_wallet_alert_pct").on("change", function () {
        const str = String($(this).val() ?? "").trim();
        const raw = str === "" ? NaN : Number(str);
        const nextPct = Number.isFinite(raw) ? Math.min(99, Math.max(1, Math.round(raw))) : 15;
        $(this).val(nextPct);
        updateSettings({ walletAlertMode: "custom", walletAlertCustomPct: nextPct });
        refreshOpenLiveCard();
        if (window.toastr) toastr.info(`커스텀 지갑 임박 알림 기준을 ${nextPct}% 이하로 저장했습니다.`);
    });

    extModal.find(".gcost-wexp-chip").on("click", function () {
        const rawDays = String($(this).data("wexp") || "7");
        const nextDays = ["off", "7", "3"].includes(rawDays) ? rawDays : "7";
        updateSettings({ walletExpiryAlertDays: nextDays });
        extModal.find(".gcost-wexp-chip").removeClass("active");
        $(this).addClass("active");
        if (window.toastr) {
            toastr.info(nextDays === "off"
                ? "크레딧 만료 임박 알림을 껐습니다."
                : `크레딧 만료 임박 알림을 만료 ${nextDays}일 전으로 설정했습니다.`);
        }
    });

    extModal.find(".gcost-tier-alert-chip").on("click", function () {
        const rawPct = String($(this).data("tier-alert") || "off");
        const nextPct = ["off", "80", "90"].includes(rawPct) ? rawPct : "off";
        updateSettings({ tierAlertPct: nextPct });
        extModal.find(".gcost-tier-alert-chip").removeClass("active");
        $(this).addClass("active");
        if (window.toastr) {
            toastr.info(nextPct === "off"
                ? "장문 단가 진입 임박 알림을 껐습니다."
                : `장문 단가 진입 임박 알림을 ${nextPct}% 이상으로 설정했습니다.`);
        }
    });

    extModal.find("#gcost_ext_long_chat_toast").on("change", function () {
        const rawStr = String($(this).val() ?? "").trim();
        const raw = rawStr === "" ? NaN : Number(rawStr);
        const nextVal = Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 80;
        $(this).val(nextVal);
        updateSettings({ longChatToastThreshold: nextVal });
        if (window.toastr) {
            toastr.info(nextVal === 0 ? "장기 채팅 계산 알림을 껐습니다." : `장기 채팅 계산 알림 기준을 ${nextVal}개 메시지로 저장했습니다.`);
        }
    });

    extModal.find("#gcost_ext_export_btn").on("click", () => {
        const ok = exportCostData({
            dailyStats: extModal.find("#gcost_bk_stats").is(":checked"),
            recentLogs: extModal.find("#gcost_bk_logs").is(":checked"),
            wallets: extModal.find("#gcost_bk_wallets").is(":checked"),
            customPresets: extModal.find("#gcost_bk_presets").is(":checked"),
            rateCurrency: extModal.find("#gcost_bk_rate").is(":checked"),
            budgetAlerts: extModal.find("#gcost_bk_budget").is(":checked"),
            calibration: extModal.find("#gcost_bk_calib").is(":checked"),
            appearance: extModal.find("#gcost_bk_appear").is(":checked"),
        });
        if (ok) {
            extModal.find("#gcost_ext_last_backup").text(getStorageHealthSummary().lastBackupLabel);
        }
    });
    extModal.find("#gcost_ext_import_btn").on("click", () => {
        triggerImportCostData((restoredSettingKeys = []) => {
            if (typeof onChanged === "function") onChanged(true, restoredSettingKeys);
        });
    });

    extModal.find("#gcost_ext_open_diag_btn").on("click", () => {
        openDiagnosticModal();
    });

    extModal.find("#gcost_ext_prune_old").on("click", () => {
        const prevStatsRead = readRawStorage(STATS_STORAGE_KEY);
        if (!prevStatsRead.ok) {
            if (window.toastr) toastr.error("기존 일별 통계 데이터를 읽지 못해 안전을 위해 정리를 중단했습니다.");
            return;
        }
        const parsedStats = parseJsonStorageStrict(prevStatsRead.value, "object");
        if (!parsedStats.ok) {
            preserveCorruptStorageRaw(STATS_STORAGE_KEY, prevStatsRead.value);
            if (window.toastr) toastr.error("기존 일별 통계 데이터가 손상되어 안전을 위해 정리를 중단했습니다.");
            return;
        }
        const stats = parsedStats.value;
        const cutoff = getDateKeyOffset(90);
        const oldKeys = Object.keys(stats).filter(dk => /^\d{4}-\d{2}-\d{2}$/.test(dk) && dk < cutoff);
        if (oldKeys.length === 0) {
            if (window.toastr) toastr.info("90일 이전의 오래된 일별 통계가 없어요.");
            return;
        }
        if (!confirm(`${cutoff} 이전의 오래된 일별 통계 ${oldKeys.length}일 치를 정리할까요?\n(최근 90일 통계와 크레딧 지갑은 유지됩니다.)`)) return;
        oldKeys.forEach(k => delete stats[k]);
        if (!saveDailyStats(stats)) return;
        clearSyncIdbState();
        if (typeof onChanged === "function") onChanged();
        if (window.toastr) toastr.success(`90일 이전 일별 통계 ${oldKeys.length}일 치를 정리했습니다.`);
    });

    extModal.find("#gcost_ext_reset_today").on("click", () => {
        if (!confirm("오늘의 지출 기록을 초기화할까요?")) return;
        const todayKey = getTodayKey();
        const prevStatsRead = readRawStorage(STATS_STORAGE_KEY);
        const prevLogsRead = readRawStorage(RECENT_LOGS_KEY);
        if (!prevStatsRead.ok || !prevLogsRead.ok) {
            const failedLabel = !prevStatsRead.ok ? "일별 통계" : "최근 로그";
            if (window.toastr) toastr.error(`기존 ${failedLabel} 데이터를 읽지 못해 안전을 위해 오늘 초기화를 중단했습니다.`);
            return;
        }
        const parsedStats = parseJsonStorageStrict(prevStatsRead.value, "object");
        const parsedLogs = parseJsonStorageStrict(prevLogsRead.value, "array");
        if (!parsedStats.ok || !parsedLogs.ok) {
            if (!parsedStats.ok) preserveCorruptStorageRaw(STATS_STORAGE_KEY, prevStatsRead.value);
            if (!parsedLogs.ok) preserveCorruptStorageRaw(RECENT_LOGS_KEY, prevLogsRead.value);
            if (window.toastr) toastr.error("기존 저장 데이터가 손상되어 안전을 위해 오늘 초기화를 중단했습니다.");
            return;
        }
        const stats = parsedStats.value;
        delete stats[todayKey];
        if (!saveDailyStats(stats)) return;
        const logs = parsedLogs.value;
        let logsChanged = false;
        for (const l of logs) {
            if (l && l.date === todayKey && !l.statsDetached) {
                l.statsDetached = true;
                logsChanged = true;
            }
        }
        if (logsChanged && !saveRecentLogs(logs)) {
            restoreRawStorage(STATS_STORAGE_KEY, prevStatsRead);
            return;
        }
        clearSyncIdbState();
        notifiedBudgetFlags.clear();
        if (typeof onChanged === "function") onChanged();
        if (window.toastr) toastr.info("오늘 지출 기록을 초기화했습니다.");
    });

    extModal.find("#gcost_ext_reset_all").on("click", () => {
        if (!confirm("모든 날짜의 지출 기록과 호출 로그를 완전히 삭제할까요? (등록된 크레딧 지갑은 유지됩니다)")) return;
        localStorage.removeItem(STATS_STORAGE_KEY);
        localStorage.removeItem(RECENT_LOGS_KEY);
        clearSyncIdbState();
        notifiedBudgetFlags.clear();
        if (typeof onChanged === "function") onChanged();
        if (window.toastr) toastr.info("전체 지출 기록과 로그를 초기화했습니다.");
    });
}

function getConnectionSummaryData(settings) {
    const snap = loadLastConnectionSnapshot();
    const liveConn = detectCurrentStConnection("", null, settings, false);
    const walletsData = loadWallets();
    const activeWalletRes = resolveTargetWalletWithReason(walletsData, liveConn.reqSource || "");
    const activeWallet = activeWalletRes.wallet;
    const activePresetObj = findPresetByKey(settings.preset, settings);
    const activeModelKey = snap?.modelKey || settings.preset;
    const isGeminiActive = isGeminiPresetKey(activeModelKey);
    const isCustomActive = activeModelKey === "custom" || Boolean(findPresetByKey(activeModelKey, settings)?.isCustom);
    const activeTierState = getEstimateTierState(settings, isCustomActive, isGeminiActive, activeWallet);
    const proxyMult = activeTierState.proxyMult;

    const provider = snap?.provider === "중계 · 프록시" ? "프록시" : (snap?.provider || liveConn.provider);
    const rawRegion = (!isGeminiActive || isCustomActive || activeTierState.isFlex)
        ? ""
        : (settings.vertexRegionalMarkup ? "리전 +10%" : (snap?.regionLabel === "비글로벌 (+10%)" ? "리전 +10%" : (snap?.regionLabel || liveConn.regionLabel)));

    let tierBadgeHtml = `<span class="gcost-conn-pill">Standard</span>`;
    let noteText = snap ? "직전 메인 호출 기준 · 정가 적용" : "호출 대기 중 · 기본 프리셋 적용";
    if (!isGeminiActive) {
        tierBadgeHtml = `<span class="gcost-conn-pill">${isCustomActive ? "커스텀" : "타사 · 기본"}</span>`;
        noteText = snap ? "직전 메인 호출 기준 · 타사/커스텀 단가 적용" : "타사/커스텀 프리셋 단가 적용";
    } else if (settings.serviceTierMode === "flex") {
        tierBadgeHtml = `<span class="gcost-conn-pill flex">Flex -50%</span>`;
        noteText = "Flex 50% 할인 수동 고정 (AI Studio · OpenRouter 등 · Vertex 미지원)";
    } else if (settings.serviceTierMode === "standard") {
        tierBadgeHtml = `<span class="gcost-conn-pill">Standard</span>`;
        noteText = "Standard 정가 수동 고정";
    } else if (snap?.flexStatus === "verified") {
        tierBadgeHtml = `<span class="gcost-conn-pill flex verified">Flex ✓</span>`;
        noteText = "서버 응답으로 Flex 50% 할인 실측 확인됨";
    } else if (snap?.flexStatus === "requested") {
        tierBadgeHtml = `<span class="gcost-conn-pill flex">Flex (요청)</span>`;
        noteText = "요청 기준 50% 적용 · 중계/:floor는 콘솔 1회 확인 권장";
    } else if (snap?.flexStatus === "rejected") {
        tierBadgeHtml = `<span class="gcost-conn-pill warn">Flex 미적용</span>`;
        noteText = "Flex를 요청했으나 서버가 정가(Standard)로 처리함";
    }

    const regionPillHtml = rawRegion
        ? `<span class="gcost-conn-pill ${settings.vertexRegionalMarkup ? "region" : ""}">${escapeHtml(rawRegion)}</span>`
        : "";
    const proxyPillHtml = proxyMult !== 1
        ? `<span class="gcost-conn-pill region">중계 ×${proxyMult}</span>`
        : "";
    const conservativePct = settings.conservativeMode ? normalizeConservativeMarginPct(settings.conservativeMarginPct) : 0;
    const conservativePillHtml = conservativePct > 0
        ? `<span class="gcost-conn-pill region">보수적 +${conservativePct}%</span>`
        : "";
    const modelLabel = snap?.modelLabel
        || (settings.preset === "custom" ? (settings.customName?.trim() || "직접 입력") : (activePresetObj?.shortLabel || "기본"));
    const pricingSrc = findPresetByKey(snap?.modelKey, settings)
        || findPresetByKey(activeModelKey, settings)
        || settings;
    const mult = activeTierState.effectiveMult;
    const inRate = (pricingSrc.inBase ?? settings.inBase ?? 0) * mult;
    const cacheRate = (pricingSrc.cacheBase ?? settings.cacheBase ?? 0) * mult;
    const outRate = (pricingSrc.outBase ?? settings.outBase ?? 0) * mult;

    const activeWalletLabel = activeWallet
        ? `${activeWallet.name} (${formatWalletAmount(activeWallet.balance, activeWallet.currency)})`
        : "";
    const activeWalletProv = activeWallet ? resolveWalletProviderLabel(activeWallet) : "";

    return {
        snap,
        provider,
        rawRegion,
        modelLabel,
        proxyMult,
        activeWalletLabel,
        activeWalletProv,
        regionPillHtml: `${regionPillHtml}${proxyPillHtml}${conservativePillHtml}`,
        tierBadgeHtml,
        inRate,
        cacheRate,
        outRate,
        noteText: [
            proxyMult !== 1 ? `중계 배수 ×${proxyMult} 적용 중` : "",
            conservativePct > 0 ? `보수적 계산 +${conservativePct}% 적용 중` : "",
            noteText,
        ].filter(Boolean).join(" · "),
        isWarn: isGeminiActive && (settings.serviceTierMode || "auto") === "auto" && snap?.flexStatus === "rejected",
    };
}

function buildConnectionPopoverHtml(connData) {
    const priceText = `${formatUsdRate(connData.inRate)} / ${formatUsdRate(connData.cacheRate)} / ${formatUsdRate(connData.outRate)}`;
    const walletRowHtml = connData.activeWalletLabel ? `
            <div class="gcost-conn-pop-row">
                <span class="gcost-conn-pop-k">차감 지갑</span>
                <span class="gcost-conn-pop-v">${connData.activeWalletProv ? `<span class="gcost-wallet-prov-badge">${escapeHtml(connData.activeWalletProv)}</span> ` : ""}${escapeHtml(connData.activeWalletLabel)}</span>
            </div>` : "";
    return `
        <div id="gcost_conn_bar" class="gcost-conn-popover gcost-hidden" role="dialog" aria-label="현재 연결 및 단가 상태">
            <div class="gcost-conn-pop-row">
                <span class="gcost-conn-pop-k">연결 · 모델</span>
                <span class="gcost-conn-pop-v">${escapeHtml(connData.provider)} · ${escapeHtml(connData.modelLabel)}</span>
            </div>
            ${walletRowHtml}
            <div class="gcost-conn-pop-row">
                <span class="gcost-conn-pop-k">적용 티어</span>
                <span class="gcost-conn-pop-pills">${connData.regionPillHtml}${connData.tierBadgeHtml}</span>
            </div>
            <div class="gcost-conn-pop-row">
                <span class="gcost-conn-pop-k">단가 (1M USD)</span>
                <span class="gcost-conn-price">${priceText}</span>
            </div>
            <div class="gcost-conn-pop-note">${escapeHtml(connData.noteText)} · 변경은 [비용 설정] 탭</div>
        </div>
    `;
}

function renderCombinedModal(settings, result, defaultTab, upToIndex = null, basePromptInfo = null, cacheRateInfo = null, opts = {}) {
    // [v3.6.1 QA R1/N1/N2/N3] silent 재렌더 시 미저장 입력·세그먼트·접이식 상태 보존 (스크롤·포커스는 동일 탭일 때만)
    const $prevOverlay = $(".gcost-modal-overlay").has(".gcost-main-modal").first();
    const prevActiveTab = $prevOverlay.length ? String($prevOverlay.find(".gcost-tab-btn.active").data("tab") || "") : "";
    const prevFocusBeforeModal = $prevOverlay.length
        ? ($prevOverlay.data("gcostPrevFocus") || null)
        : (document.activeElement && typeof document.activeElement.focus === "function" ? document.activeElement : null);
    const isSilentRerender = Boolean(opts?.silent && $prevOverlay.length);
    const isSameTab = prevActiveTab === defaultTab;
    const shouldPreserveDrafts = isSilentRerender && defaultTab !== "chat";
    let prevState = null;
    if (isSilentRerender) {
        const prevBodyEl = $prevOverlay.find(".gcost-main-modal > .gcost-modal-body")[0];
        const activeEl = document.activeElement;
        const activeFocusId = (isSameTab && activeEl && $prevOverlay[0]?.contains(activeEl) && activeEl.id) ? activeEl.id : "";
        const $addForm = $prevOverlay.find("#gcost_w_add_form");
        const walletAddOpen = opts?.resetWalletForm ? false : ($addForm.length > 0 && $addForm.css("display") !== "none");
        let walletEditDraft = null;
        if (shouldPreserveDrafts && !opts?.resetWalletEdit) {
            const $openEdit = $prevOverlay.find(".gcost-wallet-edit-box").filter(function () {
                return $(this).css("display") !== "none";
            }).first();
            if ($openEdit.length) {
                walletEditDraft = {
                    id: String($openEdit.attr("data-wallet-edit-id") || ""),
                    name: $openEdit.find(".gcost-we-name").val(),
                    provider: $openEdit.find(".gcost-we-provider").val(),
                    keys: $openEdit.find(".gcost-we-keys").val(),
                    expires: $openEdit.find(".gcost-we-expires").val(),
                    mult: $openEdit.find(".gcost-we-mult").val(),
                    plat: String($openEdit.find(".gcost-we-plat-pills").attr("data-plat-value") || ""),
                };
            }
        }
        prevState = {
            sameTab: isSameTab,
            scrollTop: (isSameTab && prevBodyEl) ? prevBodyEl.scrollTop : 0,
            activeFocusId,
            restoreFocusSelector: String(opts?.restoreFocusSelector || ""),
            liveSeg: String($prevOverlay.find(".gcost-live-seg-btn.active").data("seg") || "logs"),
            logFilter: String($prevOverlay.find(".gcost-log-filters .gcost-filter-chip.active").data("filter") || "all"),
            logLimit: parseInt($prevOverlay.find(".gcost-live-seg-wrap").attr("data-log-limit"), 10) || 8,
            calibOpen: $prevOverlay.find("#gcost_calib_details").prop("open") === true,
            rateTab: String($prevOverlay.find(".gcost-rate-tab-btn[data-rate-tab].active").data("rate-tab") || "usd"),
            walletAddOpen,
            walletAddDraft: walletAddOpen ? {
                name: $prevOverlay.find("#gcost_w_name").val(),
                currency: $prevOverlay.find("#gcost_w_currency").val(),
                amount: $prevOverlay.find("#gcost_w_amount").val(),
                expires: $prevOverlay.find("#gcost_w_expires").val(),
                profile: $prevOverlay.find("#gcost_w_profile").val(),
            } : null,
            walletEditDraft,
            budgetCur: String($prevOverlay.find(".gcost-budget-cur-btn.active").data("bcur") || getBudgetCurrency(settings)).toUpperCase(),
            budgetDrafts: shouldPreserveDrafts ? ($prevOverlay.data("gcostBudgetDrafts") || null) : null,
            dirty: shouldPreserveDrafts ? {
                exchangeRate: $prevOverlay.find("#gcost_modal_exchange_rate").val(),
                jpyRate: $prevOverlay.find("#gcost_modal_jpy_rate").val(),
                preset: opts?.resetPresetDraft ? null : $prevOverlay.find("#gcost_modal_preset").val(),
                customName: $prevOverlay.find("#gcost_modal_custom_name").val(),
                customKeywords: $prevOverlay.find("#gcost_modal_custom_keywords").val(),
                inBase: $prevOverlay.find("#gcost_modal_in_base").val(),
                cacheBase: $prevOverlay.find("#gcost_modal_cache_base").val(),
                outBase: $prevOverlay.find("#gcost_modal_out_base").val(),
                proxySelect: $prevOverlay.find("#gcost_modal_proxy_select").val(),
                proxyMult: $prevOverlay.find("#gcost_modal_proxy_mult").val(),
                cacheRate: $prevOverlay.find("#gcost_modal_cache_rate").val(),
                autoCache: $prevOverlay.find("#gcost_modal_auto_cache_btn").hasClass("active"),
                basePrompt: $prevOverlay.find("#gcost_modal_base_prompt").val(),
                autoBase: $prevOverlay.find("#gcost_modal_auto_base_btn").hasClass("active"),
                dailyBudget: $prevOverlay.find("#gcost_modal_daily_budget").val(),
                monthlyBudget: $prevOverlay.find("#gcost_modal_monthly_budget").val(),
            } : null,
        };
        const restoredKeys = Array.isArray(opts?.restoredSettingKeys) ? new Set(opts.restoredSettingKeys) : null;
        if (restoredKeys && restoredKeys.size > 0) {
            if (prevState.dirty) {
                if (restoredKeys.has("exchangeRate")) prevState.dirty.exchangeRate = undefined;
                if (restoredKeys.has("jpyExchangeRate100")) prevState.dirty.jpyRate = undefined;
                if (restoredKeys.has("proxyRateMultiplier")) {
                    prevState.dirty.proxySelect = undefined;
                    prevState.dirty.proxyMult = undefined;
                }
                if (restoredKeys.has("autoCacheRate") || restoredKeys.has("cacheRate")) {
                    prevState.dirty.autoCache = true;
                    prevState.dirty.cacheRate = undefined;
                }
                if (restoredKeys.has("autoBasePrompt") || restoredKeys.has("basePromptTokens")) {
                    prevState.dirty.autoBase = true;
                    prevState.dirty.basePrompt = undefined;
                }
            }
            const budgetKeys = ["budgetCurrency", "dailyBudgetKrw", "monthlyBudgetKrw", "dailyBudgetUsd", "monthlyBudgetUsd", "dailyBudgetJpy", "monthlyBudgetJpy"];
            if (budgetKeys.some(k => restoredKeys.has(k))) {
                prevState.budgetCur = getBudgetCurrency(settings);
                prevState.budgetDrafts = null;
                if (prevState.dirty) {
                    prevState.dirty.dailyBudget = undefined;
                    prevState.dirty.monthlyBudget = undefined;
                }
            }
        }
    }

    $(".gcost-modal-overlay").remove();

    const isChatTab = defaultTab === "chat";
    const isLiveTab = defaultTab === "live";
    const isCacheTab = defaultTab === "cache";
    const isSetTab = defaultTab === "settings";

    let currentChatResult = result;
    let chatLoadPromise = null;
    const ensureChatResultLoaded = async () => {
        if (currentChatResult) return currentChatResult;
        if (typeof opts?.lazyChatLoader !== "function") return null;
        if (!chatLoadPromise) {
            chatLoadPromise = Promise.resolve(opts.lazyChatLoader()).then((loaded) => {
                if (loaded) currentChatResult = loaded;
                return currentChatResult;
            }).finally(() => {
                chatLoadPromise = null;
            });
        }
        return chatLoadPromise;
    };

    const customLabel = (settings.customName || "").trim() || "직접 입력";
    const activePresetObj = findPresetByKey(settings.preset, settings);
    const activeShort = settings.preset === "custom"
        ? customLabel
        : (activePresetObj?.shortLabel || "직접 입력");
    let rangePill = "실시간 추적";
    if (currentChatResult) {
        rangePill = currentChatResult.maxIdx === chat.length - 1
            ? `전체 · AI ${currentChatResult.aiTurnCount}턴`
            : `#${currentChatResult.maxIdx}까지 · AI ${currentChatResult.aiTurnCount}턴`;
    } else if (chat && chat.length > 0) {
        const fastMaxIdx = (upToIndex !== null && upToIndex >= 0 && upToIndex < chat.length) ? upToIndex : chat.length - 1;
        let fastAiCount = 0;
        for (let i = 0; i <= fastMaxIdx; i++) {
            const m = chat[i];
            if (m && !m.is_system && !m.is_user) fastAiCount += 1;
        }
        rangePill = fastMaxIdx === chat.length - 1
            ? `전체 · AI ${fastAiCount}턴`
            : `#${fastMaxIdx}까지 · AI ${fastAiCount}턴`;
    }

    let lazyOtherCompareRenderer = null;
    const buildChatTabHtml = (preloadedWallets = null) => {
        const result = currentChatResult;
        if (!result) return `<div class="gcost-empty-msg">현재 열려 있는 채팅 메시지가 없습니다.</div>`;

        // 타사 모델은 기본 접힘, 사용자가 선택했거나 직전 호출에서 감지된 타사 모델 1개만 맨 위에 자동 노출
        const lastSnapForCompare = loadLastConnectionSnapshot();
        const pinnedOtherKey = (PRESETS[settings.preset]?.group === "other")
            ? settings.preset
            : ((settings.autoModelPricing && lastSnapForCompare?.modelKey && PRESETS[lastSnapForCompare.modelKey]?.group === "other")
                ? lastSnapForCompare.modelKey
                : "");

        const primaryEntries = Object.entries(PRESETS)
            .filter(([, preset]) => preset.group === "gemini")
            .map(([key, preset]) => {
                const eff = getEffectivePresetPricing(key, preset);
                return {
                    key,
                    label: eff.label || preset.label,
                    pricing: eff,
                    isGemini: true,
                    platforms: preset.platforms || "",
                    platformNote: preset.platformNote || "",
                    compareSubNote: preset.compareSubNote || "",
                };
            });

        if (pinnedOtherKey && PRESETS[pinnedOtherKey]) {
            const p = PRESETS[pinnedOtherKey];
            primaryEntries.unshift({
                key: pinnedOtherKey,
                label: p.label,
                pricing: p,
                isGemini: false,
                isPinnedOther: true,
            });
        }

        const otherCompareEntries = Object.entries(PRESETS)
            .filter(([key, preset]) => preset.group === "other" && key !== pinnedOtherKey)
            .map(([key, preset]) => ({
                key,
                label: preset.label,
                pricing: preset,
                isGemini: false,
            }));

        const savedCustoms = Array.isArray(settings.customPresets) ? settings.customPresets : [];
        savedCustoms.forEach(c => {
            primaryEntries.push({
                key: c.id,
                label: `${c.label} (커스텀)`,
                pricing: {
                    tierThreshold: c.tierThreshold ?? 200000,
                    inBase: c.inBase,
                    cacheBase: c.cacheBase,
                    outBase: c.outBase,
                    inHigh: c.inHigh ?? c.inBase,
                    cacheHigh: c.cacheHigh ?? c.cacheBase,
                    outHigh: c.outHigh ?? c.outBase,
                },
                isGemini: false,
            });
        });

        if (settings.preset === "custom") {
            primaryEntries.unshift({
                key: "custom",
                label: `${customLabel} (직접 입력)`,
                pricing: settings,
                isGemini: false,
            });
        }

        const activeGeminiPlatform = detectActiveGeminiPlatform(settings);
        const compareConn = detectCurrentStConnection("", null, settings, false);
        const compareWallet = resolveTargetWallet(
            (preloadedWallets && Array.isArray(preloadedWallets.items)) ? preloadedWallets : loadWallets(),
            compareConn.reqSource || ""
        );
        const geminiRowMult = getEstimateTierState(settings, false, true, compareWallet).effectiveMult;
        const otherRowMult = getEstimateTierState(settings, false, false, compareWallet).effectiveMult;
        const customRowMult = getEstimateTierState(settings, true, false, compareWallet).effectiveMult;

        const renderCompareRow = ({ key, label, pricing, isGemini, isPinnedOther, platforms, platformNote, compareSubNote }) => {
            const isCustomRow = key === "custom" || key.startsWith("custom_");
            const rowMult = isCustomRow ? customRowMult : (isGemini ? geminiRowMult : otherRowMult);
            let modelUsd = 0;
            result.turnRecords.forEach(t => {
                const { costUsd } = calcTurnCostUsd(
                    t.normalInput, t.cacheTokens, t.outTokens, t.thinkTokens, t.ctxInput || t.totalInput, pricing, rowMult, t.cacheWriteTokens || 0
                );
                modelUsd += costUsd;
            });
            const modelKrw = Math.round(modelUsd * settings.exchangeRate).toLocaleString();
            const isActiveRow = settings.preset === key || Boolean(isPinnedOther);
            const activeClass = isActiveRow ? "gcost-active-row" : "";
            const otherTag = isPinnedOther ? `<span class="gcost-other-pin-tag">타사</span>` : "";
            const platformParts = Array.isArray(platforms)
                ? platforms
                : String(platforms || "").split("/").map(s => s.trim()).filter(Boolean);
            const platformBadge = platformParts.length > 0
                ? `<span class="gcost-platform-badges" title="${escapeHtml(platformNote || "Google AI Studio 및 Vertex AI 지원")}">${platformParts.map(p => {
                    const pKey = p.toLowerCase();
                    const isHit = (pKey === "vertex" && activeGeminiPlatform === "vertex")
                        || (pKey === "ais" && activeGeminiPlatform === "ais");
                    return `<span class="gcost-platform-badge${isHit ? " is-active" : ""}">${escapeHtml(p)}</span>`;
                }).join("")}</span>`
                : "";
            const infoBtnHtml = compareSubNote
                ? `<span class="gcost-model-info-btn" tabindex="0" role="button" aria-label="${escapeHtml(label)} 안내" title="${escapeHtml(compareSubNote)}" data-info-title="${escapeHtml(label)}" data-info-note="${escapeHtml(compareSubNote)}">i</span>`
                : "";
            return `
                <div class="gcost-compare-row ${activeClass}">
                    <span class="gcost-model-name">${otherTag}<span class="gcost-model-label">${escapeHtml(label)}</span>${platformBadge}${infoBtnHtml}</span>
                    <span class="gcost-model-usd">$${modelUsd.toFixed(2)}</span>
                    <span class="gcost-model-krw">약 ${modelKrw}원</span>
                </div>
            `;
        };

        const compareRows = primaryEntries.map(renderCompareRow).join("");
        lazyOtherCompareRenderer = otherCompareEntries.length > 0
            ? () => otherCompareEntries.map(renderCompareRow).join("")
            : null;
        const otherCompareHtml = otherCompareEntries.length > 0 ? `
            <details class="gcost-other-models-details">
                <summary>타사 모델 비교 펼쳐보기 (${otherCompareEntries.length}종 · Claude · GPT · DeepSeek · GLM · MiMo · Gemma)</summary>
                <div class="gcost-compare-list gcost-other-compare-list" data-lazy-other="1"></div>
            </details>
        ` : "";

        const thisTurn = result.turnRecords.length > 0
            ? result.turnRecords[result.turnRecords.length - 1]
            : null;
        const thisTurnKrw = thisTurn ? Math.round(thisTurn.costKrw).toLocaleString() : "0";
        const thisTurnUsd = thisTurn ? thisTurn.costUsd.toFixed(2) : "0.00";
        const thisTurnOut = thisTurn ? (thisTurn.outTokens + (thisTurn.thinkTokens || 0)).toLocaleString() : "0";
        const thisTurnTitle = thisTurn ? `이번 턴 (#${thisTurn.index})` : "이번 턴 예상";

        // [v3.7.3] 장문 단가 구간(200k · 272k · 100k) 진입 사전 안내 및 구간별 1턴 예상 비용
        let tierWarnHtml = "";
        let lastMeasuredTurn = null;
        for (let i = result.turnRecords.length - 1; i >= 0; i--) {
            const t = result.turnRecords[i];
            if (t?.hasMeasured) {
                lastMeasuredTurn = t;
                break;
            }
        }
        const tierMeasuredPreset = lastMeasuredTurn?.modelKey ? findPresetByKey(lastMeasuredTurn.modelKey, settings) : null;
        // [v3.7.3 QA-A] 최신 실측 모델이 단일 구간이면 선택 프리셋으로 폴백하지 않고 숨김 유지
        const suppressForSingleTierMeasured = Boolean(tierMeasuredPreset && !hasHigherTierPricing(tierMeasuredPreset));
        const useMeasuredTier = Boolean(tierMeasuredPreset && hasHigherTierPricing(tierMeasuredPreset));
        const tierTargetPricing = useMeasuredTier ? tierMeasuredPreset : settings;
        const tierTargetIsGemini = useMeasuredTier
            ? isGeminiPresetKey(lastMeasuredTurn.modelKey)
            : isGeminiPresetKey(settings.preset);
        const tierTargetMult = getEstimateTierState(settings, !useMeasuredTier && settings.preset === "custom", tierTargetIsGemini, compareWallet).effectiveMult;

        // [v3.7.3 QA-B / R1 / R2] 실측 턴이 있으면 최근 실측 입력(ctxInput)으로 현재 적용 여부를 판정하고,
        // 이후 사용자 입력·마지막 출력·미측정 AI 출력을 순서대로 합산한 값을 다음 턴 예상으로 분리
        let tierCurrentInput = result.runningContext;
        let tierNextInput = result.runningContext;
        if (lastMeasuredTurn && Number(result.latestMeasuredInput) > 0) {
            tierCurrentInput = Math.round(Number(result.latestMeasuredInput));
            tierNextInput = Math.round(Number(result.latestMeasuredNextContext) || tierCurrentInput);
        }

        const tierNotice = suppressForSingleTierMeasured
            ? null
            : computeLongContextTierNotice(
                tierCurrentInput,
                result.nextAvgOut,
                settings,
                tierTargetPricing,
                tierTargetMult,
                {
                    nextTokens: tierNextInput,
                    isMeasured: useMeasuredTier,
                    modelLabel: useMeasuredTier ? (tierMeasuredPreset.shortLabel || tierMeasuredPreset.label || lastMeasuredTurn.modelLabel) : activeShort,
                }
            );
        if (tierNotice && tierNotice.currentTokens > 0) {
            const baseKrwText = `약 ${Math.round(tierNotice.baseTurnKrw).toLocaleString()}원`;
            const highKrwText = `약 ${Math.round(tierNotice.highTurnKrw).toLocaleString()}원`;
            const pctBoost = tierNotice.diffPct > 0 ? ` (+${tierNotice.diffPct}%)` : "";
            const legacyNote = result.latestMeasuredContinueUncertain ? " · 구형 이어쓰기 출력 미분리" : "";
            const basisMeta = `${escapeHtml(tierNotice.modelLabel)} · ${tierNotice.basisLabel}${legacyNote}`;
            if (tierNotice.status === "entered") {
                tierWarnHtml = `
                    <div class="gcost-tier-warn over">
                        <div>장문 구간(${fmtK(tierNotice.threshold)}+) 적용 중 · 최근 입력 ${fmtK(tierNotice.currentTokens)}t</div>
                        <div class="gcost-tier-warn-sub">장문 1턴 예상 ${highKrwText} (기본 구간 대비${pctBoost}) · ${basisMeta}</div>
                    </div>
                `;
            } else if (tierNotice.willEnterNextTurn) {
                const curFmt = fmtK(tierNotice.currentTokens);
                const nxtFmt = fmtK(tierNotice.nextTokens);
                const sameK = curFmt === nxtFmt && tierNotice.nextTokens !== tierNotice.currentTokens;
                const curTxt = sameK ? `${tierNotice.currentTokens.toLocaleString()}t` : `${curFmt}t`;
                const nxtTxt = sameK ? `${tierNotice.nextTokens.toLocaleString()}t` : `${nxtFmt}t`;
                tierWarnHtml = `
                    <div class="gcost-tier-warn">
                        <div>다음 턴부터 장문 구간(${fmtK(tierNotice.threshold)}+) 진입 예상 · 직전 ${curTxt} → 다음 약 ${nxtTxt}</div>
                        <div class="gcost-tier-warn-sub">경계(${fmtK(tierNotice.threshold)}) 기준 1턴 예상 ${baseKrwText} → ${highKrwText}${pctBoost} · ${basisMeta}</div>
                    </div>
                `;
            } else if (tierNotice.status === "imminent") {
                tierWarnHtml = `
                    <div class="gcost-tier-warn">
                        <div>장문 구간(${fmtK(tierNotice.threshold)}) 진입 임박 · 약 ${fmtK(tierNotice.remainingTokens)}t 남음 (${tierNotice.pct}%)</div>
                        <div class="gcost-tier-warn-sub">경계(${fmtK(tierNotice.threshold)}) 기준 1턴 예상 ${baseKrwText} → ${highKrwText}${pctBoost} · ${basisMeta}</div>
                    </div>
                `;
            } else {
                tierWarnHtml = `
                    <div class="gcost-tier-warn gcost-tier-guide">
                        <div>장문 구간(${fmtK(tierNotice.threshold)})까지 약 ${fmtK(tierNotice.remainingTokens)}t 남음 (${tierNotice.pct}%)</div>
                        <div class="gcost-tier-warn-sub">경계(${fmtK(tierNotice.threshold)}) 기준 1턴 예상 ${baseKrwText} → ${highKrwText}${pctBoost} · ${basisMeta}</div>
                    </div>
                `;
            }
        }

        const rerollSub = result.sumRerollCount > 0
            ? ` · 리롤+${result.sumRerollCount}(${Math.round(result.sumRerollKrw).toLocaleString()}원)`
            : ` · ${settings.exchangeRate.toLocaleString()}원`;

        const measuredNote = result.measuredTurnCount > 0
            ? ` · 실측 ${result.measuredTurnCount}턴 반영`
            : "";

        const thisTurnPrefix = thisTurn?.hasMeasured ? "" : "약 ";
        const thisThinkKrw = thisTurn?.thinkCostKrw || 0;
        const thisThinkPct = (thisTurn && thisTurn.costKrw > 0) ? Math.min(100, Math.round((thisThinkKrw / thisTurn.costKrw) * 100)) : 0;
        const sumThinkKrw = result.sumThinkKrw || 0;
        const sumThinkPct = result.sumKrw > 0 ? Math.min(100, Math.round((sumThinkKrw / result.sumKrw) * 100)) : 0;
        const chatThinkInsightHtml = (result.sumThink > 0 || (thisTurn?.thinkTokens || 0) > 0) ? `
            <div class="gcost-insight-bar">
                <span class="gcost-insight-label">추론(생각) 비용 비중 <strong>${sumThinkPct}%</strong></span>
                <span class="gcost-insight-note">이번 턴 약 ${Math.round(thisThinkKrw).toLocaleString()}원(${thisThinkPct}%) · 누적 약 ${Math.round(sumThinkKrw).toLocaleString()}원</span>
            </div>
        ` : "";

        const showJpyCard = ["jpy", "krw_jpy", "usd_jpy", "all"].includes(settings.displayMode || "both");
        const cardJpyRate100 = getJpyRate100(settings);
        const thisTurnJpyPart = showJpyCard ? ` · ${fmtJpy(krwToJpy(thisTurn ? thisTurn.costKrw : 0, cardJpyRate100))}` : "";
        const sumJpyPart = showJpyCard ? ` · ${fmtJpy(krwToJpy(result.sumKrw, cardJpyRate100))}` : "";
        const nextTurnJpyPart = showJpyCard ? ` (${fmtJpy(krwToJpy(result.nextTurnMissKrw, cardJpyRate100))})` : "";

        // [v3.8.0] 이번 응답은 왜 비쌌을까? — 현재 말풍선과 정확히 일치하는 최신 로그 기준 로컬 원인 분석
        // (특정 과거 메시지 조회 중이거나, 현재 말풍선에 비용 기록이 없거나 추정·무료·삭제된 경우 과거 기록으로 소급하지 않음)
        let costSpikeHtml = "";
        try {
            const curCid = String(getCurrentChatId() || "").trim();
            const isHistoricalView = upToIndex !== null && Array.isArray(chat) && upToIndex < chat.length - 1;
            const latestMsgCost = (thisTurn && Array.isArray(chat) && chat[thisTurn.index]?.extra?.gemini_cost)
                ? chat[thisTurn.index].extra.gemini_cost
                : null;
            const canCheckCurrentTurn = Boolean(
                curCid
                && !isHistoricalView
                && latestMsgCost
                && latestMsgCost.isEstimated === false
                && (Number(latestMsgCost.costUsd) || 0) > 0
            );
            if (canCheckCurrentTurn) {
                const recentAll = loadRecentLogs();
                const msgLogId = String(latestMsgCost.logId || latestMsgCost.id || "").trim();
                let matchedIdx = -1;
                if (msgLogId) {
                    matchedIdx = recentAll.findIndex(l =>
                        l && l.id === msgLogId && l.category === "main" && String(l.chatId || "").trim() === curCid
                    );
                } else {
                    const topRoomIdx = recentAll.findIndex(l =>
                        l && l.category === "main" && String(l.chatId || "").trim() === curCid
                    );
                    const topLog = topRoomIdx >= 0 ? recentAll[topRoomIdx] : null;
                    const msgModelId = String(latestMsgCost.modelKey || latestMsgCost.modelLabel || "").trim().toLowerCase();
                    const topModelId = topLog ? String(topLog.modelKey || topLog.modelLabel || "").trim().toLowerCase() : "";
                    if (
                        topLog
                        && topModelId && msgModelId && topModelId === msgModelId
                        && Math.abs((Number(topLog.costUsd) || 0) - (Number(latestMsgCost.costUsd) || 0)) < 1e-6
                        && (Number(topLog.totalInput) || 0) === (Number(latestMsgCost.totalInput) || 0)
                        && (Number(topLog.outTokens) || 0) === (Number(latestMsgCost.outTokens) || 0)
                    ) {
                        matchedIdx = topRoomIdx;
                    }
                }
                const targetLog = matchedIdx >= 0 ? recentAll[matchedIdx] : null;
                if (targetLog && targetLog.isEstimated === false && (Number(targetLog.costUsd) || 0) > 0) {
                    const spike = analyzeTurnCostSpike(targetLog, recentAll.slice(matchedIdx + 1));
                    if (spike) {
                        const rerollNote = (thisTurn?.rerollCount > 0 || spike.rerollCount > 0)
                            ? ` · 리롤 +${Math.max(thisTurn?.rerollCount || 0, spike.rerollCount)}회 별도`
                            : "";
                        costSpikeHtml = `
                            <div class="gcost-spike-card">
                                <div class="gcost-spike-head">
                                    <span>평소보다 <strong>+${spike.risePct}%</strong> 높았어요</span>
                                    <span class="gcost-spike-nums">중앙값 약 ${Math.round(spike.medianKrw).toLocaleString()}원 → 기준 약 ${Math.round(spike.curBaseKrw).toLocaleString()}원</span>
                                </div>
                                <div class="gcost-spike-reasons">주요 변화: <strong>${escapeHtml(spike.reasons.join(" · "))}</strong></div>
                                <div class="gcost-spike-meta">${escapeHtml(spike.scopeLabel)} ${escapeHtml(spike.modelLabel)} 직전 ${spike.sampleCount}턴 중앙값 기준${rerollNote} · 로컬 분석</div>
                            </div>
                        `;
                    }
                }
            }
        } catch { /* ignore */ }

        return `
            <div class="gcost-summary-cards gcost-cards-3">
                <div class="gcost-card gcost-card-highlight">
                    <div class="gcost-card-title">${thisTurnTitle}</div>
                    <div class="gcost-card-main">${thisTurnPrefix}${thisTurnKrw}원</div>
                    <div class="gcost-card-sub">$${thisTurnUsd}${thisTurnJpyPart} · 출력 ${thisTurnOut}t</div>
                </div>
                <div class="gcost-card">
                    <div class="gcost-card-title">누적 예상 (${activeShort})</div>
                    <div class="gcost-card-main">약 ${Math.round(result.sumKrw).toLocaleString()}원</div>
                    <div class="gcost-card-sub" title="환율 ${settings.exchangeRate.toLocaleString()}원${measuredNote}">$${result.sumUsd.toFixed(2)}${sumJpyPart}${rerollSub}</div>
                </div>
                <div class="gcost-card" title="캐시 적중 시 약 ${Math.round(result.nextTurnKrw).toLocaleString()}원 ($${result.nextTurnUsd.toFixed(2)}) / 캐시 0% 실패 시 약 ${Math.round(result.nextTurnMissKrw).toLocaleString()}원 ($${result.nextTurnMissUsd.toFixed(2)}) · 평균 출력 ${result.nextAvgOut.toLocaleString()}t">
                    <div class="gcost-card-title">다음 1턴 예상</div>
                    <div class="gcost-card-main">약 ${Math.round(result.nextTurnKrw).toLocaleString()}원</div>
                    <div class="gcost-card-sub">미적중 시 약 ${Math.round(result.nextTurnMissKrw).toLocaleString()}원${nextTurnJpyPart}</div>
                </div>
            </div>

            ${costSpikeHtml}
            ${tierWarnHtml}
            ${chatThinkInsightHtml}

            <div class="gcost-meta-grid">
                <div class="gcost-meta-item" title="${escapeHtml(basePromptInfo?.tooltip || `고정 프롬프트 ${(basePromptInfo?.tokens ?? settings.basePromptTokens).toLocaleString()}t (${basePromptInfo?.detail || "설정값"})`)}${result.contextCapped ? `\n최대 컨텍스트(${fmtK(result.maxContextLimit)}t) 상한 적용됨` : ""}">
                    <span class="gcost-meta-label">현재 컨텍스트</span>
                    <span class="gcost-meta-val">${fmtK(result.runningContext)}t${result.contextCapped ? " (상한)" : ""}</span>
                </div>
                <div class="gcost-meta-item">
                    <span class="gcost-meta-label">캐시 적중률</span>
                    <span class="gcost-meta-val">${settings.cacheRate}%</span>
                </div>
                <div class="gcost-meta-item">
                    <span class="gcost-meta-label">누적 입력 (일반/캐시)</span>
                    <span class="gcost-meta-val">${fmtK(result.sumNormalIn)} / ${fmtK(result.sumCacheIn)}</span>
                </div>
                <div class="gcost-meta-item">
                    <span class="gcost-meta-label">누적 출력 (본문/생각)</span>
                    <span class="gcost-meta-val">${fmtK(result.sumOut)} / ${fmtK(result.sumThink)}</span>
                </div>
            </div>

            <div class="gcost-compare-header">
                <span class="gcost-compare-title-wrap">
                    <span class="gcost-compare-title">모델별 비용 비교</span>
                    <button type="button" class="gcost-price-help" aria-label="모델별 기본 단가표 보기">?</button>
                </span>
                <span class="gcost-compare-note">이 작업은 AI를 호출하지 않아요</span>
            </div>
            <div class="gcost-compare-list">${compareRows}</div>
            ${otherCompareHtml}
        `;
    };

    let modalLogFilter = prevState?.logFilter || "all";
    let modalLogLimit = prevState?.logLimit || 8;
    let modalLiveSeg = prevState?.liveSeg || "logs";

    const renderedTabs = {
        chat: isChatTab,
        live: isLiveTab,
        cache: isCacheTab,
    };
    const initialWallets = loadWallets();
    const chatTabHtml = isChatTab ? buildChatTabHtml(initialWallets) : "";
    const liveTabHtml = isLiveTab ? buildLiveStatsHtml(modalLogFilter, modalLogLimit, modalLiveSeg, { wallets: initialWallets }) : "";
    const cacheTabHtml = isCacheTab ? buildCacheAnalysisHtml() : "";
    const settingsForRender = (opts?.keepCalibOpen || prevState?.calibOpen) ? { ...settings, _keepCalibOpen: true } : settings;
    const settingsTabHtml = buildModalSettingsHtml(settingsForRender, basePromptInfo, cacheRateInfo, { wallets: initialWallets });

    const errCount = loadErrorLogs().length;
    const gearErrClass = errCount > 0 ? "gcost-gear-btn has-error-dot" : "gcost-gear-btn";
    const gearTitle = errCount > 0
        ? `확장 설정 (감지된 오류 ${errCount}건 확인)`
        : "확장 설정 (배지 표시 · 메뉴 위치 · 오류 확인)";
    const connData = getConnectionSummaryData(settings);
    const connPopoverHtml = buildConnectionPopoverHtml(connData);
    const dotClass = connData.isWarn ? "gcost-conn-dot warn" : (connData.snap ? "gcost-conn-dot live" : "gcost-conn-dot");

    const modalHtml = $(`
        <div class="gcost-modal-overlay">
            <div class="gcost-modal gcost-main-modal" role="dialog" aria-modal="true" aria-label="Gemini 비용 계산기">
                <div class="gcost-modal-header">
                    <div class="gcost-modal-title-wrap">
                        <h3>Gemini 비용 계산기</h3>
                        <span class="gcost-pill-tag">${rangePill}</span>
                        <a href="${GCC_TUTORIAL_URL}" target="_blank" rel="noopener noreferrer" class="gcost-tutorial-link" title="공식 홈페이지에서 66단계 GCC 튜토리얼 확인하기 (새 창)">튜토리얼 확인하기</a>
                    </div>
                    <div class="gcost-modal-header-right">
                        <button type="button" id="gcost_toggle_conn_btn" class="gcost-conn-toggle-btn" title="현재 연결 상태 및 적용 단가 확인" aria-expanded="false">
                            <span class="${dotClass}"></span>
                            <span class="gcost-conn-trigger-label">${escapeHtml(connData.modelLabel)}</span>
                            ${connData.proxyMult !== 1 ? `<span class="gcost-conn-mult-chip">×${connData.proxyMult}</span>` : ""}
                            <span class="gcost-conn-caret">▾</span>
                        </button>
                        <button type="button" id="gcost_open_extset_btn" class="${gearErrClass}" title="${escapeHtml(gearTitle)}" aria-label="확장 설정"><i class="fa-solid fa-gear"></i></button>
                        <button type="button" class="gcost-modal-close" title="닫기" aria-label="닫기">✕</button>
                    </div>
                    ${connPopoverHtml}
                </div>

                <div class="gcost-tabs" role="tablist">
                    <button type="button" role="tab" aria-selected="${isChatTab ? "true" : "false"}" class="gcost-tab-btn ${isChatTab ? "active" : ""}" data-tab="chat">현재 채팅</button>
                    <button type="button" role="tab" aria-selected="${isLiveTab ? "true" : "false"}" class="gcost-tab-btn ${isLiveTab ? "active" : ""}" data-tab="live">전체 내역</button>
                    <button type="button" role="tab" aria-selected="${isCacheTab ? "true" : "false"}" class="gcost-tab-btn ${isCacheTab ? "active" : ""}" data-tab="cache">캐싱 분석</button>
                    <button type="button" role="tab" aria-selected="${isSetTab ? "true" : "false"}" class="gcost-tab-btn ${isSetTab ? "active" : ""}" data-tab="settings">비용 설정</button>
                </div>

                <div class="gcost-modal-body">
                    <div class="gcost-tab-panel ${isChatTab ? "active" : ""}" data-panel="chat">
                        <div class="gcost-tab-intro-row">
                            <div class="gcost-tab-desc">지금 열려 있는 이 채팅방의 예상·실측 비용과 모델별 비교를 계산해 드려요.</div>
                            ${(currentChatResult || (chat && chat.length > 0)) ? `<button type="button" id="gcost_apply_badges_btn" class="gcost-btn gcost-btn-primary gcost-btn-xs">배지 일괄 적용</button>` : ""}
                        </div>
                        <div class="gcost-chat-inner">${chatTabHtml}</div>
                    </div>
                    <div class="gcost-tab-panel ${isLiveTab ? "active" : ""}" data-panel="live">
                        <div class="gcost-tab-desc">메인 채팅과 모델·확장·부가기능을 포함한 실리태번 전체의 날짜별·월별 지출과 크레딧 잔액을 보여드려요.</div>
                        <div class="gcost-live-inner">${liveTabHtml}</div>
                    </div>
                    <div class="gcost-tab-panel ${isCacheTab ? "active" : ""}" data-panel="cache">
                        <div class="gcost-tab-desc">실측 메인 호출 기록을 바탕으로 호출 간격별 캐시 적중률과 절약 금액을 분석해 드려요.<br />캐싱을 전문적으로 분석하는 딸깍 확장도 있어요. 깡통 사이트에서 확인해주세요.</div>
                        <div class="gcost-cache-inner">${cacheTabHtml}</div>
                    </div>
                    <div class="gcost-tab-panel ${isSetTab ? "active" : ""}" data-panel="settings">
                        ${settingsTabHtml}
                    </div>
                </div>
            </div>
            ${buildPriceTablePopoverHtml(settings)}
        </div>
    `);

    $("body").append(modalHtml);
    applyThemeClass(settings);

    const $mainModalEl = modalHtml.find(".gcost-main-modal");
    const $modalBodyEl = modalHtml.find(".gcost-modal-body");
    const updateBottomFade = () => {
        const el = $modalBodyEl[0];
        if (!el) return;
        const hasMoreBelow = (el.scrollHeight - el.clientHeight - el.scrollTop) > 8;
        $mainModalEl.toggleClass("has-bottom-fade", hasMoreBelow);
    };
    $modalBodyEl.on("scroll", updateBottomFade);
    modalHtml.find("details").on("toggle", () => requestAnimationFrame(updateBottomFade));
    requestAnimationFrame(updateBottomFade);

    const bindLazyOtherCompare = () => {
        const $otherDet = modalHtml.find(".gcost-other-models-details");
        if (!$otherDet.length || $otherDet.data("gcostLazyBound")) return;
        $otherDet.data("gcostLazyBound", true);
        $otherDet.on("toggle", function () {
            if (this.open && lazyOtherCompareRenderer) {
                const $list = $(this).find(".gcost-other-compare-list[data-lazy-other='1']");
                if ($list.length) {
                    $list.html(lazyOtherCompareRenderer()).removeAttr("data-lazy-other");
                }
            }
            requestAnimationFrame(updateBottomFade);
        });
    };
    if (isChatTab) bindLazyOtherCompare();

    const ensureTabRendered = (tabName) => {
        if (tabName === "chat" && !renderedTabs.chat) {
            if (!currentChatResult && typeof opts?.lazyChatLoader === "function" && chat && chat.length > 0) {
                modalHtml.find(".gcost-chat-inner").html(`<div class="gcost-empty-msg">현재 채팅 비용을 계산하고 있어요…</div>`);
                void ensureChatResultLoaded().then((loaded) => {
                    if (!document.body.contains(modalHtml[0]) || renderedTabs.chat) return;
                    renderedTabs.chat = true;
                    if (loaded) {
                        const updatedPill = loaded.maxIdx === chat.length - 1
                            ? `전체 · AI ${loaded.aiTurnCount}턴`
                            : `#${loaded.maxIdx}까지 · AI ${loaded.aiTurnCount}턴`;
                        modalHtml.find(".gcost-pill-tag").text(updatedPill);
                    }
                    modalHtml.find(".gcost-chat-inner").html(buildChatTabHtml());
                    bindLazyOtherCompare();
                    syncDarkThemeInputs(modalHtml[0], resolveEffectiveDarkTheme(getSettings()));
                    requestAnimationFrame(updateBottomFade);
                });
                return;
            }
            renderedTabs.chat = true;
            modalHtml.find(".gcost-chat-inner").html(buildChatTabHtml());
            bindLazyOtherCompare();
            syncDarkThemeInputs(modalHtml[0], resolveEffectiveDarkTheme(getSettings()));
        } else if (tabName === "live" && !renderedTabs.live) {
            renderedTabs.live = true;
            modalHtml.find(".gcost-live-inner").html(buildLiveStatsHtml(modalLogFilter, modalLogLimit, modalLiveSeg));
            syncDarkThemeInputs(modalHtml[0], resolveEffectiveDarkTheme(getSettings()));
        } else if (tabName === "cache" && !renderedTabs.cache) {
            renderedTabs.cache = true;
            modalHtml.find(".gcost-cache-inner").html(buildCacheAnalysisHtml());
            syncDarkThemeInputs(modalHtml[0], resolveEffectiveDarkTheme(getSettings()));
        }
    };

    const refreshLiveAndCachePanels = () => {
        if (renderedTabs.live) {
            modalHtml.find(".gcost-live-inner").html(buildLiveStatsHtml(modalLogFilter, modalLogLimit, modalLiveSeg));
        }
        if (renderedTabs.cache) {
            modalHtml.find(".gcost-cache-inner").html(buildCacheAnalysisHtml());
        }
        syncDarkThemeInputs(modalHtml[0], resolveEffectiveDarkTheme(getSettings()));
        requestAnimationFrame(updateBottomFade);
    };

    const closeConnPopover = () => {
        modalHtml.find("#gcost_conn_bar").addClass("gcost-hidden");
        modalHtml.find("#gcost_toggle_conn_btn").removeClass("is-open").attr("aria-expanded", "false");
    };

    modalHtml.find("#gcost_toggle_conn_btn").on("click", function (e) {
        e.stopPropagation();
        modalHtml.children(".gcost-price-popover").removeClass("is-pinned is-visible");
        const nextOpen = modalHtml.find("#gcost_conn_bar").hasClass("gcost-hidden");
        modalHtml.find("#gcost_conn_bar").toggleClass("gcost-hidden", !nextOpen);
        $(this).toggleClass("is-open", nextOpen).attr("aria-expanded", nextOpen ? "true" : "false");
    });

    modalHtml.on("click", function (e) {
        if (!$(e.target).closest("#gcost_conn_bar, #gcost_toggle_conn_btn").length) {
            closeConnPopover();
        }
    });

    // [v2.1.0] 크레딧 지갑 이벤트 (탭 2 드롭다운 전환, 충전, 잔액 보정, 탭 4 추가/선택/삭제)
    modalHtml.on("change", "#gcost_live_wallet_select", function () {
        const nextId = String($(this).val() || "");
        const prevWRead = readRawStorage(WALLETS_STORAGE_KEY);
        if (!prevWRead.ok) {
            if (window.toastr) toastr.error("기존 크레딧 지갑 데이터를 읽지 못해 안전을 위해 변경을 중단했습니다.");
            return;
        }
        const parsedW = parseJsonStorageStrict(prevWRead.value, "wallets");
        if (!parsedW.ok) {
            preserveCorruptStorageRaw(WALLETS_STORAGE_KEY, prevWRead.value);
            if (window.toastr) toastr.error("기존 크레딧 지갑 데이터가 손상되어 변경을 중단했습니다. 확장 설정에서 백업 복원을 확인해 주세요.");
            return;
        }
        const wData = parsedW.value;
        if (!nextId) {
            wData.activeId = "";
            wData.paused = true;
        } else {
            wData.activeId = nextId;
            wData.paused = false;
        }
        if (!saveWallets(wData)) return;
        const curConnSource = detectCurrentStConnection("", null, getSettings(), false).reqSource || "";
        const resolved = resolveTargetWalletWithReason(wData, curConnSource);
        if (nextId && resolved.wallet && resolved.wallet.id !== nextId && (resolved.matchedBy === "keyLabel" || resolved.matchedBy === "profile")) {
            if (window.toastr) {
                toastr.info(`현재 활성 키/프로필(${toastText(resolved.matchedName)})이 [${toastText(resolved.wallet.name)}]에 자동 매칭되어 있어요.`);
            }
        }
        modalHtml.find(".gcost-live-inner").html(buildLiveStatsHtml(modalLogFilter, modalLogLimit, modalLiveSeg));
        syncDarkThemeInputs(modalHtml[0], resolveEffectiveDarkTheme(getSettings()));
    });

    modalHtml.on("click", ".gcost-wallet-pick-btn", function () {
        const wId = String($(this).data("wallet-id") || "");
        if (!wId) return;
        const prevWRead = readRawStorage(WALLETS_STORAGE_KEY);
        if (!prevWRead.ok) {
            if (window.toastr) toastr.error("기존 크레딧 지갑 데이터를 읽지 못해 안전을 위해 변경을 중단했습니다.");
            return;
        }
        const parsedW = parseJsonStorageStrict(prevWRead.value, "wallets");
        if (!parsedW.ok) {
            preserveCorruptStorageRaw(WALLETS_STORAGE_KEY, prevWRead.value);
            if (window.toastr) toastr.error("기존 크레딧 지갑 데이터가 손상되어 변경을 중단했습니다. 확장 설정에서 백업 복원을 확인해 주세요.");
            return;
        }
        const wData = parsedW.value;
        if (wData.activeId === wId && !wData.paused) {
            wData.activeId = "";
            wData.paused = true;
        } else {
            wData.activeId = wId;
            wData.paused = false;
        }
        if (!saveWallets(wData)) return;
        openCostModal(upToIndex, "settings", { silent: true });
    });

    modalHtml.on("click", ".gcost-wallet-topup-btn", async function () {
        const wId = String($(this).data("wallet-id") || "");
        const prevWRead = readRawStorage(WALLETS_STORAGE_KEY);
        if (!prevWRead.ok) {
            if (window.toastr) toastr.error("기존 크레딧 지갑 데이터를 읽지 못해 안전을 위해 변경을 중단했습니다.");
            return;
        }
        const parsedW = parseJsonStorageStrict(prevWRead.value, "wallets");
        if (!parsedW.ok) {
            preserveCorruptStorageRaw(WALLETS_STORAGE_KEY, prevWRead.value);
            if (window.toastr) toastr.error("기존 크레딧 지갑 데이터가 손상되어 변경을 중단했습니다. 확장 설정에서 백업 복원을 확인해 주세요.");
            return;
        }
        const previewTarget = parsedW.value.items.find(w => w && w.id === wId);
        if (!previewTarget) return;
        const openedCurrency = previewTarget.currency || "USD";
        const unit = openedCurrency === "KRW" ? "원" : (openedCurrency === "JPY" ? "엔(¥)" : "USD($)");
        const raw = prompt(`[${previewTarget.name}] 추가로 충전할 금액(${unit})을 입력해 주세요.`, "");
        if (raw === null) {
            $(this).trigger("focus");
            return;
        }
        const add = parseMoneyInput(raw);
        if (isNaN(add) || add <= 0) {
            if (window.toastr) toastr.warning("0보다 큰 숫자를 입력해 주세요.");
            return;
        }
        const topupRes = await withStorageWriteLock(() => {
            const freshRead = readRawStorage(WALLETS_STORAGE_KEY);
            if (!freshRead.ok) return { ok: false, reason: "read_failed" };
            const freshParsed = parseJsonStorageStrict(freshRead.value, "wallets");
            if (!freshParsed.ok) {
                preserveCorruptStorageRaw(WALLETS_STORAGE_KEY, freshRead.value);
                return { ok: false, reason: "corrupt" };
            }
            const freshWData = freshParsed.value;
            const freshTarget = freshWData.items.find(w => w && w.id === wId);
            if (!freshTarget) return { ok: false, reason: "not_found" };
            if ((freshTarget.currency || "USD") !== openedCurrency) {
                return { ok: false, reason: "currency_changed" };
            }
            freshTarget.balance = Math.round(((Number(freshTarget.balance) || 0) + add) * 1e6) / 1e6;
            freshTarget.initialAmount = Math.max(Number(freshTarget.initialAmount) || 0, freshTarget.balance);
            freshTarget.updatedAt = Date.now();
            if (!saveWallets(freshWData)) return { ok: false, reason: "save_failed" };
            try { rearmWalletAlert(freshTarget); } catch { /* ignore */ }
            return { ok: true, wallet: freshTarget };
        });
        if (!topupRes || !topupRes.ok) {
            if (window.toastr) {
                if (topupRes?.reason === "not_found") toastr.warning("충전하는 사이 지갑이 삭제되어 충전을 중단했습니다.");
                else if (topupRes?.reason === "currency_changed") toastr.warning("충전하는 사이 지갑 통화가 변경되어 충전을 중단했습니다. 다시 시도해 주세요.");
                else if (topupRes?.reason === "corrupt") toastr.error("기존 크레딧 지갑 데이터가 손상되어 변경을 중단했습니다. 확장 설정에서 백업 복원을 확인해 주세요.");
                else if (topupRes?.reason === "read_failed") toastr.error("기존 크레딧 지갑 데이터를 읽지 못해 안전을 위해 변경을 중단했습니다.");
            }
            return;
        }
        const activeTab = modalHtml.find(".gcost-tab-btn.active").data("tab") || "live";
        if (window.toastr) toastr.success(`[${toastText(topupRes.wallet.name)}] ${formatWalletAmount(add, topupRes.wallet.currency)} 충전 완료`);
        openCostModal(upToIndex, activeTab, { silent: true, restoreFocusSelector: `.gcost-wallet-topup-btn[data-wallet-id="${wId}"]` });
    });

/**
 * [v3.7.0] 크레딧 잔액 보정 미니 모달 (실시간 차이 미리보기 · 선택 사유 · 최근 보정 이력)
 */
function openWalletCalibrateModal(walletId, onSaved, triggerEl = null) {
    $(".gcost-calib-overlay").remove();
    const prevWRead = readRawStorage(WALLETS_STORAGE_KEY);
    if (!prevWRead.ok) {
        if (window.toastr) toastr.error("기존 크레딧 지갑 데이터를 읽지 못해 안전을 위해 변경을 중단했습니다.");
        return;
    }
    const parsedW = parseJsonStorageStrict(prevWRead.value, "wallets");
    if (!parsedW.ok) {
        preserveCorruptStorageRaw(WALLETS_STORAGE_KEY, prevWRead.value);
        if (window.toastr) toastr.error("기존 크레딧 지갑 데이터가 손상되어 변경을 중단했습니다. 확장 설정에서 백업 복원을 확인해 주세요.");
        return;
    }
    const target = parsedW.value.items.find(w => w && w.id === walletId);
    if (!target) return;

    const currency = target.currency || "USD";
    const unitLabel = currency === "KRW" ? "원" : (currency === "JPY" ? "¥" : "$");
    const openedBalance = Math.round((Number(target.balance) || 0) * 1e6) / 1e6;
    const defaultStr = formatWalletCalibrationDefault(openedBalance, currency);
    const curSettings = getSettings();
    const consMult = getConservativeMultiplier(curSettings);
    const consLabel = consMult > 1 ? `보수적 +${Math.round((consMult - 1) * 1000) / 10}%` : "기본 계산";
    const historyList = Array.isArray(target.calibrationHistory) ? target.calibrationHistory : [];

    const fmtSignedDiff = (diffVal, cur) => {
        const clean = Math.round((Number(diffVal) || 0) * 1e6) / 1e6;
        const eps = cur === "USD" ? 0.005 : 0.5;
        if (Math.abs(clean) < eps) return formatWalletCalibrationDisplay(0, cur);
        const absText = formatWalletCalibrationDisplay(Math.abs(clean), cur);
        return clean > 0 ? `+${absText}` : `-${absText}`;
    };

    const buildHistRowHtml = (h) => {
        const dVal = Number(h.diff) || 0;
        const eps = (h.currency || currency) === "USD" ? 0.005 : 0.5;
        const dCls = dVal >= eps ? "is-pos" : (dVal <= -eps ? "is-neg" : "is-zero");
        const dateShort = (typeof h.date === "string" && h.date.length >= 10) ? h.date.slice(5).replace("-", "/") : (h.date || "-");
        const hMult = Number(h.conservativeMult) || 1;
        const hMode = hMult > 1 ? `보수적 +${Math.round((hMult - 1) * 1000) / 10}%` : "기본 계산";
        const hCur = h.currency || currency;
        const reasonHtml = h.reason ? `<span class="gcost-cal-hist-reason">· ${escapeHtml(h.reason)}</span>` : "";
        const tip = `${h.date || ""} ${h.time || ""} · ${formatPreciseWalletAmount(h.beforeBalance, hCur)} → ${formatPreciseWalletAmount(h.afterBalance, hCur)} (${hMode})`;
        return `
            <div class="gcost-cal-hist-row" data-entry-id="${escapeHtml(h.id || "")}" title="${escapeHtml(tip)}">
                <div class="gcost-cal-hist-l">
                    <span class="gcost-cal-hist-date">${escapeHtml(dateShort)}</span>
                    <span class="gcost-cal-hist-diff ${dCls}">${escapeHtml(fmtSignedDiff(dVal, hCur))}</span>
                    ${reasonHtml}
                </div>
                <div class="gcost-cal-hist-r">
                    <span class="gcost-cal-hist-mode">${escapeHtml(hMode)}</span>
                    <button type="button" class="gcost-cal-hist-del-btn" data-entry-id="${escapeHtml(h.id || "")}" aria-label="${escapeHtml(`${dateShort} 보정 이력 삭제`)}" title="이 보정 기록만 목록에서 삭제 (현재 잔액 유지)">×</button>
                </div>
            </div>
        `;
    };
    const emptyHistHtml = `<div class="gcost-cal-hist-empty">아직 보정 이력이 없어요. 실제 콘솔 잔액으로 맞추면 이곳에 기록됩니다.</div>`;
    const histRowsHtml = historyList.length > 0 ? historyList.map(buildHistRowHtml).join("") : emptyHistHtml;

    const reasonChipsHtml = CALIBRATION_REASONS.map((r, idx) => {
        const label = r || "선택 안 함";
        return `<button type="button" class="gcost-cal-reason-chip${idx === 0 ? " active" : ""}" data-reason="${escapeHtml(r)}">${escapeHtml(label)}</button>`;
    }).join("");

    const $overlay = $(`
        <div class="gcost-modal-overlay gcost-calib-overlay" role="dialog" aria-modal="true" aria-label="크레딧 잔액 보정">
            <div class="gcost-modal gcost-calib-modal">
                <div class="gcost-modal-header">
                    <div class="gcost-calib-head-l">
                        <h3>크레딧 잔액 보정</h3>
                        <span class="gcost-wallet-pill">${escapeHtml(target.name)} · ${escapeHtml(currency)}</span>
                    </div>
                    <div class="gcost-modal-header-right">
                        <span class="gcost-calib-mode-tag">${escapeHtml(consLabel)}</span>
                        <button type="button" class="gcost-modal-close gcost-calib-close" aria-label="닫기">×</button>
                    </div>
                </div>
                <div class="gcost-modal-body gcost-calib-body">
                    <div class="gcost-calib-compare">
                        <div class="gcost-calib-box" title="정밀 내부 잔액: ${escapeHtml(formatPreciseWalletAmount(openedBalance, currency))}">
                            <span class="gcost-calib-k">GCC 예상 잔액</span>
                            <strong class="gcost-calib-v">${escapeHtml(formatWalletCalibrationDisplay(openedBalance, currency))}</strong>
                        </div>
                        <label class="gcost-calib-box is-input">
                            <span class="gcost-calib-k">실제 콘솔 잔액 (${escapeHtml(unitLabel)})</span>
                            <input id="gcost_cal_input" type="text" inputmode="decimal" class="gcost-calib-input" value="${escapeHtml(defaultStr)}" autocomplete="off" />
                        </label>
                    </div>

                    <div id="gcost_cal_diff_box" class="gcost-calib-diff-box">
                        <div class="gcost-calib-diff-text">
                            <strong id="gcost_cal_diff_desc">입력 잔액과 GCC 예상 잔액이 같아요.</strong>
                            <span>청구 지연·타 환경 사용 등이 섞일 수 있어 계산 오차율이 아닌 참고 기록으로 남깁니다.</span>
                        </div>
                        <strong id="gcost_cal_diff_val" class="gcost-calib-diff-val is-zero">${escapeHtml(formatWalletCalibrationDisplay(0, currency))}</strong>
                    </div>

                    <div class="gcost-calib-reason-wrap">
                        <span class="gcost-calib-k">차이 사유 (선택)</span>
                        <div class="gcost-calib-reasons">${reasonChipsHtml}</div>
                    </div>

                    <div class="gcost-calib-actions">
                        <button type="button" class="gcost-btn gcost-calib-cancel">취소</button>
                        <button type="button" id="gcost_cal_save_btn" class="gcost-btn gcost-btn-primary">보정 및 기록</button>
                    </div>

                    <div class="gcost-calib-hist-wrap">
                        <div class="gcost-calib-hist-head">
                            <span>최근 잔액 보정 이력</span>
                            <span id="gcost_cal_hist_cnt">${historyList.length} / ${MAX_CALIBRATION_HISTORY}건</span>
                        </div>
                        <div class="gcost-calib-hist-list">${histRowsHtml}</div>
                    </div>
                </div>
            </div>
        </div>
    `);

    $("body").append($overlay);
    const restoreFocus = setupModalFocusManagement($overlay, "#gcost_cal_input", triggerEl, true);
    const closeCalibModal = (skipFocusRestore = false) => {
        $overlay.remove();
        if (!skipFocusRestore) restoreFocus();
    };

    let selectedReason = "";
    let inputTouched = false;
    const fmtPreciseSignedDiff = (diffVal, cur) => {
        const clean = Math.round((Number(diffVal) || 0) * 1e6) / 1e6;
        if (clean === 0) return formatWalletCalibrationDisplay(0, cur);
        const absText = formatPreciseWalletAmount(Math.abs(clean), cur);
        return clean > 0 ? `+${absText}` : `-${absText}`;
    };
    const updateDiffUi = () => {
        const raw = String($overlay.find("#gcost_cal_input").val() || "");
        const parsed = parseMoneyInput(raw);
        const $val = $overlay.find("#gcost_cal_diff_val");
        const $desc = $overlay.find("#gcost_cal_diff_desc");
        if (isNaN(parsed)) {
            $val.removeClass("is-pos is-neg").addClass("is-zero").text("-");
            $desc.text("올바른 숫자를 입력해 주세요.");
            return;
        }
        if (!inputTouched && raw.trim() === defaultStr) {
            $val.removeClass("is-pos is-neg").addClass("is-zero").text(formatWalletCalibrationDisplay(0, currency));
            $desc.text("입력 잔액과 GCC 예상 잔액이 같아요.");
            return;
        }
        const cleanNext = Math.round(parsed * 1e6) / 1e6;
        const diffMicro = Math.round(cleanNext * 1e6) - Math.round(openedBalance * 1e6);
        const diff = diffMicro / 1e6;
        const eps = currency === "USD" ? 0.005 : 0.5;
        if (diffMicro === 0) {
            $val.removeClass("is-pos is-neg").addClass("is-zero").text(formatWalletCalibrationDisplay(0, currency));
            $desc.text("입력 잔액과 GCC 예상 잔액이 같아요.");
        } else if (diff >= eps) {
            $val.removeClass("is-neg is-zero").addClass("is-pos").text(fmtSignedDiff(diff, currency));
            $desc.text(`입력 잔액이 GCC 예상 잔액보다 ${formatWalletCalibrationDisplay(diff, currency)} 높아요.`);
        } else if (diff <= -eps) {
            $val.removeClass("is-pos is-zero").addClass("is-neg").text(fmtSignedDiff(diff, currency));
            $desc.text(`입력 잔액이 GCC 예상 잔액보다 ${formatWalletCalibrationDisplay(Math.abs(diff), currency)} 낮아요.`);
        } else if (diff > 0) {
            $val.removeClass("is-neg is-zero").addClass("is-pos").text(fmtPreciseSignedDiff(diff, currency));
            $desc.text(`표시 단위 미만 차이: 입력 잔액이 GCC 예상 잔액보다 ${formatPreciseWalletAmount(diff, currency)} 높아요.`);
        } else {
            $val.removeClass("is-pos is-zero").addClass("is-neg").text(fmtPreciseSignedDiff(diff, currency));
            $desc.text(`표시 단위 미만 차이: 입력 잔액이 GCC 예상 잔액보다 ${formatPreciseWalletAmount(Math.abs(diff), currency)} 낮아요.`);
        }
    };

    $overlay.on("click", ".gcost-cal-hist-del-btn", async function (e) {
        e.stopPropagation();
        const entryId = String($(this).attr("data-entry-id") || "");
        if (!entryId) return;
        if (!confirm("이 보정 기록만 목록에서 삭제할까요?\n(현재 지갑 잔액은 바뀌지 않아요)")) {
            $(this).trigger("focus");
            return;
        }
        const delRes = await withStorageWriteLock(() => deleteWalletCalibrationEntry(walletId, entryId));
        if (!delRes || !delRes.ok) {
            if (window.toastr) toastr.error("보정 이력을 삭제하지 못했습니다.");
            return;
        }
        const nextHist = Array.isArray(delRes.wallet?.calibrationHistory) ? delRes.wallet.calibrationHistory : [];
        $overlay.find("#gcost_cal_hist_cnt").text(`${nextHist.length} / ${MAX_CALIBRATION_HISTORY}건`);
        $overlay.find(".gcost-calib-hist-list").html(nextHist.length > 0 ? nextHist.map(buildHistRowHtml).join("") : emptyHistHtml);
        if (window.toastr) toastr.info("선택한 보정 이력을 목록에서 삭제했습니다.");
    });

    $overlay.find("#gcost_cal_input").on("input", () => {
        inputTouched = true;
        updateDiffUi();
    }).on("keydown", (e) => {
        if (e.key === "Enter") {
            e.preventDefault();
            $overlay.find("#gcost_cal_save_btn").trigger("click");
        }
    });
    $overlay.find(".gcost-cal-reason-chip").on("click", function () {
        selectedReason = String($(this).attr("data-reason") || "");
        $overlay.find(".gcost-cal-reason-chip").removeClass("active");
        $(this).addClass("active");
    });

    $overlay.find(".gcost-calib-close, .gcost-calib-cancel").on("click", () => closeCalibModal(false));
    let overlayMouseDown = false;
    $overlay.on("mousedown", (e) => { overlayMouseDown = (e.target === $overlay[0]); });
    $overlay.on("click", (e) => {
        if (overlayMouseDown && e.target === $overlay[0]) closeCalibModal(false);
        overlayMouseDown = false;
    });

    $overlay.find("#gcost_cal_save_btn").on("click", async () => {
        const raw = String($overlay.find("#gcost_cal_input").val() || "");
        const parsedBal = parseMoneyInput(raw);
        if (isNaN(parsedBal)) {
            if (window.toastr) toastr.warning("올바른 숫자를 입력해 주세요.");
            $overlay.find("#gcost_cal_input").trigger("focus").trigger("select");
            return;
        }
        const nextBal = (!inputTouched && raw.trim() === defaultStr) ? openedBalance : parsedBal;
        let res = await withStorageWriteLock(() => applyWalletCalibration(walletId, nextBal, selectedReason, { expectedBeforeBalance: openedBalance }));
        if (res && res.conflict) {
            const curBalText = formatPreciseWalletAmount(res.currentBalance, currency);
            const nextText = formatPreciseWalletAmount(nextBal, currency);
            if (!confirm(`보정 창을 열어둔 사이 다른 탭이나 응답으로 잔액이 ${curBalText}(으)로 바뀌었어요.\n그래도 ${nextText}(으)로 보정할까요?`)) {
                closeCalibModal(false);
                return;
            }
            res = await withStorageWriteLock(() => applyWalletCalibration(walletId, nextBal, selectedReason));
        }
        if (!res || !res.ok) {
            if (window.toastr) toastr.error("잔액 보정을 저장하지 못했습니다. 저장소 상태를 확인해 주세요.");
            return;
        }
        closeCalibModal(true);
        if (window.toastr) {
            toastr.success(`[${toastText(res.wallet.name)}] 잔액을 ${formatWalletAmount(res.wallet.balance, res.wallet.currency)}으로 보정하고 이력을 기록했습니다.`);
        }
        if (typeof onSaved === "function") onSaved(res);
    });

    updateDiffUi();
    setTimeout(() => { $overlay.find("#gcost_cal_input").trigger("select"); }, 0);
}

/**
 * [v3.7.0] 보정 이전/구버전 로그 삭제 시 지갑 반영 여부 선택 미니 모달
 */
function openDeleteLogScopeModal(targetLog, wallet, relation, onChoice, triggerEl = null) {
    $(".gcost-delscope-overlay").remove();
    const hasStats = Boolean(targetLog && targetLog.date && !targetLog.statsDetached);
    const rawKrw = Number(targetLog?.costKrw) || 0;
    const krwLabel = (rawKrw > 0 && Math.round(rawKrw) === 0) ? "1원 미만" : `${Math.round(rawKrw).toLocaleString()}원`;
    const delta = Number(targetLog?.walletDeducted) || 0;
    const prevBal = Number(wallet?.balance) || 0;
    const nextBal = Math.round((prevBal + delta) * 1e6) / 1e6;
    const cur = wallet?.currency || "USD";
    const walletActionWord = delta >= 0 ? "환급" : "차감";
    const walletEffectText = `[${wallet.name}] ${formatPreciseWalletAmount(Math.abs(delta), cur)} ${walletActionWord} (${formatPreciseWalletAmount(prevBal, cur)} → ${formatPreciseWalletAmount(nextBal, cur)})`;
    const descText = relation === "before_calibration"
        ? "이 호출은 최근 잔액 보정 이전에 기록된 로그예요. 이미 실제 잔액으로 보정하셨다면 지갑은 유지하고 통계만 정리하는 것을 권장합니다."
        : "보정 기준 정보가 없는 구버전 로그예요. 이미 보정한 지갑 잔액이 틀어지지 않도록 반영 범위를 선택해 주세요.";

    const $overlay = $(`
        <div class="gcost-modal-overlay gcost-delscope-overlay" role="dialog" aria-modal="true" aria-label="과거 로그 삭제 범위 선택">
            <div class="gcost-modal gcost-delscope-modal">
                <div class="gcost-modal-header">
                    <h3>과거 호출 로그 삭제</h3>
                    <button type="button" class="gcost-modal-close gcost-delscope-close" aria-label="닫기">×</button>
                </div>
                <div class="gcost-modal-body gcost-delscope-body">
                    <p class="gcost-delscope-desc">${escapeHtml(descText)}</p>
                    <div class="gcost-delscope-summary">
                        <div><strong>통계:</strong> ${hasStats ? `${escapeHtml(targetLog.date)} 일별 통계에서 ${escapeHtml(krwLabel)} 차감` : "이미 통계에서 분리되어 변경 없음"}</div>
                        <div><strong>지갑 환급 선택 시:</strong> ${escapeHtml(walletEffectText)}</div>
                    </div>
                    <div class="gcost-delscope-actions">
                        <button type="button" id="gcost_ds_stats_only" class="gcost-btn gcost-btn-primary">통계만 정리 (권장)</button>
                        <button type="button" id="gcost_ds_with_wallet" class="gcost-btn">지갑에도 ${walletActionWord}</button>
                        <button type="button" class="gcost-btn gcost-delscope-cancel">취소</button>
                    </div>
                </div>
            </div>
        </div>
    `);

    $("body").append($overlay);
    const restoreFocus = setupModalFocusManagement($overlay, "#gcost_ds_stats_only", triggerEl, true);
    const closeScopeModal = (skipFocusRestore = false) => {
        $overlay.remove();
        if (!skipFocusRestore) restoreFocus();
    };

    $overlay.find(".gcost-delscope-close, .gcost-delscope-cancel").on("click", () => closeScopeModal(false));
    let overlayMouseDown = false;
    $overlay.on("mousedown", (e) => { overlayMouseDown = (e.target === $overlay[0]); });
    $overlay.on("click", (e) => {
        if (overlayMouseDown && e.target === $overlay[0]) closeScopeModal(false);
        overlayMouseDown = false;
    });
    $overlay.find("#gcost_ds_stats_only").on("click", () => {
        closeScopeModal(true);
        if (typeof onChoice === "function") onChoice({ refundWallet: false });
    });
    $overlay.find("#gcost_ds_with_wallet").on("click", () => {
        closeScopeModal(true);
        if (typeof onChoice === "function") onChoice({ refundWallet: true });
    });
}

    modalHtml.on("click", ".gcost-wallet-sync-btn", function () {
        const wId = String($(this).data("wallet-id") || "");
        const activeTab = modalHtml.find(".gcost-tab-btn.active").data("tab") || "live";
        openWalletCalibrateModal(wId, () => {
            openCostModal(upToIndex, activeTab, { silent: true, restoreFocusSelector: `.gcost-wallet-sync-btn[data-wallet-id="${wId}"]` });
        }, this);
    });

    modalHtml.on("click", "#gcost_w_toggle_form_btn", function () {
        const $form = modalHtml.find("#gcost_w_add_form");
        const isOpen = $form.is(":visible");
        if (isOpen) {
            $form.hide();
            $(this).addClass("active").text("+ 지갑 추가하기");
        } else {
            $form.show();
            $(this).removeClass("active").text("접기");
        }
    });

    modalHtml.on("click", ".gcost-w-quick-fill", function () {
        const $btn = $(this);
        const kind = String($btn.data("fill-kind") || "");
        const targetMode = String($btn.data("fill-target") || "add");
        const $inp = targetMode === "edit"
            ? $btn.closest(".gcost-wallet-edit-box").find(".gcost-we-keys")
            : modalHtml.find("#gcost_w_profile");
        if (!$inp.length) return;
        const existing = parseWalletMatchNames($inp.val());
        let targetName = "";
        if (kind === "key") {
            const keyLabels = getActiveSecretLabels();
            targetName = keyLabels.length > 0 ? keyLabels[0] : "";
        } else if (kind === "profile") {
            targetName = getActiveConnectionProfileName();
        } else if (kind === "endpoint") {
            targetName = getActiveCustomEndpointHost();
        }
        const targetKey = getWalletMatchCompareKey(targetName);
        if (targetKey && !existing.some(e => getWalletMatchCompareKey(e) === targetKey)) {
            existing.push(targetName);
            $inp.val(existing.join(", "));
        }
    });

    modalHtml.on("click", ".gcost-wallet-edit-btn", function () {
        const wId = String($(this).data("wallet-id") || "");
        const $box = modalHtml.find(`.gcost-wallet-edit-box[data-wallet-edit-id="${wId}"]`);
        const willOpen = !$box.is(":visible");
        modalHtml.find(".gcost-wallet-edit-box").slideUp(120);
        if (willOpen) {
            $box.slideDown(140, () => {
                $box.find(".gcost-we-name").trigger("focus");
            });
        }
    });

    modalHtml.on("click", ".gcost-we-cancel-btn", function () {
        const $box = $(this).closest(".gcost-wallet-edit-box");
        const wId = String($box.attr("data-wallet-edit-id") || "");
        $box.slideUp(120, () => {
            if (wId) modalHtml.find(`.gcost-wallet-edit-btn[data-wallet-id="${wId}"]`).first().trigger("focus");
        });
    });

    modalHtml.on("click", ".gcost-we-plat-btn", function () {
        const $group = $(this).closest(".gcost-we-plat-pills");
        const val = String($(this).data("plat") || "");
        $group.attr("data-plat-value", val);
        $group.find(".gcost-we-plat-btn").removeClass("active");
        $(this).addClass("active");
    });

    modalHtml.on("click", ".gcost-we-save-btn", function () {
        const wId = String($(this).data("wallet-id") || "");
        const $box = $(this).closest(".gcost-wallet-edit-box");
        const prevWRead = readRawStorage(WALLETS_STORAGE_KEY);
        if (!prevWRead.ok) {
            if (window.toastr) toastr.error("기존 크레딧 지갑 데이터를 읽지 못해 안전을 위해 변경을 중단했습니다.");
            return;
        }
        const parsedW = parseJsonStorageStrict(prevWRead.value, "wallets");
        if (!parsedW.ok) {
            preserveCorruptStorageRaw(WALLETS_STORAGE_KEY, prevWRead.value);
            if (window.toastr) toastr.error("기존 크레딧 지갑 데이터가 손상되어 변경을 중단했습니다. 확장 설정에서 백업 복원을 확인해 주세요.");
            return;
        }
        const wData = parsedW.value;
        const target = wData.items.find(w => w.id === wId);
        if (!target) return;

        const nextName = String($box.find(".gcost-we-name").val() || "").trim();
        const nextProvider = String($box.find(".gcost-we-provider").val() || "").trim();
        const rawKeys = String($box.find(".gcost-we-keys").val() || "").trim();
        const nextExpires = String($box.find(".gcost-we-expires").val() || "").trim();
        const rawMult = String($box.find(".gcost-we-mult").val() || "").trim();
        const parsedMult = rawMult ? normalizeProxyMultiplier(rawMult) : null;
        const nextPlatRaw = String($box.find(".gcost-we-plat-pills").attr("data-plat-value") || "").trim().toLowerCase();
        const nextPlatformType = (nextPlatRaw === "ais" || nextPlatRaw === "vertex") ? nextPlatRaw : "";

        if (!nextName) {
            if (window.toastr) toastr.warning("지갑 이름을 입력해 주세요.");
            return;
        }
        if (rawMult && parsedMult === null) {
            if (window.toastr) toastr.warning("개별 배율은 0.05 ~ 10 사이의 숫자로 입력해 주세요.");
            return;
        }
        const nextNames = parseWalletMatchNames(rawKeys);
        const conflicts = findDuplicateWalletKeys(wData, nextNames, target.id);
        if (conflicts.length > 0) {
            const detail = conflicts.map(c => `'${c.keyName}' → [${c.walletName}]`).join("\n");
            const proceed = confirm(
                `아래 키 이름이 이미 다른 지갑에 연결되어 있어요:\n${detail}\n\n중복 등록 시 목록 위쪽 지갑이 우선 차감됩니다. 그래도 저장할까요?`
            );
            if (!proceed) return;
        }
        target.name = nextName;
        target.customProvider = nextProvider;
        target.profileName = nextNames.join(", ");
        target.expiresAt = nextExpires;
        target.proxyMultiplier = parsedMult;
        target.platformType = nextPlatformType;
        target.updatedAt = Date.now();
        if (!saveWallets(wData)) return;
        if (window.toastr) toastr.success(`[${toastText(target.name)}] 지갑 정보를 저장했습니다.`);
        openCostModal(upToIndex, "settings", { silent: true, resetWalletEdit: true, restoreFocusSelector: `.gcost-wallet-edit-btn[data-wallet-id="${target.id}"]` });
    });

    modalHtml.on("click", "#gcost_w_add_btn", () => {
        const name = String(modalHtml.find("#gcost_w_name").val() || "").trim();
        const rawCurrency = String(modalHtml.find("#gcost_w_currency").val() || "USD");
        const currency = (rawCurrency === "KRW" || rawCurrency === "JPY") ? rawCurrency : "USD";
        const amount = parseFloat(modalHtml.find("#gcost_w_amount").val());
        const expiresAt = String(modalHtml.find("#gcost_w_expires").val() || "").trim();
        const profileNames = parseWalletMatchNames(modalHtml.find("#gcost_w_profile").val());

        if (!name) {
            if (window.toastr) toastr.warning("계정(지갑) 이름을 입력해 주세요.");
            return;
        }
        if (isNaN(amount) || amount < 0) {
            if (window.toastr) toastr.warning("초기 잔액을 0 이상의 숫자로 입력해 주세요.");
            return;
        }

        const prevWRead = readRawStorage(WALLETS_STORAGE_KEY);
        if (!prevWRead.ok) {
            if (window.toastr) toastr.error("기존 크레딧 지갑 데이터를 읽지 못해 안전을 위해 변경을 중단했습니다.");
            return;
        }
        const parsedW = parseJsonStorageStrict(prevWRead.value, "wallets");
        if (!parsedW.ok) {
            preserveCorruptStorageRaw(WALLETS_STORAGE_KEY, prevWRead.value);
            if (window.toastr) toastr.error("기존 크레딧 지갑 데이터가 손상되어 변경을 중단했습니다. 확장 설정에서 백업 복원을 확인해 주세요.");
            return;
        }
        const wData = parsedW.value;
        const conflicts = findDuplicateWalletKeys(wData, profileNames, "");
        if (conflicts.length > 0) {
            const detail = conflicts.map(c => `'${c.keyName}' → [${c.walletName}]`).join("\n");
            const proceed = confirm(
                `아래 키 이름이 이미 다른 지갑에 연결되어 있어요:\n${detail}\n\n중복 등록 시 목록 위쪽 지갑이 우선 차감됩니다. 그래도 추가할까요?`
            );
            if (!proceed) return;
        }

        const newId = `w_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
        wData.items.push({
            id: newId,
            name,
            currency,
            initialAmount: amount,
            balance: amount,
            expiresAt,
            profileName: profileNames.join(", "),
            updatedAt: Date.now(),
        });
        wData.activeId = newId;
        wData.paused = false;
        if (!saveWallets(wData)) return;
        if (window.toastr) toastr.success(`"${toastText(name)}" 크레딧 지갑을 추가하고 활성화했습니다.`);
        openCostModal(upToIndex, "settings", { silent: true, resetWalletForm: true });
    });

    modalHtml.on("click", ".gcost-wallet-del-btn", function () {
        const wId = String($(this).data("wallet-id") || "");
        const prevWRead = readRawStorage(WALLETS_STORAGE_KEY);
        if (!prevWRead.ok) {
            if (window.toastr) toastr.error("기존 크레딧 지갑 데이터를 읽지 못해 안전을 위해 변경을 중단했습니다.");
            return;
        }
        const parsedW = parseJsonStorageStrict(prevWRead.value, "wallets");
        if (!parsedW.ok) {
            preserveCorruptStorageRaw(WALLETS_STORAGE_KEY, prevWRead.value);
            if (window.toastr) toastr.error("기존 크레딧 지갑 데이터가 손상되어 변경을 중단했습니다. 확장 설정에서 백업 복원을 확인해 주세요.");
            return;
        }
        const wData = parsedW.value;
        const target = wData.items.find(w => w.id === wId);
        if (!target) return;
        if (!confirm(`"${target.name}" 크레딧 지갑을 삭제할까요?`)) return;
        wData.items = wData.items.filter(w => w.id !== wId);
        if (wData.activeId === wId) {
            wData.activeId = wData.items[0]?.id || "";
        }
        if (!saveWallets(wData)) return;
        clearSyncIdbState();
        if (window.toastr) toastr.info(`"${toastText(target.name)}" 지갑을 삭제했습니다.`);
        openCostModal(upToIndex, "settings", { silent: true });
    });

    const $pricePopover = modalHtml.children(".gcost-price-popover");

    modalHtml.find(".gcost-tab-btn").on("click", function () {
        const target = $(this).data("tab");
        ensureTabRendered(target);
        modalHtml.find(".gcost-tab-btn").removeClass("active").attr("aria-selected", "false");
        $(this).addClass("active").attr("aria-selected", "true");
        modalHtml.find(".gcost-tab-panel").removeClass("active");
        modalHtml.find(`.gcost-tab-panel[data-panel="${target}"]`).addClass("active");
        $pricePopover.removeClass("is-pinned is-visible");
        requestAnimationFrame(updateBottomFade);
    });

    // 모델별 기본 단가표 ? 팝오버 (모달 레이아웃·스크롤에 영향 없는 fixed 배치: ? 바로 위, 모바일/좁은 화면 자동 클램핑)
    let lastPriceHelpBtn = null;
    const positionPricePopover = (btnEl) => {
        const popEl = $pricePopover[0];
        const anchor = btnEl || lastPriceHelpBtn;
        if (!popEl || !anchor) return;
        lastPriceHelpBtn = anchor;
        const rect = anchor.getBoundingClientRect();
        const vw = window.innerWidth || document.documentElement.clientWidth || 390;
        const vh = window.innerHeight || document.documentElement.clientHeight || 700;
        popEl.style.setProperty("max-height", `${Math.max(180, vh - 24)}px`, "important");
        const popW = popEl.offsetWidth || Math.min(410, vw - 24);
        const popH = Math.min(popEl.scrollHeight || popEl.offsetHeight || 260, vh - 24);

        // 기본: ? 아이콘 바로 위쪽에 배치 (아래 모델별 비용 비교표와 동시에 볼 수 있게)
        let top = rect.top - popH - 10;
        if (top < 12) {
            top = 12;
        }
        if (top + popH > vh - 12) {
            top = Math.max(12, vh - popH - 12);
        }

        // 가로: 모달/버튼 기준 정렬 후 좌우 12px 여백 안쪽으로 강제 클램핑
        const modalRect = modalHtml.find(".gcost-modal")[0]?.getBoundingClientRect();
        let left = modalRect
            ? modalRect.left + (modalRect.width - popW) / 2
            : rect.left - 110;
        left = Math.max(12, Math.min(vw - popW - 12, left));

        popEl.style.setProperty("top", `${Math.round(top)}px`, "important");
        popEl.style.setProperty("left", `${Math.round(left)}px`, "important");
        popEl.style.setProperty("max-height", `${Math.max(160, vh - Math.round(top) - 12)}px`, "important");
    };

    // 타사 모델 단가 접기/펼치기 시 팝오버 상단(top)을 고정해 위아래로 튀는 현상 방지
    $pricePopover.find(".gcost-pt-other-details").on("toggle", () => {
        const popEl = $pricePopover[0];
        if (!popEl || !$pricePopover.hasClass("is-visible")) return;
        const vh = window.innerHeight || document.documentElement.clientHeight || 700;
        const curTop = Math.max(12, Math.round(popEl.getBoundingClientRect().top));
        popEl.style.setProperty("max-height", `${Math.max(160, vh - curTop - 12)}px`, "important");
    });

    modalHtml.on("mouseenter", ".gcost-price-help", function () {
        $pricePopover.addClass("is-visible");
        positionPricePopover(this);
    });
    modalHtml.on("mouseleave", ".gcost-price-help", () => {
        if (!$pricePopover.hasClass("is-pinned")) {
            $pricePopover.removeClass("is-visible");
        }
    });
    modalHtml.on("click", ".gcost-price-help", function (e) {
        e.preventDefault();
        e.stopPropagation();
        const willPin = !$pricePopover.hasClass("is-pinned");
        $pricePopover.toggleClass("is-pinned", willPin).toggleClass("is-visible", willPin);
        if (willPin) positionPricePopover(this);
    });
    modalHtml.on("click", (e) => {
        if (!$(e.target).closest(".gcost-price-help, .gcost-price-popover").length) {
            $pricePopover.removeClass("is-pinned is-visible");
        }
    });

    modalHtml.on("click", ".gcost-cache-guide-btn", (e) => {
        e.preventDefault();
        e.stopPropagation();
        openCacheGuideModal();
    });

    modalHtml.on("click", ".gcost-live-seg-btn", function () {
        modalLiveSeg = String($(this).data("seg") || "logs");
        modalHtml.find(".gcost-live-inner").html(buildLiveStatsHtml(modalLogFilter, modalLogLimit, modalLiveSeg));
        syncDarkThemeInputs(modalHtml[0], resolveEffectiveDarkTheme(getSettings()));
    });

    modalHtml.on("click", "#gcost_live_csv_btn", () => exportLogsCsv());

    modalHtml.on("click", ".gcost-filter-chip[data-filter]", function () {
        modalLogFilter = String($(this).data("filter") || "all");
        modalLogLimit = 8;
        modalHtml.find(".gcost-live-inner").html(buildLiveStatsHtml(modalLogFilter, modalLogLimit, modalLiveSeg));
        syncDarkThemeInputs(modalHtml[0], resolveEffectiveDarkTheme(getSettings()));
    });

    modalHtml.on("click", "#gcost_log_more_btn", () => {
        modalLogLimit += 15;
        modalHtml.find(".gcost-live-inner").html(buildLiveStatsHtml(modalLogFilter, modalLogLimit, modalLiveSeg));
        syncDarkThemeInputs(modalHtml[0], resolveEffectiveDarkTheme(getSettings()));
    });

    // 모달 내 설정 탭 환율 탭 전환 (달러 / 엔화 — data-rate-tab 전용 스코프)
    modalHtml.find(".gcost-rate-tab-btn[data-rate-tab]").on("click", function () {
        const target = String($(this).data("rate-tab") || "usd");
        modalHtml.find(".gcost-rate-tab-btn[data-rate-tab]").removeClass("active").attr("aria-selected", "false");
        $(this).addClass("active").attr("aria-selected", "true");
        modalHtml.find(".gcost-rate-panel").hide();
        modalHtml.find(`.gcost-rate-panel[data-rate-panel="${target}"]`).show();
    });

    const syncRateTabBadges = () => {
        const uVal = parseFloat(modalHtml.find("#gcost_modal_exchange_rate").val());
        if (Number.isFinite(uVal) && uVal > 0) {
            const uRounded = Math.round(uVal);
            modalHtml.find('.gcost-rate-tab-btn[data-rate-tab="usd"]').text(`달러 ${uRounded.toLocaleString()}원`);
            modalHtml.find("#gcost_usd_rate_sub").text(`현재 ${uRounded.toLocaleString()}원`);
            modalHtml.find(".gcost-rate-chip[data-rate]").each(function () {
                $(this).toggleClass("active", Number($(this).data("rate")) === uRounded);
            });
        }
        const jVal = parseFloat(modalHtml.find("#gcost_modal_jpy_rate").val());
        if (Number.isFinite(jVal) && jVal > 0) {
            const jRounded = Math.round(jVal);
            modalHtml.find('.gcost-rate-tab-btn[data-rate-tab="jpy"]').text(`엔화 ${jRounded.toLocaleString()}원`);
            modalHtml.find("#gcost_jpy_rate_sub").text(`현재 ${jRounded.toLocaleString()}원`);
            modalHtml.find(".gcost-rate-chip[data-jpy-rate]").each(function () {
                $(this).toggleClass("active", Number($(this).data("jpy-rate")) === jRounded);
            });
        }
    };
    modalHtml.find("#gcost_modal_exchange_rate, #gcost_modal_jpy_rate").on("input", syncRateTabBadges);

    // 모달 내 설정 탭 이벤트 바인딩 (환율 칩 전용: [data-rate] / [data-jpy-rate] 한정해 중계 배수 칩과 충돌 방지)
    modalHtml.find(".gcost-rate-chip[data-rate]").on("click", function () {
        const rate = parseFloat($(this).data("rate"));
        if (!Number.isFinite(rate) || rate <= 0) return;
        modalHtml.find("#gcost_modal_exchange_rate").val(rate);
        modalHtml.find(".gcost-rate-chip[data-rate]").removeClass("active");
        $(this).addClass("active");
        syncRateTabBadges();
    });

    modalHtml.find(".gcost-rate-chip[data-jpy-rate]").on("click", function () {
        const jpyRate = parseFloat($(this).data("jpy-rate"));
        if (!Number.isFinite(jpyRate) || jpyRate <= 0) return;
        modalHtml.find("#gcost_modal_jpy_rate").val(jpyRate);
        modalHtml.find(".gcost-rate-chip[data-jpy-rate]").removeClass("active");
        $(this).addClass("active");
        syncRateTabBadges();
    });

    let modalAutoCacheRate = !!settings.autoCacheRate;
    let modalAutoBasePrompt = !!settings.autoBasePrompt;

    const syncCalibSummaryPill = () => {
        const consOn = modalHtml.find("#gcost_modal_conservative_mode").is(":checked");
        const pct = normalizeConservativeMarginPct(modalHtml.find("#gcost_modal_conservative_pct").val());
        const parts = [];
        if (consOn) parts.push(`보수적 +${pct}%`);
        parts.push((modalAutoCacheRate && modalAutoBasePrompt) ? "자동" : "일부 수동");
        modalHtml.find("#gcost_calib_summary_pill").text(parts.join(" · ")).toggleClass("is-active", consOn);
    };

    modalHtml.find("#gcost_modal_cache_rate").on("input", function () {
        modalAutoCacheRate = false;
        modalHtml.find("#gcost_modal_cache_val").text(`${$(this).val()}%`);
        modalHtml.find("#gcost_modal_auto_cache_btn").removeClass("active").text("자동 맞춤");
        modalHtml.find("#gcost_modal_cache_auto_tag").removeClass("is-auto").text("수동");
        modalHtml.find("#gcost_modal_cache_wrap").removeClass("is-auto-mode");
        modalHtml.find("#gcost_modal_cache_detail").text("수동 설정값").attr("title", "수동 설정값");
        syncCalibSummaryPill();
    });

    modalHtml.find("#gcost_modal_auto_cache_btn").on("click", function () {
        const curPresetVal = String(modalHtml.find("#gcost_modal_preset").val() || settings.preset || "");
        const est = estimateMeasuredCacheRate(0, curPresetVal);
        modalAutoCacheRate = true;
        modalHtml.find("#gcost_modal_cache_rate").val(est.rate);
        modalHtml.find("#gcost_modal_cache_val").text(`${est.rate}%`);
        modalHtml.find("#gcost_modal_cache_auto_tag").addClass("is-auto").text("자동");
        modalHtml.find("#gcost_modal_cache_wrap").addClass("is-auto-mode");
        modalHtml.find("#gcost_modal_cache_detail").text(est.detail).attr("title", `현재 기준: ${est.detail}`);
        $(this).addClass("active").text("자동").attr("title", `현재 기준: ${est.detail}`);
        syncCalibSummaryPill();
        if (window.toastr) {
            toastr.info(`추정 캐시 적중률 ${est.rate}% (${est.detail})`);
        }
    });

    modalHtml.find("#gcost_modal_base_prompt").on("input", function () {
        modalAutoBasePrompt = false;
        $(this).removeClass("is-auto-mode");
        modalHtml.find("#gcost_modal_auto_base_btn").removeClass("active").text("자동 측정");
        modalHtml.find("#gcost_modal_base_auto_tag").removeClass("is-auto").text("수동");
        modalHtml.find("#gcost_base_help_pop").text("수동 입력값");
        modalHtml.find("#gcost_base_help_btn").attr("title", "수동 입력값");
        syncCalibSummaryPill();
    });

    modalHtml.find("#gcost_modal_auto_base_btn").on("click", async function () {
        const $btn = $(this);
        $btn.text("측정 중…");
        const est = await estimateBasePromptTokens(upToIndex);
        modalAutoBasePrompt = true;
        const tipText = est.tooltip || `현재 산출: ${est.detail}`;
        modalHtml.find("#gcost_modal_base_prompt").val(est.tokens).addClass("is-auto-mode").attr("title", tipText);
        modalHtml.find("#gcost_modal_base_auto_tag").addClass("is-auto").text("자동");
        modalHtml.find("#gcost_base_help_pop").text(tipText);
        modalHtml.find("#gcost_base_help_btn").attr("title", tipText);
        $btn.addClass("active").text("자동").attr("title", tipText);
        syncCalibSummaryPill();
        if (window.toastr) {
            toastr.info(`고정 프롬프트 ${est.tokens.toLocaleString()}t (${est.detail})`);
        }
    });

    modalHtml.find("#gcost_base_help_btn").on("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        const pop = modalHtml.find("#gcost_base_help_pop");
        const willOpen = !pop.is(":visible");
        pop.toggle(willOpen);
        $(this).attr("aria-expanded", willOpen ? "true" : "false");
    });

    modalHtml.on("click", "#gcost_open_monthly_report_btn", () => {
        openMonthlyReportModal();
    });

    // 탭 2 최근 로그 행 터치/클릭 시 상세 토큰 내역 표시 (모바일 호버 불가 대응)
    modalHtml.on("click", ".gcost-log-row", function (e) {
        if ($(e.target).closest(".gcost-log-del-btn, .gcost-log-reg-btn").length) return;
        const tip = $(this).attr("title");
        if (tip && window.toastr) {
            toastr.info(toastText(tip.replace(/\n/g, " · ")), "호출 상세", { timeOut: 4000 });
        }
    });

    modalHtml.on("click", ".gcost-model-info-btn", function (e) {
        e.stopPropagation();
        const title = String($(this).attr("data-info-title") || "모델 안내");
        const note = String($(this).attr("data-info-note") || "");
        if (note && window.toastr) {
            toastr.info(toastText(note), toastText(title), { timeOut: 5000 });
        }
    });
    modalHtml.on("keydown", ".gcost-model-info-btn", function (e) {
        if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            $(this).trigger("click");
        }
    });

    modalHtml.on("click", ".gcost-cache-diag-card", function () {
        const title = String($(this).attr("data-diag-title") || "캐싱 진단");
        const tip = String($(this).attr("data-diag-tip") || "");
        if (tip && window.toastr) {
            toastr.info(toastText(tip), toastText(title), { timeOut: 5000 });
        }
    });
    modalHtml.on("keydown", ".gcost-cache-diag-card", function (e) {
        if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            $(this).trigger("click");
        }
    });

    // 미인식 모델 원클릭 커스텀 단가 등록 (비용 설정 탭으로 이동해 이름·키워드 자동 채움)
    modalHtml.on("click", ".gcost-log-reg-btn", function (e) {
        e.stopPropagation();
        const modelName = String($(this).data("model-name") || "").trim();
        if (!modelName) return;
        modalHtml.find(".gcost-tab-btn").removeClass("active").attr("aria-selected", "false");
        modalHtml.find('.gcost-tab-btn[data-tab="settings"]').addClass("active").attr("aria-selected", "true");
        modalHtml.find(".gcost-tab-panel").removeClass("active");
        modalHtml.find('.gcost-tab-panel[data-panel="settings"]').addClass("active");

        modalHtml.find("#gcost_modal_preset").val("custom").trigger("change");
        modalHtml.find("#gcost_modal_custom_name").val(modelName.slice(0, 30));
        modalHtml.find("#gcost_modal_custom_keywords").val(modelName.slice(0, 100));
        const boxEl = modalHtml.find("#gcost_modal_custom_box")[0];
        if (boxEl && typeof boxEl.scrollIntoView === "function") {
            boxEl.scrollIntoView({ behavior: "smooth", block: "center" });
        }
        modalHtml.find("#gcost_modal_in_base").trigger("focus").trigger("select");
        if (window.toastr) {
            toastr.info(`"${toastText(modelName)}" 단가를 입력한 뒤 [+ 프리셋 추가]를 눌러주세요.`);
        }
    });

    // 지갑 카드 D-Day 배지 클릭 시 만료일 사용 계획 펼침/접힘
    modalHtml.on("click", ".gcost-wallet-dday-btn", function () {
        const $card = $(this).closest(".gcost-wallet-card");
        const $plan = $card.find(".gcost-wallet-expiry-plan");
        if (!$plan.length) return;
        const willOpen = $plan.hasClass("gcost-hidden");
        $plan.toggleClass("gcost-hidden", !willOpen);
        $(this).attr("aria-expanded", willOpen ? "true" : "false");
        requestAnimationFrame(updateBottomFade);
    });

    // 탭 2 최근 로그 행 클릭/탭 시 인라인 비용 상세(기준 비용 + 보수적 여유분 = GCC 반영액) 토글
    modalHtml.on("click", ".gcost-log-row[data-log-expand='1']", function (e) {
        if ($(e.target).closest(".gcost-log-del-btn, .gcost-log-reg-btn").length) return;
        const $detail = $(this).next(".gcost-log-detail");
        if ($detail.length) {
            $detail.toggleClass("gcost-hidden");
            requestAnimationFrame(updateBottomFade);
        }
    });

    // 탭 2 최근 로그 개별 삭제 이벤트 (위임 바인딩 · 보정 이전/구버전 로그는 통계만 정리 vs 지갑 환급 선택)
    modalHtml.on("click", ".gcost-log-del-btn", function () {
        const triggerBtn = this;
        const logId = String($(this).attr("data-log-id") || "");
        const idx = parseInt($(this).attr("data-log-idx"), 10);
        if (!logId && isNaN(idx)) return;

        const promptAndDelete = (retryTargetLog = null, retryWallets = null, retryNotice = "") => {
            const logs = loadRecentLogs();
            const targetLog = retryTargetLog || (logId ? logs.find(l => l && l.id === logId) : null) || (!isNaN(idx) ? logs[idx] : null);
            if (!targetLog) return;
            const wallets = Array.isArray(retryWallets) ? retryWallets : loadWallets().items;
            const targetWallet = targetLog.walletId ? wallets.find(w => w && w.id === targetLog.walletId) : null;
            const calRelation = classifyLogWalletCalibrationRelation(targetLog, targetWallet);
            const expectedWalletState = {
                walletId: targetLog.walletId || "",
                walletEpoch: targetWallet ? Math.max(0, Math.floor(Number(targetWallet.calibrationEpoch) || 0)) : 0,
                walletDeducted: Number(targetLog.walletDeducted) || 0,
                relation: calRelation,
            };

            const executeDelete = async (refundWallet) => {
                const delOpts = { refundWallet, expectedWalletState };
                const ok = await withStorageWriteLock(() => deleteRecentLogById(logId, isNaN(idx) ? -1 : idx, delOpts));
                if (ok) {
                    refreshLiveAndCachePanels();
                    if (window.toastr) {
                        toastr.info(refundWallet ? "로그를 삭제하고 기록을 갱신했습니다." : "지갑 잔액은 유지한 채 로그와 통계만 정리했습니다.");
                    }
                    return;
                }
                if (delOpts.conflictInfo) {
                    if (window.toastr) {
                        toastr.warning("삭제를 확인하는 사이 지갑 보정 상태가 바뀌어 최신 기준으로 다시 확인합니다.");
                    }
                    const freshWallets = loadWallets().items;
                    promptAndDelete(delOpts.conflictInfo.log, freshWallets, "삭제를 확인하는 사이 지갑 보정 상태가 변경되었습니다.\n");
                }
            };

            if (targetWallet && (calRelation === "before_calibration" || calRelation === "legacy_unknown")) {
                openDeleteLogScopeModal(targetLog, targetWallet, calRelation, ({ refundWallet }) => {
                    void executeDelete(refundWallet);
                }, triggerBtn);
                return;
            }

            const confirmMsg = retryNotice + buildDeleteLogConfirmMessage(targetLog, wallets);
            if (!confirm(confirmMsg)) {
                $(triggerBtn).trigger("focus");
                return;
            }
            void executeDelete(true);
        };

        promptAndDelete();
    });

    // 직접 입력(Custom) 프리셋 선택 시 커스텀 단가 입력 박스 토글
    modalHtml.find("#gcost_modal_vertex_regional").on("change", function () {
        const checked = $(this).is(":checked");
        const patch = { vertexRegionalMarkup: checked };
        if (checked && getSettings().serviceTierMode === "flex") {
            patch.serviceTierMode = "auto";
        }
        updateSettings(patch);
        if (window.toastr) {
            toastr.info(checked
                ? "Vertex AI 비글로벌 지역(+10% 할증)을 적용했습니다."
                : "Vertex AI 비글로벌 할증을 해제했습니다.");
        }
        openCostModal(upToIndex, "settings", { silent: true });
    });

    modalHtml.find("#gcost_conservative_help_btn").on("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        const pop = modalHtml.find("#gcost_conservative_help_pop");
        const willOpen = !pop.is(":visible");
        pop.toggle(willOpen);
        $(this).attr("aria-expanded", willOpen ? "true" : "false");
    });

    modalHtml.find("#gcost_modal_conservative_mode").on("change", function () {
        const checked = $(this).is(":checked");
        const pct = normalizeConservativeMarginPct(modalHtml.find("#gcost_modal_conservative_pct").val());
        updateSettings({ conservativeMode: checked, conservativeMarginPct: pct });
        if (window.toastr) {
            toastr.info(checked
                ? `보수적 계산 모드(+${pct}%)를 적용했습니다.`
                : "보수적 계산 모드를 해제했습니다.");
        }
        openCostModal(upToIndex, "settings", { silent: true, keepCalibOpen: true });
    });

    let conservativeRerenderTimer = null;
    let isModalPointerDown = false;
    let pendingConservativeRerender = false;
    const scheduleConservativeRerender = () => {
        if (conservativeRerenderTimer) clearTimeout(conservativeRerenderTimer);
        conservativeRerenderTimer = setTimeout(() => {
            conservativeRerenderTimer = null;
            if (document.body.contains(modalHtml[0])) {
                openCostModal(upToIndex, "settings", { silent: true, keepCalibOpen: true });
            }
        }, 0);
    };
    const cleanupModalPointerListeners = () => {
        window.removeEventListener("pointerup", handleModalPointerRelease);
        window.removeEventListener("pointercancel", handleModalPointerRelease);
    };
    const handleModalPointerRelease = () => {
        cleanupModalPointerListeners();
        isModalPointerDown = false;
        if (pendingConservativeRerender) {
            pendingConservativeRerender = false;
            scheduleConservativeRerender();
        }
    };
    modalHtml.on("pointerdown", () => {
        isModalPointerDown = true;
        cleanupModalPointerListeners();
        window.addEventListener("pointerup", handleModalPointerRelease, { once: true });
        window.addEventListener("pointercancel", handleModalPointerRelease, { once: true });
    });

    modalHtml.find("#gcost_modal_conservative_pct").on("change", function () {
        const pct = normalizeConservativeMarginPct($(this).val());
        $(this).val(pct);
        updateSettings({ conservativeMarginPct: pct });
        if (getSettings().conservativeMode) {
            if (window.toastr) {
                toastr.info(`보수적 계산 여유분을 +${pct}%로 변경했습니다.`);
            }
            // [v3.5.8 QA R1/L2] 포인터를 꾹 누른 상태(길게 누르기 포함)에서는 리렌더를 보류해 클릭 씹힘 원천 차단
            if (isModalPointerDown) {
                pendingConservativeRerender = true;
            } else {
                scheduleConservativeRerender();
            }
        }
    });

    modalHtml.on("click", ".gcost-tier-chip", function () {
        const nextTier = String($(this).data("tier") || "auto");
        const patch = { serviceTierMode: nextTier };
        if (nextTier === "flex" && getSettings().vertexRegionalMarkup) {
            patch.vertexRegionalMarkup = false;
        }
        updateSettings(patch);
        if (window.toastr) {
            const label = nextTier === "flex"
                ? "Flex (-50% 할인 고정)"
                : (nextTier === "standard" ? "Standard (정가 고정)" : "자동 감지");
            toastr.info(`서비스 티어 계산을 '${label}' 모드로 변경했습니다.`);
        }
        openCostModal(upToIndex, "settings", { silent: true });
    });

    modalHtml.find("#gcost_modal_preset").on("change", function () {
        const val = $(this).val();
        const curS = getSettings();
        if (val === "custom") {
            modalHtml.find("#gcost_modal_custom_box").show();
            modalHtml.find("#gcost_modal_preset_meta").hide().html("");
        } else {
            modalHtml.find("#gcost_modal_custom_box").hide();
            const found = findPresetByKey(val, curS);
            if (found) {
                modalHtml.find("#gcost_modal_in_base").val(found.inBase);
                modalHtml.find("#gcost_modal_cache_base").val(found.cacheBase);
                modalHtml.find("#gcost_modal_out_base").val(found.outBase);
            }
            modalHtml.find("#gcost_modal_preset_meta").html(buildPresetMetaHtml(val, curS)).show();
        }
    });

    // 중계 단가 배수 드롭다운 · 직접 설정 토글 · 도움말 연동
    modalHtml.find("#gcost_proxy_help_btn").on("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        const pop = modalHtml.find("#gcost_proxy_help_pop");
        const willOpen = !pop.is(":visible");
        pop.toggle(willOpen);
        $(this).attr("aria-expanded", willOpen ? "true" : "false");
    });
    modalHtml.find("#gcost_modal_proxy_select").on("change", function () {
        const val = String($(this).val() || "1");
        const $tray = modalHtml.find("#gcost_modal_proxy_custom_tray");
        if (val === "custom") {
            $tray.slideDown(140, () => {
                modalHtml.find("#gcost_modal_proxy_mult").trigger("focus").trigger("select");
            });
            return;
        }
        const multVal = parseFloat(val);
        if (Number.isFinite(multVal) && multVal > 0) {
            modalHtml.find("#gcost_modal_proxy_mult").val(multVal);
        }
        $tray.slideUp(120);
    });

    modalHtml.find("#gcost_modal_add_custom_btn").on("click", () => {
        const cName = String(modalHtml.find("#gcost_modal_custom_name").val() || "").trim();
        const cKeywords = String(modalHtml.find("#gcost_modal_custom_keywords").val() || "").trim();
        const cIn = parseFloat(modalHtml.find("#gcost_modal_in_base").val());
        const cCache = parseFloat(modalHtml.find("#gcost_modal_cache_base").val());
        const cOut = parseFloat(modalHtml.find("#gcost_modal_out_base").val());

        if (!cName) {
            if (window.toastr) toastr.warning("단가 이름을 입력해 주세요.");
            return;
        }
        if (isNaN(cIn) || cIn < 0 || isNaN(cCache) || cCache < 0 || isNaN(cOut) || cOut < 0) {
            if (window.toastr) toastr.warning("입력·캐시·출력 단가를 0 이상의 숫자로 입력해 주세요.");
            return;
        }

        const cur = getSettings();
        const list = Array.isArray(cur.customPresets) ? [...cur.customPresets] : [];
        const newId = `custom_${Date.now()}`;
        const newPresetObj = {
            id: newId,
            label: cName,
            keywords: cKeywords,
            tierThreshold: 200000,
            inBase: cIn,
            cacheBase: cCache,
            outBase: cOut,
            inHigh: cIn,
            cacheHigh: cCache,
            outHigh: cOut,
        };
        list.push(newPresetObj);

        updateSettings({
            customPresets: list,
            preset: newId,
            customName: cName,
            inBase: cIn, cacheBase: cCache, outBase: cOut,
            inHigh: cIn, cacheHigh: cCache, outHigh: cOut,
        });

        const matchedFallback = findMatchingFallbackLogs(newPresetObj);
        let didRecalc = false;
        if (matchedFallback.length > 0) {
            const curWallets = loadWallets().items;
            let walletApplyCount = 0;
            let statsOnlyCount = 0;
            for (const fl of matchedFallback) {
                const wObj = fl.walletId ? curWallets.find(w => w && w.id === fl.walletId) : null;
                const rel = classifyLogWalletCalibrationEpoch(fl, wObj);
                if (wObj && rel === "current") walletApplyCount += 1;
                else statsOnlyCount += 1;
            }
            const scopeNote = walletApplyCount > 0 && statsOnlyCount > 0
                ? `(최근 로그·일별 통계 ${matchedFallback.length}건 교정 · 보정 후 기록 ${walletApplyCount}건만 지갑 차액 반영, 보정 전/미연결 ${statsOnlyCount}건은 지갑 유지)`
                : walletApplyCount > 0
                    ? `(최근 로그 · 일별 통계 · 지갑 차액 ${walletApplyCount}건 · 현재 채팅 배지가 함께 교정됩니다)`
                    : `(최근 로그 · 일별 통계 · 현재 채팅 배지만 교정되며, 보정된 지갑 잔액은 유지됩니다)`;
            if (confirm(`임시 단가로 계산된 "${cName}" 기존 기록 ${matchedFallback.length}건도 새 단가로 다시 계산할까요?\n${scopeNote}`)) {
                const res = recalcFallbackLogsForCustomPreset(newPresetObj);
                didRecalc = true;
                if (res.updatedMsgs > 0) {
                    saveChatConditional();
                    renderAllBadges();
                }
                if (window.toastr) {
                    toastr.success(`"${toastText(cName)}" 단가를 추가하고 기존 임시 기록 ${res.updatedLogs}건을 새 단가로 교정했습니다.`);
                }
            }
        }
        if (!didRecalc && window.toastr) {
            toastr.success(`"${toastText(cName)}" 커스텀 프리셋을 추가했습니다. 다음 턴부터 새 단가로 자동 계산돼요.`);
        }
        openCostModal(upToIndex, "settings", { silent: true, resetPresetDraft: true });
    });

    // 저장된 커스텀 프리셋 삭제 버튼
    modalHtml.on("click", ".gcost-custom-del-btn", function () {
        const delId = String($(this).data("custom-id") || "");
        if (!delId) return;
        const cur = getSettings();
        const target = (cur.customPresets || []).find(c => c.id === delId);
        if (!confirm(`"${target?.label || "커스텀"}" 프리셋을 삭제할까요?`)) return;

        const nextList = (cur.customPresets || []).filter(c => c.id !== delId);
        const patch = { customPresets: nextList };
        if (cur.preset === delId) {
            const defKey = getDefaultPresetKey();
            const { label, shortLabel, group, provider, platforms, platformNote, compareSubNote, ...pricing } = PRESETS[defKey];
            Object.assign(patch, { preset: defKey, ...pricing });
        }
        updateSettings(patch);
        if (window.toastr) toastr.info("커스텀 프리셋을 삭제했습니다.");
        openCostModal(upToIndex, "settings", { silent: true, resetPresetDraft: true });
    });

    let modalBudgetCurrency = getBudgetCurrency(getSettings());
    const initCurS = getSettings();
    const budgetDrafts = prevState?.budgetDrafts || {
        KRW: { daily: String(initCurS.dailyBudgetKrw || 0), monthly: String(initCurS.monthlyBudgetKrw || 0) },
        USD: { daily: String(initCurS.dailyBudgetUsd || 0), monthly: String(initCurS.monthlyBudgetUsd || 0) },
        JPY: { daily: String(initCurS.dailyBudgetJpy || 0), monthly: String(initCurS.monthlyBudgetJpy || 0) },
    };
    modalHtml.data("gcostBudgetDrafts", budgetDrafts);

    const saveCurrentBudgetDraft = () => {
        budgetDrafts[modalBudgetCurrency] = {
            daily: String(modalHtml.find("#gcost_modal_daily_budget").val() ?? ""),
            monthly: String(modalHtml.find("#gcost_modal_monthly_budget").val() ?? ""),
        };
    };
    modalHtml.find("#gcost_modal_daily_budget, #gcost_modal_monthly_budget").on("input", saveCurrentBudgetDraft);

    const applyBudgetCurrencyUi = (nextCur) => {
        modalBudgetCurrency = nextCur;
        modalHtml.find(".gcost-budget-cur-btn").removeClass("active").attr("aria-selected", "false");
        modalHtml.find(`.gcost-budget-cur-btn[data-bcur="${nextCur}"]`).addClass("active").attr("aria-selected", "true");
        const unit = nextCur === "USD" ? "$" : (nextCur === "JPY" ? "¥" : "원");
        const dStep = nextCur === "USD" ? "any" : (nextCur === "JPY" ? "100" : "1000");
        const mStep = nextCur === "USD" ? "any" : (nextCur === "JPY" ? "500" : "5000");
        const draft = budgetDrafts[nextCur] || { daily: "0", monthly: "0" };
        modalHtml.find("#gcost_modal_daily_budget_lbl").text(`일일 예산 (${unit} · 0=끔)`);
        modalHtml.find("#gcost_modal_monthly_budget_lbl").text(`월간 예산 (${unit} · 0=끔)`);
        modalHtml.find("#gcost_modal_daily_budget").attr("step", dStep).val(draft.daily);
        modalHtml.find("#gcost_modal_monthly_budget").attr("step", mStep).val(draft.monthly);
    };

    modalHtml.on("click", ".gcost-budget-cur-btn", function () {
        const nextCur = String($(this).data("bcur") || "KRW").toUpperCase();
        if (!["KRW", "USD", "JPY"].includes(nextCur)) return;
        saveCurrentBudgetDraft();
        applyBudgetCurrencyUi(nextCur);
    });

    modalHtml.find("#gcost_modal_save_recalc").on("click", () => {
        pendingConservativeRerender = false;
        if (conservativeRerenderTimer) {
            clearTimeout(conservativeRerenderTimer);
            conservativeRerenderTimer = null;
        }
        const newRate = parseFloat(modalHtml.find("#gcost_modal_exchange_rate").val());
        const newJpyRate = parseFloat(modalHtml.find("#gcost_modal_jpy_rate").val());
        const newPreset = modalHtml.find("#gcost_modal_preset").val();
        const newCache = parseInt(modalHtml.find("#gcost_modal_cache_rate").val(), 10);
        const newBasePrompt = parseInt(modalHtml.find("#gcost_modal_base_prompt").val(), 10);
        const rawDailyBudgetStr = String(modalHtml.find("#gcost_modal_daily_budget").val() ?? "").trim();
        const rawMonthlyBudgetStr = String(modalHtml.find("#gcost_modal_monthly_budget").val() ?? "").trim();
        const newDailyBudget = rawDailyBudgetStr === "" ? 0 : parseFloat(rawDailyBudgetStr);
        const newMonthlyBudget = rawMonthlyBudgetStr === "" ? 0 : parseFloat(rawMonthlyBudgetStr);
        const newVertexRegional = modalHtml.find("#gcost_modal_vertex_regional").is(":checked");
        const newProxyMult = parseFloat(modalHtml.find("#gcost_modal_proxy_mult").val());
        const newConservativeMode = modalHtml.find("#gcost_modal_conservative_mode").is(":checked");
        const newConservativePct = normalizeConservativeMarginPct(modalHtml.find("#gcost_modal_conservative_pct").val());

        const patch = {
            autoBasePrompt: modalAutoBasePrompt,
            autoCacheRate: modalAutoCacheRate,
            vertexRegionalMarkup: newVertexRegional,
            conservativeMode: newConservativeMode,
            conservativeMarginPct: newConservativePct,
            budgetCurrency: modalBudgetCurrency,
        };
        if (Number.isFinite(newProxyMult) && newProxyMult > 0) {
            patch.proxyRateMultiplier = Math.min(10, Math.max(0.05, Math.round(newProxyMult * 1000) / 1000));
        } else {
            patch.proxyRateMultiplier = 1;
        }
        if (!isNaN(newRate) && newRate > 0) patch.exchangeRate = newRate;
        if (!isNaN(newJpyRate) && newJpyRate > 0) patch.jpyExchangeRate100 = newJpyRate;
        if (!isNaN(newCache)) patch.cacheRate = Math.min(99, Math.max(0, newCache));
        if (!isNaN(newBasePrompt) && newBasePrompt >= 0) patch.basePromptTokens = newBasePrompt;
        if (Number.isFinite(newDailyBudget) && newDailyBudget >= 0) {
            if (modalBudgetCurrency === "USD") patch.dailyBudgetUsd = Math.round(newDailyBudget * 100) / 100;
            else if (modalBudgetCurrency === "JPY") patch.dailyBudgetJpy = Math.round(newDailyBudget);
            else patch.dailyBudgetKrw = Math.round(newDailyBudget);
        }
        if (Number.isFinite(newMonthlyBudget) && newMonthlyBudget >= 0) {
            if (modalBudgetCurrency === "USD") patch.monthlyBudgetUsd = Math.round(newMonthlyBudget * 100) / 100;
            else if (modalBudgetCurrency === "JPY") patch.monthlyBudgetJpy = Math.round(newMonthlyBudget);
            else patch.monthlyBudgetKrw = Math.round(newMonthlyBudget);
        }
        notifiedBudgetFlags.clear();

        const matchedPreset = findPresetByKey(newPreset, getSettings());
        if (newPreset && matchedPreset) {
            const { label, shortLabel, isCustom, group, provider, platforms, platformNote, compareSubNote, ...pricing } = matchedPreset;
            Object.assign(patch, { preset: newPreset, ...pricing });
        } else if (newPreset === "custom") {
            const cName = String(modalHtml.find("#gcost_modal_custom_name").val() || "").trim() || "직접 입력";
            const cIn = parseFloat(modalHtml.find("#gcost_modal_in_base").val());
            const cCache = parseFloat(modalHtml.find("#gcost_modal_cache_base").val());
            const cOut = parseFloat(modalHtml.find("#gcost_modal_out_base").val());
            patch.preset = "custom";
            patch.customName = cName;
            if (!isNaN(cIn) && cIn >= 0) { patch.inBase = cIn; patch.inHigh = cIn; }
            if (!isNaN(cCache) && cCache >= 0) { patch.cacheBase = cCache; patch.cacheHigh = cCache; }
            if (!isNaN(cOut) && cOut >= 0) { patch.outBase = cOut; patch.outHigh = cOut; }
        }

        updateSettings(patch);

        const updated = getSettings();
        renderAllBadges();
        if (window.toastr) toastr.success(`환율 ${updated.exchangeRate.toLocaleString()}원으로 저장하고 다시 계산했습니다.`);
        openCostModal(upToIndex, "chat", { silent: true });
    });

    // [v3.6.1 QA R1/N1/N2/N3] silent 재렌더 시 미저장 입력·서브탭·스크롤 위치·포커스 복원
    if (prevState) {
        if (prevState.dirty) {
            const d = prevState.dirty;
            if (d.exchangeRate !== undefined && d.exchangeRate !== null) {
                modalHtml.find("#gcost_modal_exchange_rate").val(d.exchangeRate);
            }
            if (d.jpyRate !== undefined && d.jpyRate !== null) {
                modalHtml.find("#gcost_modal_jpy_rate").val(d.jpyRate);
            }
            syncRateTabBadges();
            if (prevState.rateTab === "jpy") {
                modalHtml.find('.gcost-rate-tab-btn[data-rate-tab="jpy"]').trigger("click");
            }
            if (prevState.walletAddOpen) {
                modalHtml.find("#gcost_w_add_form").show();
                modalHtml.find("#gcost_w_toggle_form_btn").removeClass("active").text("접기");
                const wd = prevState.walletAddDraft;
                if (wd) {
                    if (wd.name !== undefined) modalHtml.find("#gcost_w_name").val(wd.name);
                    if (wd.currency !== undefined) modalHtml.find("#gcost_w_currency").val(wd.currency).trigger("change");
                    if (wd.amount !== undefined) modalHtml.find("#gcost_w_amount").val(wd.amount);
                    if (wd.expires !== undefined) modalHtml.find("#gcost_w_expires").val(wd.expires);
                    if (wd.profile !== undefined) modalHtml.find("#gcost_w_profile").val(wd.profile);
                }
            }
            if (prevState.walletEditDraft?.id) {
                const ed = prevState.walletEditDraft;
                const safeEditId = String(ed.id).replace(/"/g, '\\"');
                const $editBox = modalHtml.find(`.gcost-wallet-edit-box[data-wallet-edit-id="${safeEditId}"]`);
                if ($editBox.length) {
                    $editBox.show();
                    if (ed.name !== undefined) $editBox.find(".gcost-we-name").val(ed.name);
                    if (ed.provider !== undefined) $editBox.find(".gcost-we-provider").val(ed.provider);
                    if (ed.keys !== undefined) $editBox.find(".gcost-we-keys").val(ed.keys);
                    if (ed.expires !== undefined) $editBox.find(".gcost-we-expires").val(ed.expires);
                    if (ed.mult !== undefined) $editBox.find(".gcost-we-mult").val(ed.mult);
                    const safePlat = (ed.plat === "ais" || ed.plat === "vertex") ? ed.plat : "";
                    const $platGroup = $editBox.find(".gcost-we-plat-pills");
                    $platGroup.attr("data-plat-value", safePlat);
                    $platGroup.find(".gcost-we-plat-btn").removeClass("active");
                    $platGroup.find(`.gcost-we-plat-btn[data-plat="${safePlat}"]`).addClass("active");
                }
            }
            if (d.preset && modalHtml.find(`#gcost_modal_preset option[value="${String(d.preset).replace(/"/g, '\\"')}"]`).length) {
                modalHtml.find("#gcost_modal_preset").val(d.preset).trigger("change");
                if (d.preset === "custom") {
                    if (d.customName !== undefined) modalHtml.find("#gcost_modal_custom_name").val(d.customName);
                    if (d.customKeywords !== undefined) modalHtml.find("#gcost_modal_custom_keywords").val(d.customKeywords);
                    if (d.inBase !== undefined) modalHtml.find("#gcost_modal_in_base").val(d.inBase);
                    if (d.cacheBase !== undefined) modalHtml.find("#gcost_modal_cache_base").val(d.cacheBase);
                    if (d.outBase !== undefined) modalHtml.find("#gcost_modal_out_base").val(d.outBase);
                }
            }
            if (d.proxySelect !== undefined && d.proxySelect !== null) {
                modalHtml.find("#gcost_modal_proxy_select").val(d.proxySelect);
                if (d.proxySelect === "custom") {
                    modalHtml.find("#gcost_modal_proxy_custom_tray").show();
                } else {
                    modalHtml.find("#gcost_modal_proxy_custom_tray").hide();
                }
            }
            if (d.proxyMult !== undefined && d.proxyMult !== null) {
                modalHtml.find("#gcost_modal_proxy_mult").val(d.proxyMult);
            }
            if (!d.autoCache && d.cacheRate !== undefined && d.cacheRate !== null) {
                modalHtml.find("#gcost_modal_cache_rate").val(d.cacheRate);
                modalHtml.find("#gcost_modal_cache_val").text(`${d.cacheRate}%`);
                modalAutoCacheRate = false;
                modalHtml.find("#gcost_modal_auto_cache_btn").removeClass("active").text("자동 맞춤");
                modalHtml.find("#gcost_modal_cache_auto_tag").removeClass("is-auto").text("수동");
                modalHtml.find("#gcost_modal_cache_wrap").removeClass("is-auto-mode");
                modalHtml.find("#gcost_modal_cache_detail").text("수동 설정값").attr("title", "수동 설정값");
            }
            if (!d.autoBase && d.basePrompt !== undefined && d.basePrompt !== null) {
                modalHtml.find("#gcost_modal_base_prompt").val(d.basePrompt);
                modalAutoBasePrompt = false;
                modalHtml.find("#gcost_modal_base_prompt").removeClass("is-auto-mode");
                modalHtml.find("#gcost_modal_auto_base_btn").removeClass("active").text("자동 측정");
                modalHtml.find("#gcost_modal_base_auto_tag").removeClass("is-auto").text("수동");
            }
            if (prevState.budgetCur && ["KRW", "USD", "JPY"].includes(prevState.budgetCur)) {
                if (d.dailyBudget !== undefined || d.monthlyBudget !== undefined) {
                    budgetDrafts[prevState.budgetCur] = {
                        daily: String(d.dailyBudget ?? ""),
                        monthly: String(d.monthlyBudget ?? ""),
                    };
                }
                applyBudgetCurrencyUi(prevState.budgetCur);
            }
            syncCalibSummaryPill();
        }
        if (prevState.sameTab) {
            requestAnimationFrame(() => {
                if ($modalBodyEl[0]) {
                    $modalBodyEl[0].scrollTop = prevState.scrollTop || 0;
                }
                updateBottomFade();
                const curActive = document.activeElement;
                const userMovedInsideModal = Boolean(curActive && curActive !== document.body && modalHtml[0]?.contains(curActive));
                if (!userMovedInsideModal) {
                    let focusTarget = null;
                    if (prevState.restoreFocusSelector) {
                        focusTarget = modalHtml.find(prevState.restoreFocusSelector).filter(":visible")[0]
                            || modalHtml.find(".gcost-tab-btn.active")[0];
                    } else if (prevState.activeFocusId) {
                        focusTarget = modalHtml.find(`#${prevState.activeFocusId}`)[0];
                    }
                    if (focusTarget && typeof focusTarget.focus === "function") {
                        try { focusTarget.focus({ preventScroll: true }); } catch { focusTarget.focus(); }
                    }
                }
            });
        }
    }

    const restoreMainFocus = setupModalFocusManagement(modalHtml, ".gcost-tab-btn.active", prevFocusBeforeModal, !isSilentRerender);
    const closeModal = () => {
        pendingConservativeRerender = false;
        if (conservativeRerenderTimer) {
            clearTimeout(conservativeRerenderTimer);
            conservativeRerenderTimer = null;
        }
        cleanupModalPointerListeners();
        modalHtml.remove();
        restoreMainFocus();
    };
    let modalOverlayMouseDown = false;
    modalHtml.find("#gcost_open_extset_btn").on("click", () => openExtensionSettingsModal((fullReload, restoredSettingKeys) => {
        if (fullReload) {
            const curTab = modalHtml.find(".gcost-tab-btn.active").data("tab") || "settings";
            openCostModal(upToIndex, curTab, { silent: true, restoredSettingKeys: Array.isArray(restoredSettingKeys) ? restoredSettingKeys : [] });
        } else {
            refreshLiveAndCachePanels();
        }
    }));
    modalHtml.find(".gcost-modal-close").on("click", closeModal);
    modalHtml.on("mousedown", function (e) {
        modalOverlayMouseDown = $(e.target).hasClass("gcost-modal-overlay");
    });
    modalHtml.on("click", function (e) {
        if (modalOverlayMouseDown && $(e.target).hasClass("gcost-modal-overlay")) closeModal();
        modalOverlayMouseDown = false;
    });

    if (currentChatResult || (chat && chat.length > 0)) {
        modalHtml.find("#gcost_apply_badges_btn").on("click", async () => {
            const activeResult = await ensureChatResultLoaded();
            if (!activeResult) return;
            let appliedCount = 0;
            let preservedCount = 0;
            const badgeTierState = getEstimateTierState(
                settings,
                settings.preset === "custom" || Boolean(activePresetObj?.isCustom),
                isGeminiPresetKey(settings.preset)
            );
            activeResult.turnRecords.forEach(t => {
                const msg = chat[t.index];
                if (!msg) return;
                if (!msg.extra) msg.extra = {};
                const prev = msg.extra.gemini_cost;
                // 이미 API 실측(isEstimated === false)으로 정확히 기록된 말풍선 배지는 덮어쓰지 않고 보존
                if (prev && prev.isEstimated === false && prev.totalInput > 0) {
                    preservedCount += 1;
                    return;
                }
                appliedCount += 1;
                msg.extra.gemini_cost = {
                    category: "main",
                    modelKey: settings.preset,
                    modelLabel: activeShort,
                    normalInput: t.normalInput,
                    cacheTokens: t.cacheTokens,
                    outTokens: t.outTokens,
                    thinkTokens: t.thinkTokens,
                    totalInput: t.totalInput,
                    isHighTier: t.isHighTier,
                    tierThreshold: Number(settings.tierThreshold) || 200000,
                    isEstimated: true,
                    isFlex: badgeTierState.isFlex,
                    regionalMult: badgeTierState.regionalMult,
                    proxyMult: badgeTierState.proxyMult,
                    conservativeMult: badgeTierState.conservativeMult,
                    costUsd: t.costUsd,
                    costKrw: t.costKrw,
                    exchangeRate: settings.exchangeRate,
                    ...(prev?.rerollCount > 0 ? {
                        rerollCount: prev.rerollCount,
                        rerollExtraUsd: prev.rerollExtraUsd || 0,
                        rerollExtraKrw: prev.rerollExtraKrw || 0,
                    } : {}),
                };
            });
            await saveChatConditional();
            renderAllBadges();
            if (window.toastr) {
                const msgText = preservedCount > 0
                    ? `과거 ${appliedCount}개 말풍선에 적용했습니다. (API 실측 ${preservedCount}개 보존)`
                    : `채팅 말풍선 ${appliedCount}개에 비용 배지를 일괄 적용했습니다.`;
                toastr.success(msgText);
            }
            closeModal();
        });
    }
}

function formatCost(usd, krw, mode, jpyRate100 = null) {
    const safeUsd = Number.isFinite(Number(usd)) ? Number(usd) : 0;
    const safeKrw = Number.isFinite(Number(krw)) ? Number(krw) : 0;
    if (mode === "krw") return `${Math.round(safeKrw).toLocaleString()}원`;
    if (mode === "usd") return `$${safeUsd.toFixed(2)}`;
    if (mode !== "jpy" && mode !== "krw_jpy" && mode !== "usd_jpy" && mode !== "all") {
        return `${Math.round(safeKrw).toLocaleString()}원 ($${safeUsd.toFixed(2)})`;
    }
    const krwStr = `${Math.round(safeKrw).toLocaleString()}원`;
    const usdStr = `$${safeUsd.toFixed(2)}`;
    const rate100 = (Number.isFinite(Number(jpyRate100)) && Number(jpyRate100) > 0)
        ? Number(jpyRate100)
        : getJpyRate100();
    const jpyStr = fmtJpy(krwToJpy(safeKrw, rate100));
    if (mode === "jpy") return jpyStr;
    if (mode === "krw_jpy") return `${krwStr} (${jpyStr})`;
    if (mode === "usd_jpy") return `${jpyStr} (${usdStr})`;
    return `${krwStr} (${usdStr} · ${jpyStr})`;
}

function ensureChatEventDelegation(chatEl) {
    if (!chatEl || boundChatRoots.has(chatEl)) return;
    boundChatRoots.add(chatEl);

    $(chatEl).on("click", ".gcost-badge", function (e) {
        e.stopPropagation();
        const idx = parseInt(this.dataset.mesid, 10);
        if (!isNaN(idx)) openCostModal(idx, "chat");
    });

    $(chatEl).on("keydown", ".gcost-badge", function (e) {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        e.stopPropagation();
        const idx = parseInt(this.dataset.mesid, 10);
        if (!isNaN(idx)) openCostModal(idx, "chat");
    });

    $(chatEl).on("click", ".gcost_mes_calc_btn", function () {
        const $btn = $(this);
        const $mes = $btn.closest(".mes");
        const $extraBtns = $mes.find(".extraMesButtons");
        const mesId = parseInt($mes.attr("mesid"), 10);
        setTimeout(() => {
            closeExtraMesButtons($mes, $extraBtns, $btn);
            openCostModal(isNaN(mesId) ? null : mesId, "chat");
        }, 0);
    });
}

let badgeRenderRafId = 0;
let badgeDelayedTimer = null;
function scheduleRenderAllBadges() {
    if (badgeRenderRafId) return;
    if (typeof requestAnimationFrame === "function") {
        badgeRenderRafId = requestAnimationFrame(() => {
            badgeRenderRafId = 0;
            renderAllBadges();
        });
    } else {
        badgeRenderRafId = setTimeout(() => {
            badgeRenderRafId = 0;
            renderAllBadges();
        }, 16);
    }
}

function scheduleDelayedBadgeRender(delayMs = 120) {
    if (badgeDelayedTimer) clearTimeout(badgeDelayedTimer);
    badgeDelayedTimer = setTimeout(() => {
        badgeDelayedTimer = null;
        scheduleRenderAllBadges();
    }, delayMs);
}

function renderAllBadges() {
    const settings = getSettings();
    const chatEl = document.getElementById("chat");
    if (!chatEl) return;

    ensureChatEventDelegation(chatEl);

    if (!settings.enabled || settings.showBadges === false) {
        chatEl.querySelectorAll(".gcost-badge").forEach(el => el.remove());
        return;
    }

    // [최적화] 실제 DOM 변경 직전에만 scrollHeight를 1회 측정해 변경 없는 호출의 강제 리플로우 제거
    let wasNearBottom = null;
    const measureNearBottomOnce = () => {
        if (wasNearBottom === null) {
            wasNearBottom = (chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight) < 80;
        }
    };

    // [최적화] DOM을 1회만 순회하여 mesid → .mes_block 맵 구축 (기존 O(N²) 셀렉터 조회 제거)
    const blockByMesId = new Map();
    const mesNodes = chatEl.querySelectorAll(".mes");
    for (const mesNode of mesNodes) {
        const idStr = mesNode.getAttribute("mesid");
        if (idStr === null) continue;
        const block = mesNode.querySelector(".mes_block");
        if (block) blockByMesId.set(Number(idStr), block);
    }

    const curJpy100 = getJpyRate100(settings);
    let cumulativeUsd = 0;
    let cumulativeKrw = 0;
    let domChanged = false;
    const validMesIds = new Set();

    chat.forEach((msg, index) => {
        const curSwipeIdx = Number.isInteger(msg?.swipe_id) ? msg.swipe_id : 0;
        const info = msg?.extra?.gemini_cost
            || (Array.isArray(msg?.swipe_info) ? msg.swipe_info[curSwipeIdx]?.extra?.gemini_cost : null);
        if (!info) return;

        const baseUsd = Number(info.costUsd) || 0;
        const baseKrw = Number(info.costKrw) || 0;
        const rerollCount = Number(info.rerollCount) || 0;
        const rerollExtraUsd = Number(info.rerollExtraUsd) || 0;
        const rerollExtraKrw = Number(info.rerollExtraKrw) || 0;
        const turnTotalUsd = baseUsd + rerollExtraUsd;
        const turnTotalKrw = baseKrw + rerollExtraKrw;

        cumulativeUsd += turnTotalUsd;
        cumulativeKrw += turnTotalKrw;

        const blockEl = blockByMesId.get(index);
        if (!blockEl) return;
        validMesIds.add(index);

        const turnText = formatCost(baseUsd, baseKrw, settings.displayMode, curJpy100);
        const totalText = formatCost(cumulativeUsd, cumulativeKrw, settings.displayMode, curJpy100);
        const tierThresholdVal = Number(info.tierThreshold) || Number(findPresetByKey(info.modelKey, settings)?.tierThreshold) || 200000;
        const sig = `${settings.displayMode}|${curJpy100}|${info.modelLabel || ""}|${turnText}|${totalText}|${rerollCount}|${Math.round(turnTotalKrw)}|${info.isHighTier ? tierThresholdVal : 0}|${info.isEstimated ? 1 : 0}|${info.isFlex ? 1 : 0}|${info.regionalMult || 1}|${info.proxyMult || 1}|${info.conservativeMult || 1}|${info.totalInput || 0}|${info.cacheTokens || 0}|${info.cacheWriteTokens || 0}|${info.outTokens || 0}|${info.thinkTokens || 0}|${info.exchangeRate || 0}|${info.costSource || ""}|${info.pricingMatched === false ? 0 : 1}`;

        // [최적화] 이미 동일한 내용의 배지가 붙어 있으면 DOM을 건드리지 않고 스킵 (리플로우 99% 감소)
        const existingBadge = blockEl.querySelector(":scope > .gcost-badge");
        if (existingBadge && existingBadge.dataset.sig === sig && existingBadge.dataset.mesid === String(index)) {
            return;
        }
        measureNearBottomOnce();
        if (existingBadge) existingBadge.remove();

        const modelTag = info.modelLabel ? `<span class="gcost-model-pill">${escapeHtml(info.modelLabel)}</span>` : "";
        const flexPill = info.isFlex ? `<span class="gcost-flex-pill">Flex</span>` : "";
        const consPctBadge = Number(info.conservativeMult) > 1 ? Math.round((Number(info.conservativeMult) - 1) * 1000) / 10 : 0;
        const consPill = consPctBadge > 0 ? `<span class="gcost-cons-pill" title="보수적 계산 +${consPctBadge}% 적용">(+${consPctBadge}%)</span>` : "";
        const rerollTag = rerollCount > 0
            ? `<span class="gcost-reroll-tag" title="리롤/재생성 ${rerollCount}회 추가 (이 턴 총 ${Math.round(turnTotalKrw).toLocaleString()}원)">리롤+${rerollCount} · ${Math.round(turnTotalKrw).toLocaleString()}원</span>`
            : "";
        const tierTag = info.isHighTier ? `<span class="gcost-tier-tag">${fmtK(tierThresholdVal)}+</span>` : "";
        const estPrefix = info.isEstimated ? "약 " : "";

        const safeTotalIn = Number(info.totalInput) || 0;
        const safeCacheIn = Number(info.cacheTokens) || 0;
        const safeCacheWriteIn = Number(info.cacheWriteTokens) || 0;
        const safeNormalIn = Number(info.normalInput) || 0;
        const safeOut = Number(info.outTokens) || 0;
        const safeThink = Number(info.thinkTokens) || 0;
        const safeRate = Number(info.exchangeRate) || settings.exchangeRate || 1400;
        const badgeSourceText = info.costSource === "copilot"
            ? "Copilot 실측"
            : (info.costSource === "openrouter"
                ? "OpenRouter 실측"
                : (info.isEstimated ? "추정치" : "API 실측"));
        const fallbackNote = (info.pricingMatched === false && info.costSource !== "copilot" && info.costSource !== "openrouter")
            ? " · 선택 프리셋 기준(단가 미확인)"
            : "";
        const writePart = safeCacheWriteIn > 0 ? ` / 쓰기 ${safeCacheWriteIn.toLocaleString()}` : "";

        const multTags = [];
        if (info.isFlex) multTags.push("Flex -50%");
        else if (Number(info.regionalMult) > 1) multTags.push("리전 +10%");
        if (Number(info.proxyMult) && Number(info.proxyMult) !== 1) multTags.push(`중계 ×${Number(info.proxyMult)}`);
        if (Number(info.conservativeMult) > 1) multTags.push(`보수적 +${Math.round((Number(info.conservativeMult) - 1) * 1000) / 10}%`);
        const multSuffix = multTags.length > 0 ? ` (${multTags.join(" · ")})` : "";

        const tooltipLines = [
            `[모델] ${info.modelLabel || "기본"}${multSuffix}`,
            `[입력] 총 ${safeTotalIn.toLocaleString()} (캐시 ${safeCacheIn.toLocaleString()}${writePart} / 일반 ${safeNormalIn.toLocaleString()})`,
            `[출력] ${safeOut.toLocaleString()} (생각 ${safeThink.toLocaleString()} 포함)`,
            `[기준] ${badgeSourceText}${fallbackNote} · 환율 ${safeRate.toLocaleString()}원`,
        ];
        if (Number(info.conservativeMult) > 1 && baseUsd > 0) {
            const bSplit = splitConservativeCost(baseUsd, baseKrw, info.conservativeMult);
            const dtKrw = Math.round(baseKrw);
            const dmKrw = Math.round(bSplit.marginKrw);
            const dbKrw = Math.max(0, dtKrw - dmKrw);
            tooltipLines.push(`[보수] 기준 ${dbKrw.toLocaleString()}원 + 여유분 ${dmKrw.toLocaleString()}원 = GCC 반영 ${dtKrw.toLocaleString()}원`);
        }
        if (rerollCount > 0) {
            tooltipLines.push(`[리롤] ${rerollCount}회 숨은 비용 +${Math.round(rerollExtraKrw).toLocaleString()}원 (이 턴 총 ${Math.round(turnTotalKrw).toLocaleString()}원)`);
        }
        tooltipLines.push("클릭하면 비용 계산기를 열어요");

        const badgeEl = document.createElement("div");
        badgeEl.className = "gcost-badge";
        badgeEl.setAttribute("role", "button");
        badgeEl.setAttribute("tabindex", "0");
        badgeEl.setAttribute("title", tooltipLines.join("\n"));
        badgeEl.dataset.mesid = String(index);
        badgeEl.dataset.sig = sig;
        badgeEl.innerHTML = `${modelTag}${flexPill}<span class="gcost-turn-cost">${estPrefix}${turnText}</span>${consPill}${rerollTag}<span class="gcost-sep">·</span><span class="gcost-total-cost">누적 ${totalText}</span>${tierTag}`;

        blockEl.appendChild(badgeEl);
        domChanged = true;
    });

    // 더 이상 비용 데이터가 없는 말풍선의 잔여 배지 정리
    for (const [id, blockEl] of blockByMesId.entries()) {
        if (!validMesIds.has(id)) {
            const stale = blockEl.querySelector(":scope > .gcost-badge");
            if (stale) {
                measureNearBottomOnce();
                stale.remove();
                domChanged = true;
            }
        }
    }

    // 배지 추가 직전 스크롤이 바닥 근처에 있었다면, 늘어난 배지 높이만큼 바닥 위치를 유지 (위로 밀림 방지)
    if (domChanged && wasNearBottom) {
        chatEl.scrollTop = chatEl.scrollHeight;
    }
    // [v3.6.5] 테마·가상 목록이 .extraMesButtons를 교체했을 때도 누락 버튼 자동 복구 (이미 조회한 mesNodes 재사용)
    injectMessageMoreButtons(mesNodes);
}

function closeExtraMesButtons($mes, $extraBtns, $btn) {
    try {
        if ($btn && $btn.length && typeof $btn[0].blur === "function") {
            $btn[0].blur();
        }

        const el = $extraBtns[0];
        const $hint = $mes.find(".extraMesButtonsHint");

        const isStillVisible = () => {
            if (!el) return false;
            const st = window.getComputedStyle(el);
            return st.display !== "none" && st.visibility !== "hidden" && parseFloat(st.opacity) > 0;
        };

        if (!isStillVisible()) return;

        // 1. HTML Popover API / Tippy 대응 (전역 합성 Esc·본문 클릭은 ST 생성 중지·편집기 종료와 충돌하므로 사용 금지)
        if (typeof el.hidePopover === "function") {
            try { el.hidePopover(); } catch { /* ignore */ }
        }
        if (el._tippy) {
            try { el._tippy.hide(); } catch { /* ignore */ }
        }
        if ($hint[0]?._tippy) {
            try { $hint[0]._tippy.hide(); } catch { /* ignore */ }
        }

        // 2. 클래스 제거 및 표준 ST 해당 메뉴 토글 폴백
        if (isStillVisible()) {
            $extraBtns.removeClass("visible open active show expanded is-open");
            $mes.removeClass("extraMesButtonsOpen");
        }
        if (isStillVisible() && $hint.length) {
            $hint[0].click();
        }
        if (isStillVisible()) {
            $extraBtns.hide();
        }
    } catch { /* ignore */ }
}

function injectMessageMoreButtons(targetMesNodes = null) {
    const chatEl = document.getElementById("chat");
    if (!chatEl) return;
    ensureChatEventDelegation(chatEl);

    const nodes = targetMesNodes || chatEl.querySelectorAll(".mes");
    for (const mesEl of nodes) {
        if (!mesEl || mesEl.nodeType !== 1) continue;
        const extraBtns = mesEl.querySelector(".extraMesButtons");
        if (!extraBtns || extraBtns.querySelector(".gcost_mes_calc_btn")) continue;

        const btn = document.createElement("div");
        btn.title = "여기까지 채팅 비용 즉시 계산 (AI 호출 없음)";
        btn.className = "mes_button gcost_mes_calc_btn fa-solid fa-coins interactable";
        btn.tabIndex = 0;
        extraBtns.appendChild(btn);
    }
}

function injectChatMenuButtons() {
    const loc = getSettings().menuLocation || "wand";
    const showOptions = loc === "options" || loc === "both";
    const showWand = loc === "wand" || loc === "both";

    const $optionsContent = $("#options .options-content");
    if (!showOptions) {
        $("#gcost_option_calc").remove();
    } else if ($optionsContent.length && !$("#gcost_option_calc").length) {
        const $optItem = $(`
            <a id="gcost_option_calc" title="채팅 비용 즉시 계산 및 모델·부가기능 사용량 확인">
                <i class="fa-lg fa-solid fa-coins"></i>
                <span>채팅 비용 · 사용량 계산</span>
            </a>
        `);
        $optItem.on("click", () => {
            $("#options").hide();
            openCostModal(null, "chat");
        });
        $optionsContent.append($optItem);
    }

    const $extMenu = $("#extensionsMenu");
    if (!showWand) {
        $("#gcost_ext_menu_calc").remove();
    } else if ($extMenu.length && !$("#gcost_ext_menu_calc").length) {
        const $extItem = $(`
            <div id="gcost_ext_menu_calc" class="list-group-item flex-container flexGap5" title="채팅 비용 즉시 계산 및 모델·부가기능 사용량 확인">
                <div class="fa-solid fa-coins extensionsMenuExtensionButton"></div>
                <span>채팅 비용 · 사용량 계산</span>
            </div>
        `);
        $extItem.on("click", () => {
            $("#extensionsMenu").hide();
            openCostModal(null, "chat");
        });
        $extMenu.append($extItem);
    }
}

function bindSettingsUI() {
    const s = getSettings();

    $("#gcost_enabled").prop("checked", s.enabled);
    $("#gcost_show_badges").prop("checked", s.showBadges !== false);

    $("#gcost_open_modal_btn").on("click", () => openCostModal(null, "chat"));

    $("#gcost_enabled").on("change", function () {
        updateSettings({ enabled: $(this).is(":checked") });
        renderAllBadges();
    });

    $("#gcost_show_badges").on("change", function () {
        updateSettings({ showBadges: $(this).is(":checked") });
        renderAllBadges();
    });
}

/**
 * [v3.5.6 · v3.6.4] 버전 업데이트 후 기존 사용자에게 새 기능 안내 팝업을 1회 표시할지 판별
 * - 모든 릴리스 타입(minor / major / hotfix) 공통: GCC 창을 열 때("modal") 1회 표시로 통일
 */
function shouldShowUpdateNotice(prevSeenVersion, currentVersion, hasExistingUsageData, releaseType = "minor", trigger = "boot") {
    const prev = String(prevSeenVersion || "").trim();
    const cur = String(currentVersion || "").trim();
    if (!cur || prev === cur) return false;
    // 완전 신규 설치 사용자(이전 버전 기록도 없고 기존 사용 데이터도 없음)에게는 표시하지 않음
    if (!prev && !hasExistingUsageData) return false;
    if (trigger !== "modal") return false;
    return true;
}

function hasExistingGccUsageData() {
    try {
        const stats = loadDailyStats();
        if (stats && Object.keys(stats).length > 0) return true;
        const logs = loadRecentLogs();
        if (Array.isArray(logs) && logs.length > 0) return true;
        const wallets = loadWallets();
        if (wallets?.items && wallets.items.length > 0) return true;
    } catch { /* ignore */ }
    return false;
}

function readLocalSeenVersion() {
    try {
        return String(localStorage.getItem(SEEN_VER_STORAGE_KEY) || "").trim();
    } catch {
        return "";
    }
}

function writeLocalSeenVersion(version) {
    try {
        localStorage.setItem(SEEN_VER_STORAGE_KEY, String(version || "").trim());
    } catch { /* ignore */ }
}

function openUpdateNoticeModal(version = EXT_VERSION, items = WHATS_NEW_ITEMS, release = WHATS_NEW_RELEASE, trigger = "boot") {
    if (!Array.isArray(items) || items.length === 0) return;
    $(".gcost-whatsnew-overlay").remove();

    const prevFocusEl = (document.activeElement && typeof document.activeElement.focus === "function")
        ? document.activeElement
        : null;

    const relType = ["major", "minor", "hotfix"].includes(release?.type) ? release.type : "minor";
    const defaultTypeLabels = { major: "메이저 업데이트", minor: "마이너 업데이트", hotfix: "긴급 업데이트" };
    const typeLabel = release?.typeLabel || defaultTypeLabels[relType];
    const headline = release?.headline || `v${version} 업데이트 안내`;
    const footerNote = release?.footerNote || `Gemini Cost Calculator v${version}에서 확인해보세요!`;
    const isInModal = trigger === "modal" || relType === "minor";

    const listHtml = items.map((it, idx) => `
        <li class="gcost-whatsnew-item">
            <div class="gcost-whatsnew-item-title"><span class="gcost-whatsnew-num">${idx + 1}</span><span>${escapeHtml(it.title || "")}</span></div>
            <div class="gcost-whatsnew-item-desc">${escapeHtml(it.desc || "")}</div>
        </li>
    `).join("");

    const footerButtonsHtml = isInModal
        ? `<button type="button" class="gcost-btn gcost-btn-primary gcost-whatsnew-ok-btn">닫기</button>`
        : `<button type="button" class="gcost-btn gcost-whatsnew-open-btn">GCC 열기</button><button type="button" class="gcost-btn gcost-btn-primary gcost-whatsnew-ok-btn">확인</button>`;

    const overlay = $(`
        <div class="gcost-whatsnew-overlay" role="dialog" aria-modal="true" aria-label="GCC 업데이트 안내">
            <div class="gcost-whatsnew-modal">
                <div class="gcost-whatsnew-titlebar">
                    <div class="gcost-whatsnew-titlebar-left">
                        <span class="gcost-whatsnew-dots" aria-hidden="true"><i></i><i></i><i></i></span>
                        <span class="gcost-whatsnew-ver-text">GCC v${escapeHtml(version)}</span>
                        <span class="gcost-whatsnew-type-badge is-${relType}">${escapeHtml(typeLabel)}</span>
                    </div>
                    <button type="button" class="gcost-whatsnew-x" aria-label="닫기" title="닫기">×</button>
                </div>
                <div class="gcost-whatsnew-body">
                    <div class="gcost-whatsnew-headline">${escapeHtml(headline)}</div>
                    <ul class="gcost-whatsnew-list">${listHtml}</ul>
                    <div class="gcost-whatsnew-cta-note">${escapeHtml(footerNote)}</div>
                </div>
                <div class="gcost-whatsnew-foot">${footerButtonsHtml}</div>
            </div>
        </div>
    `);

    const close = () => {
        overlay.remove();
        if (prevFocusEl && document.contains(prevFocusEl)) {
            try { prevFocusEl.focus(); } catch { /* ignore */ }
        }
    };
    overlay.on("click", (e) => { if (e.target === overlay[0]) close(); });
    overlay.find(".gcost-whatsnew-x, .gcost-whatsnew-ok-btn").on("click", close);
    overlay.find(".gcost-whatsnew-open-btn").on("click", () => {
        overlay.remove();
        openCostModal(null, "chat");
    });
    // [v3.5.7] 팝업 내부 Tab 포커스 트랩
    overlay.on("keydown", (e) => {
        if (e.key !== "Tab") return;
        const focusables = overlay.find("button:visible, [href], input:visible, [tabindex]:not([tabindex='-1'])").toArray();
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
        }
    });

    $("body").append(overlay);
    setTimeout(() => {
        const okBtn = overlay.find(".gcost-whatsnew-ok-btn")[0];
        if (okBtn) okBtn.focus();
    }, 0);
}

let bootUpdateToastShown = false;

function announceUpdateIfNeeded(trigger = "boot") {
    try {
        const s = getSettings();
        if (!s.enabled) return;
        const extSeen = String(extension_settings[MODULE_NAME]?.seenVersion || "").trim();
        const localSeen = readLocalSeenVersion();
        if (extSeen === EXT_VERSION || localSeen === EXT_VERSION) {
            if (extSeen !== EXT_VERSION) updateSettings({ seenVersion: EXT_VERSION });
            if (localSeen !== EXT_VERSION) writeLocalSeenVersion(EXT_VERSION);
            return;
        }
        const prev = extSeen || localSeen;
        const hasData = hasExistingGccUsageData();
        // 완전 신규 설치 사용자는 부팅 시 seenVersion만 양쪽 저장소에 조용히 기록하고 팝업·토스트 생략
        if (!prev && !hasData) {
            writeLocalSeenVersion(EXT_VERSION);
            updateSettings({ seenVersion: EXT_VERSION });
            return;
        }
        const relType = WHATS_NEW_RELEASE?.type || "minor";
        // 마이너 제외, 메이저·긴급 핫픽스만 새로고침 직후 상단 토스트로 가볍게 안내 (클릭 시 GCC 열기 · seenVersion은 창 열 때 기록)
        if (trigger === "boot" && (relType === "major" || relType === "hotfix") && !bootUpdateToastShown) {
            bootUpdateToastShown = true;
            if (window.toastr && typeof window.toastr.info === "function") {
                const isHotfix = relType === "hotfix";
                const toastTitle = isHotfix ? `GCC v${EXT_VERSION} 핫픽스 안내` : `GCC v${EXT_VERSION} 업데이트 안내`;
                const toastMsg = isHotfix
                    ? `GCC v${EXT_VERSION} 핫픽스가 적용되었어요. 배지나 메뉴를 눌러 변경 사항을 확인해 주세요.`
                    : `GCC v${EXT_VERSION} 메이저 업데이트가 적용되었어요. 배지나 메뉴를 눌러 새 기능을 확인해 주세요.`;
                window.toastr.info(toastMsg, toastTitle, {
                    timeOut: 7000,
                    onclick: () => openCostModal(null, "live"),
                });
            }
            return;
        }
        if (!shouldShowUpdateNotice(prev, EXT_VERSION, hasData, relType, trigger)) return;
        writeLocalSeenVersion(EXT_VERSION);
        updateSettings({ seenVersion: EXT_VERSION });
        openUpdateNoticeModal(EXT_VERSION, WHATS_NEW_ITEMS, WHATS_NEW_RELEASE, trigger);
    } catch { /* ignore */ }
}

jQuery(async () => {
    try {
        applyThemeClass(getSettings());
        installFetchInterceptor();

        try {
            const settingsHtml = await $.get(SETTINGS_HTML_URL);
            $("#extensions_settings").append(settingsHtml);
            bindSettingsUI();
        } catch (uiErr) {
            console.warn(`[Gemini Cost v${EXT_VERSION}] 설정 서랍 HTML 로드 실패 (추적·배지 기능은 정상 유지):`, uiErr);
        }
        injectChatMenuButtons();
        injectMessageMoreButtons();

        const chatEl = document.getElementById("chat");
        if (chatEl) {
            let pendingNodes = new Set();
            let injectTimer = null;
            const observer = new MutationObserver((mutations) => {
                for (const m of mutations) {
                    for (const node of m.addedNodes) {
                        if (node.nodeType === 1 && node.classList?.contains("mes")) {
                            pendingNodes.add(node);
                        }
                    }
                }
                if (pendingNodes.size === 0) return;
                if (injectTimer) clearTimeout(injectTimer);
                injectTimer = setTimeout(() => {
                    const batch = [...pendingNodes];
                    pendingNodes.clear();
                    injectTimer = null;
                    injectMessageMoreButtons(batch);
                    // 분석 QR이 /genquiet + /sys 등으로 MESSAGE_RECEIVED 없이 숨김 메시지를 삽입한 경우 실측 배지 연결
                    if (lastCapturedMainRecord && lastCapturedMainRecord.caller === "qr" && (Date.now() - lastCapturedMainRecord.capturedAt) < 15000) {
                        const lastIdx = Array.isArray(chat) ? chat.length - 1 : -1;
                        const lastMsg = lastIdx >= 0 ? chat[lastIdx] : null;
                        if (lastMsg && lastMsg.is_system && !lastMsg.is_user && !lastMsg.extra?.gemini_cost) {
                            const hasLastNode = batch.some(n => Number(n.getAttribute("mesid")) === lastIdx);
                            if (hasLastNode) {
                                attachCostToMessage(lastMsg, lastCapturedMainRecord);
                                lastCapturedMainRecord = null;
                                lastPromptTokens = 0;
                                lastPendingPromptMessages = null;
                                Promise.resolve(saveChatConditional()).catch(() => {});
                                scheduleRenderAllBadges();
                            }
                        }
                    }
                }, 80);
            });
            observer.observe(chatEl, { childList: true });
        }

        // ESC 키로 최상단 모달 닫기 (P1-01/P2-03: GCC 내부 Esc는 ST 생성 중지 전파 차단, 외부 dialog·IME·defaultPrevented 존중)
        if (!window.__gcostEscBound) {
            window.__gcostEscBound = true;
            const GCC_OVERLAY_SEL = ".gcost-modal-overlay, .gcost-whatsnew-overlay, .gcost-diag-overlay, .gcost-extset-overlay, .gcost-cguide-overlay, .gcost-receipt-overlay, .gcost-calib-overlay, .gcost-delscope-overlay";
            const closeTopGccModalOnEsc = () => {
                const $delScope = $(".gcost-delscope-overlay");
                if ($delScope.length) {
                    const $close = $delScope.find(".gcost-delscope-close");
                    if ($close.length) $close.trigger("click");
                    else $delScope.remove();
                    return true;
                }
                const $calib = $(".gcost-calib-overlay");
                if ($calib.length) {
                    const $close = $calib.find(".gcost-calib-close");
                    if ($close.length) $close.trigger("click");
                    else $calib.remove();
                    return true;
                }
                const $whatsnew = $(".gcost-whatsnew-overlay");
                if ($whatsnew.length) {
                    const $x = $whatsnew.find(".gcost-whatsnew-x");
                    if ($x.length) $x.trigger("click");
                    else $whatsnew.remove();
                    return true;
                }
                const $diagOnly = $(".gcost-diag-overlay:not(.gcost-extset-overlay)");
                if ($diagOnly.length) {
                    const $close = $diagOnly.find(".gcost-diag-close");
                    if ($close.length) $close.trigger("click");
                    else $diagOnly.remove();
                    return true;
                }
                const $extSet = $(".gcost-extset-overlay");
                if ($extSet.length) {
                    const $close = $extSet.find(".gcost-extset-close");
                    if ($close.length) $close.trigger("click");
                    else $extSet.remove();
                    return true;
                }
                const $cguide = $(".gcost-cguide-overlay");
                if ($cguide.length) {
                    const $close = $cguide.find(".gcost-cguide-close");
                    if ($close.length) $close.trigger("click");
                    else $cguide.remove();
                    return true;
                }
                const $rcpt = $(".gcost-receipt-overlay");
                if ($rcpt.length) {
                    const $close = $rcpt.find(".gcost-rcpt-close");
                    if ($close.length) $close.trigger("click");
                    else $rcpt.remove();
                    return true;
                }
                const $connPop = $("#gcost_conn_bar");
                if ($connPop.length && !$connPop.hasClass("gcost-hidden")) {
                    $connPop.addClass("gcost-hidden");
                    const $connBtn = $("#gcost_toggle_conn_btn");
                    $connBtn.removeClass("is-open").attr("aria-expanded", "false");
                    if ($connBtn[0] && typeof $connBtn[0].focus === "function") {
                        try { $connBtn[0].focus({ preventScroll: true }); } catch { $connBtn[0].focus(); }
                    }
                    return true;
                }
                const $main = $(".gcost-modal-overlay");
                if ($main.length) {
                    const $closeBtn = $main.find(".gcost-modal-close");
                    if ($closeBtn.length) $closeBtn.trigger("click");
                    else $main.remove();
                    return true;
                }
                return false;
            };
            const isInExternalDialog = (el) => {
                if (!el || typeof el.closest !== "function") return false;
                if (el.closest(GCC_OVERLAY_SEL)) return false;
                return Boolean(el.closest("dialog[open], .popup, .modal"));
            };
            // 1) 캡처 단계: GCC 모달 내부 또는 GCC가 최상단인 상태에서 body/document로 빠진 Esc를 ST 전역 핸들러(생성 중지) 전에 선점 차단
            document.addEventListener("keydown", (e) => {
                if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
                const tgt = e.target;
                const isGccTarget = Boolean(tgt && typeof tgt.closest === "function" && tgt.closest(GCC_OVERLAY_SEL));
                const isDocOrBody = (tgt === document || tgt === document.body || tgt === document.documentElement);
                const canInterceptBodyEsc = isDocOrBody
                    && !document.querySelector("dialog[open]")
                    && !isInExternalDialog(document.activeElement);
                if (!isGccTarget && !canInterceptBodyEsc) return;
                if (closeTopGccModalOnEsc()) {
                    e.preventDefault();
                    e.stopPropagation();
                }
            }, true);
            // 2) 버블 단계 폴백: 포커스가 body 등 바깥에 있을 때만 닫되, 이미 처리됐거나 외부 dialog가 열려 있으면 건드리지 않음
            document.addEventListener("keydown", (e) => {
                if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
                if (isInExternalDialog(e.target) || isInExternalDialog(document.activeElement)) return;
                if (document.querySelector("dialog[open]")) return;
                if (closeTopGccModalOnEsc()) {
                    e.preventDefault();
                    e.stopPropagation();
                }
            });
        }

        if (event_types.GENERATION_STARTED) {
            eventSource.on(event_types.GENERATION_STARTED, (type, _opts, dryRun) => {
                if (dryRun) {
                    pendingGenerationType = null;
                    return;
                }
                if (type === "quiet") {
                    lastQuietGenStartedAt = Date.now();
                    return;
                }
                pendingGenerationType = type || "normal";
                lastMainGenType = pendingGenerationType;
                lastMainGenStartedAt = Date.now();
                lastQuietGenStartedAt = 0;
                lastRetryableMainFailure = null;
                capturePendingRerollCost(pendingGenerationType);
                if (pendingGenerationType === "regenerate" || pendingGenerationType === "swipe" || pendingGenerationType === "continue") {
                    lastQrTriggerAt = 0;
                    lastPromptTriggeredByQr = false;
                }
            });
        }
        // 일반 Send와 Quick Reply(QR) 생성을 구분하기 위한 경량 클릭/키 입력 감시
        if (!window.__gcostQrDetectorBound) {
            window.__gcostQrDetectorBound = true;
            document.addEventListener("click", (e) => {
                const target = e.target;
                if (!target || typeof target.closest !== "function") return;
                if (target.closest(".qr--button, .quickReply, #qr--bar .menu_button, #qr--popout .qr--button")) {
                    lastQrTriggerAt = Date.now();
                } else if (target.closest(".popup-button-cancel, .dialogue_popup_cancel")) {
                    lastQrTriggerAt = 0;
                    lastPromptTriggeredByQr = false;
                } else if (target.closest(".popup-button-ok, .dialogue_popup_ok") && !target.closest(".gcost-modal-overlay, .gcost-extset-overlay") && lastQrTriggerAt > 0 && (Date.now() - lastQrTriggerAt) < 60000) {
                    lastQrTriggerAt = Date.now();
                } else if (target.closest("#send_but")) {
                    lastQrTriggerAt = 0;
                    lastPromptTriggeredByQr = false;
                } else if (target.closest("#option_regenerate, .swipe_right, .swipe_left")) {
                    seedLastAttachedMainCostFromChat();
                }
            }, true);
            document.addEventListener("keydown", (e) => {
                if (e.key === "Enter" && !e.shiftKey && e.target?.id === "send_textarea") {
                    lastQrTriggerAt = 0;
                    lastPromptTriggeredByQr = false;
                } else if (e.key === "Enter" && lastQrTriggerAt > 0 && (Date.now() - lastQrTriggerAt) < 60000 && e.target?.closest?.(".popup, dialog") && !e.target?.closest?.(".gcost-modal-overlay, .gcost-extset-overlay")) {
                    lastQrTriggerAt = Date.now();
                } else if (e.key === "Escape" && !e.defaultPrevented && !e.isComposing && e.keyCode !== 229 && lastQrTriggerAt > 0 && !e.target?.closest?.(".gcost-modal-overlay, .gcost-extset-overlay")) {
                    if (e.target?.closest?.("dialog.popup, .popup") || document.querySelector("dialog.popup[open]")) {
                        lastQrTriggerAt = 0;
                        lastPromptTriggeredByQr = false;
                    }
                }
            }, true);
            document.addEventListener("cancel", (e) => {
                if (lastQrTriggerAt <= 0) return;
                const tgt = e.target;
                if (!tgt || String(tgt.tagName || "").toUpperCase() !== "DIALOG") return;
                if (typeof tgt.closest === "function" && tgt.closest(".gcost-modal-overlay, .gcost-extset-overlay")) return;
                const isStPopup = Boolean(tgt.classList?.contains?.("popup") || (typeof tgt.closest === "function" && tgt.closest(".popup")));
                if (!isStPopup) return;
                lastQrTriggerAt = 0;
                lastPromptTriggeredByQr = false;
            }, true);
        }
        if (typeof eventSource.makeFirst === "function") {
            eventSource.makeFirst(event_types.CHAT_COMPLETION_PROMPT_READY, onPromptReadyFirst);
        }
        eventSource.on(event_types.CHAT_COMPLETION_PROMPT_READY, onPromptReady);
        if (typeof eventSource.makeLast === "function") {
            eventSource.makeLast(event_types.CHAT_COMPLETION_PROMPT_READY, onPromptReadyLast);
        }
        if (event_types.CHAT_COMPLETION_SETTINGS_READY) {
            eventSource.on(event_types.CHAT_COMPLETION_SETTINGS_READY, (genData) => {
                try {
                    const settings = getSettings();
                    if (!settings.enabled || !genData || !Array.isArray(genData.messages)) return;
                    const gType = String(genData.type || "").toLowerCase();
                    if (gType === "quiet") return;
                    const isQuietNow = lastQuietGenStartedAt > lastMainGenStartedAt && (Date.now() - lastQuietGenStartedAt) < 15000 && !lastPromptTriggeredByQr;
                    if (isQuietNow) return;
                    lastSettingsReadyMessages = clonePromptSnapshot(genData.messages);
                    lastSettingsReadyAt = Date.now();
                } catch { /* ignore */ }
            });
        }
        eventSource.on(event_types.MESSAGE_RECEIVED, onMessageReceived);
        if (event_types.CHARACTER_MESSAGE_RENDERED) {
            eventSource.on(event_types.CHARACTER_MESSAGE_RENDERED, () => scheduleRenderAllBadges());
        }
        if (event_types.MORE_MESSAGES_LOADED) {
            eventSource.on(event_types.MORE_MESSAGES_LOADED, () => scheduleRenderAllBadges());
        }
        let chatChangedTimer = null;
        eventSource.on(event_types.CHAT_CHANGED, () => {
            // 이전 채팅방의 대형 프롬프트·미소비 레코드·QR 대기 상태 즉시 해제 (메모리 누수·잘못된 배지/방 넘김 방지)
            chatGenerationSeq += 1;
            lastPendingPromptMessages = null;
            lastSettingsReadyMessages = null;
            lastSettingsReadyAt = 0;
            lastRetryableMainFailure = null;
            lastPromptTokens = 0;
            lastPromptPrefixHash = "";
            lastPromptPrefixChatId = "";
            lastCapturedMainRecord = null;
            pendingMainFetchPromise = null;
            pendingMainFetchIsQr = false;
            lastStBackendRecord = null;
            pendingStBackendFetchPromise = null;
            lastStBackendFetchStartedAt = 0;
            lastMainGenStartedAt = 0;
            lastQuietGenStartedAt = 0;
            lastQrTriggerAt = 0;
            lastPromptTriggeredByQr = false;
            pendingRerollPrevCost = null;
            lastAttachedMainCost = null;
            if (chatChangedTimer) clearTimeout(chatChangedTimer);
            chatChangedTimer = setTimeout(() => {
                chatChangedTimer = null;
                seedLastAttachedMainCostFromChat();
                scheduleRenderAllBadges();
                injectMessageMoreButtons();
                injectChatMenuButtons();
            }, 300);
        });
        eventSource.on(event_types.MESSAGE_SWIPED, () => scheduleDelayedBadgeRender(100));
        if (event_types.GENERATION_STOPPED) {
            eventSource.on(event_types.GENERATION_STOPPED, () => {
                stoppedMainFetchSeq = mainFetchSeq;
                lastRetryableMainFailure = null;
                scheduleDelayedBadgeRender(120);
            });
        }
        if (event_types.GENERATION_ENDED) {
            eventSource.on(event_types.GENERATION_ENDED, () => scheduleDelayedBadgeRender(120));
        }

        // [v3.3.0 QA-09] 시스템 다크/라이트 전환 시 자동 테마 즉시 반영
        if (!window.__gcostThemeMediaBound && window.matchMedia) {
            window.__gcostThemeMediaBound = true;
            const mq = window.matchMedia("(prefers-color-scheme: dark)");
            if (typeof mq.addEventListener === "function") {
                mq.addEventListener("change", () => {
                    if ((getSettings().theme || "auto") === "auto") applyThemeClass(getSettings());
                });
            }
        }

        // [v3.3.0 QA-07] 다른 탭에서 통계·로그·지갑이 갱신되면 열려 있는 GCC 모달 자동 동기화 (프레임 단위 배칭)
        if (!window.__gcostStorageBound) {
            window.__gcostStorageBound = true;
            let storageSyncRafId = 0;
            const flushStorageSync = () => {
                storageSyncRafId = 0;
                if (!$(".gcost-modal-overlay").length) return;
                const $live = $(".gcost-live-inner");
                if ($live.length) {
                    const curSeg = String($live.find(".gcost-live-seg-btn.active").data("seg") || "logs");
                    const curFilter = String($live.find(".gcost-log-filters .gcost-filter-chip.active").data("filter") || "all");
                    const curLimit = parseInt($live.find(".gcost-live-seg-wrap").attr("data-log-limit"), 10) || 8;
                    $live.html(buildLiveStatsHtml(curFilter, curLimit, curSeg));
                    syncDarkThemeInputs($live[0], resolveEffectiveDarkTheme(getSettings()));
                }
                const $cache = $(".gcost-cache-inner");
                if ($cache.length) $cache.html(buildCacheAnalysisHtml());
            };
            window.addEventListener("storage", (ev) => {
                if (!ev || ![STATS_STORAGE_KEY, RECENT_LOGS_KEY, WALLETS_STORAGE_KEY].includes(ev.key)) return;
                if (storageSyncRafId) return;
                if (typeof requestAnimationFrame === "function") {
                    storageSyncRafId = requestAnimationFrame(flushStorageSync);
                } else {
                    storageSyncRafId = setTimeout(flushStorageSync, 16);
                }
            });
        }

        renderAllBadges();
        resolveErrorCode("GCOST-INIT");
        setTimeout(() => announceUpdateIfNeeded("boot"), 1500);
        console.log(`[Gemini Cost Calculator v${EXT_VERSION}] 로드 완료`);
    } catch (err) {
        recordErrorLog("GCOST-INIT", "확장 초기화", err);
        console.error("[Gemini Cost Calculator] 초기화 실패:", err);
    }
});
