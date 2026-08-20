// Configuration for the 16 rounds of the card game.
// Each round has a display name. Scoring is always: lower total across all
// 16 rounds wins the game.
//
// Names use "K" for korte and "L" for lange (e.g. "2K+1L" = 2 korte + 1
// lange) to keep the score table's round column narrow on mobile, where
// space is at a premium next to the player-name columns.

module.exports = [
  { number: 1, name: '2K', target: '' },
  { number: 2, name: '1K+1L', target: '' },
  { number: 3, name: '2L', target: '' },
  { number: 4, name: '3K', target: '' },
  { number: 5, name: '2K+1L', target: '' },
  { number: 6, name: '1K+2L', target: '' },
  { number: 7, name: '3L', target: '' },
  { number: 8, name: '4K', target: '' },
  { number: 9, name: '3K+1L', target: '' },
  { number: 10, name: '2K+2L', target: '' },
  { number: 11, name: '1K+3L', target: '' },
  { number: 12, name: '5K', target: '' },
  { number: 13, name: '4L', target: '' },
  { number: 14, name: '4K+1L', target: '' },
  { number: 15, name: '3K+2L', target: '' },
  { number: 16, name: '6K', target: '' },
];
