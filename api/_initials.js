// Letters drawn as squares, because the server has no fonts to render text with.
const GLYPHS = {
  A: '0e11111f111111', B: '1e11111e11111e', C: '0e11101010110e', D: '1e11111111111e', E: '1f10101e10101f',
  F: '1f10101e101010', G: '0e11101711110f', H: '1111111f111111', I: '0e04040404040e', J: '0702020202120c',
  K: '11121418141211', L: '1010101010101f', M: '111b1515111111', N: '11191513111111', O: '0e11111111110e',
  P: '1e11111e101010', Q: '0e11111115120d', R: '1e11111e141211', S: '0f10100e01011e', T: '1f040404040404',
  U: '1111111111110e', V: '11111111110a04', W: '1111111515150a', X: '11110a040a1111', Y: '11110a04040404',
  Z: '1f01020408101f', 0: '0e11131519110e', 1: '040c040404040e', 2: '0e11010204081f', 3: '1f02040201110e',
  4: '02060a121f0202', 5: '1f101e0101110e', 6: '0608101e11110e', 7: '1f010204080808', 8: '0e11110e11110e',
  9: '0e11110f01020c',
};
const SKIP = new Set(['THE', 'OF', 'AND', 'FOR']);

export function initials(name) {
  const words = String(name || '').toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w && !SKIP.has(w));
  return words.slice(0, 2).map((w) => w[0]).join('') || 'S';
}

export function initialsSvg(name, colour, size) {
  const fill = /^#[0-9a-f]{6}$/i.test(colour || '') ? colour : '#104e5b';
  const letters = [...initials(name)];
  const width = letters.length * 6 - 1;
  const cell = 0.6 / Math.max(width, 7);
  const x0 = (1 - width * cell) / 2;
  const y0 = (1 - 7 * cell) / 2;
  let squares = '';
  letters.forEach((letter, i) => {
    (GLYPHS[letter].match(/../g) || []).forEach((hex, row) => {
      const bits = parseInt(hex, 16);
      for (let col = 0; col < 5; col += 1) {
        if (bits & (16 >> col)) {
          squares += `<rect x="${x0 + (i * 6 + col) * cell}" y="${y0 + row * cell}" width="${cell * 1.04}" height="${cell * 1.04}"/>`;
        }
      }
    });
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1 1"><rect width="1" height="1" fill="${fill}"/><g fill="#ffffff">${squares}</g></svg>`;
}
