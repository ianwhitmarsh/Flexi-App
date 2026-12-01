/**
 * Seed content for the in-memory demo backend.
 *
 * Austin, TX on purpose: Texas is a launch state. Flexi deliberately does not
 * operate in California or New York (predictive scheduling, daily overtime,
 * LL144), so demo data set there would show a market we cannot serve.
 *
 * Worker portraits come from randomuser.me, which serves stable placeholder
 * photographs over https. `expo-image` caches them after first load, but the
 * first paint needs network — open the app once before demoing offline.
 */

import type {
  Business,
  Credential,
  ModuleContent,
  Shift,
  TrainingModule,
  WorkerProfile,
} from './types';
import { addDaysISO, localDateISO } from './util';

/** Austin's zone. Every seeded shift's wall-clock time is local to it. */
const TZ = 'America/Chicago';

const portrait = (gender: 'men' | 'women', n: number) =>
  `https://randomuser.me/api/portraits/${gender}/${n}.jpg`;

export const SEED_BUSINESSES: Business[] = [
  {
    id: 'biz_coffee',
    companyName: 'Lone Star Coffee Co.',
    category: 'Café',
    city: 'Austin, TX',
    about: 'Neighbourhood specialty coffee bar with three locations across South Austin.',
    contactName: 'Dana Reyes',
  },
  {
    id: 'biz_cocina',
    companyName: 'El Corazón Cocina',
    category: 'Restaurant',
    city: 'Austin, TX',
    about: 'Family taqueria on East 6th. Fast kitchen, loud music, tight crew.',
    contactName: 'Marco Salinas',
  },
  {
    id: 'biz_warehouse',
    companyName: 'Colorado River Fulfillment',
    category: 'Warehouse',
    city: 'Round Rock, TX',
    about: 'Regional e-commerce fulfillment centre. Day, swing, and overnight shifts.',
    contactName: 'Priya Nair',
  },
  {
    id: 'biz_market',
    companyName: 'Barton Springs Market',
    category: 'Grocery',
    city: 'Austin, TX',
    about: 'Independent grocer and deli counter. We staff up for nights and weekends.',
    contactName: 'Sam Okafor',
  },
  {
    id: 'biz_events',
    companyName: 'Congress Events Co.',
    category: 'Events',
    city: 'Austin, TX',
    about: 'Catering and event staffing for weddings, conferences, and festival season.',
    contactName: 'Tessa Brandt',
  },
  {
    id: 'biz_hotel',
    companyName: 'The Ardent Hotel',
    category: 'Hospitality',
    city: 'Austin, TX',
    about: 'Boutique 90-room hotel downtown. Banquets, front of house, and housekeeping.',
    contactName: 'Nadia Haddad',
  },
];

// Relative to the device's calendar date, not UTC's — otherwise "today's"
// seeded shift is tomorrow's for anyone opening the demo in an evening.
const ago = (offsetDays: number) => addDaysISO(localDateISO(), -offsetDays);

const soon = (offsetDays: number) => addDaysISO(localDateISO(), offsetDays);

const now = new Date().toISOString();

// Every demo shift is race mode. Sequential (one-at-a-time, timed exclusive)
// is not built yet, and My Shifts only surfaces the Interested queue for race
// shifts — so a seeded `standard` shift is a dead end an employer cannot offer
// from.
export const SEED_SHIFTS: Shift[] = [
  {
    id: 'shift_barista_sat',
    businessId: 'biz_coffee',
    title: 'Weekend Barista',
    role: 'Barista',
    payRateCents: 2200,
    payType: 'hour',
    date: soon(1),
    startTime: '07:00',
    endTime: '15:00',
    location: 'S Congress Ave, Austin',
    description:
      'Cover our Saturday morning rush. Pull shots, dial in espresso, and keep the line moving.',
    requirements: ['Espresso experience', 'Food handler card', 'Weekend availability'],
    status: 'open',
    fillMode: 'race',
    timezone: TZ,
    createdAt: now,
  },
  {
    id: 'shift_barista_wed',
    businessId: 'biz_coffee',
    title: 'Midweek Barista — Opening',
    role: 'Barista',
    payRateCents: 2100,
    payType: 'hour',
    date: soon(3),
    startTime: '06:00',
    endTime: '12:00',
    location: 'S Lamar Blvd, Austin',
    description: 'Opening shift. Set up the bar, prep pastries, and run the early commuter rush.',
    requirements: ['Early starts', 'Food handler card'],
    status: 'open',
    fillMode: 'race',
    timezone: TZ,
    createdAt: now,
  },
  {
    id: 'shift_linecook_dinner',
    businessId: 'biz_cocina',
    title: 'Line Cook — Dinner',
    role: 'Line Cook',
    payRateCents: 2400,
    payType: 'hour',
    date: soon(1),
    startTime: '16:00',
    endTime: '23:00',
    location: 'E 6th St, Austin',
    description: 'Grill and plancha station during dinner service. High volume, great crew.',
    requirements: ['1+ yr line experience', 'Can stand for 7 hrs', 'ServSafe a plus'],
    status: 'open',
    fillMode: 'race',
    timezone: TZ,
    createdAt: now,
  },
  {
    id: 'shift_dish_fri',
    businessId: 'biz_cocina',
    title: 'Dishwasher — Friday Night',
    role: 'Dishwasher',
    payRateCents: 1900,
    payType: 'hour',
    date: soon(2),
    startTime: '17:00',
    endTime: '23:30',
    location: 'E 6th St, Austin',
    description: 'Keep the pit moving on our busiest night. Overtime available if you want it.',
    requirements: ['Reliable', 'Can lift 40 lbs'],
    status: 'open',
    fillMode: 'race',
    timezone: TZ,
    createdAt: now,
  },
  {
    id: 'shift_warehouse_day',
    businessId: 'biz_warehouse',
    title: 'Warehouse Associate — Day',
    role: 'Warehouse Associate',
    payRateCents: 2000,
    payType: 'hour',
    date: soon(1),
    startTime: '08:00',
    endTime: '16:30',
    location: 'N IH-35, Round Rock',
    description: 'Pick, pack, and label outbound orders. Lift up to 50 lbs, scanner training given.',
    requirements: ['Can lift 50 lbs', 'Steel toe boots', 'Own transport'],
    status: 'open',
    fillMode: 'race',
    timezone: TZ,
    createdAt: now,
  },
  {
    id: 'shift_warehouse_night',
    businessId: 'biz_warehouse',
    title: 'Overnight Picker',
    role: 'Warehouse Associate',
    payRateCents: 2350,
    payType: 'hour',
    date: soon(2),
    startTime: '22:00',
    endTime: '06:00',
    location: 'N IH-35, Round Rock',
    description: 'Overnight pick line with a night differential. Quiet floor, steady pace.',
    requirements: ['Overnight availability', 'Steel toe boots'],
    status: 'open',
    fillMode: 'race',
    timezone: TZ,
    createdAt: now,
  },
  {
    id: 'shift_cashier_eve',
    businessId: 'biz_market',
    title: 'Evening Cashier',
    role: 'Cashier',
    payRateCents: 1850,
    payType: 'hour',
    date: soon(2),
    startTime: '15:00',
    endTime: '22:00',
    location: 'Barton Springs Rd, Austin',
    description: 'Front register during the after-work rush. Friendly, quick, and accurate.',
    requirements: ['POS experience', 'Evening availability'],
    status: 'open',
    fillMode: 'race',
    timezone: TZ,
    createdAt: now,
  },
  {
    id: 'shift_deli_sun',
    businessId: 'biz_market',
    title: 'Deli Counter — Sunday',
    role: 'Server',
    payRateCents: 1950,
    payType: 'hour',
    date: soon(4),
    startTime: '09:00',
    endTime: '17:00',
    location: 'Barton Springs Rd, Austin',
    description: 'Slice, build sandwiches, and keep the case stocked through the Sunday crowd.',
    requirements: ['Food handler card', 'Weekend availability'],
    status: 'open',
    fillMode: 'race',
    timezone: TZ,
    createdAt: now,
  },
  {
    id: 'shift_barback_wedding',
    businessId: 'biz_events',
    title: 'Event Barback — Wedding',
    role: 'Barback',
    payRateCents: 2300,
    payType: 'hour',
    date: soon(3),
    startTime: '16:00',
    endTime: '23:59',
    location: 'Zilker Clubhouse, Austin',
    description: 'Keep the bar stocked with ice, glassware, and garnishes during a busy reception.',
    requirements: ['21+', 'Can lift kegs', 'Fast on your feet'],
    status: 'open',
    fillMode: 'race',
    timezone: TZ,
    createdAt: now,
  },
  {
    id: 'shift_server_banquet',
    businessId: 'biz_events',
    title: 'Banquet Server — Conference',
    role: 'Server',
    payRateCents: 2250,
    payType: 'hour',
    date: soon(5),
    startTime: '10:00',
    endTime: '18:00',
    location: 'Convention Center, Austin',
    description: 'Plated lunch service for 400. Black trousers and white shirt required.',
    requirements: ['Banquet experience', 'Black and whites', 'Tray service'],
    status: 'open',
    fillMode: 'race',
    timezone: TZ,
    createdAt: now,
  },
  {
    id: 'shift_hotel_front',
    businessId: 'biz_hotel',
    title: 'Front Desk — Evening',
    role: 'Host',
    payRateCents: 2150,
    payType: 'hour',
    date: soon(2),
    startTime: '15:00',
    endTime: '23:00',
    location: 'W 5th St, Austin',
    description: 'Check-ins, guest requests, and handover to the night auditor.',
    requirements: ['Hotel PMS experience', 'Customer service'],
    status: 'open',
    fillMode: 'race',
    timezone: TZ,
    createdAt: now,
  },
  {
    id: 'shift_hotel_house',
    businessId: 'biz_hotel',
    title: 'Housekeeping — Turnover Day',
    role: 'Cleaner',
    payRateCents: 2050,
    payType: 'hour',
    date: soon(1),
    startTime: '09:00',
    endTime: '17:00',
    location: 'W 5th St, Austin',
    description: 'Full turnover on 90 rooms after a conference checkout. Team of six.',
    requirements: ['Housekeeping experience', 'Can lift 25 lbs'],
    status: 'open',
    fillMode: 'race',
    timezone: TZ,
    createdAt: now,
  },
];

/**
 * Demo worker profiles. `likedShiftIds` seeds the employer's Interested queue,
 * so these are weighted: the race-mode shifts carry the deepest lists, because
 * those are the ones a demo sends a batch offer from.
 */
export const SEED_WORKERS: (WorkerProfile & { likedShiftIds: string[] })[] = [
  {
    id: 'wk_jordan',
    fullName: 'Jordan Avery',
    headline: 'Barista · Espresso nerd',
    bio: 'Three years behind the bar at two specialty shops. Latte art, dialling in, and a fast, calm rush.',
    city: 'Austin, TX',
    skills: ['Espresso', 'Latte art', 'POS', 'Customer service'],
    yearsExperience: 3,
    desiredRateCents: 2200,
    availability: ['Weekends', 'Mornings'],
    avatarUrl: portrait('men', 32),
    likedShiftIds: ['shift_barista_sat', 'shift_barista_wed'],
  },
  {
    id: 'wk_mia',
    fullName: 'Mia Contreras',
    headline: 'Barista · Shift lead',
    bio: 'Ran opens and closes at a three-location roaster. Comfortable training new hires mid-shift.',
    city: 'Austin, TX',
    skills: ['Espresso', 'Opening', 'Inventory', 'Training'],
    yearsExperience: 5,
    desiredRateCents: 2400,
    availability: ['Weekdays', 'Mornings'],
    avatarUrl: portrait('women', 44),
    likedShiftIds: ['shift_barista_sat', 'shift_barista_wed'],
  },
  {
    id: 'wk_devon',
    fullName: 'Devon Blake',
    headline: 'Barista · Weekend cover',
    bio: 'Weekend-only barista putting myself through school. Fast on bar, friendly on till.',
    city: 'Round Rock, TX',
    skills: ['Espresso', 'POS', 'Customer service'],
    yearsExperience: 2,
    desiredRateCents: 2000,
    availability: ['Weekends'],
    avatarUrl: portrait('men', 75),
    likedShiftIds: ['shift_barista_sat'],
  },
  {
    id: 'wk_ana',
    fullName: 'Ana Delgado',
    headline: 'Line Cook · Grill',
    bio: 'Six years on hot line, mostly Tex-Mex and Southern. Grill, plancha, fryer — whatever you need.',
    city: 'Austin, TX',
    skills: ['Grill', 'Plancha', 'Prep', 'ServSafe'],
    yearsExperience: 6,
    desiredRateCents: 2500,
    availability: ['Evenings', 'Weekends'],
    avatarUrl: portrait('women', 68),
    likedShiftIds: ['shift_linecook_dinner'],
  },
  {
    id: 'wk_ty',
    fullName: 'Tyrese Ford',
    headline: 'Line Cook · Sauté',
    bio: 'Came up through hotel kitchens. Calm under a full board, clean station, no drama.',
    city: 'Austin, TX',
    skills: ['Sauté', 'Grill', 'Knife skills', 'ServSafe'],
    yearsExperience: 4,
    desiredRateCents: 2450,
    availability: ['Evenings'],
    avatarUrl: portrait('men', 18),
    likedShiftIds: ['shift_linecook_dinner', 'shift_dish_fri'],
  },
  {
    id: 'wk_priyanka',
    fullName: 'Priyanka Rao',
    headline: 'Prep Cook · Fast hands',
    bio: 'Prep and pantry across two busy kitchens. Happy to start early and set the line up right.',
    city: 'Austin, TX',
    skills: ['Prep', 'Pantry', 'Food safety'],
    yearsExperience: 3,
    desiredRateCents: 2100,
    availability: ['Mornings', 'Weekdays'],
    avatarUrl: portrait('women', 9),
    likedShiftIds: ['shift_linecook_dinner'],
  },
  {
    id: 'wk_marcus',
    fullName: 'Marcus Webb',
    headline: 'Warehouse · Forklift certified',
    bio: 'Five years in fulfilment. Sit-down and stand-up forklift certified, RF scanner trained.',
    city: 'Round Rock, TX',
    skills: ['Forklift', 'RF scanner', 'Pick/pack', 'Loading'],
    yearsExperience: 5,
    desiredRateCents: 2200,
    availability: ['Weekdays', 'Overnight'],
    avatarUrl: portrait('men', 52),
    likedShiftIds: ['shift_warehouse_day', 'shift_warehouse_night'],
  },
  {
    id: 'wk_lena',
    fullName: 'Lena Ostrowski',
    headline: 'Warehouse · Picker/packer',
    bio: 'Consistent picker with a clean accuracy record. Steel toes in the truck, ready to go.',
    city: 'Pflugerville, TX',
    skills: ['Pick/pack', 'Inventory', 'Scanner'],
    yearsExperience: 2,
    desiredRateCents: 1950,
    availability: ['Weekdays'],
    avatarUrl: portrait('women', 26),
    likedShiftIds: ['shift_warehouse_day'],
  },
  {
    id: 'wk_ruben',
    fullName: 'Rubén Ibarra',
    headline: 'Warehouse · Overnight',
    bio: 'Prefer nights and have done them for years. Reliable, quiet, gets the numbers.',
    city: 'Round Rock, TX',
    skills: ['Pick/pack', 'Loading', 'Overnight'],
    yearsExperience: 7,
    desiredRateCents: 2300,
    availability: ['Overnight'],
    avatarUrl: portrait('men', 41),
    likedShiftIds: ['shift_warehouse_day', 'shift_warehouse_night'],
  },
  {
    id: 'wk_hannah',
    fullName: 'Hannah Pike',
    headline: 'Cashier · Grocery',
    bio: 'Four years on grocery registers. Fast, accurate, and good with a queue that is getting long.',
    city: 'Austin, TX',
    skills: ['POS', 'Cash handling', 'Customer service'],
    yearsExperience: 4,
    desiredRateCents: 1900,
    availability: ['Evenings', 'Weekends'],
    avatarUrl: portrait('women', 33),
    likedShiftIds: ['shift_cashier_eve', 'shift_deli_sun'],
  },
  {
    id: 'wk_omar',
    fullName: 'Omar Haddad',
    headline: 'Barback · Events',
    bio: 'Festival and wedding bars all last season. I keep bartenders stocked before they ask.',
    city: 'Austin, TX',
    skills: ['Barback', 'Kegs', 'Glassware', 'TABC'],
    yearsExperience: 3,
    desiredRateCents: 2300,
    availability: ['Weekends', 'Evenings'],
    avatarUrl: portrait('men', 60),
    likedShiftIds: ['shift_barback_wedding', 'shift_server_banquet'],
  },
  {
    id: 'wk_sofia',
    fullName: 'Sofía Márquez',
    headline: 'Banquet Server · Tray service',
    bio: 'Plated service for rooms up to 600. Black-and-whites pressed and in the car.',
    city: 'Austin, TX',
    skills: ['Tray service', 'Plated service', 'Banquets'],
    yearsExperience: 6,
    desiredRateCents: 2300,
    availability: ['Weekends', 'Weekdays'],
    avatarUrl: portrait('women', 51),
    likedShiftIds: ['shift_server_banquet', 'shift_barback_wedding'],
  },
  {
    id: 'wk_caleb',
    fullName: 'Caleb Nwosu',
    headline: 'Front Desk · Hotel PMS',
    bio: 'Front office at two boutique hotels. Opera and Mews, and calm with a difficult check-in.',
    city: 'Austin, TX',
    skills: ['Front desk', 'Opera PMS', 'Guest recovery'],
    yearsExperience: 4,
    desiredRateCents: 2200,
    availability: ['Evenings', 'Weekends'],
    avatarUrl: portrait('men', 85),
    likedShiftIds: ['shift_hotel_front', 'shift_server_banquet'],
  },
  {
    id: 'wk_grace',
    fullName: 'Grace Adeyemi',
    headline: 'Housekeeping · Turnovers',
    bio: 'Hotel housekeeping for five years. Fast on turnover days and thorough on the detail pass.',
    city: 'Austin, TX',
    skills: ['Housekeeping', 'Turnovers', 'Laundry'],
    yearsExperience: 5,
    desiredRateCents: 2050,
    availability: ['Weekdays', 'Mornings'],
    avatarUrl: portrait('women', 12),
    likedShiftIds: ['shift_hotel_house', 'shift_barback_wedding'],
  },
];


/**
 * Shifts already worked. These exist so the worker's Earnings tab has a real
 * history to show — "Work today. Paid today." is the whole pitch, and it needs
 * something to point at.
 */
export const SEED_PAST_SHIFTS: Shift[] = [
  {
    id: 'shift_past_today',
    businessId: 'biz_cocina',
    title: 'Line Cook — Brunch',
    role: 'Line Cook',
    payRateCents: 2400,
    payType: 'hour',
    date: ago(0),
    startTime: '08:00',
    endTime: '14:00',
    location: 'E 6th St, Austin',
    description: 'Brunch service on the flat top.',
    requirements: ['1+ yr line experience'],
    status: 'closed',
    fillMode: 'race',
    timezone: TZ,
    createdAt: now,
  },
  {
    id: 'shift_past_2',
    businessId: 'biz_coffee',
    title: 'Barista — Afternoon',
    role: 'Barista',
    payRateCents: 2200,
    payType: 'hour',
    date: ago(2),
    startTime: '12:00',
    endTime: '18:00',
    location: 'S Congress Ave, Austin',
    description: 'Afternoon bar cover.',
    requirements: ['Espresso experience'],
    status: 'closed',
    fillMode: 'race',
    timezone: TZ,
    createdAt: now,
  },
  {
    id: 'shift_past_3',
    businessId: 'biz_events',
    title: 'Banquet Server — Gala',
    role: 'Server',
    payRateCents: 2250,
    payType: 'hour',
    date: ago(4),
    startTime: '15:00',
    endTime: '23:00',
    location: 'Convention Center, Austin',
    description: 'Plated dinner for 300.',
    requirements: ['Tray service'],
    status: 'closed',
    fillMode: 'race',
    timezone: TZ,
    createdAt: now,
  },
  {
    id: 'shift_past_4',
    businessId: 'biz_warehouse',
    title: 'Warehouse Associate — Day',
    role: 'Warehouse Associate',
    payRateCents: 2000,
    payType: 'hour',
    date: ago(6),
    startTime: '08:00',
    endTime: '16:00',
    location: 'N IH-35, Round Rock',
    description: 'Outbound pick and pack.',
    requirements: ['Can lift 50 lbs'],
    status: 'closed',
    fillMode: 'race',
    timezone: TZ,
    createdAt: now,
  },
];

/**
 * Work already booked and still to come, so the worker's My Shifts tab opens
 * with something in it. Status is `filled`, not `open`, so it stays out of
 * everyone else's deck — it is spoken for.
 */
export const SEED_UPCOMING_SHIFT: Shift = {
  id: 'shift_upcoming_booked',
  businessId: 'biz_hotel',
  title: 'Banquet Barista — Conference',
  role: 'Barista',
  payRateCents: 2400,
  payType: 'hour',
  date: soon(2),
  startTime: '07:30',
  endTime: '15:30',
  location: 'W 5th St, Austin',
  description: 'Coffee service for a 300-person conference breakfast and mid-morning break.',
  requirements: ['Espresso experience', 'Black and whites'],
  status: 'filled',
  fillMode: 'race',
  timezone: TZ,
  createdAt: now,
};

/**
 * An ended shift whose timesheet the employer has not approved yet. This is
 * what the Timesheets tab opens on, and approving it is what moves money in
 * the demo.
 */
export const SEED_PENDING_SHIFT: Shift = {
  id: 'shift_pending_approval',
  businessId: 'biz_coffee',
  title: 'Barista — Yesterday',
  role: 'Barista',
  payRateCents: 2200,
  payType: 'hour',
  date: ago(1),
  startTime: '07:00',
  endTime: '15:00',
  location: 'S Congress Ave, Austin',
  description: 'Weekend bar cover.',
  requirements: ['Espresso experience'],
  status: 'closed',
  fillMode: 'race',
  timezone: TZ,
  createdAt: now,
};

/**
 * Completed bookings against `SEED_PAST_SHIFTS`, all for Jordan Avery — the
 * worker the demo signs in as. `paidAt` is what makes the same-day promise
 * legible: today's shift is already paid.
 */
export const SEED_BOOKINGS: {
  id: string;
  shiftId: string;
  workerId: string;
  businessId: string;
  daysAgo: number;
  /** `confirmed` means worked but not yet approved by the employer. */
  status: 'completed' | 'confirmed';
}[] = [
  {
    id: 'bk_upcoming',
    shiftId: 'shift_upcoming_booked',
    workerId: 'wk_jordan',
    businessId: 'biz_hotel',
    daysAgo: 0,
    status: 'confirmed',
  },
  {
    id: 'bk_pending',
    shiftId: 'shift_pending_approval',
    workerId: 'wk_mia',
    businessId: 'biz_coffee',
    daysAgo: 1,
    status: 'confirmed',
  },
  { id: 'bk_today', status: 'completed', shiftId: 'shift_past_today', workerId: 'wk_jordan', businessId: 'biz_cocina', daysAgo: 0 },
  { id: 'bk_2', status: 'completed', shiftId: 'shift_past_2', workerId: 'wk_jordan', businessId: 'biz_coffee', daysAgo: 2 },
  { id: 'bk_3', status: 'completed', shiftId: 'shift_past_3', workerId: 'wk_jordan', businessId: 'biz_events', daysAgo: 4 },
  { id: 'bk_4', status: 'completed', shiftId: 'shift_past_4', workerId: 'wk_jordan', businessId: 'biz_warehouse', daysAgo: 6 },
];


/**
 * Eighteen months of finished work for the demo worker, so the Earnings report
 * has something to compare. Month-over-month needs two months; year-over-year
 * needs to cross a January.
 *
 * Generated rather than written out: sixty-odd entries by hand would be noise,
 * and the pattern below is deterministic, so the demo looks the same every
 * time it is reset. No randomness — a client should see the same numbers twice.
 */
const HISTORY_TEMPLATES: {
  businessId: string;
  title: string;
  role: string;
  rateCents: number;
  start: string;
  end: string;
  location: string;
}[] = [
  { businessId: 'biz_coffee', title: 'Barista — Morning', role: 'Barista', rateCents: 2200, start: '07:00', end: '15:00', location: 'S Congress Ave, Austin' },
  { businessId: 'biz_cocina', title: 'Line Cook — Dinner', role: 'Line Cook', rateCents: 2400, start: '16:00', end: '23:00', location: 'E 6th St, Austin' },
  { businessId: 'biz_events', title: 'Banquet Server', role: 'Server', rateCents: 2250, start: '15:00', end: '23:00', location: 'Convention Center, Austin' },
  { businessId: 'biz_hotel', title: 'Front Desk — Evening', role: 'Host', rateCents: 2150, start: '15:00', end: '23:00', location: 'W 5th St, Austin' },
  { businessId: 'biz_market', title: 'Evening Cashier', role: 'Cashier', rateCents: 1850, start: '15:00', end: '22:00', location: 'Barton Springs Rd, Austin' },
  { businessId: 'biz_warehouse', title: 'Warehouse Associate', role: 'Warehouse Associate', rateCents: 2000, start: '08:00', end: '16:30', location: 'N IH-35, Round Rock' },
];

/** Shifts per month, cycled so volume varies month to month like real work. */
const SHIFTS_PER_MONTH = [5, 7, 4, 8, 6, 9, 5, 7, 6, 4, 8, 7];

/**
 * Who worked the history. Weighted rather than even: Jordan is the account the
 * demo signs in as, so his Earnings tab needs depth, but a marketplace where
 * one worker did every shift is not a marketplace. The others carry enough to
 * make the back office read like a real roster.
 */
const HISTORY_WORKERS = [
  'wk_jordan', 'wk_jordan', 'wk_jordan',
  'wk_mia', 'wk_ana', 'wk_jordan',
  'wk_ty', 'wk_marcus', 'wk_jordan',
  'wk_sofia', 'wk_hannah', 'wk_omar',
  'wk_jordan', 'wk_caleb', 'wk_grace',
  'wk_devon', 'wk_lena', 'wk_ruben',
];

function buildHistory(): { shifts: Shift[]; bookings: { id: string; shiftId: string; workerId: string; businessId: string; createdAt: string }[] } {
  const shifts: Shift[] = [];
  const bookings: { id: string; shiftId: string; workerId: string; businessId: string; createdAt: string }[] = [];
  const today = new Date();
  let n = 0;

  // monthsBack 1..18 — this month is left to SEED_PAST_SHIFTS so the
  // paid-today figure stays the hand-written one.
  for (let monthsBack = 1; monthsBack <= 18; monthsBack++) {
    const count = SHIFTS_PER_MONTH[(monthsBack - 1) % SHIFTS_PER_MONTH.length];
    for (let i = 0; i < count; i++) {
      const t = HISTORY_TEMPLATES[n % HISTORY_TEMPLATES.length];
      const d = new Date(today.getFullYear(), today.getMonth() - monthsBack, 2 + i * 3);
      const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const id = `shift_hist_${monthsBack}_${i}`;
      shifts.push({
        id,
        businessId: t.businessId,
        title: t.title,
        role: t.role,
        payRateCents: t.rateCents,
        payType: 'hour',
        date,
        startTime: t.start,
        endTime: t.end,
        location: t.location,
        description: '',
        requirements: [],
        status: 'closed',
        fillMode: 'race',
        timezone: TZ,
        createdAt: d.toISOString(),
      });
      bookings.push({
        id: `bk_hist_${monthsBack}_${i}`,
        shiftId: id,
        workerId: HISTORY_WORKERS[n % HISTORY_WORKERS.length],
        businessId: t.businessId,
        createdAt: d.toISOString(),
      });
      n++;
    }
  }
  return { shifts, bookings };
}

const HISTORY = buildHistory();

/** Past shifts backing the demo worker's earnings history. */
export const SEED_HISTORY_SHIFTS: Shift[] = HISTORY.shifts;

/** Completed bookings for that history, spread across the seeded workers. */
export const SEED_HISTORY_BOOKINGS = HISTORY.bookings;


/**
 * Scripted conversations, applied to the first few seeded threads.
 *
 * Threads open on a worker's first like, so without this every conversation in
 * the demo is empty — which reads as broken rather than new. `fromWorker` says
 * who sent the line; the employer speaks first, as they do in the app.
 */
export const SEED_CONVERSATIONS: { fromWorker: boolean; body: string }[][] = [
  [
    { fromWorker: false, body: "Hi Jordan — saw you're interested in the Saturday bar. Have you pulled shots on a La Marzocco before?" },
    { fromWorker: true, body: 'I have, spent two years on a Linea. Happy to come in early to dial in if that helps.' },
    { fromWorker: false, body: 'That would be great. Doors at 6:45, service starts at 7.' },
    { fromWorker: true, body: "Perfect, I'll be there for 6:40." },
  ],
  [
    { fromWorker: false, body: 'Morning! Quick one — are you comfortable opening on your own?' },
    { fromWorker: true, body: 'Yes, I opened five days a week at my last place. Alarm codes and float included.' },
    { fromWorker: false, body: "Brilliant. I'll send the offer over shortly." },
  ],
  [
    { fromWorker: true, body: 'Hi! Just flagging I have a food handler card and ServSafe, in case that matters for the line.' },
    { fromWorker: false, body: 'It does, thanks for saying. Grill station — are you good on a flat top at volume?' },
    { fromWorker: true, body: 'Very. Friday dinner rushes were my normal.' },
  ],
  [
    { fromWorker: false, body: 'Hi — this one is a turnover day, 90 rooms with a team of six. Still interested?' },
    { fromWorker: true, body: "Definitely. I've done turnovers at that scale before." },
  ],
  [
    { fromWorker: true, body: 'Is parking on site for this one, or should I plan for the garage?' },
    { fromWorker: false, body: 'Garage on 5th, we validate. Bring the ticket to the front desk.' },
    { fromWorker: true, body: 'Got it, thanks.' },
  ],
  [
    { fromWorker: false, body: 'Black and whites for this one — do you have your own?' },
    { fromWorker: true, body: 'I do, pressed and ready.' },
  ],
];

/**
 * Training credentials for the demo workers.
 *
 * Dates are relative so the wall never goes stale: Jordan's TABC is always
 * three weeks from lapsing, which is the state worth showing — the badge lit,
 * the clearance amber, and the point that one does not take the other with it.
 *
 * Food handler cards are state-issued rather than employer-authored, so they
 * carry no `issuerName`; they travel with the worker between employers. See
 * BIG-94.
 */
const NARRATED_CREDENTIALS: Credential[] = [
  {
    id: 'cred_jordan_safety',
    workerId: 'wk_jordan',
    name: 'Kitchen Safety Basics',
    kind: 'safety',
    issuerName: 'El Corazón Cocina',
    earnedAt: ago(21),
    clearsUntil: soon(344),
    minutes: 14,
  },
  {
    id: 'cred_jordan_allergen',
    workerId: 'wk_jordan',
    name: 'Allergen Handling',
    kind: 'allergen',
    issuerName: 'El Corazón Cocina',
    earnedAt: ago(21),
    clearsUntil: soon(344),
    minutes: 10,
  },
  {
    id: 'cred_jordan_food',
    workerId: 'wk_jordan',
    name: 'Texas Food Handler',
    kind: 'foodHandler',
    earnedAt: ago(160),
    clearsUntil: soon(570),
    minutes: 0,
  },
  {
    id: 'cred_jordan_tabc',
    workerId: 'wk_jordan',
    name: 'TABC Alcohol Seller-Server',
    kind: 'alcohol',
    earnedAt: ago(710),
    clearsUntil: soon(21),
    minutes: 0,
  },
  {
    id: 'cred_jordan_espresso',
    workerId: 'wk_jordan',
    name: 'Espresso Bar Standards',
    kind: 'equipment',
    issuerName: 'Lone Star Coffee Co.',
    earnedAt: ago(96),
    minutes: 22,
  },
  {
    id: 'cred_jordan_banquet',
    workerId: 'wk_jordan',
    name: 'Banquet Service',
    kind: 'service',
    issuerName: 'The Ardent Hotel',
    earnedAt: ago(48),
    clearsUntil: soon(317),
    minutes: 18,
  },

  {
    id: 'cred_mia_safety',
    workerId: 'wk_mia',
    name: 'Kitchen Safety Basics',
    kind: 'safety',
    issuerName: 'El Corazón Cocina',
    earnedAt: ago(58),
    clearsUntil: soon(307),
    minutes: 21,
  },
  {
    id: 'cred_mia_food',
    workerId: 'wk_mia',
    name: 'Texas Food Handler',
    kind: 'foodHandler',
    earnedAt: ago(300),
    clearsUntil: soon(430),
    minutes: 0,
  },
  {
    id: 'cred_mia_espresso',
    workerId: 'wk_mia',
    name: 'Espresso Bar Standards',
    kind: 'equipment',
    issuerName: 'Lone Star Coffee Co.',
    earnedAt: ago(140),
    minutes: 22,
  },

  {
    id: 'cred_devon_safety',
    workerId: 'wk_devon',
    name: 'Kitchen Safety Basics',
    kind: 'safety',
    issuerName: 'El Corazón Cocina',
    earnedAt: ago(400),
    clearsUntil: ago(35),
    minutes: 16,
  },
  {
    id: 'cred_devon_food',
    workerId: 'wk_devon',
    name: 'Texas Food Handler',
    kind: 'foodHandler',
    earnedAt: ago(220),
    clearsUntil: soon(510),
    minutes: 0,
  },
];

/**
 * The training catalogue.
 *
 * Names match `SEED_CREDENTIALS` exactly — that is how the app tells which of
 * these a worker has already earned. State-issued cards carry no `issuerName`
 * because they belong to the worker, not to whoever paid for the course.
 *
 * `employerCount` is what makes this a catalogue rather than a reading list:
 * the question a worker is actually asking is "does this get me more work".
 */
export const SEED_MODULES: TrainingModule[] = [
  {
    id: 'mod_kitchen_safety',
    name: 'Kitchen Safety Basics',
    kind: 'safety',
    issuerName: 'El Corazón Cocina',
    summary: 'Holding temperatures, the danger zone, knife and burn safety, and how a line closes down clean.',
    minutes: 14,
    sections: 5,
    questions: 10,
    unlocksRoles: ['Line Cook', 'Prep Cook'],
    employerCount: 4,
    clearanceMonths: 12,
  },
  {
    id: 'mod_allergen',
    name: 'Allergen Handling',
    kind: 'allergen',
    issuerName: 'El Corazón Cocina',
    summary: 'The nine major allergens, avoiding cross-contact, and what to do when a table asks.',
    minutes: 10,
    sections: 3,
    questions: 6,
    unlocksRoles: ['Line Cook', 'Server'],
    employerCount: 3,
    clearanceMonths: 12,
  },
  {
    id: 'mod_food_handler',
    name: 'Texas Food Handler',
    kind: 'foodHandler',
    summary: "The state card every food job asks for. Yours to keep and take anywhere — it isn't tied to an employer.",
    minutes: 60,
    sections: 8,
    questions: 25,
    unlocksRoles: ['Line Cook', 'Prep Cook', 'Server', 'Barista'],
    employerCount: 6,
    clearanceMonths: 24,
  },
  {
    id: 'mod_tabc',
    name: 'TABC Alcohol Seller-Server',
    kind: 'alcohol',
    summary: 'Texas certification for anyone pouring or selling alcohol. Checking ID, refusing service, and your own liability.',
    minutes: 120,
    sections: 10,
    questions: 30,
    unlocksRoles: ['Bartender', 'Barback', 'Server'],
    employerCount: 4,
    clearanceMonths: 24,
  },
  {
    id: 'mod_espresso',
    name: 'Espresso Bar Standards',
    kind: 'equipment',
    issuerName: 'Lone Star Coffee Co.',
    summary: 'Dialling in a grinder, milk texture, and keeping a queue moving without dropping quality.',
    minutes: 22,
    sections: 6,
    questions: 8,
    unlocksRoles: ['Barista'],
    employerCount: 2,
  },
  {
    id: 'mod_banquet',
    name: 'Banquet Service',
    kind: 'service',
    issuerName: 'The Ardent Hotel',
    summary: 'Plated service at volume, floor plans and table numbering, and how a room resets between courses.',
    minutes: 18,
    sections: 4,
    questions: 8,
    unlocksRoles: ['Server', 'Banquet Server'],
    employerCount: 2,
    clearanceMonths: 12,
  },
  {
    id: 'mod_dock',
    name: 'Pallet Jack & Dock Safety',
    kind: 'equipment',
    issuerName: 'Colorado River Fulfillment',
    summary: 'Manual and electric pallet jacks, load limits, dock plates, and working around a live trailer.',
    minutes: 25,
    sections: 6,
    questions: 12,
    unlocksRoles: ['Warehouse Associate', 'Picker/Packer'],
    employerCount: 2,
    clearanceMonths: 12,
  },
  {
    id: 'mod_cash',
    name: 'Cash Handling & Close',
    kind: 'cash',
    issuerName: 'Barton Springs Market',
    summary: 'Opening a till, counting down, card disputes, and what to do when the drawer is short.',
    minutes: 16,
    sections: 4,
    questions: 8,
    unlocksRoles: ['Cashier', 'Shift Lead'],
    employerCount: 3,
    clearanceMonths: 12,
  },
  {
    id: 'mod_event_setup',
    name: 'Event Setup & Teardown',
    kind: 'service',
    issuerName: 'Congress Events Co.',
    summary: 'Staging from a floor plan, safe lifting in pairs, rigging basics, and striking a room on the clock.',
    minutes: 20,
    sections: 5,
    questions: 10,
    unlocksRoles: ['Event Crew', 'Banquet Server'],
    employerCount: 2,
    clearanceMonths: 12,
  },
];

/**
 * Written module content.
 *
 * Only some modules are authored — a catalogue entry is a real thing to
 * publish before the body exists, and the app says so rather than opening an
 * empty player. Writing the rest is content work, not engineering.
 *
 * The voice is deliberately plain and second-person: this is read by someone
 * on their phone before a shift, not by a student. Every section carries one
 * idea, and every wrong answer explains itself, because the quiz is there to
 * make someone competent rather than to sort them (BIG-93).
 */
export const SEED_MODULE_CONTENT: ModuleContent[] = [
  {
    moduleId: 'mod_cash',
    passMark: 6,
    sections: [
      {
        id: 'sec_cash_open',
        title: 'Opening your till',
        body: "Count your float before you serve anyone, and do it where a manager can see you. If it doesn't match what the sheet says, say so then — not at the end of the night. A till that starts wrong is a till that ends wrong, and the person who counted it last is the one who gets asked about it.",
        note: 'Floats at Barton Springs are $150. The count sheet lives in the drawer under the register.',
      },
      {
        id: 'sec_cash_take',
        title: 'Taking cash',
        body: "Handle one transaction at a time. Say the amount they handed you out loud, leave that note on the ledge of the drawer until you've counted the change back into their hand, and only then put it away. Almost every dispute about a wrong note comes from a cashier who put it in the drawer too early.",
        note: "Count change up from the total, not down from the note — it's harder to get wrong out loud.",
      },
      {
        id: 'sec_cash_cards',
        title: 'Cards and declines',
        body: "A decline is between the customer and their bank. Say the card was declined, ask if they have another, and leave it there — never guess at why, and never say it out loud in front of a queue. If a card is retained by the terminal, it goes to a manager, not back to the customer.",
        note: 'We never write down card numbers, and we never take a card number over the phone.',
      },
      {
        id: 'sec_cash_close',
        title: 'Counting down',
        body: "At close, count the drawer twice before you record anything, and record what you counted — not what you expected. A short drawer is a normal thing that happens; a short drawer someone tried to hide is the thing that ends jobs. Flag it, sign it, and go home.",
        note: "If you're more than $5 out either way, get a manager before you sign the sheet.",
      },
    ],
    questions: [
      {
        id: 'q_cash_1',
        prompt: 'You count your opening float and it is $20 short. What do you do?',
        options: [
          'Note it on the sheet and start serving — it will probably even out',
          'Tell a manager before you take a single transaction',
          'Take $20 from the next till over so the numbers match',
          'Wait until close and mention it then',
        ],
        correctIndex: 1,
        explanation:
          'Raise it before you serve anyone. Once transactions start, nobody can tell whether the shortage was there at the beginning or appeared during your shift — and that ambiguity lands on you.',
      },
      {
        id: 'q_cash_2',
        prompt: 'A customer pays with a $50 note for a $12 order. When does that note go into the drawer?',
        options: [
          'Straight away, so it does not get lost',
          'After you have counted their change back to them',
          'At the end of the transaction, along with the receipt',
          'It does not matter as long as the total is right',
        ],
        correctIndex: 1,
        explanation:
          'Leave it on the drawer ledge until the change is in their hand. If they then say they gave you a $20, the note is right there in front of both of you.',
      },
      {
        id: 'q_cash_3',
        prompt: "A card declines and there's a queue behind them. What do you say?",
        options: [
          '"That card has been declined — do you have another one?"',
          '"Your card was declined, you might be over your limit"',
          '"The bank has blocked this, you should call them"',
          'Nothing — hand the card back and wait for them to work it out',
        ],
        correctIndex: 0,
        explanation:
          'State the fact and offer the next step. Why a card declined is between the customer and their bank, and guessing at it in front of a queue embarrasses someone for no reason.',
      },
      {
        id: 'q_cash_4',
        prompt: 'The terminal retains a customer’s card. What happens to it?',
        options: [
          'Hand it back and tell them to try somewhere else',
          'Put it in the drawer and give it back at the end of your shift',
          'It goes to a manager',
          'Cut it up in front of them as the terminal instructs',
        ],
        correctIndex: 2,
        explanation:
          'A retained card goes to a manager. It is not yours to return or destroy, and handling it yourself puts you in the middle of something between the bank and the cardholder.',
      },
      {
        id: 'q_cash_5',
        prompt: 'When you count down at close, what goes on the sheet?',
        options: [
          'What you counted',
          'What the register says the drawer should hold',
          'What you counted, adjusted to the nearest dollar',
          'What you counted, unless it is short — then get it to match first',
        ],
        correctIndex: 0,
        explanation:
          'Record what is actually in the drawer. The whole point of the count is to catch a difference; a sheet edited to match the expected total destroys the only signal anyone had.',
      },
      {
        id: 'q_cash_6',
        prompt: 'Your drawer is $12 short at close. What do you do?',
        options: [
          'Put $12 of your own money in so it balances',
          'Record the shortage and get a manager before you sign',
          'Record it and sign — shortages happen',
          'Recount until it comes out right',
        ],
        correctIndex: 1,
        explanation:
          'Over $5 either way, a manager signs it with you. Covering a shortage out of your own pocket looks like hiding one, and it is also the store taking your wages — which it may not do.',
      },
      {
        id: 'q_cash_7',
        prompt: 'A customer rings to confirm an order and offers to pay by reading out their card number. What do you do?',
        options: [
          'Take it and key it into the terminal',
          'Take it and write it down for a manager to process',
          'Tell them we cannot take card details over the phone',
          'Take it only if the manager says it is fine',
        ],
        correctIndex: 2,
        explanation:
          'We never take card numbers over the phone and never write one down. That is true whoever is asking, including a manager — a written card number is a liability the moment it exists.',
      },
      {
        id: 'q_cash_8',
        prompt: 'What is the best way to count change back to a customer?',
        options: [
          'Count down from the note they gave you',
          'Count up from the order total to the note',
          'Hand it over and let them count it',
          'Read the amount off the register and hand it over',
        ],
        correctIndex: 1,
        explanation:
          "Count up from the total — “that’s twelve, thirteen, fourteen, fifteen, and five is twenty.” It is much harder to get wrong out loud, and the customer can follow along.",
      },
    ],
  },
];

/**
 * The rest of the training roster.
 *
 * The three workers above are hand-written because their states are the ones
 * worth demonstrating — current, expiring, lapsed. Everyone else is here so
 * an employer opening their training screen sees a real roster rather than
 * two names, which is the difference between a screen you can judge and one
 * you cannot.
 *
 * `[workerId, moduleId, earned days ago, minutes]`. The name, kind, issuer and
 * clearance length are read off the module, so a roster row cannot drift from
 * the catalogue it came from.
 */
const ROSTER: [string, string, number, number][] = [
  ['wk_ana', 'mod_espresso', 76, 24],
  ['wk_ana', 'mod_cash', 40, 15],
  ['wk_ana', 'mod_food_handler', 210, 0],
  ['wk_ty', 'mod_espresso', 120, 19],
  ['wk_ty', 'mod_kitchen_safety', 33, 15],
  ['wk_ty', 'mod_food_handler', 260, 0],
  ['wk_priyanka', 'mod_dock', 64, 27],
  ['wk_priyanka', 'mod_event_setup', 29, 21],
  ['wk_marcus', 'mod_kitchen_safety', 410, 13],
  ['wk_marcus', 'mod_allergen', 410, 11],
  ['wk_marcus', 'mod_dock', 88, 24],
  ['wk_lena', 'mod_banquet', 52, 17],
  ['wk_lena', 'mod_event_setup', 52, 22],
  ['wk_lena', 'mod_food_handler', 190, 0],
  ['wk_ruben', 'mod_kitchen_safety', 17, 18],
  ['wk_ruben', 'mod_allergen', 17, 12],
  ['wk_hannah', 'mod_espresso', 143, 20],
  ['wk_hannah', 'mod_cash', 96, 17],
  ['wk_omar', 'mod_kitchen_safety', 355, 16],
  ['wk_omar', 'mod_banquet', 71, 19],
  ['wk_omar', 'mod_event_setup', 71, 20],
  ['wk_sofia', 'mod_espresso', 25, 23],
  ['wk_sofia', 'mod_cash', 25, 14],
  ['wk_caleb', 'mod_kitchen_safety', 380, 15],
  ['wk_caleb', 'mod_allergen', 380, 10],
  ['wk_caleb', 'mod_dock', 12, 26],
  ['wk_grace', 'mod_kitchen_safety', 61, 14],
  ['wk_grace', 'mod_banquet', 44, 18],
  ['wk_grace', 'mod_event_setup', 44, 19],
  ['wk_grace', 'mod_food_handler', 150, 0],
];

export const SEED_CREDENTIALS: Credential[] = [
  ...NARRATED_CREDENTIALS,
  ...ROSTER.map(([workerId, moduleId, earnedDaysAgo, minutes]) => {
    const module = SEED_MODULES.find((m) => m.id === moduleId)!;
    return {
      id: `cred_${workerId}_${moduleId}`,
      workerId,
      name: module.name,
      kind: module.kind,
      issuerName: module.issuerName,
      earnedAt: ago(earnedDaysAgo),
      clearsUntil: module.clearanceMonths
        ? soon(Math.round(module.clearanceMonths * 30.4) - earnedDaysAgo)
        : undefined,
      minutes,
    };
  }),
];
