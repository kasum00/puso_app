import type { User, UserProfile } from '@prisma/client'

/** `Me` schema (API_DESIGN / openapi `Me`). Never includes password hash or internal status. */
export interface Me {
  id: string
  fullName: string
  phone: string
  email: string | null
  /** Always false: email verification is not implemented, so the address is never trusted (BD-37). */
  emailVerified: false
  timeZone: string
  locale: string
  birthDate: string | null
  sex: 'male' | 'female' | 'other' | null
  usageRole: 'self' | 'caregiver' | 'both' | 'senior' | null
  /** First time onboarding was completed; null until then. */
  onboardingCompletedAt: string | null
}

export function toMe(user: User, profile: UserProfile | null): Me {
  const sex = profile?.sex
  return {
    id: user.id,
    fullName: profile?.fullName ?? '',
    phone: user.phoneE164,
    email: user.email,
    emailVerified: false,
    timeZone: user.timeZone,
    locale: user.locale,
    birthDate: profile?.birthDate ? profile.birthDate.toISOString().slice(0, 10) : null,
    sex: sex === 'male' || sex === 'female' || sex === 'other' ? sex : null,
    usageRole: (profile?.usageRole as Me['usageRole']) ?? null,
    onboardingCompletedAt: profile?.onboardingCompletedAt ? profile.onboardingCompletedAt.toISOString() : null,
  }
}
