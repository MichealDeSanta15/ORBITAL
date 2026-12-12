/**
 * Constellation stick figures.
 *
 * Each entry is a list of segments; each segment is two endpoints given as
 * [rightAscensionHours, declinationDegrees]. These are the bright stars that
 * define the familiar shape, not every member — enough to recognise the sky,
 * which is the whole point of the sky view.
 *
 * Coordinates are J2000 to one decimal place. At this projection scale that is
 * well under a degree, so the lines land on the stars.
 */

export const constellations = [
  {
    name: 'Ursa Major',
    segments: [
      [[11.06, 61.75], [11.03, 56.38]],  // Dubhe – Merak
      [[11.03, 56.38], [11.90, 53.69]],  // Merak – Phecda
      [[11.90, 53.69], [12.26, 57.03]],  // Phecda – Megrez
      [[12.26, 57.03], [11.06, 61.75]],  // Megrez – Dubhe
      [[12.26, 57.03], [12.90, 55.96]],  // Megrez – Alioth
      [[12.90, 55.96], [13.40, 54.93]],  // Alioth – Mizar
      [[13.40, 54.93], [13.79, 49.31]],  // Mizar – Alkaid
    ],
  },
  {
    name: 'Orion',
    segments: [
      [[5.92, 7.41], [5.42, 6.35]],      // Betelgeuse – Bellatrix
      [[5.42, 6.35], [5.53, -0.30]],     // Bellatrix – Mintaka
      [[5.53, -0.30], [5.60, -1.20]],    // belt
      [[5.60, -1.20], [5.68, -1.94]],
      [[5.68, -1.94], [5.80, -9.67]],    // Alnitak – Saiph
      [[5.53, -0.30], [5.24, -8.20]],    // Mintaka – Rigel
      [[5.92, 7.41], [5.68, -1.94]],     // Betelgeuse – Alnitak
      [[5.42, 6.35], [5.24, -8.20]],     // Bellatrix – Rigel
    ],
  },
  {
    name: 'Cassiopeia',
    segments: [
      [[0.15, 59.15], [0.67, 56.54]],
      [[0.67, 56.54], [0.95, 60.72]],
      [[0.95, 60.72], [1.43, 60.24]],
      [[1.43, 60.24], [1.91, 63.67]],
    ],
  },
  {
    name: 'Cygnus',
    segments: [
      [[20.69, 45.28], [20.37, 40.26]],  // Deneb – Sadr
      [[20.37, 40.26], [20.77, 33.97]],  // Sadr – Gienah
      [[20.37, 40.26], [19.75, 45.13]],  // Sadr – Delta
      [[20.37, 40.26], [19.51, 27.96]],  // Sadr – Albireo
    ],
  },
  {
    name: 'Lyra',
    segments: [
      [[18.62, 38.78], [18.75, 37.60]],  // Vega – Zeta
      [[18.75, 37.60], [18.83, 33.36]],  // Zeta – Beta
      [[18.83, 33.36], [18.98, 32.69]],  // Beta – Gamma
      [[18.98, 32.69], [18.90, 36.90]],  // Gamma – Delta
      [[18.90, 36.90], [18.75, 37.60]],  // Delta – Zeta
    ],
  },
  {
    name: 'Scorpius',
    segments: [
      [[16.09, -19.81], [16.00, -22.62]],
      [[16.00, -22.62], [16.49, -26.43]], // Antares
      [[16.49, -26.43], [17.56, -37.10]],
      [[17.56, -37.10], [17.62, -42.99]],
    ],
  },
  {
    name: 'Leo',
    segments: [
      [[10.14, 11.97], [10.33, 19.84]],
      [[10.33, 19.84], [11.24, 20.52]],
      [[11.24, 20.52], [11.82, 14.57]],
      [[11.82, 14.57], [10.14, 11.97]],
    ],
  },
  {
    name: 'Crux',
    segments: [
      [[12.44, -63.10], [12.52, -57.11]], // Acrux – Gacrux
      [[12.80, -59.69], [12.25, -58.75]], // Mimosa – Delta
    ],
  },
  {
    name: 'Pegasus',
    segments: [
      [[23.08, 15.21], [23.06, 28.08]],
      [[23.06, 28.08], [0.22, 15.18]],
      [[0.22, 15.18], [23.08, 15.21]],
      [[23.08, 15.21], [21.74, 9.88]],
    ],
  },
  {
    name: 'Andromeda',
    segments: [
      [[0.14, 29.09], [1.16, 35.62]],
      [[1.16, 35.62], [2.06, 42.33]],
    ],
  },
  {
    name: 'Taurus',
    segments: [
      [[4.60, 16.51], [5.44, 28.61]],
      [[4.60, 16.51], [5.63, 21.14]],
      [[5.63, 21.14], [5.44, 28.61]],
    ],
  },
  {
    name: 'Gemini',
    segments: [
      [[7.58, 31.89], [7.76, 28.03]],
      [[7.58, 31.89], [6.63, 16.40]],
      [[7.76, 28.03], [6.63, 16.40]],
    ],
  },
];

export default constellations;