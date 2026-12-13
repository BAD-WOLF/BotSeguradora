export type Role = 'owner' | 'admin' | 'agent';
export interface User { id: string; name: string; email: string; role: Role; isSuperAdmin: boolean; guideSeenAt?: string | null; emailVerifiedAt?: string | null; tenantId?: string; active?: boolean; lastLoginAt?: string | null }
export interface TenantSettings { resourceLabel?: string; segment?: string; onboardingDismissed?: boolean; setupDone?: boolean; address?: string; openingHours?: Availability[]; slotStepMin?: number; minNoticeMin?: number; maxDaysAhead?: number; reminderOffsetsMin?: number[]; reminderTemplate?: string; autoConfirm?: boolean; notifyPhone?: string }
export interface Tenant { id: string; name: string; slug: string; plan: string; status: string; timezone: string; settings: TenantSettings; trialEndsAt: string | null; phoneVerifiedAt?: string | null }
export type WaStatus = 'disconnected' | 'connecting' | 'qr' | 'connected' | 'logged_out' | 'replaced';
export interface Instance { id: string; name: string; phone: string | null; status: WaStatus; flowId: string | null; lastSeenAt: string | null }
export interface FlowSummary { id: string; name: string; format: 'yaml' | 'json'; version: number; updatedAt: string }
export interface Flow extends FlowSummary { source: string }
export interface Service { id: string; key: string | null; name: string; description: string | null; image: string | null; durationMode: 'fixed' | 'range' | 'none'; durationMin: number; durationMaxMin: number | null; bufferMin: number; priceCents: number | null; active: boolean; sort: number }
export interface Availability { weekday: number; start: string; end: string }
export interface Resource { id: string; name: string; kind: string; capacity: number | null; image: string | null; googleCalendarId: string | null; active: boolean; sort: number; serviceIds: string[]; availability: Availability[] }
export type ApptStatus = 'pending' | 'confirmed' | 'cancelled' | 'completed' | 'no_show';
export interface Appointment { id: string; startsAt: string; endsAt: string; status: ApptStatus; source: string; service: string; resource: string; resourceId: string; contactName: string | null; contactPhone: string | null; notes: string | null; partySize: number | null; googleEventId: string | null; seenAt: string | null; answers?: { label: string; value: string }[] | null }
export interface Contact { id: string; jid: string; phone: string | null; name: string | null; optOut: boolean; lastMessageAt: string | null }
export interface ConversationAppointment { id: string; startsAt: string; status: ApptStatus; service: string; isNew: boolean }
export interface Conversation { id: string; status: 'bot' | 'human' | 'closed'; unread: number; lastMessageAt: string | null; contact: Contact; instanceName: string; instanceId: string; appointment: ConversationAppointment | null }
export interface ChatAppointment { id: string; startsAt: string; createdAt: string; status: ApptStatus; source: string; service: string; resource: string; notes?: string | null; answers?: { label: string; value: string }[] | null }
export interface Message { id: string; conversationId: string; direction: 'in' | 'out'; body: string; image: string | null; fromBot: boolean; createdAt: string }
export interface Usage { plan: string; limits: Record<string, number | boolean | string>; trialEndsAt: string | null; usage: Record<string, number> }
export interface MediaItem { id: string; ref: string; url: string; size: number; width: number | null; height: number | null; name: string | null; createdAt: string }
