/** The three stations of the Anam FM dial. Plain data without Web Audio or DOM. */

export type ChannelId = 1 | 2 | 3;

export interface Channel {
  readonly id: ChannelId;
  /** MHz, as printed on the dial. */
  readonly frequency: string;
  readonly name: string;
  /** One line for the card that appears when the station is tuned in. */
  readonly about: string;
}

export const CHANNELS: readonly Channel[] = [
  { id: 1, frequency: '89.1', name: 'KUBS 고려대 방송국', about: '정각 시보와 캠퍼스 생활 소식' },
  { id: 2, frequency: '93.5', name: '안암 로파이·야간 재즈', about: '과제할 때 틀어 두는 일렉트릭피아노' },
  { id: 3, frequency: '101.9', name: '민족고대 응원가 FM', about: '행진 북과 브라스로 달리는 응원 리듬' },
];

export const DEFAULT_CHANNEL: ChannelId = 1;

export const isChannelId = (v: unknown): v is ChannelId => v === 1 || v === 2 || v === 3;

export const channelOf = (id: ChannelId): Channel => CHANNELS[id - 1] ?? CHANNELS[0]!;

/** Next or previous station. The dial has no end. */
export function stepChannel(id: ChannelId, by: 1 | -1): ChannelId {
  const next = ((id - 1 + by + CHANNELS.length) % CHANNELS.length) + 1;
  return isChannelId(next) ? next : DEFAULT_CHANNEL;
}
