/** Notes an organiser often puts on an invitation, to tick rather than type. Order is the order shown. */
export const NOTICE_PRESETS = [
  '본 행사는 한국어로 진행되며, 통역은 제공되지 않습니다.',
  '사전 신청 후 참석 확정 안내를 받은 본인만 참여할 수 있습니다.',
  '행사 중 사진·영상 촬영이 있으며, 촬영물은 홍보에 활용될 수 있습니다. 동의하지 않으시면 프로그램 참여가 제한될 수 있습니다.',
  '참석이 어려우시면 대기자를 위해 미리 취소해 주세요.',
  '주차 공간이 협소합니다. 대중교통을 이용해 주세요.',
] as const;

export const ADMISSION_LABEL = { FIRST_COME: '선착순', LOTTERY: '추첨' } as const;
export type Admission = keyof typeof ADMISSION_LABEL;

/** A Naver Map search for the place as written: no address to paste, and nothing to go stale. */
export function mapUrl(place: string): string {
  return `https://map.naver.com/p/search/${encodeURIComponent(place.trim())}`;
}
