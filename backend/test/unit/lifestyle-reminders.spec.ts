import { nextOccurrence } from '../../src/modules/lifestyle'
import { measureValue } from '../../src/modules/lifestyle/goals.service'

describe('nextOccurrence (Phase 36): wall-clock schedules in a zone', () => {
  const all = [1, 2, 3, 4, 5, 6, 7]
  it('strictly after `after`; the same instant moves to the next day', () => {
    const t = new Date('2026-12-10T14:30:00Z') // 21:30 in Ho Chi Minh (UTC+7)
    expect(nextOccurrence(new Date(t.getTime() - 1), '21:30', all, 'Asia/Ho_Chi_Minh').toISOString()).toBe(t.toISOString())
    expect(nextOccurrence(t, '21:30', all, 'Asia/Ho_Chi_Minh').toISOString()).toBe('2026-12-11T14:30:00.000Z')
  })
  it('honours ISO weekdays (1 = Monday … 7 = Sunday), including a week away', () => {
    expect(nextOccurrence(new Date('2026-12-10T00:00:00Z'), '08:00', [1], 'Asia/Ho_Chi_Minh').toISOString()).toBe('2026-12-14T01:00:00.000Z') // Thu 10th → local Monday 14th 08:00
    expect(nextOccurrence(new Date('2026-12-14T02:00:00Z'), '08:00', [1], 'Asia/Ho_Chi_Minh').toISOString()).toBe('2026-12-21T01:00:00.000Z') // Mon 09:00 local already passed → next Monday
  })
  it('the person\'s local day decides, not UTC (a late-evening UTC instant is already tomorrow in Vietnam)', () => {
    expect(nextOccurrence(new Date('2026-12-10T18:00:00Z'), '07:00', all, 'Asia/Ho_Chi_Minh').toISOString()).toBe('2026-12-11T00:00:00.000Z') // 01:00 on the 11th local → 07:00 the 11th
  })
  it('DST: a wall time that does not exist still happens once; a repeated one happens once (first occurrence)', () => {
    // America/New_York: 2027-03-14 02:30 does not exist; 2026-11-01 01:30 occurs twice.
    const gap = nextOccurrence(new Date('2027-03-14T05:00:00Z'), '02:30', all, 'America/New_York')
    expect(gap.getTime()).toBeGreaterThan(new Date('2027-03-14T05:00:00Z').getTime())
    expect(gap.toISOString().slice(0, 10)).toBe('2027-03-14')
    const overlap = nextOccurrence(new Date('2026-11-01T00:00:00Z'), '01:30', all, 'America/New_York')
    expect(overlap.toISOString()).toBe('2026-11-01T05:30:00.000Z') // the FIRST 01:30 (EDT, UTC-4)
    expect(nextOccurrence(overlap, '01:30', all, 'America/New_York').toISOString()).toBe('2026-11-02T06:30:00.000Z') // not the second 01:30 the same night
  })
})

describe('measureValue (Phase 36): missing is null, never 0', () => {
  const empty = { activity: null, sleep: null, nutrition: null, stress: null, substances: null, social: null } as never
  it('no data → null for every measure', () => {
    for (const m of ['steps_total', 'active_minutes_total', 'workouts', 'sleep_nights', 'sleep_minutes_avg', 'meals', 'vegetable_times', 'stress_checkins', 'relaxation_minutes', 'substance_tobacco', 'social_contacts', 'social_minutes', 'unknown']) expect(measureValue(m, empty)).toBeNull()
  })
  it('a count with nothing behind it is null; a typed zero stays 0', () => {
    expect(measureValue('workouts', { activity: { totalSteps: 100, totalActiveMinutes: null, workouts: 0 } } as never)).toBeNull()
    expect(measureValue('steps_total', { activity: { totalSteps: 100, totalActiveMinutes: null, workouts: 0 } } as never)).toBe(100)
    expect(measureValue('substance_tobacco', { substances: { entries: 1, bySubstance: { tobacco: { daysReported: 1, total: 0, daysNone: 1 } } } } as never)).toBe(0)
    expect(measureValue('substance_alcohol', { substances: { entries: 1, bySubstance: { tobacco: { daysReported: 1, total: 0, daysNone: 1 } } } } as never)).toBeNull()
    expect(measureValue('vegetable_times', { nutrition: { mealsLogged: 1, daysWithMeals: 1, byMealType: {}, mealsWithGroup: {}, habits: {} } } as never)).toBeNull()
  })
})
