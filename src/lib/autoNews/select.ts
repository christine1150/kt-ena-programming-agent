// 주요 뉴스 자동 선정 — 순수 함수(네트워크·DB 없음). 수집한 후보에서 같은 소식을 묶고, 규칙 점수로 분류별 상위 기사를 고른다.
// 게시 목록은 이 규칙 결과로 정해진다(LLM은 해외 제목 번역에만 쓴다 — collect.ts).
import {
  ENA_DAILY_MAX,
  ENA_MAIN_PROGRAMS,
  ENA_RELATED,
  CATEGORIES,
  CAST_RISK_TERMS,
  CLICKBAIT,
  CLICKBAIT_PENALTY,
  COLUMN_ALLOWED,
  COLUMN_TAG,
  GLOBAL_EXCLUDE,
  KEY_PEOPLE,
  KEY_PEOPLE_BOOST,
  keyPersonOf,
  OVERSEAS_BOOST,
  OVERSEAS_CATEGORY,
  OVERSEAS_EXCLUDE,
  OVERSEAS_QUOTA,
  OVERSEAS_REQUIRE,
  PROGRAM_NEWS,
  ENA_PROGRAM_QUOTE,
  BROADCASTER_CHIEF,
  HEADLINE_CATEGORY,
  HEADLINE_CONFIG,
  HEADLINE_QUOTA,
  headlineField,
  headlineFieldMax,
  PROGRAM_NEWS_CATEGORY,
  ROUNDUP,
  ROUNDUP_PENALTY,
  TRUSTED_HOSTS,
  TRUSTED_PUBLISHERS,
  type CategoryConfig,
} from "./config";

export interface NewsCandidate {
  category: string;
  title: string;
  url: string;
  publisher: string;
  /** ISO 시각(없으면 null) */
  publishedAt: string | null;
  /** 본문 요약(네이버 검색 description·해외 피드 description) — 거래처 인물 이름 확인에만 쓴다(화면에는 안 나감) */
  summary?: string;
}

export interface ScoredCandidate extends NewsCandidate {
  score: number;
  /** 같은 소식을 다룬 기사 수(자신 포함) — 여러 매체가 다룬 소식일수록 중요하다고 본다 */
  coverage: number;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export function decodeEntities(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** 요약문은 앞부분만 보관한다(인물 이름 확인용) */
export const SUMMARY_MAX = 600;

/** RSS 2.0 item 추출(title·link·pubDate·source·description) — 형식이 단순해 정규식으로 읽는다 */
export function parseRssItems(xml: string): { title: string; link: string; pubDate: string | null; source: string | null; description: string | null }[] {
  const out: { title: string; link: string; pubDate: string | null; source: string | null; description: string | null }[] = [];
  for (const m of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/g)) {
    const body = m[1];
    const pick = (tag: string) => {
      const r = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`).exec(body);
      return r ? decodeEntities(r[1]) : null;
    };
    const title = pick("title");
    const link = pick("link");
    if (!title || !link || !/^https?:\/\//i.test(link)) continue;
    const d = pick("pubDate");
    const t = d ? Date.parse(d) : NaN;
    // description 안의 HTML은 엔티티로 감싸여 오므로 decodeEntities를 두 번 거쳐 태그를 지운다
    const desc = pick("description");
    out.push({ title, link, pubDate: Number.isFinite(t) ? new Date(t).toISOString() : null, source: pick("source"), description: desc ? decodeEntities(desc).slice(0, SUMMARY_MAX) || null : null });
  }
  return out;
}

/** 검색 결과 제목 끝의 " - 매체명" 꼬리표를 뗀다(같은 매체명이 두 번 붙는 경우 포함) */
export function stripPublisherSuffix(title: string, publisher: string | null): string {
  let t = title.trim();
  if (!publisher) return t;
  const tail = ` - ${publisher.trim()}`;
  while (t.endsWith(tail) && t.length > tail.length) t = t.slice(0, -tail.length).trim();
  return t;
}

const normTitle = (t: string) => t.toLowerCase().replace(/\[[^\]]*\]|\([^)]*\)/g, "").replace(/[^0-9a-z가-힣]/g, "");
const bigrams = (s: string) => {
  const g = new Set<string>();
  for (let i = 0; i < s.length - 1; i++) g.add(s.slice(i, i + 2));
  return g;
};
/** 제목 유사도(문자 2-gram 자카드, 0~1) */
export function titleSimilarity(a: string, b: string): number {
  const A = bigrams(normTitle(a));
  const B = bigrams(normTitle(b));
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  for (const g of A) if (B.has(g)) inter++;
  return inter / (A.size + B.size - inter);
}
export const SAME_STORY = 0.45;

// 같은 소식 판정용 특징 — 제목마다 한 번만 계산한다
interface TitleFeatures {
  /** 조사를 뗀 단어 집합(회사명 띄어쓰기 통일) */
  words: Set<string>;
  /** 제목 첫 단어(주어) */
  head: string;
  /** 따옴표·꺾쇠 안의 이름(작품명 등, 부제는 뗀다) */
  quoted: Set<string>;
}
const PARTICLE = /(?:으로|에서|에도|까지|부터|은|는|이|가|을|를|도|의|에|로|와|과|서)$/;
/** 따옴표 안에 흔히 들어가지만 작품명이 아닌 말 — 이것만 같다고 같은 소식으로 보지 않는다 */
const QUOTED_STOP = new Set(["ai", "ax", "ott", "ip", "k콘텐츠", "1위", "논란", "단독"]);
const QUOTED_INCIDENT = new RegExp(`^(?:${CAST_RISK_TERMS.source}|음주|만취)`);
/** 서로 다른 소식에도 흔히 같이 나오는 말 — 주어가 같을 때 이 말만 겹쳐서는 같은 소식으로 보지 않는다 */
const COMMON_WORDS = new Set(["콘텐츠", "드라마", "글로벌", "플랫폼", "서비스", "시청률", "미디어", "유료방송", "케이블tv", "영업이익", "영업익", "3분기", "4분기", "오리지널", "신규", "본격", "강화", "확대", "출시", "공개", "선보", "나선다", "추진", "시장", "사업", "전략", "올해", "내년", "투자", "공략", "협력", "체결", "최대", "최초", "역대", "예능", "방송", "채널"]);
const featureCache = new Map<string, TitleFeatures>();
function featuresOf(title: string): TitleFeatures {
  const hit = featureCache.get(title);
  if (hit) return hit;
  const quoted = new Set<string>();
  // 여는 따옴표 앞이 글자면 소유격·줄임표(Hollywood’s)라 건너뛴다
  for (const m of title.matchAll(/(?<![0-9A-Za-z가-힣])['‘’"“”<《〈「『]([^'‘’"“”<>《》〈〉「」『』]{2,30})['‘’"“”>》〉」』]/g)) {
    // 시즌 번호는 뗀다 — '데블스플랜'과 '데블스 플랜3'은 같은 작품(2026-11-18 출연자 이슈에 같은 사건 2건)
    let key = m[1].split(/[:：\-–—]/)[0].toLowerCase().replace(/[^0-9a-z가-힣]/g, "");
    if (/[가-힣]{4,}\d$/.test(key)) key = key.slice(0, -1);
    // '음주운전'·'만취사고'처럼 따옴표로 강조한 사건 낱말은 작품명이 아니다 — 같은 사람의 다른 날 기사(시상식 후보 ↔ 경찰 조사)가 한 소식으로 묶여 빠진 사례(2026-11-24)
    if (key.length >= 2 && !QUOTED_STOP.has(key) && !QUOTED_INCIDENT.test(key)) quoted.add(key);
  }
  const list = title
    .toLowerCase()
    .replace(/\[[^\]]*\]/g, " ")
    // "출석...대리운전"처럼 말줄임 점으로 붙은 낱말은 나눈다(숫자 속 점 1.2%는 그대로)
    .replace(/\.{2,}/g, " ")
    .replace(/(cj|lg|sk|kt)\s+(?=[a-z가-힣])/g, "$1")
    // "K-콘텐츠"와 "K콘텐츠"는 같은 말 — 둘 다 앞의 K를 떼어 "콘텐츠"로 본다(어제 실린 불법 K콘텐츠 돈줄 차단 기사가 다른 제목으로 다시 오른 사례, 2026-11-25).
    // 하이픈 표기는 원래 K가 떨어져 나갔으므로("K-웹툰"→"웹툰") 붙여 쓴 표기만 바뀐다. 한 글자 낱말(K팝)은 그대로 둔다
    .replace(/(?<![a-z])k[-‧·]?\s?(?=[가-힣]{2})/g, "")
    .split(/[^0-9a-z가-힣%.]+/)
    .map((w) => w.replace(/^\.+|\.+$/g, ""))
    .map((w) => (w.length >= 3 ? w.replace(PARTICLE, "") : w))
    .filter((w) => w.length >= 2);
  // 주어는 사건 낱말('음주운전' 고경표, …)을 건너뛴 첫 단어 — 같은 사람의 다른 날 기사가 '음주운전'을 주어로 삼아 한 소식으로 묶인 사례(2026-11-24)
  const f = { words: new Set(list), head: list.find((w) => !QUOTED_INCIDENT.test(w)) ?? list[0] ?? "", quoted };
  featureCache.set(title, f);
  return f;
}

/**
 * 같은 소식인지 — ① 제목 글자 유사도 ② 같은 작품명(따옴표 안)을 다룸 ③ 주어가 양쪽에 나오고 단어가 3개·40% 이상 겹침.
 * ②③은 매체마다 제목을 다르게 써서 ①로 묶이지 않던 기사(같은 드라마 종영 기사 10여 건 등)를 묶으려고 넣었다(2026-11-15).
 */
/** 영문 제목의 고유명(대문자로 시작하는 4자 이상 단어) — 회사명·매체명은 서로 다른 기사에도 흔해 뺀다 */
const NAME_STOP = new Set(["netflix", "amazon", "disney", "warner", "paramount", "variety", "deadline", "hollywood", "apple", "peacock", "sony", "universal", "streaming", "series", "studio", "studios", "media", "global", "first", "season", "movie", "film", "with", "from", "that", "this", "will", "after", "about",
  // 인수 표현은 고유명이 아니다("Al Gore To Purchase …"와 "Netflix Buys … Calls Purchase"가 'Purchase'로 묶인 사례, 2026-11-25)
  "purchase", "acquisition", "acquires", "acquire", "closes", "deal", "merger", "takeover", "buys"]);
/** 대형 시리즈 이름(영문·한글) — 같은 날 같은 시리즈 기사는 같은 소식으로 묶는다 */
const FRANCHISE_KEYS = [/James Bond|\b007\b|제임스 본드/i, /Batman|배트맨/i, /Superman|슈퍼맨/i, /Spider-Man|스파이더맨/i, /Star Wars|스타워즈/i, /Harry Potter|해리 포터/i, /Avengers|어벤져스/i, /Indiana Jones|인디아나 존스/i, /Mission: Impossible|미션 임파서블/i];
function latinNames(title: string): Set<string> {
  const out = new Set<string>();
  if (/[가-힣]/.test(title)) return out;
  for (const m of title.matchAll(/\b[A-Z][a-z]{3,}\b/g)) {
    const w = m[0].toLowerCase();
    if (!NAME_STOP.has(w)) out.add(w);
  }
  return out;
}

/** 한 분류 안에서 같은 주제를 싣는 최대 건수 */
export const TOPIC_CAPS: { re: RegExp; max: number; category?: string }[] = [{ re: /케이블 ?TV|(?<![A-Za-z])SO(?![A-Za-z])/, max: 2 }, { re: /K-OTT|토종 OTT/, max: 1 }, { re: /한한령/, max: 1 }, { re: /디즈니\+|디즈니플러스/, max: 2 },
  // 같은 날 화제성 순위 기사는 작품만 달리 여러 건 나온다(데블스 플랜·장동민 '화제성 1위' 2건, 2026-11-20)
  { re: /화제성 ?1위/, max: 1 },
  // 같은 국회 토론회를 다른 제목으로 쓴 K-FAST 기사 2건(2026-11-20) — 'K-FAST'는 따옴표 안 하이픈에서 잘려 작품명 비교로 못 묶는다
  { re: /K-?FAST/i, max: 1 },
  // 케이블TV AI 지역뉴스 제작 기사 3건이 "지역채널 뉴스"·"지역뉴스"로 표기가 달라 따로 올랐다(2026-11-24)
  { re: /지역 ?(?:채널 ?)?뉴스|지역채널/, max: 1 },
  // CJ ENM·LG헬로 사용료 분쟁은 그날 새 전개 한 건만 — 07:30 목록에 갈등 격화·법정 공방 등 3건이 함께 올랐고 수동 클리핑 11/25는 가처분 심문 1건(+이름 없는 SO-PP 갈등 해설 1건)
  { re: /(?:CJ|tvN|투니버스).*(?:LG ?헬로|헬로비전)|(?:LG ?헬로|헬로비전).*(?:CJ|tvN|투니버스)/, max: 1 },
  // 같은 날 미 연준 금리 인상은 국제·경제 기사로 갈라져 2건씩 나온다(일간 주요 뉴스, 2026-12-10)
  { re: /연준|기준금리|금리차|FOMC/, max: 1 }];
/**
 * 하루 지나면 같은 주제로 다시 싣지 않는 소식 — 매체마다 제목이 달라 같은 소식 판정으로 못 거르는 것들(한경협 K-OTT 제언, 케이블TV 가계 부담 조사).
 * 어제 게시 목록에 이 표현이 있었다면 오늘 후보 중 같은 표현은 뺀다(2026-11-19: 이틀 연속 올라온 사례)
 */
export const ONE_DAY_TOPICS: RegExp[] = [/한경협|한국경제인협회|K-OTT|토종 OTT/, /케이블 ?TV (?:사라|없어|소멸|퇴출)|SO 무너|7[56]\d\d억/,
  // 한한령 해제 기대 시황은 11/19·11/20 이틀 연속 실렸다(수동 클리핑 11/20에는 없음)
  /한한령|한중 (?:FTA|콘텐츠 교류)/,
  // 이어지는 분쟁·합병 기사는 결정(가처분 인용·기각, 송출 중단 돌입, 이사회 의결 등)이 나온 날만 다시 싣는다 —
  // CJ ENM·LG헬로 사용료 분쟁, 스카이라이프·HCN 합병 기사가 11/23·11/24 이틀 연속 실렸다(수동 클리핑 11/24에는 없음)
  /^(?!.*(?:인용|기각|판결|결정|합의|타결|중단됐|중단 돌입|블랙아웃)).*(?:(?:CJ|tvN|투니버스).*(?:LG ?헬로|헬로비전)|(?:LG ?헬로|헬로비전).*(?:CJ|tvN|투니버스))/,
  /^(?!.*(?:의결|확정|승인|인가|공시|체결|완료)).*(?:스카이라이프.*(?:HCN|합병)|(?:HCN|합병).*스카이라이프)/];
/** 제목 속 "12월 7일" 같은 날짜 — 둘 다 날짜를 적었는데 겹치는 날이 없으면 다른 일(다른 작품 첫방 등)이다 */
function datesOf(title: string): Set<string> {
  const out = new Set<string>();
  for (const m of title.matchAll(/(\d{1,2})월 ?(\d{1,2})일/g)) out.add(`${Number(m[1])}/${Number(m[2])}`);
  return out;
}

/**
 * 두 제목에서 겹치는 단어 수(A 기준) — 같은 단어뿐 아니라 한쪽이 다른 쪽의 앞·뒷부분인 낱말("세종"↔"세종행", "기관"↔"중앙행정기관", "단말"↔"단말보험")도 센다.
 * 매체마다 낱말을 붙여 쓰거나 늘여 써서 어제 실린 소식이 다른 제목으로 다시 오른 사례(KT 요금제·KT 육군 협력·방미통위 세종 이전, 2026-11-25).
 * 한글로만 된 낱말끼리만 본다 — 영문은 짧은 낱말("on"↔"one")이 서로 걸려 다른 해외 기사가 한 묶음이 된다. 흔한 말(COMMON_WORDS)은 같은 단어일 때만 센다
 */
const HANGUL_WORD = /^[가-힣]{2,}$/;
function sharedWordCount(A: TitleFeatures, B: TitleFeatures): { exact: number; withParts: number; longest: number } {
  let exact = 0;
  let withParts = 0;
  let longest = 0;
  for (const w of A.words) {
    if (B.words.has(w)) {
      exact++;
      withParts++;
      longest = Math.max(longest, w.length);
      continue;
    }
    if (!HANGUL_WORD.test(w) || COMMON_WORDS.has(w)) continue;
    for (const v of B.words) {
      if (!HANGUL_WORD.test(v) || COMMON_WORDS.has(v) || v.length === w.length) continue;
      const [s, l] = v.length < w.length ? [v, w] : [w, v];
      if (l.startsWith(s) || l.endsWith(s)) { withParts++; break; }
    }
  }
  return { exact, withParts, longest };
}

/** 인수·합병 표현(영문) — 같은 고유명 하나만 겹쳐도 같은 거래로 본다(넷플릭스 래드포드 스튜디오 인수 기사 2건이 해외 분류에 함께 오른 사례, 2026-11-25) */
const LATIN_DEAL = /acqui|\bbuys?\b|purchase|takeover|merger/i;

/** 제목 속 큰 금액·수치("7609억") — 같은 조사·발표를 다룬 기사는 매체마다 제목이 달라도 이 수치가 같다 */
function bigFigures(title: string): Set<string> {
  const out = new Set<string>();
  for (const m of title.matchAll(/(\d[\d,.]{3,})\s?(억|조)/g)) out.add(m[1].replace(/[,.]/g, "") + m[2]);
  return out;
}

export function sameStory(a: string, b: string): boolean {
  // 같은 회사의 서로 다른 거래처 인물 기사는 따로 싣는다(파라마운트 그린버그·최준이 기사가 한 묶음이 된 시험 사례, 2026-11-24)
  const pa = keyPersonOf(a);
  const pb = keyPersonOf(b);
  if (pa && pb && pa !== pb) return false;
  // 둘 다 날짜를 적었는데 겹치는 날이 없으면 다른 일 — "'두번째 시그널' 끝나면 '은퇴요원+관리팀' 출격, 2027년 1월 4일 첫방"이
  // 이미 실린 "'두번째 시그널' 12월 7일 첫 방송"과 같은 소식으로 묶여 추가 갱신에서 빠진 사례(2026-11-25)
  const da = datesOf(a);
  const db = datesOf(b);
  if (da.size > 0 && db.size > 0 && ![...da].some((d) => db.has(d))) return false;
  if (titleSimilarity(a, b) >= SAME_STORY) return true;
  // 같은 큰 수치(7609억 등)를 쓰고 주제어가 하나라도 겹치면 같은 소식 — 케이블TV 가계 부담 기사 3건이 따로 오른 사례(2026-11-18)
  const fa = bigFigures(a);
  if (fa.size > 0) {
    for (const f of bigFigures(b)) {
      if (fa.has(f)) {
        const wa = featuresOf(a).words;
        for (const w of featuresOf(b).words) if (w.length >= 3 && wa.has(w) && !/^\d/.test(w)) return true;
      }
    }
  }
  // 영문 기사(해외 피드)는 같은 인물·작품 고유명이 2개 이상 겹치면 같은 소식 — 007 패틴슨 기사 3건이 한꺼번에 오른 사례(2026-11-17)
  const na = latinNames(a);
  if (na.size >= 2) {
    let shared = 0;
    let longest = 0;
    for (const w of latinNames(b)) if (na.has(w)) { shared++; longest = Math.max(longest, w.length); }
    // 흔한 제목 단어(Next·Deal 등)만 겹치는 경우를 피하려고 6자 이상 고유명이 하나는 있어야 한다
    if (shared >= 2 && longest >= 6) return true;
    // 인수·합병 기사는 7자 이상 고유명(인수 대상) 하나만 겹쳐도 같은 거래
    if (longest >= 7 && LATIN_DEAL.test(a) && LATIN_DEAL.test(b)) return true;
  }
  // 같은 대형 시리즈(제임스 본드 등)를 다룬 해외 기사는 한 소식으로 — 캐스팅 반응·캐스팅 과정 기사 2건이 함께 오른 사례(사용자 지시 2026-11-17 "같은 소식은 1건만")
  for (const re of FRANCHISE_KEYS) if (re.test(a) && re.test(b)) return true;
  const A = featuresOf(a);
  const B = featuresOf(b);
  for (const q of A.quoted) if (B.quoted.has(q)) return true;
  // 한쪽 제목의 주어가 다른 쪽에도 나올 때만 단어 겹침을 본다("A사 3분기 영업이익"과 "B사 3분기 영업이익"을 묶지 않으려고)
  // 주어가 "방미통위"/"방미통위원장"처럼 앞부분만 다른 경우도 같은 주어로 본다(2026-11-16 같은 면담 기사 2건이 함께 게시됨)
  // 주어가 달라도("아이와 놀고…" vs "어린이 환자와 놀고…") 단어가 5개 이상·60% 이상 겹치면 같은 소식 — KT·서울대병원 AI 로봇 실증 기사 2건이 함께 오른 사례(2026-11-18)
  {
    let shared = 0;
    for (const w of A.words) if (B.words.has(w)) shared++;
    if (shared >= 5 && shared / Math.min(A.words.size, B.words.size) >= 0.6) return true;
  }
  const headAlike = A.head.length >= 3 && B.head.length >= 3 && (A.head.startsWith(B.head) || B.head.startsWith(A.head));
  if (headAlike || (A.head && B.words.has(A.head)) || (B.head && A.words.has(B.head))) {
    const { exact: shared, withParts, longest } = sharedWordCount(A, B);
    const minSize = Math.min(A.words.size, B.words.size);
    // 낱말 앞·뒷부분 겹침("세종"↔"세종행")은 3개·40% 규칙에만 센다 — 2개 규칙에까지 세면 "LG헬로비전 새 수장 … '송출 갈등'"이
    // "CJ ENM·LG헬로비전 송출중단 법정공방"과 묶인다(2026-11-25 실제 후보 점검)
    if (withParts >= 3 && withParts / minSize >= 0.4) return true;
    // 겹친 단어가 2개여도 그중 하나가 긴 고유명(국경없는기자회 등)이면 같은 소식으로 본다
    const ratio = shared / minSize;
    if ((shared >= 3 && ratio >= 0.4) || (shared >= 2 && longest >= 6 && ratio >= 0.25)) return true;
    // 주어가 같고 주어 말고도 흔하지 않은 3자 이상 단어(제휴사 이름 등)가 겹치면 같은 소식 —
    // "CJ ENM K팝 채널, 샤오미 TV+ 타고…"와 "CJ ENM, 샤오미 스마트TV에 K-콘텐츠…"가 함께 오른 사례(2026-11-20)
    if (headAlike && ratio >= 0.25) {
      // 사건 낱말(음주운전 등)은 같은 사람의 다른 날 기사에도 겹치므로 근거로 쓰지 않는다
      for (const w of A.words) if (w !== A.head && w !== B.head && w.length >= 3 && !/^\d/.test(w) && !COMMON_WORDS.has(w) && !QUOTED_INCIDENT.test(w) && B.words.has(w)) return true;
    }
  }
  return false;
}

/**
 * 거래처 인물 기사인지 — 제목, 또는 제목+본문 요약에 이름과 회사·라이선싱 표현이 함께 있으면 해당(사용자 지시 2026-11-24: 본문에 나온 기사도).
 * 요약은 본문 첫 한두 문장(국내)·피드 요약(해외)이라 긴 본문 뒤쪽에만 나오는 이름은 못 잡는다
 */
export function mentionsKeyPerson(c: Pick<NewsCandidate, "title" | "summary">): boolean {
  return KEY_PEOPLE.test(c.title) || (!!c.summary && KEY_PEOPLE.test(`${c.title} ${c.summary}`));
}

function baseScore(c: NewsCandidate, boost: [RegExp, number][], now: number, hostBoost?: [RegExp, number]): number {
  let s = 0;
  if (hostBoost && hostBoost[0].test(c.publisher)) s += hostBoost[1];
  for (const [re, w] of boost) if (re.test(c.title)) s += w;
  // 꼭 보는 거래처 인물 기사는 어느 분류든 맨 앞으로(사용자 지시 2026-11-24)
  if (mentionsKeyPerson(c)) s += KEY_PEOPLE_BOOST;
  if (TRUSTED_PUBLISHERS.test(c.publisher) || TRUSTED_HOSTS.test(c.publisher)) s += 2;
  if (CLICKBAIT.test(c.title)) s -= CLICKBAIT_PENALTY;
  if (ROUNDUP.test(c.title)) s -= ROUNDUP_PENALTY;
  if (c.publishedAt) {
    const h = (now - Date.parse(c.publishedAt)) / 3_600_000;
    if (h <= 12) s += 2;
    else if (h <= 24) s += 1;
  }
  if (c.title.length < 12) s -= 2;
  return s;
}

/** 같은 소식 묶기 — 묶음마다 점수가 가장 높은 기사 한 건을 대표로 남기고, 묶음 크기를 coverage로 붙인다 */
export function clusterStories(items: ScoredCandidate[]): ScoredCandidate[] {
  const sorted = [...items].sort((a, b) => b.score - a.score);
  const reps: ScoredCandidate[] = [];
  // 묶음에 든 모든 제목과 비교한다 — 대표 제목과만 비교하면 매체마다 표현이 다른 같은 소식(팩트체크 방송평가 가점 8건)이 여러 묶음으로 갈라진다(2026-11-19)
  const titles: string[][] = [];
  for (const it of sorted) {
    const k = reps.findIndex((r, i) => r.url === it.url || titles[i].some((t) => sameStory(t, it.title)));
    if (k >= 0) {
      reps[k].coverage += 1;
      titles[k].push(it.title);
    } else {
      reps.push({ ...it, coverage: 1 });
      titles.push([it.title]);
    }
  }
  return reps;
}

/**
 * 분류 제외어를 볼 제목 — 작은따옴표·꺾쇠 안의 작품명(4자 이상)을 뺀다. '계약결혼'·'이혼 조사관 홍말금'이 결혼·이혼 제외어에 걸려 빠지던 문제(2026-11-24).
 * 큰따옴표는 발언 인용이라 남긴다(“결혼합니다” 같은 사생활 기사는 계속 뺀다). '결혼'·'열애설'처럼 짧은 강조어도 남긴다
 */
export function unquotedTitle(title: string): string {
  return title.replace(/(?<![0-9A-Za-z가-힣])['‘<《〈「『]([^'‘’<>《》〈〉「」『』]{4,30})['’>》〉」』]/g, " ");
}

/** 전체 제외 대상인지 — 의견 기사([칼럼]·[기고] 등)라도 미디어 거버넌스 주제면 싣는다(말머리를 떼고 다시 본다) */
function globallyExcluded(title: string, globalExclude: RegExp): boolean {
  if (!globalExclude.test(title)) return false;
  return !(COLUMN_ALLOWED.test(title) && !globalExclude.test(title.replace(COLUMN_TAG, " ")));
}

/** 분류 하나의 후보를 걸러 점수순으로 정렬한다(대표 기사만) */
export function rankCategory(cands: NewsCandidate[], cfg: Pick<CategoryConfig, "boost" | "exclude" | "require" | "excludeOutsideQuotes" | "hostBoost">, now: number, globalExclude: RegExp = GLOBAL_EXCLUDE): ScoredCandidate[] {
  const excluded = (t: string) => !!cfg.exclude?.test(cfg.excludeOutsideQuotes ? unquotedTitle(t) : t);
  // 꼭 보는 거래처 인물 기사는 분류별 제외·필수어 규칙을 건너뛴다(사진·부고 같은 전체 제외는 그대로)
  const kept = cands.filter((c) => !globallyExcluded(c.title, globalExclude) && (mentionsKeyPerson(c) || (!excluded(c.title) && (!cfg.require || cfg.require.test(c.title)))));
  const scored = kept.map((c) => ({ ...c, score: baseScore(c, cfg.boost, now, cfg.hostBoost), coverage: 1 }));
  return clusterStories(scored)
    .map((c) => ({ ...c, score: c.score + Math.min(4, c.coverage - 1) }))
    .sort((a, b) => b.score - a.score || (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""));
}

export interface RankedPool {
  category: string;
  quota: number;
  ranked: ScoredCandidate[];
}

/** 전체 후보 → 분류별 순위. 한 기사가 여러 분류에 걸리면 앞선(설정 순서) 분류에만 남긴다 */
export function rankAll(cands: NewsCandidate[], now: number): RankedPool[] {
  const taken: ScoredCandidate[] = [];
  const pools: RankedPool[] = [];
  const push = (category: string, quota: number, ranked: ScoredCandidate[]) => {
    const fresh = ranked.filter((r) => !taken.some((t) => t.url === r.url || sameStory(t.title, r.title)));
    taken.push(...fresh.slice(0, quota * 3));
    pools.push({ category, quota, ranked: fresh });
  };
  // 프로그램 성과·편성 기사는 걸린 검색어와 상관없이 '방송가 소식'에서 겨룬다(정책·마켓·해외 분류는 그대로)
  const movable = new Set(["KT 및 계열사 소식", "OTT", "업계동향", "정책"]);
  const placed = cands.map((c) => (movable.has(c.category) && (c.category === "정책" ? BROADCASTER_CHIEF.test(c.title) : PROGRAM_NEWS.test(c.title) || BROADCASTER_CHIEF.test(c.title) || (c.category === "KT 및 계열사 소식" && ENA_PROGRAM_QUOTE.test(c.title))) ? { ...c, category: PROGRAM_NEWS_CATEGORY } : c));
  for (const cfg of CATEGORIES) push(cfg.category, cfg.quota, rankCategory(placed.filter((c) => c.category === cfg.category), cfg, now));
  push(OVERSEAS_CATEGORY, OVERSEAS_QUOTA, rankCategory(placed.filter((c) => c.category === OVERSEAS_CATEGORY), { boost: OVERSEAS_BOOST, exclude: OVERSEAS_EXCLUDE, require: OVERSEAS_REQUIRE }, now));
  // 일간 주요 뉴스는 맨 끝 — 연예·업계 분류에 이미 실린 기사와 같은 소식은 앞 분류에만 남는다
  push(HEADLINE_CATEGORY, HEADLINE_QUOTA, rankCategory(placed.filter((c) => c.category === HEADLINE_CATEGORY), HEADLINE_CONFIG, now));
  return pools;
}

export interface PublishItem {
  category: string;
  title: string;
  url: string;
}

/** 규칙만으로 고른 게시 목록(분류별 상한까지, 점수 0 이하는 싣지 않는다) */
export function pickByRules(pools: RankedPool[]): PublishItem[] {
  // 사용자 지시(2026-11-16): ENA 관련 기사는 하루 최대 2건 — 전 분류 통틀어 점수 높은 2건만 남기고 나머지는 다음 순위 기사로 채운다
  const isEna = (t: string) => ENA_RELATED.test(t) || ENA_MAIN_PROGRAMS.test(t);
  const enaPicks = pools.flatMap((p) => p.ranked.filter((r) => r.score > 0).slice(0, p.quota).filter((r) => isEna(r.title)));
  const allowed = new Set(enaPicks.sort((a, b) => b.score - a.score).slice(0, ENA_DAILY_MAX).map((r) => r.url));
  return pools.flatMap((p) => {
    // 같은 주제가 한 분류를 채우지 않게 — 케이블TV 위기 기사가 하루 7건 중 6건을 차지한 사례(수동 목록 11/18은 1건)
    const topicCount = new Map<RegExp, number>();
    const fieldCount = new Map<string, number>();
    const picked: ScoredCandidate[] = [];
    // 일간 주요 뉴스는 분야마다 점수 1위를 먼저 싣고(골고루), 남는 자리를 점수순으로 채운다 — 분야 미분류('기타')는 그 뒤
    let order = p.ranked;
    if (p.category === HEADLINE_CATEGORY) {
      const seen = new Map<string, number>();
      const lead = p.ranked.filter((r) => {
        const f = headlineField(r.title);
        if (f === "기타" || (seen.get(f) ?? 0) >= 1) return false;
        seen.set(f, (seen.get(f) ?? 0) + 1);
        return true;
      });
      order = [...lead, ...p.ranked.filter((r) => !lead.includes(r))];
    }
    for (const r of order) {
      if (picked.length >= p.quota) break;
      if (r.score <= 0 || (isEna(r.title) && !allowed.has(r.url))) continue;
      // 걸리는 주제 상한을 모두 본다("케이블TV, AI로 지역채널 뉴스"는 케이블TV·지역뉴스 둘 다에 걸린다 — 2026-11-24)
      // 일간 주요 뉴스는 분야별 상한(정치 2·나머지 1)으로 골고루 — 정치 기사가 절반 넘게 찼다(사용자 지시 2026-12-10)
      if (p.category === HEADLINE_CATEGORY) {
        const f = headlineField(r.title);
        if ((fieldCount.get(f) ?? 0) >= headlineFieldMax(f)) continue;
        fieldCount.set(f, (fieldCount.get(f) ?? 0) + 1);
      }
      const caps = TOPIC_CAPS.filter((t) => t.re.test(r.title));
      if (caps.some((cap) => (topicCount.get(cap.re) ?? 0) >= cap.max)) continue;
      for (const cap of caps) topicCount.set(cap.re, (topicCount.get(cap.re) ?? 0) + 1);
      picked.push(r);
    }
    return picked.map((r) => ({ category: p.category, title: r.title, url: r.url }));
  });
}
