/* The size of the office (a per-machine preference): 'compact' is the room Officecraft always had (islands and one common room); 'large' adds
   open zones in front of it (café, meeting room, library, game room: src/scene/zones.js) and is the default. Pure. */
export const OFFICE_SIZES = Object.freeze(['compact', 'large'])
export const DEFAULT_OFFICE_SIZE = 'large'
export const isOfficeSize = value => OFFICE_SIZES.includes(value)
