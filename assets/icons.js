/* Risuto's own icons. Every mood icon has three layers drawn in one colour: a soft shape (a), a solid shape (b)
   and lines (s). c and d are the light and dark ends of the mood's colour. No emoji are used anywhere in the app. */
window.RISUTO_MOODS = {
  /* Two halves leaning into one heart */
  "Romantic": {c: '#f0386b', d: '#8f0f3a',
    a: 'M33 55C16 43 7 33 7 21.5A13 13 0 0 1 32.5 17C38 27 38 42 33 55Z',
    b: 'M33 55C50 43 58 33 58 21.5A13 13 0 0 0 32.5 17C27.500 27 28 42 33 55Z',
    s: ''},
  /* A parai drum, mid-beat */
  "Dance": {c: '#f5761a', d: '#94350a',
    a: 'M8 37a19 19 0 1 0 38 0a19 19 0 1 0 -38 0Z',
    b: 'M16 37a11 11 0 1 0 22 0a11 11 0 1 0 -22 0Z',
    s: 'M34 30L54 8M41 41L59 32M12 11C15 8 19 6 23 6M4 20C5 17.500 6 16 7.500 14.500'},
  /* A paper kite catching the wind */
  "Feel-good": {c: '#f2b705', d: '#8a5a00',
    a: 'M40 5L58 25L33 45Z',
    b: 'M40 5L21 21L33 45Z',
    s: 'M33 45C31 55 23 48 19 54C16 59 11 59 6 56'},
  /* A bamboo flute and the breath leaving it */
  "Melody": {c: '#12a5b8', d: '#07535f',
    a: 'M8 24C14 14 20 14 26 22S38 30 44 20S54 10 59 14C54 14 51 20 47 26C41 35 33 35 25 27S14 20 8 24Z',
    b: 'M7.500 52.500A4.500 4.500 0 0 1 8.500 44L52 32.500A4.500 4.500 0 0 1 54.500 41L11 53A4.500 4.500 0 0 1 7.500 52.500ZM22.1 45a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0 -3.8 0ZM31.1 42.6a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0 -3.8 0ZM40.1 40.2a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0 -3.8 0Z',
    s: ''},
  /* The sun clearing the last peak */
  "Motivational": {c: '#2f9e44', d: '#0d4f22',
    a: 'M3 54L22 25L41 54Z',
    b: 'M22 54L42 29L61 54ZM36.5 18a5.5 5.5 0 1 0 11.0 0a5.5 5.5 0 1 0 -11.0 0Z',
    s: 'M42 6V9M30 11L32 13M54 11L52 13'},
  /* One drop, and the ripples after it */
  "Sad": {c: '#4a5fe0', d: '#1d2a86',
    a: 'M7 50a25 8 0 1 0 50 0a25 8 0 1 0 -50 0Z',
    b: 'M32 5C39 16 44 22 44 30A12 12 0 0 1 20 30C20 22 25 16 32 5Z',
    s: 'M18 50a14 4 0 1 0 28 0a14 4 0 1 0 -28 0'}
};
