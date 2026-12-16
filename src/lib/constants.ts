/** Shared option lists used across forms. */

export const AVAILABILITY_OPTIONS = [
  'Weekdays',
  'Weekends',
  'Mornings',
  'Afternoons',
  'Evenings',
  'Overnight',
  'On-call',
];

export const BUSINESS_CATEGORIES = [
  'Café',
  'Restaurant',
  'Retail',
  'Warehouse',
  'Hospitality',
  'Events',
  'Grocery',
  'Healthcare',
  'Other',
];

/**
 * Roles an employer can post a shift for.
 *
 * Must include every role a training module says it unlocks: a module that
 * opens up "Bartender" work is meaningless if no shift can be posted as one.
 * `Other` stays last.
 */
export const SHIFT_ROLES = [
  'Barista',
  'Line Cook',
  'Prep Cook',
  'Server',
  'Banquet Server',
  'Bartender',
  'Barback',
  'Host',
  'Cashier',
  'Shift Lead',
  'Dishwasher',
  'Warehouse Associate',
  'Picker/Packer',
  'Event Crew',
  'Driver',
  'Cleaner',
  'Other',
];
