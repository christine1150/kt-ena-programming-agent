// 같은 제목으로 방송했지만 사용자가 따로 보라고 한 작품을 방송일로 나눈다(닐슨·DB에는 한 프로그램으로 쌓여 있어 데이터는 건드리지 않고 화면 계산에서만 가른다).
// 사용자 지시 2026-12-21: <니돈내산>은 12/19까지 방송분이 '니돈내산 파일럿' 1~4회, 12/20부터가 정규시즌 1~12회(예정).
export type SeasonSplitPart = { groupKey: string; displayName: string; from?: string; to?: string };
export type SeasonSplit = { realGroup: string; parts: SeasonSplitPart[] };

export const SEASON_SPLITS: SeasonSplit[] = [
  {
    realGroup: "니돈내산",
    parts: [
      { groupKey: "니돈내산파일럿", displayName: "니돈내산 파일럿", to: "2026-12-19" },
      { groupKey: "니돈내산", displayName: "니돈내산", from: "2026-12-20" },
    ],
  },
];

/** 묶음 키가 방송일로 나뉜 작품의 한 부분이면 실제 묶음 키와 기간 제한을 돌려준다. */
export function resolveSeasonSplit(groupKey: string): { realGroup: string; part: SeasonSplitPart } | null {
  for (const s of SEASON_SPLITS) {
    const part = s.parts.find((p) => p.groupKey === groupKey);
    if (part) return { realGroup: s.realGroup, part };
  }
  return null;
}

/** 검색·목록 항목에서 나뉜 작품은 부분마다 한 항목으로 펼친다(원본 항목의 나머지 값은 그대로). */
export function expandSeasonSplits<T extends { groupKey: string; displayName: string }>(items: T[]): T[] {
  const out: T[] = [];
  for (const it of items) {
    const split = SEASON_SPLITS.find((s) => s.realGroup === it.groupKey);
    if (!split) {
      out.push(it);
      continue;
    }
    for (const p of split.parts) if (!out.some((o) => o.groupKey === p.groupKey)) out.push({ ...it, groupKey: p.groupKey, displayName: p.displayName });
  }
  return out;
}
