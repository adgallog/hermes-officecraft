/* The view of the office (a per-machine preference; the key is still called officeSize): 'plan' is the top-down floor plan that fills the pane (src/scene/plan/) and is
   the default; 'large' is the isometric office with open zones in front of its common room (café, meeting room, library, game room: src/scene/zones.js); 'compact' is the
   isometric room Officecraft always had (islands and one common room). Pure. */
export const OFFICE_SIZES = Object.freeze(['plan', 'large', 'compact'])
export const DEFAULT_OFFICE_SIZE = 'plan'
/** Version of the stored value: 2 = 'plan' exists and became the default (a 'large' stored by version 1 was the old default, not a choice: it moves to 'plan' once). */
export const OFFICE_SIZE_VERSION = 2
export const isOfficeSize = value => OFFICE_SIZES.includes(value)
