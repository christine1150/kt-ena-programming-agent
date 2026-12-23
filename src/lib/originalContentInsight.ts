// 사용자 지시(2026-08-25): Page 1 "주요 컨텐츠 리뷰"의 [편성 인사이트]가 지금까지는 "본채널
// 직재방으로 인한 타 채널 카니발라이제이션 가능성" 단 하나의 규칙만 판정해왔는데(조건 충족 시만
// 표시), 사용자가 첨부한 PD 수기 리포트 6건(나는솔로/짐쌀라비움/신병4사보타주/그대에게드림)의
// "[N회_이슈] 전회 대비 타깃 및 가구시청률/점유율/도달율 동시 언급 → 목표 대비 누적 X% 달성"
// 같은 여러 신호를 한 문단으로 종합하는 분석 톤을 배워서, 카니발라이제이션은 "가급적 적게"만
// 언급하고 그 대신 이미 검증된(SQL이 계산한) 데이터로 더 폭넓은 패턴을 짚어달라는 요청 —
// "필요시 Open AI 사용"을 명시적으로 허가받아 이 파일에서 구현한다.
//
// CLAUDE.md 원칙 준수: LLM은 여기 넘겨준 필드(전부 이미 SQL/route.ts가 계산·검증한 값)만
// 그대로 인용해 문장을 조립할 뿐, 숫자를 스스로 계산하거나 새로 만들지 않는다(프롬프트에
// "절대 숫자를 새로 계산하지 마라, 아래 준 값만 인용해라" 명시). API 키가 없거나 호출이
// 실패하면 null을 돌려주고, 호출부(page1/route.ts)가 기존 규칙 기반 카니발라이제이션 문구로
// 조용히 대체한다(LLM 장애가 서비스를 막지 않는다는 llmClassifier.ts와 동일한 원칙).
import { guardForInput } from "./insight/guardInput";
import { enforceDecimalPrecision } from "./ratingRounding";

const OPENAI_MODEL = "gpt-4o-mini";

export interface OriginalInsightInput {
  programName: string;
  episodeNumber: number | null;
  broadcastChannelName: string;
  // 사용자 지시(2026-09-02): 출력 문장의 소숫점 자리수 안전망(enforceDecimalPrecision)이
  // skyUHD인지 정확히 알아야 5자리를 3자리로 잘못 잘라내지 않는다 — 표시명 문자열 비교보다
  // 명시적 코드가 안전하다.
  channelCode: string;
  matchedRating: number | null;
  priorRatingChangePct: number | null;
  // 전회 대비 등락이 이 채널·타깃의 닐슨 회차 간 잡음 폭 안이면 true(IPTV 셋톱 대조로 구한 보정표, src/lib/iptvNoise.ts). 없으면 null.
  priorChangeWithinNoise?: boolean | null;
  householdChangeWithinNoise?: boolean | null;
  matchedHouseholdRating: number | null;
  householdRatingChangePct: number | null;
  /** 채널의 핵심 타깃 이름과 그 채널의 당일 목표 달성률 — 프로그램 목표가 아니다 */
  channelTargetLabel: string | null;
  channelDailyAchievementPct: number | null;
  matchedReach: number | null;
  targetRank: number | null;
  householdRank: number | null;
  beatenBy: { competitor_name: string; competitor_program_name: string; competitor_rating: number | null }[];
  preRerunRating: number | null;
  selfRerunRating: number | null;
  selfRerunUpliftPct: number | null; // 본방 시청률 대비 자체 재방 시청률 비율(%), 이미 계산된 값
  rerunChannelName: string | null;
  rerunRating: number | null;
  retentionPct: number | null;
  ageBreakdownTop3: { label: string; rating: number }[] | null;
  prevDramaName: string | null;
  prevDramaChangePct: number | null;
}

// 사용자 지시(2026-12-23): 핵심 요약은 규칙 기반(review/performanceSummary.ts)이 맡고, 이 문장은 "인사이트 전문"의 보조 설명이다.
// 채널 핵심 타깃 우선, 간결한 보고서체, 근거 없는 유입·유지·원인 서술 금지.
function buildSystemPrompt(): string {
  return [
    "너는 KT ENA 편성 PD를 위한 시청률 분석 보조 문장 작성기다.",
    "문체: 결론부터 쓰는 간결한 한국어 보고서체. 문장은 '~함', '~임', '~에 그침', '~를 기록함'으로 끝낸다. '~했습니다', '~로 보인다', '~로 판단된다', 번역투는 쓰지 마라. 1~2문장.",
    "우선순위: channelTargetLabel(채널 핵심 타깃)의 시청률과 동시간대 순위를 가구보다 먼저 쓴다. 가구 순위가 높고 핵심 타깃 순위가 낮으면 둘을 분명히 나눠 쓴다(예: '가구는 동시간대 1위이나, 핵심 타깃은 3위에 그침').",
    "절대 규칙: 아래 JSON으로 주어진 값 외의 숫자를 계산하거나 추정하지 마라. 준 값을 그대로 인용만 해라. 순위·재방·리드인·연령 값을 하락이나 상승의 원인으로 쓰지 마라.",
    "재방·리드인 값은 본방 시청률과의 수치 비교로만 쓴다(예: '본방 시청률의 31.9% 수준을 기록함'). 유입, 유지율, 흡수, 견인, 재시청 효과라고 쓰지 마라.",
    "연령별 값은 '시청률'이다. '비중'이나 '구성비'라고 쓰지 마라.",
    "channelDailyAchievementPct는 채널의 당일 목표 달성률이다. 프로그램 목표나 누적 달성률로 쓰지 마라.",
    "priorChangeWithinNoise·householdChangeWithinNoise가 true이면 한 회 등락만으로 추세를 말하기 어렵다는 뜻일 뿐, 안정적이거나 양호하다는 뜻이 아니다. '안정', '변동 범위 안'이라고 쓰지 마라.",
    "'괴리', '양상', '재편성이 필요', '차별화가 필요', '전략이 필요' 같은 추상적 표현과 일반론은 쓰지 마라.",
    "출력은 반드시 JSON 스키마를 따르고, 이미 보이는 수치를 되풀이하는 것 말고 덧붙일 사실이 없으면 insight를 빈 문자열로 반환해라.",
  ].join("\n");
}

/** 프롬프트를 어기고 나온 표현은 싣지 않는다(사용자 지시 2026-12-23) */
/** 받은 문장이 규칙에 걸려 쓰지 않는다는 표시 — 생성 실패(null)와 달리 캐시에 저장해, 화면을 열 때마다 OpenAI를 다시 부르지 않게 한다 */
export const INSIGHT_REJECTED = "-";

export const BANNED_INSIGHT_PHRASES = /견인|유입|유지율|흡수|괴리|양상|안정적|안정성|변동 범위|비중|구성비|재편성|차별화|판단된다|보인다|보임|필요할 것/;

export async function buildOriginalProgrammingInsightViaLlm(input: OriginalInsightInput): Promise<string | null> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;

  let content: string | undefined;
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: OPENAI_MODEL,
        temperature: 0.3,
        messages: [
          { role: "system", content: buildSystemPrompt() },
          { role: "user", content: JSON.stringify(input) },
        ],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "original_content_insight",
            strict: true,
            schema: {
              type: "object",
              properties: { insight: { type: "string" } },
              required: ["insight"],
              additionalProperties: false,
            },
          },
        },
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    content = data?.choices?.[0]?.message?.content;
  } catch {
    return null; // 네트워크 오류 등 — 호출부가 기존 규칙 기반 문구로 대체
  }
  if (!content) return null;

  try {
    const parsed = JSON.parse(content) as { insight?: string };
    const insight = parsed.insight?.trim();
    if (!insight || insight.length === 0) return null;
    // 사용자 지시(2026-09-02): 입력값을 반올림해 넘겨도 LLM이 실수로 다른 정밀도를 쓸 가능성
    // 자체를 막는 마지막 방어선(강력한 규칙 적용) — skyUHD만 5자리, 그 외는 3자리.
    const precise = enforceDecimalPrecision(insight, input.channelCode === "SKYUHD" ? 5 : 3);
    if (BANNED_INSIGHT_PHRASES.test(precise)) return INSIGHT_REJECTED;
    // 무엇이 본방의 몇 %인지 주어(재방)가 빠진 문장도 버린다
    if (/본방 시청률의/.test(precise) && !/재방/.test(precise)) return INSIGHT_REJECTED;
    // 순위만 되풀이한 문장은 핵심 요약과 같은 말이라 싣지 않는다
    if (!/%/.test(precise)) return INSIGHT_REJECTED;
    return guardForInput(precise, input, { label: "original_insight" });
  } catch {
    return null;
  }
}
