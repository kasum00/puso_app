export type Priority = 'low' | 'normal' | 'high' | 'emergency'
export type ExternalChannel = 'push' | 'sms'

/** What an adapter reports. `not_supported` is final and truthful: there is no provider behind the channel. */
export type AttemptResult = { status: 'sent'; providerRef?: string } | { status: 'not_supported' }

export interface ChannelMessage { notificationId: string; recipientUserId: string; templateCode: string; priority: Priority }

/**
 * External-channel boundary (Phase 24). PUSO has no SMS or push provider, so the only adapters are `UnavailableChannelAdapter`:
 * they never claim delivery. A real adapter (BD-26) is a new class behind this interface; it needs a contract, credentials and
 * a verified provider, none of which exist. In-app delivery is not an adapter: the inbox row IS the delivery.
 */
export interface ChannelAdapter {
  readonly channel: ExternalChannel
  send(message: ChannelMessage): Promise<AttemptResult>
}

export class UnavailableChannelAdapter implements ChannelAdapter {
  constructor(readonly channel: ExternalChannel) {}
  async send(): Promise<AttemptResult> { return { status: 'not_supported' } }
}

export const NOTIFICATION_CHANNELS = Symbol('NOTIFICATION_CHANNELS')
export const defaultChannelAdapters = (): ChannelAdapter[] => [new UnavailableChannelAdapter('push'), new UnavailableChannelAdapter('sms')]
