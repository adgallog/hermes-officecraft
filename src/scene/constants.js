/* Scene geometry: 2:1 isometric, one tile = 32 x 16 art pixels. */
export const TW2 = 16
export const TH2 = 8
export const WH = 80          // wall height
export const SLAB = 7         // floor slab thickness
export const CAP = 0.2        // wall cap thickness
export const PART_H = 31     // the large office's partition walls: a little under half of a wall (WH)
export const TY = 2.5         // first pod row (y)
export const TD = 1.5         // desk depth
export const SW = 1.9         // seat width
export const DESK_Z = 14
export const SEAT_Z = 9
export const CHAIR_PULL = 0.34   // how far the chair of a desk whose bot is in the common room is pulled back from the desk

/** Tile coordinates (x, y, height z) -> art pixels, for an origin (ox, oy). */
export const projectAt = (ox, oy, x, y, z = 0) => [ox + (x - y) * TW2, oy + (x + y) * TH2 - z]
/** The large office's desks are one-sided: a team too long for one strip of desks sits in several, one behind the other, this far apart (tiles, desk to desk). */
export const STRIP_PITCH = 3.9
